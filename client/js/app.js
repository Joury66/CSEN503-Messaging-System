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
      if (me) connection.send({ type: "test.join", userId: me, token });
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
        refreshGroups();
        break;

      case "message.ack":
        let accepted = state.markAccepted(event.id);
        if (accepted && accepted.peerId === openPeer) UI.updateMessage(accepted.message);
        break;
      case "group.message":
      case "private.message":
        if (typeof event.id !== "string" || typeof event.from !== "string" ||
            (event.type === "private.message" && typeof event.to !== "string") || typeof event.body !== "string") return;
        let added = state.addIncoming(event);
        if (!added) return; // already shown: no duplicates
        if (added.peerId === openPeer) {
          UI.appendMessage(added.message);
        } else {
          if (!added.message.mine) state.getConversation(added.peerId).unread += 1;
          refreshList();
        }
        if(event.type === "group.message") refreshGroups();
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
    refreshGroups();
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

  let token = null;
  async function refreshGroups() {
    if(!token) return;
    try {
      const res=await fetch('/api/groups',{headers:{Authorization:'Bearer '+token}});
      if(!res.ok) return;
      const {groups}=await res.json();
      const select=UI.$('group-directory'); select.replaceChildren(new Option('Choose a group',''));
      for(const g of groups) { const key='group:'+g.groupId; state.getConversation(key).label=g.name; select.add(new Option(g.name,key)); }
      refreshList();
      if(openPeer && openPeer.startsWith('group:')) UI.$('chat-title').textContent=state.getConversation(openPeer).label||openPeer;
    } catch { UI.showNotice('Could not load groups.'); }
  }
  UI.$('refresh-groups').addEventListener('click',refreshGroups);
  UI.$('group-directory').addEventListener('change',e=>{if(e.target.value) openChat(e.target.value);});
  UI.$('group-form').addEventListener('submit',async e=>{
    e.preventDefault();
    try {
      const name=UI.$('group-name').value, members=UI.$('group-members').value.split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
      const res=await fetch('/api/groups',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({name,members})});
      const data=await res.json(); if(!res.ok) throw Error(data.code);
      await refreshGroups(); openChat('group:'+data.groupId); e.target.reset();
    } catch(err) { UI.showNotice('Group creation failed: '+err.message); }
  });
  async function refreshUsers() {
    if (!token) return;
    try {
      const res = await fetch('/api/users', {headers:{Authorization:'Bearer '+token}});
      if (!res.ok) return;
      const {users}=await res.json();
      const select=UI.$('user-directory'); select.replaceChildren(new Option('Choose a user',''));
      users.forEach(id=>select.add(new Option(id,id)));
    } catch { UI.showNotice('Could not load users. Try refreshing.'); }
  }
  UI.$('refresh-users').addEventListener('click',refreshUsers);
  UI.$('user-directory').addEventListener('change',e=>{if(e.target.value) openChat(e.target.value);});
  async function authenticate(register) {
    const id=UI.$('user-id').value.trim().toLowerCase(), password=UI.$('password').value;
    if (!ChatState.isValidUserId(id) || password.length<8 || password.length>128) { UI.showNotice('Enter a valid username and password (8–128 characters).'); return; }
    const buttons=UI.$('login-form').querySelectorAll('button'); buttons.forEach(b=>b.disabled=true);
    try {
      const post=path=>fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id,password})});
      if(register) { const r=await post('/api/register'); if(!r.ok) throw new Error((await r.json()).code); }
      const r=await post('/api/login'), data=await r.json();
      if(!r.ok) throw new Error(data.code);
      token=data.token; state.setMe(data.userId); UI.setMe(data.userId); UI.$('password').value='';
      UI.showNotice(''); connection.send({type:'test.join',userId:data.userId,token});
      refreshUsers();
    } catch(e) { UI.showNotice('Authentication failed: '+e.message); }
    finally {if (!token) buttons.forEach(b=>b.disabled=false);}
  }
  UI.$('login-form').addEventListener('submit',e=>{e.preventDefault(); authenticate(false);});
  UI.$('register').addEventListener('click',()=>authenticate(true));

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
    let sent = connection.send(openPeer.startsWith("group:") ? {type:"group.send",id,groupId:Number(openPeer.slice(6)),body} : { type: "private.send", id: id, to: openPeer, body: body });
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
