const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { attachWebSocket } = require('./websocket');
const { createDeliveryService } = require('./delivery');
const { attachLongPolling } = require('./long-polling');
const { createMetrics } = require('./metrics');

const port = 3000;
const host = '0.0.0.0';
const app = express();
const metrics = createMetrics();
const delivery = createDeliveryService(metrics, process.env.MEMBER2_MEMORY === '1' ? null : path.join(__dirname, '.member2-messages.json'));
app.use(express.json({ limit: '32kb' }));
app.use('/app', express.static(path.join(__dirname, '../client')));
attachLongPolling(app, delivery, metrics);

app.get('/', (request, response) => {
  response.sendFile(path.join(__dirname, 'test-client.html'));
});

app.get('/metrics', (request, response) => {
  response.sendFile(path.join(__dirname, 'metrics.html'));
});

app.get('/metrics/data', (request, response) => {
  response.set('Cache-Control', 'no-store').json(metrics.snapshot());
});

const server = http.createServer(app);

server.on('error', (error) => {
  console.error(`HTTP server error on port ${port}: ${error.message}`);
  process.exitCode = 1;
});

server.listen(port, host, () => {
  const stopHeartbeat = attachWebSocket(server, metrics, delivery);

  function shutdown() {
    process.removeListener('SIGINT', shutdown);
    process.removeListener('SIGTERM', shutdown);
    stopHeartbeat();
    server.close();
  }

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  console.log(`WebSocket private-routing prototype listening at http://localhost:${port}`);
});
