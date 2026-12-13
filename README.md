# CSEN503 Real-Time Messaging System

A real-time chat app for CSEN 503 (Computer Networks), Winter 2026.
One laptop runs the **server**; each team member's **phone** is a **client** that opens a web page.
All devices join the same Wi-Fi network or hotspot.

## What it does

- **Accounts:** register and log in from any device; passwords are stored as salted scrypt hashes.
- **Private chat:** one-to-one messages arrive instantly, each conversation in its own chat log.
- **Group chat:** create a group of registered users and send one message to all members.
- **History:** messages are stored in SQLite, so they come back after a page reload, on another device, or after a server restart.
- **No loss, no duplicates:** messages sent to an offline user are stored and replayed when they reconnect; each message is identified by sender + message ID, so retries never create copies.
- **Two protocols:** WebSocket or HTTP long polling, switchable from the top bar.
- **Live metrics:** a dashboard shows active connections and messages per second.

## Team and parts

| Member | Part | Main files |
| --- | --- | --- |
| Joury El-Kady (Member 1) | WebSocket server, private routing, heartbeat, live metrics | `server/index.js`, `server/websocket.js`, `server/connections.js`, `server/metrics.js` |
| Ahmed (Member 2) | Reliable delivery, acknowledgements, replay, HTTP long polling | `server/delivery.js`, `server/long-polling.js` |
| Tomsta Hany (Member 3) | Phone web client: screens, chat logs, reconnect, design | `client/` |
| Tala Fathy (Member 4) | Login, SQLite storage, history, group chat, benchmarks | `server/auth.js`, `server/database.js`, `scripts/benchmark.js` |

## Tech stack

- **Server:** Node.js (22.13 or newer, for built-in `node:sqlite`), Express, `ws`
- **Client:** HTML, CSS and JavaScript in the phone's browser (no app to install)
- **Messages:** JSON events, the same over both protocols
- **Database:** SQLite file `server/chat.sqlite` (created automatically, not in Git)

## Folder structure

```
CSEN503-Messaging-System/
├── server/       Node.js server: WebSocket, delivery, long polling, auth, database, metrics
├── client/       Phone web page: index.html, style.css, js/ (state, connection, ui, app)
├── scripts/      benchmark.js: performance measurements
├── test/         Automated tests for every member's part
└── docs/         Design notes and message formats for each part
```

## How to run

### 1. Install (once)

You need [Node.js](https://nodejs.org) 22.13 or newer (tested with v26.14.0) and Git.

```
git clone https://github.com/Joury66/CSEN503-Messaging-System
cd CSEN503-Messaging-System
npm ci
```

### 2. Start the server

```
npm start
```

You should see `listening at http://localhost:3000`. Keep this window open; press `Ctrl + C` to stop.

### 3. Find the laptop's address

On Windows, run `ipconfig` and copy the **IPv4 Address** under **Wi-Fi** (for example `192.168.1.22`).

### 4. Open the app

| What | On the laptop | On a phone (same Wi-Fi) |
| --- | --- | --- |
| Chat page | `http://localhost:3000/app/` | `http://<laptop-IP>:3000/app/` |
| Live metrics | `http://localhost:3000/metrics` | `http://<laptop-IP>:3000/metrics` |

### 5. Chat

1. Enter a username (lowercase letters, digits, `_` or `-`) and a password (8+ characters), then press **Register** the first time or **Login** after that.
2. Choose a user from **Registered users**, or type a name in **Start a chat with…** and press **Open**.
3. To make a group, enter a name and members (`bob, carol`) and press **Create group**.
4. Switch between **WebSocket** and **Long polling** from the top bar at any time.

## Message format (summary)

| Over | Send | Receive |
| --- | --- | --- |
| WebSocket `/ws` | `test.join {userId, token, after}`, `private.send {id, to, body}`, `group.send {id, groupId, body}` | `message.ack`, `private.message`, `group.message`, `message.synced`, `error` |
| HTTP | `POST /api/messages`, `GET /api/poll?after=…` (held up to 25 s) | `{messages:[…]}` or an ack |
| HTTP (accounts) | `POST /api/register`, `POST /api/login`, `GET /api/users`, `POST /api/groups`, `GET /api/groups` | JSON replies; requests after login use `Authorization: Bearer <token>` |

Full details: `docs/member-1-integration.md`, `docs/member-2-integration.md`, `docs/member-3-client.md`, `docs/member-4-integration.md`.

## If a phone can't connect

- The laptop and phones must be on the **same network**.
- Set the network to **Private** in Windows and allow **Node.js** (or TCP port 3000) in Windows Firewall for Private networks only.
- Some hotspots block devices from reaching each other (client isolation). Test the exact hotspot before the evaluation.
- Set each phone's screen lock to at least 10 minutes so it doesn't disconnect during the demo.

## Tests and benchmarks

```
node --test
node scripts/benchmark.js
```

`node --test` runs every member's automated tests. The benchmark compares WebSocket and long-polling latency and SQLite storage time; results go to `benchmark-results/`.

## Known limits

- No TLS: messages are not encrypted on the network (HTTPS/WSS with a certificate would fix this).
- Group membership is fixed when the group is created.
- The login token lives in page memory, so reloading the page asks you to log in again.
