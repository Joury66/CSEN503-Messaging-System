const fs = require('node:fs');
const { EventEmitter } = require('node:events');
const userIdPattern = /^[a-z][a-z0-9_-]{0,31}$/;
const validUser = id => typeof id === 'string' && userIdPattern.test(id);
function validMessage(m) {
  return m && m.type === 'private.send' && typeof m.id === 'string' &&
    m.id.length <= 64 && m.id.trim().length > 0 && validUser(m.to) &&
    typeof m.body === 'string' && m.body.length > 0 && m.body.length <= 4000;
}
// Temporary standalone store; replace with Member 4's SQLite adapter when available.
function createDeliveryService(metrics, filename) {
  let messages = filename && fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : [];
  const index = new Map(messages.map(m => [JSON.stringify([m.from, m.id]), m]));
  const events = new EventEmitter();
  events.setMaxListeners(0);
  function getMessagesAfter(user, after = 0) {
    return messages.filter(m => m.sequence > after && (m.from === user || m.to === user));
  }
  function saveMessage(from, m) {
    if (!validUser(from) || !validMessage(m)) return { type: 'error', code: 'INVALID_REQUEST', id: m?.id };
    const key = JSON.stringify([from, m.id]);
    let event = index.get(key);
    if (event && (event.to !== m.to || event.body !== m.body)) return { type: 'error', code: 'ID_CONFLICT', id: m.id };
    if (!event) {
      event = { type: 'private.message', id: m.id, from, to: m.to, body: m.body,
        sequence: (messages.at(-1)?.sequence || 0) + 1 };
      const next = [...messages, event];
      if (filename) {
        try {
          fs.writeFileSync(filename + '.tmp', JSON.stringify(next), { mode: 0o600 });
          fs.renameSync(filename + '.tmp', filename);
        } catch (error) {
          console.error('Message storage failed:', error.message);
          return { type: 'error', code: 'STORAGE_FAILED', id: m.id };
        }
      }
      messages = next;
      index.set(key, event);
      metrics.recordAcceptedMessage();
      events.emit('message', event);
    }
    return { type: 'message.ack', id: m.id, status: filename ? 'stored' : 'accepted', sequence: event.sequence };
  }
  return { saveMessage, getMessagesAfter, events };
}
module.exports = { createDeliveryService, validUser, validMessage };
