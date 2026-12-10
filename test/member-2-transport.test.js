const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const express = require('express');
const WebSocket = require('ws');
const { createMetrics } = require('../server/metrics');
const { createDeliveryService } = require('../server/delivery');
const { attachWebSocket } = require('../server/websocket');
const { attachLongPolling } = require('../server/long-polling');

test('cross-protocol, timeout, replay and retries', { timeout: 10000 }, async t => {
  const app = express(); app.use(express.json());
  const metrics = createMetrics(), delivery = createDeliveryService(metrics);
  attachLongPolling(app, delivery, metrics, 500);
  const server = http.createServer(app);
  const stop = attachWebSocket(server, metrics, delivery);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const sockets = [];
  t.after(async () => {
    stop(); for (const socket of sockets) socket.terminate();
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  });
  async function join(userId, after) {
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws'); sockets.push(ws);
    const queue = [], waiters = [];
    ws.on('message', raw => { const e = JSON.parse(raw); if (waiters.length) waiters.shift()(e); else queue.push(e); });
    const next = () => queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => waiters.push(resolve));
    await once(ws, 'open');
    const send = m => ws.send(JSON.stringify(m));
    send({ type: 'test.join', userId, after }); assert.equal((await next()).type, 'test.joined');
    return { ws, send, next };
  }
  const poll = (user, after = 0) => fetch(`${base}/api/poll?userId=${user}&after=${after}`).then(r => r.json());
  const post = m => fetch(base + '/api/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) }).then(r => r.json());
  const alice = await join('alice');
  const waiting = poll('bob');
  alice.send({ type: 'private.send', id: 'a', to: 'bob', body: 'hello' });
  assert.equal((await alice.next()).type, 'message.ack');
  assert.equal((await waiting).messages[0].body, 'hello');
  const reply = { type: 'private.send', id: 'b', userId: 'bob', to: 'alice', body: 'reply' };
  const ack = await post(reply);
  assert.equal((await alice.next()).body, 'reply');
  assert.deepEqual(await post(reply), ack);
  assert.equal(metrics.snapshot().acceptedMessages, 2);
  const closed = once(alice.ws, 'close'); alice.ws.close(); await closed;
  await post({ ...reply, id: 'c', body: 'offline' });
  const rejoined = await join('alice', 2);
  assert.equal((await rejoined.next()).body, 'offline');
  assert.equal((await rejoined.next()).type, 'message.synced');
  assert.deepEqual(await poll('alice', 3), { messages: [] });
  assert.deepEqual(await poll('carol'), { messages: [] });
});
