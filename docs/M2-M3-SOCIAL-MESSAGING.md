# Social system and real-time messaging in v0.3.0 – v0.4.0

## Overview

M2 (`v0.3.0`) introduces user discovery, friend requests, friend list management, blocking, and privacy preferences. M3 (`v0.4.0`) adds a raw WebSocket JSON protocol (`/api/v1/ws`), one-time Redis-backed WebSocket tickets, multi-device presence, 1-on-1 friends-only direct conversations, persistent message history, delivery/read receipts, typing indicators, idempotent message persistence, and offline catch-up synchronization.

## Privacy preferences and social rules

- Every account has four preferences under `/api/v1/users/me/privacy`, defaulting to `true`:
  - `discoverable`: whether the account appears in `/api/v1/users/search`.
  - `allowFriendRequests`: whether other users can send incoming friend requests.
  - `showOnlineStatus`: whether online presence is shown to friends and broadcast over WebSocket.
  - `showReadReceipts`: symmetric rule; read receipts are shared only when both participants have `showReadReceipts` enabled.
- Mutual pending requests auto-accept into a friendship.
- Blocking a user removes any friendship and pending friend requests in both directions, excludes both accounts from each other's search results, hides peer avatars (`404`), disables new direct messages, and leaves prior direct conversation history read-only (`canSend: false`).

## HTTP contract

All paths use the `/api/v1` prefix and require `Authorization: Bearer <accessToken>`.

| Method and path | Request and result |
| --- | --- |
| `GET /users/me/privacy` | Returns `{ discoverable, allowFriendRequests, showOnlineStatus, showReadReceipts }`. |
| `PATCH /users/me/privacy` | JSON with at least one privacy field. Returns updated preferences. |
| `GET /users/search?q=&limit=20` | Searches discoverable, non-blocked users (2–64 chars). Returns `id`, `username`, `displayName`, `hasAvatar`, `relationship`, and `requestId`. |
| `GET /users/{userId}/avatar` | Returns `image/png` bytes or `404` (including when blocked either way). |
| `GET /friends` | Returns friends with `online` and `presenceStatus` (`online`, `away`, `offline`) filtered by `showOnlineStatus`. |
| `DELETE /friends/{userId}` | Unfriends the user (`204`). |
| `GET /friends/requests` | Returns `{ incoming, outgoing }`. |
| `POST /friends/requests` | JSON `{ targetUserId }`. Returns `201` (`status: "pending"`) or `200` (`status: "accepted"` on mutual request). Returns `403` `cannot_add_user` if blocked or disallowed. |
| `POST /friends/requests/{id}/accept` | Accepts an incoming request and returns the new friend view. |
| `POST /friends/requests/{id}/reject` | Declines an incoming request (`204`). |
| `DELETE /friends/requests/{id}` | Cancels an outgoing request (`204`). |
| `GET /blocks` | Lists blocked users. |
| `PUT /blocks/{userId}` | Blocks a user, removes friendship/requests (`204`). |
| `DELETE /blocks/{userId}` | Unblocks a user (`204`). |
| `POST /ws/ticket` | Mints a one-time 30-second WebSocket ticket (`{ ticket, expiresIn }`), rate-limited at 60/min/user. |
| `GET /conversations` | Lists direct conversations ordered by `updatedAt DESC` with `peer`, `canSend`, `lastMessage`, `unreadCount`, `lastSeq`, `myLastReadSeq`, `peerLastDeliveredSeq`, `peerLastReadSeq`. |
| `POST /conversations/direct` | JSON `{ peerUserId }`. Opens or returns existing direct conversation (new conversations require friendship). |
| `GET /conversations/{id}/messages` | Supports `beforeSeq` (history pagination), `afterSeq` (offline catch-up sync), and `limit` (1–100, default 50). Returns `{ messages, hasMore }`. |
| `POST /conversations/{id}/read` | JSON `{ lastReadSeq }`. Advances read cursor and returns `{ conversationId, lastReadSeq, deliveredSeq }`. |

## WebSocket contract (`/api/v1/ws`)

1. Call `POST /api/v1/ws/ticket` with Bearer authentication.
2. Connect to `ws(s)://<host>/api/v1/ws?ticket=<ticket>`. The server validates `Origin` (when present) against `veil.auth.web-origin` and atomically consumes the ticket in Redis (`GETDEL`) after verifying the underlying session is active.
3. All frames use the JSON envelope `{ "type": "...", "requestId": "...", "ts": "...", "payload": { ... } }`.
4. Close codes:
   - `4001` (`session_revoked`): the underlying M1 session was revoked or signed out.
   - `4002` (`heartbeat_timeout`): no frame received within 65 seconds.

### Client-to-server frames

| Type | Payload |
| --- | --- |
| `ping` | `{}` |
| `message.send` | `{ conversationId, clientMessageId, body }` |
| `typing.start` / `typing.stop` | `{ conversationId }` |
| `receipt.delivered` / `receipt.read` | `{ conversationId, seq }` |
| `presence.status` | `{ status: "online" \| "away" }` |

### Server-to-client frames

| Type | Payload |
| --- | --- |
| `hello` | `{ connectionId, userId, heartbeatIntervalMs }` |
| `pong` | `{}` |
| `error` | `{ code, detail }` |
| `message.ack` | `{ clientMessageId, duplicate, message }` |
| `message.new` | `{ message }` |
| `typing.update` | `{ conversationId, userId, typing }` |
| `receipt.update` | `{ conversationId, userId, deliveredSeq, readSeq }` |
| `presence.update` | `{ userId, online, status }` |
| `social.friend_request.received` | Friend request object |
| `social.friend_request.accepted` | `{ requestId, accepterId, requesterId }` |
| `social.friend_request.rejected` | `{ requestId }` |
| `social.friend_request.cancelled` | `{ requestId }` |
| `social.friend.removed` | `{ actorId, peerId }` |
| `social.relationship.updated` | `{ peerUserId }` |
