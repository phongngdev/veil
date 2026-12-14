# Group conversations, message actions, and attachments in v0.5.0

## Overview

M4 (`v0.5.0`) extends Veil's messaging platform with multi-member group conversations (`owner` / `admin` / `member` roles), direct friend invites and expiring invite links (rendered as URLs and client-side QR codes), owner transfer or group dissolution on leave, message editing and soft deletion, and local-disk validated image/file attachments.

## Group rules and permissions

- **Roles**: `owner`, `admin`, and `member`.
  - `owner`: full control — edit group settings, promote/demote `admin` ↔ `member`, remove any member, transfer ownership, dissolve group, delete any message.
  - `admin`: edit group title and invite settings, invite/create invite links, remove `member` users, delete `member` messages.
  - `member`: invite friends or create invite links when `allowMemberInvite` (and `inviteLinksEnabled` for links) is enabled; edit/delete own messages.
- **Blocking in groups**: User blocking restricts direct messaging and direct invites, while shared group conversations remain accessible so message sequence (`seq`) continuity and offline synchronization are preserved.
- **Owner leaving**: If an active `owner` attempts to leave while other members remain without specifying `dissolve: true`, the server returns `409 Conflict` (`owner_must_transfer_or_dissolve`). Choosing `dissolve: true` marks `dissolved_at`, makes the group read-only (`canSend: false`), and broadcasts `group.dissolved`.

## HTTP contract

All paths use the `/api/v1` prefix and require `Authorization: Bearer <accessToken>`.

| Method and path | Request and result |
| --- | --- |
| `POST /conversations/groups` | JSON `{ title, memberIds, allowMemberInvite?, inviteLinksEnabled? }`. Creates a group (`201`) with the creator as `owner` and initial friends as `member`. |
| `GET /conversations/{id}/members` | Lists group members with roles, presence (respecting `showOnlineStatus`), and `lastReadSeq` (respecting symmetric `showReadReceipts`). |
| `PATCH /conversations/{id}` | JSON `{ title?, allowMemberInvite?, inviteLinksEnabled? }` (`owner`/`admin`). |
| `POST /conversations/{id}/members` | JSON `{ userId }`. Adds a non-blocked friend to the group (`204`). |
| `PATCH /conversations/{id}/members/{userId}` | JSON `{ role: "admin" \| "member" }` (`owner` only, `204`). |
| `DELETE /conversations/{id}/members/{userId}` | Removes a member (`owner` removes `admin`/`member`; `admin` removes `member`, `204`). |
| `POST /conversations/{id}/transfer-ownership` | JSON `{ newOwnerUserId }` (`owner` only; old owner becomes `admin`, `204`). |
| `POST /conversations/{id}/leave` | Optional JSON `{ dissolve? }`. Leaves group or dissolves if owner confirms (`204` or `409 owner_must_transfer_or_dissolve`). |
| `GET /conversations/{id}/invites` | Lists active non-revoked, non-expired invite links. |
| `POST /conversations/{id}/invites` | Optional JSON `{ expiresInHours?, maxUses? }` (`1..720` hours, default `24`). Returns `201` invite view. |
| `DELETE /conversations/{id}/invites/{inviteId}` | Revokes an invite link (`204`). |
| `GET /invites/{code}` | Previews invite (`title`, `memberCount`, `expiresAt`, `alreadyMember`) or returns `404`/`410`. |
| `POST /invites/{code}/join` | Joins the group via invite link (`ConversationView`). |
| `PATCH /conversations/{id}/messages/{messageId}` | JSON `{ body }`. Author edits non-deleted message (`editedAt` updated). |
| `DELETE /conversations/{id}/messages/{messageId}` | Soft-deletes message (author, or group `owner`/`admin` within role hierarchy) and revokes its attachments. |
| `POST /conversations/{id}/attachments` | Multipart `file` upload (`201`). Validates magic bytes and size (10 MiB images, 25 MiB files). |
| `GET /attachments/{attachmentId}?download=false` | Streams attachment to conversation members with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'`. |

## WebSocket additions (`/api/v1/ws`)

- **Client-to-server**:
  - `message.send`: `{ conversationId, clientMessageId, body, attachmentIds? }` (up to 5 attachments; `body` may be empty when `attachmentIds` is non-empty).
  - `message.edit`: `{ conversationId, messageId, body }`.
  - `message.delete`: `{ conversationId, messageId }`.
- **Server-to-client**:
  - `message.updated`: `{ message }`.
  - `message.deleted`: `{ conversationId, messageId, deletedAt, deletedBy }`.
  - `group.updated`: `{ conversationId }`.
  - `group.member.joined`: `{ conversationId, userId }`.
  - `group.member.removed`: `{ conversationId, userId, actorId }`.
  - `group.member.role_updated`: `{ conversationId, userId, role }`.
  - `group.dissolved`: `{ conversationId, dissolvedAt }`.

## Attachment validation and storage

- Uploaded files are written to local disk under `veil.storage.attachments-dir` using UUID-based `yyyy/MM/<uuid>` storage keys (never user-supplied filenames).
- File types are verified by inspecting magic bytes (PNG, JPEG, GIF, WebP, PDF, ZIP/OOXML, and UTF-8 `.txt`/`.json`/`.csv`/`.md` without HTML/script tags or NUL bytes). Active web formats such as HTML, SVG, JS, and executables are rejected (`415 unsupported_attachment_type`).
- Unattached uploads older than 1 hour and soft-deleted attachments are purged periodically by a scheduled cleanup job.
