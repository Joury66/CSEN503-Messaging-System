const { validUser } = require('./delivery');
// Test-only identity, matching the existing test.join WebSocket protocol.
function attachLongPolling(app, delivery, metrics, timeoutMs = 25000) {
  app.post('/api/messages', (req, res) => {
    if (!validUser((req.userId || req.body?.userId))) return res.status(400).json({ type: 'error', code: 'INVALID_USER_ID' });
    const result = delivery.saveMessage(req.userId || req.body.userId, req.body);
    res.json(result);
  });
  app.get('/api/poll', (req, res) => {
    const user = req.userId || req.query.userId;
    const after = Number(req.query.after ?? 0);
    if (!validUser(user) || !Number.isSafeInteger(after) || after < 0) return res.status(400).json({ type: 'error', code: 'INVALID_REQUEST' });
    res.set('Cache-Control', 'no-store');
    metrics.trackConnection(res);
    let timer;
    function cleanup() {
      clearTimeout(timer);
      delivery.events.off('message', wake);
    }
    function finish(messages) {
      cleanup();
      if (!res.destroyed && !res.writableEnded) res.json({ messages });
    }
    function wake() {
      const messages = delivery.getMessagesAfter(user, after);
      if (messages.length) finish(messages);
    }
    res.once('close', cleanup);
    delivery.events.on('message', wake);
    timer = setTimeout(() => finish([]), timeoutMs);
    wake();
    if (req.query.initial === '1') finish(delivery.getMessagesAfter(user, after));
  });
}
module.exports = { attachLongPolling };
