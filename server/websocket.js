const { WebSocket, WebSocketServer } = require('ws');
const { createConnectionRegistry } = require('./connections');

const heartbeatIntervalMs = 3000;
const userIdPattern = /^[a-z][a-z0-9_-]{0,31}$/;

function sendJson(socket, event) {
  if (socket.readyState !== WebSocket.OPEN) return false;

  socket.send(JSON.stringify(event), (error) => {
    if (error) console.error('WebSocket send failed:', error.message);
  });
  return true;
}

function sendError(socket, code, id) {
  sendJson(socket, { type: 'error', code, id });
}

function startHeartbeat(sockets) {
  const awaitingPong = new WeakSet();

  sockets.on('connection', (socket) => {
    socket.on('pong', () => awaitingPong.delete(socket));
  });

  // Two ticks cover the wait for the next Ping and its Pong deadline.
  const heartbeatTimer = setInterval(() => {
    for (const socket of sockets.clients) {
      if (socket.readyState !== WebSocket.OPEN) continue;

      if (awaitingPong.has(socket)) {
        socket.terminate();
        continue;
      }

      awaitingPong.add(socket);
      socket.ping();
    }
  }, heartbeatIntervalMs);

  return function stopHeartbeat() {
    clearInterval(heartbeatTimer);
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
  };
}

function attachWebSocket(server, metrics, delivery, auth) {
  const sockets = new WebSocketServer({ server, path: '/ws', maxPayload: 32768 });
  const registry = createConnectionRegistry();
  const stopHeartbeat = startHeartbeat(sockets);
  const credentials = new WeakMap();
  function broadcast(event) {
    for (const id of new Set(delivery.recipients ? delivery.recipients(event) : [event.to])) {
      for (const socket of registry.getConnections(id)) {
        if (auth && auth.identifyToken(credentials.get(socket)) !== id) socket.close(1008, 'Session expired');
        else sendJson(socket, event);
      }
    }
  }
  delivery.events.on('message', broadcast);

  sockets.on('connection', (socket) => {
    metrics.trackConnection(socket);
    let userId, token;

    socket.on('error', (error) => {
      console.error('WebSocket connection error:', error.message);
    });

    socket.on('close', () => {
      if (userId) registry.removeConnection(userId, socket);
    });

    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        socket.close(1003, 'Send text messages only');
        return;
      }

      let message;
      try {
        message = JSON.parse(data.toString('utf8'));
      } catch {
        sendError(socket, 'INVALID_JSON');
        return;
      }

      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        sendError(socket, 'INVALID_REQUEST');
        return;
      }

      if (userId && auth && auth.identifyToken(token) !== userId) { socket.close(1008, 'Session expired'); return; }
      if (message.type === 'test.join') {
        if (userId) {
          sendError(socket, 'ALREADY_JOINED');
          return;
        }

        if (typeof message.userId !== 'string' || !userIdPattern.test(message.userId)) {
          sendError(socket, 'INVALID_USER_ID');
          return;
        }

        // Test-only identity: the client chooses its ID without proving ownership.
        token = message.token;
        if (auth && auth.identifyToken(token) !== message.userId) { sendError(socket, 'AUTH_REQUIRED'); socket.close(1008, 'Authentication required'); return; }
        userId = message.userId;
        credentials.set(socket, token);
        registry.registerConnection(userId, socket);
        sendJson(socket, { type: 'test.joined', userId });
        if (Number.isSafeInteger(message.after) && message.after >= 0) {
          for (const event of delivery.getMessagesAfter(userId, message.after)) sendJson(socket, event);
          sendJson(socket, { type: 'message.synced' });
        }
        return;
      }

      if (message.type === 'message.sync' && userId && Number.isSafeInteger(message.after) && message.after >= 0) {
        for (const event of delivery.getMessagesAfter(userId, message.after)) sendJson(socket, event);
        sendJson(socket, { type: 'message.synced' });
        return;
      }
      if (message.type !== 'private.send' && message.type !== 'group.send') {
        sendError(socket, 'UNKNOWN_TYPE');
        return;
      }

      const { id, to, body } = message;
      const validId = typeof id === 'string' && id.length <= 64 && id.trim().length > 0;

      if (!userId) {
        sendError(socket, 'JOIN_REQUIRED', validId ? id : undefined);
        return;
      }

      if (!validId || (message.type === 'private.send' && (typeof to !== 'string' || !userIdPattern.test(to))) ||
          typeof body !== 'string' || body.length === 0 || body.length > 4000) {
        sendError(socket, 'INVALID_REQUEST', validId ? id : undefined);
        return;
      }

      sendJson(socket, delivery.saveMessage(userId, message));
    });
  });

  return () => { delivery.events.off('message', broadcast); stopHeartbeat(); };
}

module.exports = { attachWebSocket };
