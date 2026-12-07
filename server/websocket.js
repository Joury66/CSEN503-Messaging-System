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

function routePrivateMessage(registry, metrics, senderSocket, from, message) {
  const { id, to, body } = message;
  const event = { type: 'private.message', id, from, to, body };
  let sent = false;

  for (const recipientSocket of registry.getConnections(to)) {
    if (sendJson(recipientSocket, event)) sent = true;
  }

  if (!sent) {
    sendError(senderSocket, 'RECIPIENT_OFFLINE', id);
    return;
  }

  metrics.recordAcceptedMessage();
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

function attachWebSocket(server, metrics) {
  const sockets = new WebSocketServer({ server, path: '/ws' });
  const registry = createConnectionRegistry();
  const stopHeartbeat = startHeartbeat(sockets);

  sockets.on('connection', (socket) => {
    metrics.trackConnection(socket);
    let userId;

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
        userId = message.userId;
        registry.registerConnection(userId, socket);
        sendJson(socket, { type: 'test.joined', userId });
        return;
      }

      if (message.type !== 'private.send') {
        sendError(socket, 'UNKNOWN_TYPE');
        return;
      }

      const { id, to, body } = message;
      const validId = typeof id === 'string' && id.length <= 64 && id.trim().length > 0;

      if (!userId) {
        sendError(socket, 'JOIN_REQUIRED', validId ? id : undefined);
        return;
      }

      if (!validId || typeof to !== 'string' || !userIdPattern.test(to) ||
          typeof body !== 'string' || body.length === 0 || body.length > 4000) {
        sendError(socket, 'INVALID_REQUEST', validId ? id : undefined);
        return;
      }

      routePrivateMessage(registry, metrics, socket, userId, message);
    });
  });

  return stopHeartbeat;
}

module.exports = { attachWebSocket };
