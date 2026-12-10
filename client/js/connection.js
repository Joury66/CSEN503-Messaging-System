// Both transports deliver the same JSON events to the existing chat UI.
(function (global) {
  'use strict';
  function defaultSocketUrl() {
    return (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/ws';
  }
  function createConnection(options) {
    let mode = 'ws', socket, controller, timer, generation = 0;
    let token = null;
    let user = null, ready = false, active = false, retry = 1000;
    const pending = new Map();
    function event(e) {
      if (e.type === 'error' && e.code === 'STORAGE_FAILED') return; // retry on next flush
      if (e.type === 'message.ack' || (e.type === 'error' && e.id)) pending.delete(e.id);
      options.onEvent(e);
    }
    function stop() {
      generation++;
      clearTimeout(timer);
      if (controller) controller.abort();
      if (socket) socket.close();
      socket = controller = null;
      ready = active = false;
    }
    function reconnect(g) {
      if (g !== generation) return;
      stop();
      options.onStatus('offline');
      timer = setTimeout(connect, retry);
      retry = Math.min(10000, retry * 2);
    }
    function flush() {
      if (!ready) return;
      for (const m of pending.values()) transmit(m);
    }
    async function post(m, g) {
      try {
        const response = await fetch('/api/messages', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
          body: JSON.stringify({ ...m, userId: user }), signal: AbortSignal.timeout(15000)
        });
        const data = await response.json();
        if (g !== generation) return;
        if (response.status === 401) { stop(); options.onStatus('Session expired — reload'); return; }
        if (!response.ok || !['message.ack', 'error'].includes(data.type)) throw new Error('Invalid response');
        event(data);
      } catch (err) { reconnect(g); }
    }
    function transmit(m) {
      if (mode === 'ws') { if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m)); }
      else post(m, generation);
    }
    function joined() {
      ready = true; retry = 1000;
      options.onStatus('connected');
      flush();
    }
    async function poll(g) {
      let after = 0; // replay on every reconnect; UI deduplicates by sender and ID
      try {
        while (g === generation) {
          const res = await fetch('/api/poll?userId=' + encodeURIComponent(user) + '&after=' + after + (!ready ? '&initial=1' : ''),
            { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]), cache: 'no-store', headers: { Authorization: 'Bearer ' + token } });
          if (res.status === 401) { stop(); options.onStatus('Session expired — reload'); return; }
          if (!res.ok) throw new Error('Polling failed');
          const data = await res.json();
          if (g !== generation) return;
          for (const m of data.messages) { event(m); after = Math.max(after, m.sequence); }
          if (!ready) { joined(); event({ type: 'test.joined', userId: user }); }
        }
      } catch (err) { reconnect(g); }
    }
    function connect() {
      if (active) return;
      clearTimeout(timer);
      active = true;
      const g = ++generation;
      options.onStatus('connecting');
      if (mode === 'http') {
        if (!user) { active = false; return; }
        controller = new AbortController();
        poll(g); return;
      }
      socket = new WebSocket(options.url || defaultSocketUrl());
      socket.addEventListener('open', () => {
        if (g !== generation) return;
        retry = 1000;
        if (user) socket.send(JSON.stringify({ type: 'test.join', userId: user, token, after: 0 }));
        else { options.onStatus('connected'); options.onOpen(); }
      });
      socket.addEventListener('message', e => {
        if (g !== generation) return;
        let data;
        try { data = JSON.parse(e.data); } catch { return; }
        if (data.type === 'test.joined') return; // wait for ordered replay
        if (data.type === 'message.synced') { joined(); event({ type: 'test.joined', userId: user }); return; }
        event(data);
      });
      socket.addEventListener('close', e => { if (g !== generation) return; if (e.code === 1008) { stop(); options.onStatus('Session expired — reload'); } else reconnect(g); });
    }
    function send(m) {
      if (m.type === 'test.join') {
        user = m.userId; token = m.token;
        if (mode === 'http') { if (!active) connect(); return true; }
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ ...m, after: 0 })); return true;
        }
        if (!active) connect(); return true;
      }
      if (!ready) return false;
      pending.set(m.id, m); transmit(m); return true;
    }
    function reconnectNow() { stop(); retry = 1000; connect(); }
    function setMode(value) { if (value !== mode) { mode = value; reconnectNow(); } }
    global.addEventListener('online', reconnectNow);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !ready && user) reconnectNow();
    });
    // Retry unacknowledged messages even if the underlying connection appears open.
    setInterval(flush, 5000);
    return { connect, send, reconnectNow, setMode };
  }
  global.Connection = { createConnection, defaultSocketUrl };
})(window);
