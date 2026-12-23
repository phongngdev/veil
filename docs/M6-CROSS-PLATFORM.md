# Cross-platform experience in v0.7.0

## Overview

M6 (`v0.7.0`) standardizes cross-device synchronization, account-wide notification preferences, per-conversation mute controls, and platform-aware notifications across Web, Electron (Desktop), and Flutter (Mobile). Backend changes are delivered via Flyway `V5__cross_platform_sync_and_notifications.sql`.

## Sync and notification rules

- **Message delta sync (`updatedSince`)**: Every message row carries `updated_at`, updated whenever a message is created, edited, or soft-deleted. Reconnecting clients request `updatedSince` to reconcile missed inserts, edits, and soft-deletes in one pass.
- **Global notification preferences**: Every account has five preferences under `/api/v1/users/me/notifications`, all defaulting to `true`:
  - `messagesEnabled`: notifications for incoming direct and group messages.
  - `friendRequestsEnabled`: notifications for incoming friend requests.
  - `callsEnabled`: notifications for incoming and missed calls.
  - `soundEnabled`: subtle notification sound cues.
  - `showPreview`: whether message text previews appear in notifications (when `false`, clients display a generic `"New message"` body).
- **Per-conversation mute**: Each membership row in `conversation_members` tracks `muted` (default `false`), surfaced as `muted` on `ConversationView`. Muted conversations suppress message notifications and in-app message toasts while keeping unread counts and sync intact.
- **Cross-device notification dismissal**: Message notifications use the tag `conv:<conversationId>`. When a user reads a conversation on any device, the server emits `receipt.update` to the actor's other connections, allowing clients to dismiss matching OS/browser notifications automatically.

## HTTP contract additions

All paths use the `/api/v1` prefix and require `Authorization: Bearer <accessToken>`.

| Method and path | Request and result |
| --- | --- |
| `GET /conversations/{id}/messages?updatedSince=<iso8601>&limit=50` | Returns messages with `updated_at > updatedSince` ordered by `updated_at ASC, seq ASC` (`{ messages, hasMore }`). Mutually exclusive with `beforeSeq` and `afterSeq` (`400 validation_failed`). |
| `GET /users/me/notifications` | Returns `{ messagesEnabled, friendRequestsEnabled, callsEnabled, soundEnabled, showPreview }`. |
| `PATCH /users/me/notifications` | JSON with at least one notification field. Returns updated preferences and emits `preferences.updated` (`{ scope: "notifications" }`) to the user's connections. |
| `PATCH /conversations/{id}/notifications` | JSON `{ muted: boolean }`. Updates the caller's mute state for the conversation, returns `{ conversationId, muted }`, and emits `conversation.notification.updated` to the user's connections. |

`ConversationView` now includes `muted: boolean`.

## WebSocket contract additions (`/api/v1/ws`)

### Multi-device server-to-client events

| Type | Payload | Recipients |
| --- | --- | --- |
| `conversation.created` | `{ conversationId }` | All devices of both participants when a new direct conversation is created. |
| `conversation.notification.updated` | `{ conversationId, muted }` | All devices of the updating user. |
| `preferences.updated` | `{ scope: "privacy" \| "notifications" }` | All devices of the updating user. |
| `profile.updated` | `{ userId }` | All devices of the updating user when username, display name, or avatar changes. |
| `social.friend_request.sent` | Friend request object | All devices of the sender. |
| `social.friend_request.rejected` | `{ requestId }` | All devices of both sender and rejecter. |
| `social.friend_request.cancelled` | `{ requestId }` | All devices of both recipient and canceller. |
| `social.relationship.updated` | `{ peerUserId }` | Both actor and peer on block; actor on unblock. |

## Electron and Flutter integration conventions

- **Native authentication**: Desktop (Electron) and mobile (Flutter) clients use `/api/v1/auth/native/{login,refresh,logout}` and store refresh tokens in OS-protected credential storage (`safeStorage` on Electron, platform keychain/keystore on Flutter).
- **Web-to-Electron desktop bridge (`client/desktop/preload.cjs`)**: The Angular client checks for an optional `window.veilDesktop` preload interface before falling back to browser APIs:
  ```ts
  interface VeilDesktopBridge {
    isDesktop?: boolean;
    platform?: string;
    notify(opts: {
      title: string;
      body: string;
      tag?: string;
      conversationId?: string;
      route?: string;
    }): void;
    dismissNotification?(tag: string): void;
    setBadgeCount?(count: number): void;
    onNavigate?(listener: (route: string) => void): () => void;
    auth?: {
      getRefreshToken(): Promise<string | null>;
      setRefreshToken(token: string): Promise<void>;
      clearRefreshToken(): Promise<void>;
    };
  }
  ```
- **Desktop standalone proxy**: When `VEIL_DESKTOP_URL` is empty, `client/desktop/static-proxy.cjs` serves `client/web/dist/web/browser` on `127.0.0.1` and proxies `/api` HTTP and `/api/v1/ws` WebSocket upgrades to `VEIL_SERVER_URL` (default `http://localhost:8080`), stripping the `Origin` header so native auth and WebSocket tickets work identically to native clients.
- **Tag conventions**: `conv:<conversationId>` for messages, `fr:<requestId>` for friend requests, and `call:<callId>` for incoming/missed calls.
- **Mobile push notifications**: Deferred to the Flutter phase so push provider credentials are introduced only when the mobile client consumes them.

## Replies and emoji reactions (`V6__replies_and_reactions.sql`)

- `messages.reply_to_message_id` links a reply to a message in the same conversation (`ON DELETE SET NULL`). `message.send` accepts optional `replyToMessageId`, and `MessageView` includes `replyTo` (`{ id, senderId, senderUsername, senderDisplayName, body, deletedAt, hasAttachments, kind }`).
- `message_reactions` stores `(message_id, user_id, emoji, created_at)` keyed by `(message_id, user_id, emoji)`. `MessageView` includes `reactions` (`[{ emoji, userIds }]`).
- Toggle reaction via WebSocket `message.react` (`{ conversationId, messageId, emoji }`) or HTTP `PUT /api/v1/conversations/{id}/messages/{messageId}/reactions` (`{ emoji }`). Both update `messages.updated_at` (so `updatedSince` delta sync reconciles offline changes) and broadcast `message.reactions.updated` (`{ conversationId, messageId, reactions }`) to all conversation members.
