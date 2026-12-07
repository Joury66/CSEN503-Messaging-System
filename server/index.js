const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { attachWebSocket } = require('./websocket');
const { createMetrics } = require('./metrics');

const port = 3000;
const host = '0.0.0.0';
const app = express();
const metrics = createMetrics();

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
  const stopHeartbeat = attachWebSocket(server, metrics);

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
