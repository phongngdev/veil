# Privacy and security enhancements in v0.8.0 (M7 — Phase 1)

## Overview

M7 Phase 1 strengthens Veil's backend security, session visibility, privacy controls, and abuse prevention across HTTP and WebSocket interfaces, with matching updates in the Angular/Electron web client and Flutter mobile client.

End-to-end encryption evaluation and opt-in 1-to-1 E2EE are documented in [M7 E2EE evaluation](M7-E2EE-EVALUATION.md) and implemented as **M7 Phase 2** (`V8__e2ee_keys_and_envelopes.sql`, `dev.phongng.veil.e2ee`, `E2eeService` on Web/Electron and Flutter).

## 1. Device & Session Management

Flyway migration `V7__security_sessions_and_privacy.sql` extends `auth_sessions` with:
- `device_name varchar(120)`
- `platform varchar(16) NOT NULL DEFAULT 'unknown'` (`web`, `desktop`, `android`, `ios`, `unknown`)
- `user_agent varchar(255)`
- `ip_address varchar(64)`
- `last_seen_at timestamptz` (updated lazily at most once per minute per session during bearer authentication)

`Sessions.cleanup()` also purges idle-expired sessions and revoked sessions older than 24 hours.

### HTTP contract additions

| Method and path | Request and result |
| --- | --- |
| `POST /api/v1/auth/web/login` | Accepts optional `deviceName` and `platform`; captures `User-Agent` and peer IP. |
| `POST /api/v1/auth/native/login` | Accepts optional `deviceName` and `platform`; captures `User-Agent` and peer IP. |
| `GET /api/v1/auth/sessions` | Returns `id`, `clientType`, `createdAt`, `lastRefreshedAt`, `expiresAt`, `current`, `deviceName`, `platform`, `ipAddress`, `lastSeenAt`. |
| `DELETE /api/v1/auth/sessions` | Revokes all active sessions except the current one, closing their WebSockets with `4001` (`session_revoked`). Returns `{ "revokedCount": N }`. |
| `POST /api/v1/auth/password` | JSON `{ "currentPassword": "...", "newPassword": "..." }`. Rate-limited (`5/min/user`, fail-closed). Verifies current password, applies 15–128 code-point policy, rejects reusing the same password, updates `users.password_hash`, and revokes all other active sessions. Returns `204`. |

## 2. Granular Privacy Settings

`user_privacy_preferences` adds four columns with backward-compatible defaults:

| Field | Values | Default | Enforcement |
| --- | --- | --- | --- |
| `showTypingIndicators` | `boolean` | `true` | `MessagingService.recipientsForTyping()` suppresses `typing.update` when `false`. |
| `avatarVisibility` | `everyone`, `friends`, `nobody` | `friends` | `GET /api/v1/users/{userId}/avatar` returns `404` when caller is not allowed (or blocked either way). |
| `callPermission` | `friends`, `nobody` | `friends` | `CallService.invite()` rejects with `403 call_not_allowed` when callee sets `nobody`. |
| `groupInvitePermission` | `friends`, `nobody` | `friends` | `GroupService.createGroup()` and `addMember()` reject with `403 cannot_add_to_group` when target sets `nobody`. |

Additionally, `GroupService.joinByInvite()` rejects with `403 cannot_join_group` if the joining user is blocked either way with the group owner.

## 3. Unified Redis Rate Limiting & WebSocket Abuse Protection

`dev.phongng.veil.security.RateLimiter` provides a single fixed-window Redis Lua script (`INCR` + `PEXPIRE` + `PTTL`) reused by `AuthLimits`, `WsTicketService`, HTTP controllers, and `VeilWebSocketHandler`.

| Setting (`veil.rate-limit.*`) | Default (per 60s) | Scope |
| --- | --- | --- |
| `password-change` | `5` | `POST /api/v1/auth/password` (fail-closed) |
| `user-search` | `30` | `GET /api/v1/users/search` |
| `friend-request` | `20` | `POST /api/v1/friends/requests` |
| `attachment-upload` | `20` | `POST /api/v1/conversations/{id}/attachments` |
| `group-create` | `10` | `POST /api/v1/conversations/groups` |
| `invite-lookup` | `20` | `GET /api/v1/invites/{code}` and `POST /api/v1/invites/{code}/join` |
| `ice-servers` | `30` | `GET /api/v1/rtc/ice-servers` |
| `ws-ticket` | `60` | `POST /api/v1/ws/ticket` |
| `ws-message` | `60` | WS `message.send`, `message.edit`, `message.delete` |
| `ws-reaction` | `60` | WS `message.react` |
| `ws-typing` | `120` | WS `typing.start`, `typing.stop` |
| `ws-call-invite` | `10` | WS `call.invite` |
| `ws-call-signal` | `120` | WS `call.offer`, `call.answer`, `call.ice` |
| `ws-max-connections-per-user` | `10` | Concurrent WS sockets per user (excess closed with `4003 too_many_connections`) |

HTTP throttling returns `429` with `Retry-After` and `code: "rate_limited"`. WebSocket throttling returns an `error` envelope with `code: "rate_limited"` and `retryAfterSeconds` without closing the socket.

`WsSessionRegistry.sweepIdleConnections()` also closes connections whose underlying `auth_session` is no longer active (`4001 session_revoked`).

## 4. Security Hardening & Audit Logging

