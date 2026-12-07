# Member 1 integration guide

This standalone prototype uses Node.js, Express, and `ws`. Confirm the stack and wire contract with the team before integrating. One HTTP listener serves the test page and metrics dashboard. The same listener handles WebSocket upgrades at `/ws`.

## Run from PowerShell

```powershell
Set-Location 'C:\Users\LOQ\CSEN503-Messaging-System'
$env:Path = 'C:\Program Files\nodejs;' + $env:Path
node --version
npm.cmd --version
npm.cmd ci
npm.cmd start
```

Teammates should substitute their clone location. The PATH line is for shells that need the standard Windows Node installation directory. It applies only to the current PowerShell session. The prototype was tested with Node.js 26.14.0 and npm 11.21.3. Stop the server with Ctrl+C.

| Interface | Laptop URL |
| --- | --- |
| Test chat page | `http://localhost:3000/` |
| WebSocket | `ws://localhost:3000/ws` |
| Live dashboard | `http://localhost:3000/metrics` |
| Metrics JSON | `http://localhost:3000/metrics/data` |

From a phone on the same Wi-Fi, use the laptop’s current Wi-Fi IPv4 address in place of `localhost`, for example `http://192.168.1.25:3000/`. The chat page derives the WebSocket host and port from its own URL.

## Prototype identity and wire format

**Test identities only.** The browser lets anyone claim Alice, Bob, or Carol. The server binds the claimed ID to that socket once. These IDs provide no proof of identity. Use Member 4’s verified session in the final app.

Each WebSocket text message contains one UTF-8 JSON object.

| Direction | Example | Purpose |
| --- | --- | --- |
| Client → server | `{"type":"test.join","userId":"alice"}` | Bind a test ID to the socket. |
| Server → joining socket | `{"type":"test.joined","userId":"alice"}` | Confirm the test ID was bound. |
| Client → server | `{"type":"private.send","id":"1","to":"bob","body":"Hi"}` | Request a private send. |
| Server → recipient sockets | `{"type":"private.message","id":"1","from":"alice","to":"bob","body":"Hi"}` | Forward the message using the sender ID bound to the socket. |
| Server → requesting socket | `{"type":"error","code":"RECIPIENT_OFFLINE","id":"1"}` | Report a failed request. The correlation ID is optional. |

Test IDs are 1–32 characters, start with a lowercase ASCII letter, and may then use lowercase ASCII letters, digits, underscores, and hyphens. Send IDs are nonblank strings of up to 64 UTF-16 code units. Bodies are nonempty strings of up to 4,000 UTF-16 code units. The test page uses a counter local to each tab. Its IDs are for correlation during testing.

## Server interfaces

| File | Main functions |
| --- | --- |
| `server/index.js` | Creates Express, the HTTP listener, and the shared metrics instance. Serves the pages and JSON. Stops heartbeat before closing HTTP. |
| `server/websocket.js` | `attachWebSocket(server, metrics)` registers the WebSocket handlers and returns the shutdown callback. `routePrivateMessage` looks up the recipient and forwards to each open socket. `sendJson` serializes events and `sendError` reports request errors. `startHeartbeat` checks for Pong every three seconds and terminates an unresponsive connection. |
| `server/connections.js` | `createConnectionRegistry()` provides `registerConnection`, `getConnections`, and `removeConnection`. It stores one set of sockets per user ID. |
| `server/metrics.js` | `createMetrics()` provides `trackConnection`, `recordAcceptedMessage`, and `snapshot`. Counts open chat sockets, valid sends attempted against at least one open recipient, and acceptances in the previous second. Fan-out counts once. Acceptance does not confirm delivery. |

## Team integration

- **Member 2:** Agree on message IDs, acknowledgements, deduplication, the offline queue, and protocol selection. Put metric acceptance at the shared decision point for both transports. Track each long-poll session once across polls and agree on session expiry and the protocol-switch handoff.
- **Member 3:** Agree on events, user IDs, conversation mapping, and reconnect behavior. The test page is a development harness. The final phone UI owns conversation display and group chat.
- **Member 4:** Provide verified session identity and agree on multi-device behavior and when persistence makes a send eligible for acceptance. Include the server run steps and WebSocket section in the final team deliverables.

## Repeat the smoke checks

From the repository root after installing dependencies:

```powershell
node --test test/member-1-smoke.test.js
```

The test runs the actual server on an isolated loopback port. It checks routing, validation, closure, heartbeat, and live snapshots. For a browser and LAN check, keep two laptop chats and the dashboard open. Join an iPhone as Carol, enable airplane mode with Wi-Fi off, and confirm the dashboard drops by one within about ten seconds while the laptop chats still work.
