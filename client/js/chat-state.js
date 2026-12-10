// chat-state.js
// Keeps the chat data in memory: who I am, one conversation per other user,
// and the messages inside each one. No screen code and no network code here.
(function (global) {
  "use strict";

  // Same rules as the server (see docs/member-1-integration.md).
  let USER_ID_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/;
  let MAX_BODY_LENGTH = 4000;

  function isValidUserId(id) {
    return typeof id === "string" && USER_ID_PATTERN.test(id);
  }

  // A message must have at least one visible character and fit the server limit.
  function isValidBody(body) {
    return typeof body === "string" && body.trim().length > 0 && body.length <= MAX_BODY_LENGTH;
  }

  // Makes an ID that is unique per message, so the client can match server
  // errors to the right message. Stays under the server's 64-character limit.
  let counter = 0;
  function newMessageId(userId) {
    counter += 1;
    return userId + "-" + Date.now().toString(36) + "-" + counter.toString(36) +
      "-" + Math.random().toString(36).slice(2, 8);
  }

  function createChatState() {
    let me = null;
    let conversations = new Map(); // other user's ID -> { peerId, messages, unread, lastActivity }
    let seen = new Set();          // "sender|id" of every message already shown

    function setMe(id) { me = id; }
    function getMe() { return me; }

    function getConversation(peerId) {
      if (!conversations.has(peerId)) {
        conversations.set(peerId, { peerId: peerId, messages: [], unread: 0, lastActivity: 0 });
      }
      return conversations.get(peerId);
    }

    // Newest conversation first.
    function listConversations() {
      return Array.from(conversations.values()).sort(function (a, b) {
        return b.lastActivity - a.lastActivity;
      });
    }

    // A message I typed. Starts as "sent"; becomes "failed" if the server reports an error.
    function addOutgoing(peerId, id, body) {
      let msg = { id: id, from: me, to: peerId, body: body, mine: true, status: "pending", time: Date.now() };
      seen.add(me + "|" + id);
      let convo = getConversation(peerId);
      convo.messages.push(msg);
      convo.lastActivity = msg.time;
      return msg;
    }

    // A private.message event from the server. Returns null if it was already shown,
    // so the same message never appears twice in a chat.
    function addIncoming(event) {
      let key = event.from + "|" + event.id;
      if (seen.has(key)) return null;
      seen.add(key);

      // If I sent it from another tab or device, it belongs in the chat with the recipient.
      let mine = event.from === me;
      let peerId = event.type === "group.message" ? "group:" + event.groupId : (mine ? event.to : event.from);
      let msg = {
        id: event.id, from: event.from, to: event.to, body: event.body,
        mine: mine, status: mine ? "sent" : "received", time: event.timestamp || Date.now()
      };
      let convo = getConversation(peerId);
      convo.messages.push(msg);
      convo.lastActivity = msg.time;
      return { peerId: peerId, message: msg };
    }

    // Finds one of my messages by ID and marks it as not delivered.
    function markFailed(id, code) {
      let found = null;
      conversations.forEach(function (convo) {
        convo.messages.forEach(function (m) {
          if (m.mine && m.id === id) {
            m.status = "failed";
            m.errorCode = code;
            found = { peerId: convo.peerId, message: m };
          }
        });
      });
      return found;
    }

    function markAccepted(id) {
      let found = null;
      conversations.forEach(convo => convo.messages.forEach(m => {
        if (m.mine && m.id === id) { m.status = "sent"; found = { peerId: convo.peerId, message: m }; }
      }));
      return found;
    }

    return {
      markAccepted,
      setMe: setMe, getMe: getMe, getConversation: getConversation,
      listConversations: listConversations, addOutgoing: addOutgoing,
      addIncoming: addIncoming, markFailed: markFailed
    };
  }

  global.ChatState = {
    createChatState: createChatState,
    isValidUserId: isValidUserId,
    isValidBody: isValidBody,
    newMessageId: newMessageId,
    MAX_BODY_LENGTH: MAX_BODY_LENGTH
  };
})(window);
