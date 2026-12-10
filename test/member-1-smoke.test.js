process.env.MEMBER2_MEMORY = '1';
const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');
const test = require('node:test');
const WebSocket = require('ws');
const { createMetrics } = require('../server/metrics');

test('the rate expires at one second while the accepted total persists', () => {
  let time = 0;
  const metrics = createMetrics(() => time);
  metrics.recordAcceptedMessage();
  metrics.recordAcceptedMessage();
  time = 999;
  metrics.recordAcceptedMessage();
  assert.equal(metrics.snapshot().messagesPerSecond, 3);
  time = 1000;
  assert.deepEqual(metrics.snapshot(), {
    activeConnections: 0, acceptedMessages: 3, messagesPerSecond: 1
  });
  time = 1999;
  assert.equal(metrics.snapshot().messagesPerSecond, 0);
});

function startServer() {
  // Run the real entry point on a free loopback port without changing its demo configuration.
  const listen = http.Server.prototype.listen;
  let ready;
  let server;
  http.Server.prototype.listen = function (_port, _host, callback) {
    server = this;
    ready = once(server, 'listening');
    return listen.call(server, 0, '127.0.0.1', callback);
  };
  try {
    require('../server/index');
  } finally {
    http.Server.prototype.listen = listen;
  }
  return ready.then(() => server);
}

function receive(socket) {
  return once(socket, 'message').then(([data]) => JSON.parse(data.toString()));
}

function send(socket, message) {
  socket.send(JSON.stringify(message));
}

async function request(socket, message) {
  const reply = receive(socket);
  send(socket, message);
  return reply;
}

async function waitFor(read, expected, timeoutMs = 2000) {
  const deadline = performance.now() + timeoutMs;
  let result;
  do {
    result = await read();
    if (result === expected) return;
    await delay(25);
  } while (performance.now() < deadline);
  assert.equal(result, expected);
}

test('Member 1 HTTP, chat, heartbeat and metrics smoke test', { timeout: 18000 }, async (t) => {
  const server = await startServer();
  const address = '127.0.0.1:' + server.address().port;
  const baseUrl = 'http://' + address;
  const clients = [];
  t.after(async () => {
    const closed = once(server, 'close');
    process.emit('SIGINT');
    await closed;
    for (const socket of clients) socket.terminate();
  });

  async function snapshot() {
    const response = await fetch(baseUrl + '/metrics/data');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  }

  async function connect(options) {
    const socket = new WebSocket('ws://' + address + '/ws', options);
    clients.push(socket);
    const [[upgrade]] = await Promise.all([once(socket, 'upgrade'), once(socket, 'open')]);
    assert.equal(upgrade.statusCode, 101);
    return socket;
  }

  async function join(userId, options) {
    const socket = await connect(options);
    assert.deepEqual(await request(socket, { type: 'test.join', userId }), {
      type: 'test.joined', userId
    });
    return socket;
  }

  for (const [path, title] of [['/', 'Private Messaging Test'], ['/metrics', 'Server Metrics']]) {
    const response = await fetch(baseUrl + path);
    assert.equal(response.status, 200);
    assert.ok((await response.text()).includes(title));
  }
  assert.deepEqual(await snapshot(), {
    activeConnections: 0, acceptedMessages: 0, messagesPerSecond: 0
  });

  const alice = await connect();
  assert.equal((await snapshot()).activeConnections, 1);
  const malformed = receive(alice);
  alice.send('{');
  assert.deepEqual(await malformed, { type: 'error', code: 'INVALID_JSON' });
  assert.deepEqual(await request(alice, { type: 'test.join', userId: 'alice' }), {
    type: 'test.joined', userId: 'alice'
  });
  assert.equal((await request(alice, {
    type: 'private.send', id: 'bad', to: 'bob', body: 1
  })).code, 'INVALID_REQUEST');

  const [bob, bobTab, carol] = await Promise.all([
    join('bob'), join('bob'), join('carol', { autoPong: false })
  ]);
  assert.equal((await snapshot()).activeConnections, 4);
  const unrelated = [];
  carol.on('message', (data) => unrelated.push(data.toString()));
  const body = 'مرحبا "{|}" literal \\n and \\t\nSecond line';
  const copies = [receive(bob), receive(bobTab)];
  const firstAck = receive(alice);
  send(alice, { type: 'private.send', id: 'first', to: 'bob', body });
  for (const copy of await Promise.all(copies)) {
    assert.deepEqual(copy, { type: 'private.message', id: 'first', from: 'alice', to: 'bob', body, sequence: 1 });
  }
  assert.equal((await firstAck).type, 'message.ack');
  assert.deepEqual(await snapshot(), {
    activeConnections: 4, acceptedMessages: 1, messagesPerSecond: 1
  });
  await waitFor(async () => (await snapshot()).messagesPerSecond, 0);
  assert.equal((await snapshot()).acceptedMessages, 1);

  const normalClose = once(bobTab, 'close');
  bobTab.close(1000);
  assert.equal((await normalClose)[0], 1000);
  await waitFor(async () => (await snapshot()).activeConnections, 3);

  // Answer one Ping, then leave TCP open and ignore every later Ping.
  const lastPong = once(carol, 'ping').then(([payload]) => {
    carol.pong(payload);
    return performance.now();
  });
  const timeoutClose = once(carol, 'close');
  const started = await lastPong;
  const atBob = receive(bob);
  const secondAck = request(alice, { type: 'private.send', id: 'second', to: 'bob', body: 'Still here' });
  assert.equal((await atBob).body, 'Still here');
  assert.equal((await secondAck).type, 'message.ack');
  const atAlice = receive(alice);
  const replyAck = request(bob, { type: 'private.send', id: 'reply', to: 'alice', body: 'Reply' });
  assert.equal((await atAlice).body, 'Reply');
  assert.equal((await replyAck).type, 'message.ack');
  assert.equal((await timeoutClose)[0], 1006);
  await waitFor(async () => (await snapshot()).activeConnections, 2);
  assert.ok(performance.now() - started < 10000, 'heartbeat count should fall within ten seconds');
  assert.deepEqual(unrelated, []);
  assert.equal((await request(alice, {
    type: 'private.send', id: 'offline', to: 'carol', body: 'Offline'
  })).type, 'message.ack');
  assert.deepEqual(await snapshot(), {
    activeConnections: 2, acceptedMessages: 4, messagesPerSecond: 1
  });

  const afterTimeout = receive(bob);
  send(alice, { type: 'private.send', id: 'after', to: 'bob', body: 'After timeout' });
  assert.equal((await afterTimeout).body, 'After timeout');
  assert.equal((await snapshot()).acceptedMessages, 5);
});