- `SecurityConfiguration` configures explicit HTTP security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `Cache-Control: no-cache, no-store, max-age=0, must-revalidate`.
- `RequestProblems` distinguishes oversized `/avatar` uploads (`413 avatar_too_large`) from other oversized multipart uploads (`413 payload_too_large`).
- `CallService.relayIce()` enforces a 64-character limit on `sdpMid`.
- `SecurityAuditLogger` emits structured events on logger `dev.phongng.veil.audit` (`auth.login_failed`, `auth.password_changed`, `auth.sessions_revoked_others`, `security.origin_rejected`, `security.rate_limited`, `ws.connection_limit_exceeded`) without logging secrets or message content.

## 5. Verification Commands

```bash
cd server && ./mvnw test -Dtest=SecurityHardeningTests,AuthFlowTests,AuthHttpTests,SocialTests,MessagingAndRealtimeTests,GroupFlowTests,MessageActionsAndAttachmentsTests
cd client/web && pnpm test -- --watch=false && pnpm build
cd client/mobile && flutter analyze && flutter test
```

## 6. Phase 2 — Opt-in 1-to-1 E2EE Summary

See [M7 E2EE evaluation](M7-E2EE-EVALUATION.md) for protocol rationale, threat model, and trade-offs.

| Method and path | Request and result |
| --- | --- |
| `PUT /api/v1/e2ee/keys` | JSON `{ "publicKey": "<base64-32-byte-x25519>" }`. Rate-limited (`10/min/user`). Rotates previous active key idempotently and returns `{ id, userId, algorithm, publicKey, fingerprint, createdAt }`. |
| `GET /api/v1/e2ee/keys/me` | Returns the authenticated user's active public key. |
| `GET /api/v1/e2ee/users/{userId}/key` | Returns the peer's active public key (`404` if blocked either way). |
| `PATCH /api/v1/conversations/{conversationId}/e2ee` | JSON `{ "enabled": true \| false }` (direct conversations only; requires both participants to have active keys when enabling). Broadcasts WS `conversation.e2ee.updated`. |

Encrypted messages use `encryptionVersion = 1`, `body = ""`, `ciphertext` (`Base64(cipherBytes || 16-byte GCM tag)`), 12-byte Base64 `nonce`, `senderKeyId`, and `recipientKeyId`. Deleting an encrypted message clears `ciphertext`, `nonce`, and key references from PostgreSQL.

## 7. Email Verification, Password Reset & Security Alerts (Gmail SMTP)

Flyway migration `V9__email_and_security_alerts.sql` adds optional `email`, `email_verified_at`, and `security_alerts_enabled` (default `true`) columns to `users`, plus `email_verification_codes` storing SHA-256 hashes of 6-digit OTP codes with a 10-minute TTL and 5-attempt lockout.

### Configuration (`server/.env`)

Copy `server/.env.example` to `server/.env` (gitignored) and fill in a Google App Password (requires 2-Step Verification):

```properties
VEIL_MAIL_ENABLED=true
SPRING_MAIL_HOST=smtp.gmail.com
SPRING_MAIL_PORT=587
SPRING_MAIL_USERNAME=yourname@gmail.com
SPRING_MAIL_PASSWORD=<16-char-app-password>
VEIL_MAIL_FROM="Veil <yourname@gmail.com>"
```

When `VEIL_MAIL_ENABLED=false` (the default), `SmtpMailTransport` logs emails to the console for local development. Surrounding quotes in `.env` values are stripped automatically before sending.

### HTTP contract additions

| Method and path | Request and result |
| --- | --- |
| `POST /api/v1/auth/register` | Accepts optional `email`; if provided, sends a 6-digit verification OTP asynchronously. |
| `GET /api/v1/users/me` | Also returns `email`, `emailVerified`, and `securityAlertsEnabled`. |
| `PUT /api/v1/users/me/email` | JSON `{ "email": "..." }`. Rate-limited (`5/min/user`). Resets verification and sends OTP. Returns updated profile. |
| `DELETE /api/v1/users/me/email` | Clears email and verification status. Returns updated profile. |
| `POST /api/v1/users/me/email/resend` | Rate-limited (`5/min/user`). Re-issues and sends OTP when unverified. Returns `204`. |
| `POST /api/v1/users/me/email/verify` | JSON `{ "code": "123456" }`. Rate-limited (`10/min/user`). Verifies OTP and marks `email_verified_at`. Returns updated profile. |
| `PATCH /api/v1/users/me/email/alerts` | JSON `{ "enabled": true \| false }`. Toggles new-device and password-change alert emails. Returns updated profile. |
| `POST /api/v1/auth/password/forgot` | Public. JSON `{ "email": "..." }`. Rate-limited by IP (`10/min`) and email (`5/min`). Always returns `204`; sends OTP only for verified emails. |
| `POST /api/v1/auth/password/reset` | Public. JSON `{ "email": "...", "code": "123456", "newPassword": "..." }`. Validates password before consuming OTP, updates password hash, revokes all active sessions, and sends a confirmation alert if enabled. Returns `204`. |

## 8. Manual Verification Checklist

1. Start `vdev`, sign in on Web and Mobile/second browser profile, open **Settings → Sessions**, and verify device name, platform badge, IP address, and last active timestamp appear.
2. Click **Sign out all other devices** and confirm the second client disconnects with `4001` and returns to sign-in.
3. Change your password in Settings; confirm wrong current password is rejected, valid change revokes other sessions, old password fails sign-in, and new password works.
4. Test `avatarVisibility`, `showTypingIndicators`, `callPermission`, and `groupInvitePermission` between two accounts.
5. Rapidly spam search or typing events to verify `429` / WS `rate_limited` feedback.
6. With `server/.env` configured, add your email in **Settings → Profile** (or during registration), verify with the 6-digit OTP received via Gmail, sign in from a new browser/device to confirm the sign-in alert email, and test **Forgot password?** on `/login`.
