// ui.js
// Everything the user sees: the three screens, the chat list and the messages.
// Text is always put on the page with textContent, never innerHTML, so every
// message shows exactly as typed (quotes, braces, \n, Arabic) and cannot run code.
(function (global) {
  "use strict";

  function $(id) { return document.getElementById(id); }

  function showScreen(name) {
    ["login", "list", "chat"].forEach(function (s) {
      $("screen-" + s).hidden = s !== name;
    });
  }

  let STATUS_TEXT = { connecting: "Connecting…", connected: "Online", offline: "Offline – reconnecting…" };
  function setStatus(status) {
    let el = $("status");
    el.textContent = STATUS_TEXT[status] || status;
    el.className = "status status-" + status;
  }

  function setMe(id) { $("me").textContent = id ? "You: " + id : ""; }

  function showNotice(text) {
    let el = $("notice");
    el.textContent = text;
    el.hidden = !text;
  }

  // The list of conversations, newest first, with a count of unread messages.
  function renderList(conversations, onOpen) {
    let list = $("chat-list");
    list.textContent = "";
    if (conversations.length === 0) {
      let empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = "No chats yet. Start one above.";
      list.appendChild(empty);
      return;
    }
    conversations.forEach(function (c) {
      let li = document.createElement("li");
      let btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chat-item";

      // Round picture with the first letter of the user or group name.
      let avatar = document.createElement("span");
      avatar.className = "avatar";
      avatar.textContent = (c.label || c.peerId).charAt(0);
      btn.appendChild(avatar);

      let name = document.createElement("span");
      name.className = "chat-name";
      name.textContent = c.label || c.peerId;
      btn.appendChild(name);

      let last = c.messages[c.messages.length - 1];
      let preview = document.createElement("span");
      preview.className = "chat-preview";
      preview.textContent = last ? (last.mine ? "You: " : "") + last.body.split("\n")[0] : "";
      btn.appendChild(preview);

      if (c.unread > 0) {
        let badge = document.createElement("span");
        badge.className = "badge";
        badge.textContent = String(c.unread);
        btn.appendChild(badge);
      }
      btn.addEventListener("click", function () { onOpen(c.peerId); });
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  function statusLabel(m) {
    if (!m.mine) return "";
    if (m.status === "failed") {
      return m.errorCode === "RECIPIENT_OFFLINE" ? "Not delivered – user offline" : "Not delivered (" + m.errorCode + ")";
    }
    return m.status === "pending" ? "Pending" : "Accepted";
  }

  function messageElement(m) {
    let d = document.createElement("div");
    d.className = "msg " + (m.mine ? "mine" : "theirs") + (m.status === "failed" ? " failed" : "");
    d.dataset.id = m.id;
    d.dataset.mine = String(m.mine);

    let body = document.createElement("div");
    body.className = "body";
    body.textContent = m.body;
    d.appendChild(body);

    let meta = document.createElement("div");
    meta.className = "meta";
    let t = new Date(m.time);
    let label = statusLabel(m);
    meta.textContent = (!m.mine ? m.from + " · " : "") + t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + (label ? " · " + label : "");
    d.appendChild(meta);
    return d;
  }

  // Draws one conversation: only messages between me and this one user.
  function renderChat(convo) {
    $("chat-title").textContent = convo.label || convo.peerId;
    let log = $("log");
    log.textContent = "";
    convo.messages.forEach(function (m) { log.appendChild(messageElement(m)); });
    log.scrollTop = log.scrollHeight;
  }

  function appendMessage(m) {
    let log = $("log");
    let nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    log.appendChild(messageElement(m));
    if (nearBottom || m.mine) log.scrollTop = log.scrollHeight;
  }

  function updateMessage(m) {
    let old = $("log").querySelector('[data-id="' + CSS.escape(m.id) + '"][data-mine="true"]');
    if (old) old.replaceWith(messageElement(m));
  }

  global.UI = {
    $: $, showScreen: showScreen, setStatus: setStatus, setMe: setMe, showNotice: showNotice,
    renderList: renderList, renderChat: renderChat, appendMessage: appendMessage, updateMessage: updateMessage
  };
})(window);
