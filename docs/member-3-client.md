# Member 3: phone web client

The phone chat page. Plain HTML, CSS and JavaScript, no libraries. It talks to Member 1's server over WebSocket using the events in `docs/member-1-integration.md`.

## Files

| File | Responsibility |
| --- | --- |
| `client/index.html` | The three screens: join, chat list, one chat. Loads the scripts in order. |
| `client/style.css` | Mobile-first layout. Message text uses `white-space: pre-wrap` so line breaks and tabs show. |
| `client/js/chat-state.js` | Data only: my user ID, one conversation per other user, messages, duplicate check, message IDs. |
| `client/js/connection.js` | Network only: opens the WebSocket, sends and parses JSON, reconnects by itself. |
| `client/js/ui.js` | Screen only: draws the list and messages with `textContent`, never `innerHTML`. |
| `client/js/app.js` | Joins the three: handles user actions and server events. |

## Events used

- **Sends** `test.join` (after every new connection) and `private.send` (with a unique `id`).
- **Receives** `test.joined`, `private.message` and `error`.
- Unknown event types are ignored, so new server features do not break the page.

## Design decisions

- **One conversation per other user.** An incoming message goes to the chat of `from`; my own message goes to the chat of `to`. A message never appears in another user's chat.
- **Exact text.** Messages are sent with `JSON.stringify` and shown with `textContent`. Quotes, braces, `\n`, `\t`, Arabic and multiple lines arrive unchanged, and message text cannot run as code.
- **Unique message IDs.** `userId-time-counter-random`, under the server's 64-character limit. Used to match an `error` to the right message.
- **No duplicates on screen.** Each shown message is remembered as `sender|id`; the same one is never shown twice.
- **Auto reconnect.** On close, retry after 1 s, 2 s, 4 s … up to 10 s. On the browser's `online` event (network back after airplane mode) or when the page becomes visible again, open a fresh socket at once, then join again.
- **Clear failures.** If the server answers `RECIPIENT_OFFLINE`, the message turns red: "Not delivered – user offline". Send is disabled while offline.
- **Socket address from the page address.** `ws://<same host>/ws` (or `wss://` on HTTPS), as the integration guide says. Opened as a local file, it falls back to `ws://localhost:3000/ws`.

## Known limits (until other parts are integrated)

- **Missed messages after reconnect** need the server-side offline queue and acknowledgements (Member 2). The page already ignores duplicates, so a replayed message shows once.
- **Long polling** client is not built yet (Member 2's protocol details).
- **Login, history and groups** wait for Member 4's requests. The username is a test identity only.
- Chats live in memory: reloading the page clears them until history comes from the database.

## Run

1. The server must serve the `client` folder, for example in `server/index.js`:
   `app.use('/app', express.static(path.join(__dirname, '..', 'client')));`
2. `npm start`, then open `http://localhost:3000/app/` (or the laptop's Wi-Fi IP from a phone).
