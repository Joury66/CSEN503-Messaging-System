// connection.js
// Opens the WebSocket to the server, sends and receives JSON, and reconnects
// by itself when the network drops (for example after airplane mode).
// No screen code here.
(function (global) {
  "use strict";

  let FIRST_RETRY_MS = 1000;
  let MAX_RETRY_MS = 10000;

  // Works out the WebSocket address from the page's own address, as the guide says.
  // If the page was opened as a file instead of from the server, use the laptop's server.
  function defaultSocketUrl() {
    if (location.protocol === "http:" || location.protocol === "https:") {
      let scheme = location.protocol === "https:" ? "wss:" : "ws:";
      return scheme + "//" + location.host + "/ws";
    }
    return "ws://localhost:3000/ws";
  }

  // options.onEvent(event)   - called with each JSON event from the server
  // options.onStatus(status) - "connecting", "connected" or "offline"
  // options.onOpen()         - called each time a new connection opens
  function createConnection(options) {
    let url = options.url || defaultSocketUrl();
    let socket = null;
    let retryDelay = FIRST_RETRY_MS;
    let retryTimer = null;

    function connect() {
      clearTimeout(retryTimer);
      retryTimer = null;
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        return;
      }
      options.onStatus("connecting");
      let ws = new WebSocket(url);
      socket = ws;

      ws.addEventListener("open", function () {
        retryDelay = FIRST_RETRY_MS;
        options.onStatus("connected");
        options.onOpen();
      });

      ws.addEventListener("message", function (e) {
        let data;
        try {
          data = JSON.parse(e.data);
        } catch (err) {
          console.warn("Ignored a message that is not JSON:", e.data);
          return;
        }
        if (data && typeof data.type === "string") options.onEvent(data);
      });

      ws.addEventListener("close", function () {
        if (socket !== ws) return; // an old socket closing; a newer one is already in use
        socket = null;
        options.onStatus("offline");
        scheduleReconnect();
      });
      // An "error" is always followed by "close", so reconnecting is handled there.
    }

    // Waits 1 s, then 2 s, 4 s, 8 s, up to 10 s between tries, so a phone
    // with no network doesn't try hundreds of times a second.
    function scheduleReconnect() {
      if (retryTimer) return;
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
    }

    // After airplane mode the phone may still think the old socket is open,
    // even though the server has already closed it. Start a fresh one.
    function reconnectNow() {
      retryDelay = FIRST_RETRY_MS;
      if (socket) {
        let old = socket;
        socket = null;
        try { old.close(); } catch (err) { /* already closed */ }
      }
      connect();
    }

    // Returns false if there is no open connection, so the caller can tell the user.
    function send(obj) {
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(obj)); // JSON keeps quotes, \n, Arabic and symbols exact
      return true;
    }

    global.addEventListener("online", reconnectNow);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && (!socket || socket.readyState !== WebSocket.OPEN)) {
        reconnectNow();
      }
    });

    return { connect: connect, send: send, reconnectNow: reconnectNow };
  }

  global.Connection = { createConnection: createConnection, defaultSocketUrl: defaultSocketUrl };
})(window);
