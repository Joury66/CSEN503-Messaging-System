const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDeliveryService } = require('../server/delivery');
const { createMetrics } = require('../server/metrics');
const msg = (id, to = 'bob', body = 'Hello') => ({ type: 'private.send', id, to, body });
test('retry uses same sequence, counts only once and rejects ID conflicts', () => {
  const metrics = createMetrics();
  const d = createDeliveryService(metrics);
  const first = d.saveMessage('alice', msg('1'));
  assert.equal(first.type, 'message.ack');
  assert.deepEqual(d.saveMessage('alice', msg('1')), first);
  assert.equal(d.saveMessage('alice', msg('1', 'bob', 'changed')).code, 'ID_CONFLICT');
  assert.equal(metrics.snapshot().acceptedMessages, 1);
  assert.equal(d.getMessagesAfter('bob').length, 1);
});
test('missed messages are ordered and scoped to participants', () => {
  const d = createDeliveryService(createMetrics());
  d.saveMessage('alice', msg('1'));
  d.saveMessage('alice', msg('2', 'carol'));
  d.saveMessage('alice', msg('3', 'bob', 'مرحبا 🌍'));
  assert.deepEqual(d.getMessagesAfter('bob', 1).map(m => m.sequence), [3]);
  assert.equal(d.getMessagesAfter('bob', 1)[0].body, 'مرحبا 🌍');
  assert.deepEqual(d.getMessagesAfter('dave'), []);
  assert.equal(d.getMessagesAfter('alice').length, 3);
});
test('stored messages and IDs survive reopening the service', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'member2-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filename = path.join(dir, 'messages.json');
  const first = createDeliveryService(createMetrics(), filename).saveMessage('alice', msg('1'));
  assert.equal(first.status, 'stored');
  const metrics = createMetrics();
  const reopened = createDeliveryService(metrics, filename);
  assert.deepEqual(reopened.saveMessage('alice', msg('1')), first);
  assert.equal(reopened.saveMessage('alice', msg('2')).sequence, 2);
  assert.equal(metrics.snapshot().acceptedMessages, 1);
  assert.equal(reopened.getMessagesAfter('bob').length, 2);
});
test('invalid envelopes do not mutate the store', () => {
  const d = createDeliveryService(createMetrics());
  assert.equal(d.saveMessage('alice', msg('1', 'bob', '')).type, 'error');
  assert.equal(d.saveMessage('!', msg('1')).type, 'error');
  assert.equal(d.getMessagesAfter('bob').length, 0);
});
