// app.js
// Connects the three parts: ChatState (data), Connection (network) and UI (screen).
// Handles the events from docs/member-1-integration.md:
//   sends    test.join, private.send
//   receives test.joined, private.message, error
(function () {
  "use strict";

  let state = ChatState.createChatState();
  let openPeer = null;   // the user whose chat is on screen, or null
  let joined = false;    // true once the server has confirmed my ID on this connection

  let connection = Connection.createConnection({
    onStatus: function (status) {
      UI.setStatus(status);
      if (status !== "connected") joined = false;
      updateSendButton();
    },
    // Every new connection must say who I am again, because the server
    // ties the user ID to one socket.
    onOpen: function () {
      let me = state.getMe();
      if (me) connection.send({ type: "test.join", userId: me });
    },
    onEvent: handleEvent
  });

  function handleEvent(event) {
    switch (event.type) {
      case "test.joined":
        joined = true;
        UI.showNotice("");
        updateSendButton();
        if (UI.$("screen-login").hidden === false) showList();
        break;

      case "message.ack":
        let accepted = state.markAccepted(event.id);
        if (accepted && accepted.peerId === openPeer) UI.updateMessage(accepted.message);
        break;
      case "private.message":
        if (typeof event.id !== "string" || typeof event.from !== "string" ||
            typeof event.to !== "string" || typeof event.body !== "string") return;
        let added = state.addIncoming(event);
        if (!added) return; // already shown: no duplicates
        if (added.peerId === openPeer) {
          UI.appendMessage(added.message);
        } else {
          if (!added.message.mine) state.getConversation(added.peerId).unread += 1;
          refreshList();
        }
        break;

      case "error":
        if (event.id) {
          let failed = state.markFailed(event.id, event.code);
          if (failed && failed.peerId === openPeer) UI.updateMessage(failed.message);
        } else {
          UI.showNotice("Server error: " + event.code);
        }
        break;

      default:
        // Unknown event types are ignored, so new server features don't break the page.
        break;
    }
  }

  // ---- Screens ----

  function showList() {
    openPeer = null;
    UI.showScreen("list");
    refreshList();
  }

  function refreshList() {
    UI.renderList(state.listConversations(), openChat);
  }

  function openChat(peerId) {
    openPeer = peerId;
    let convo = state.getConversation(peerId);
    convo.unread = 0;
    UI.showScreen("chat");
    UI.renderChat(convo);
    updateSendButton();
    UI.$("text").focus();
  }

  function updateSendButton() {
    let btn = UI.$("send");
    if (btn) btn.disabled = !joined;
  }

  // ---- User actions ----

  UI.$("login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    let id = UI.$("user-id").value.trim().toLowerCase();
    if (!ChatState.isValidUserId(id)) {
      UI.showNotice("Use 1–32 characters: start with a letter a–z, then letters, digits, _ or -.");
      return;
    }
    state.setMe(id);
    UI.setMe(id);
    UI.showNotice("");
    if (!connection.send({ type: "test.join", userId: id })) connection.connect(); // onOpen will join
  });

  UI.$("new-chat-form").addEventListener("submit", function (e) {
    e.preventDefault();
    let input = UI.$("peer-id");
    let peer = input.value.trim().toLowerCase();
    if (!ChatState.isValidUserId(peer)) {
      UI.showNotice("That username isn't valid.");
      return;
    }
    if (peer === state.getMe()) {
      UI.showNotice("You can't chat with yourself.");
      return;
    }
    input.value = "";
    UI.showNotice("");
    openChat(peer);
  });

  UI.$("back").addEventListener("click", showList);

  UI.$("composer").addEventListener("submit", function (e) {
    e.preventDefault();
    let textBox = UI.$("text");
    let body = textBox.value; // sent exactly as typed: no trimming inside the message
    if (!ChatState.isValidBody(body) || !openPeer) return;
    if (!joined) {
      UI.showNotice("You're offline. Wait until it says Online, then send.");
      return;
    }
    let id = ChatState.newMessageId(state.getMe());
    let sent = connection.send({ type: "private.send", id: id, to: openPeer, body: body });
    if (!sent) {
      UI.showNotice("You're offline. Wait until it says Online, then send.");
      return;
    }
    UI.appendMessage(state.addOutgoing(openPeer, id, body));
    textBox.value = "";
    textBox.focus();
  });

  // Ctrl+Enter (or Cmd+Enter) sends on a laptop. Plain Enter makes a new line,
  // so multi-line messages are easy to type on a phone.
  UI.$("text").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      UI.$("composer").requestSubmit();
    }
  });

  // Both protocols share the same state and pending outgoing IDs.
  const selector = document.createElement("select");
  selector.setAttribute("aria-label", "Messaging protocol");
  selector.add(new Option("WebSocket", "ws"));
  selector.add(new Option("Long polling", "http"));
  selector.addEventListener("change", () => connection.setMode(selector.value));
  UI.$("status").insertAdjacentElement("afterend", selector);

  // ---- Start ----
  UI.$("text").maxLength = ChatState.MAX_BODY_LENGTH;
  UI.showScreen("login");
  connection.connect();
})();
