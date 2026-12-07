const { performance } = require('node:perf_hooks');

const rateWindowMs = 1000;

function createMetrics(now = () => performance.now()) {
  let activeConnections = 0;
  let acceptedMessages = 0;
  let messagesPerSecond = 0;
  const acceptedByMillisecond = new Map();

  function expireOldMessages(time) {
    for (const [timestamp, count] of acceptedByMillisecond) {
      if (timestamp > time - rateWindowMs) break;
      acceptedByMillisecond.delete(timestamp);
      messagesPerSecond -= count;
    }
  }

  function trackConnection(socket) {
    activeConnections += 1;
    socket.once('close', () => {
      activeConnections -= 1;
    });
  }

  function recordAcceptedMessage() {
    const time = Math.floor(now());
    expireOldMessages(time);
    acceptedByMillisecond.set(time, (acceptedByMillisecond.get(time) ?? 0) + 1);
    acceptedMessages += 1;
    messagesPerSecond += 1;
  }

  function snapshot() {
    expireOldMessages(Math.floor(now()));
    return { activeConnections, acceptedMessages, messagesPerSecond };
  }

  return { trackConnection, recordAcceptedMessage, snapshot };
}

module.exports = { createMetrics };
