# Voice and video communication in v0.6.0

## Overview

M5 (`v0.6.0`) adds one-to-one voice calls, video calls, and screen sharing for direct conversations over Veil's existing `/api/v1/ws` WebSocket signaling channel and WebRTC (`RTCPeerConnection`). Local development includes a `coturn` STUN/TURN container in [compose.yaml](../infra/compose.yaml) paired with ephemeral HMAC-SHA1 TURN credentials issued by the backend.

## STUN and TURN configuration

- `GET /api/v1/rtc/ice-servers` (Bearer authenticated) returns STUN server URLs plus short-lived TURN credentials signed with `HmacSHA1` (`<expiryEpoch>:<userId>`).
- Settings under `veil.rtc`:
  - `stun-urls` (`VEIL_RTC_STUN_URLS`, default `stun:localhost:3478`)
  - `turn-urls` (`VEIL_RTC_TURN_URLS`, dev profile sets UDP + TCP `turn:localhost:3478`)
  - `turn-shared-secret` (`VEIL_RTC_TURN_SHARED_SECRET`, dev profile `veil_dev_turn_secret`)
  - `turn-credential-ttl` (`VEIL_RTC_TURN_CREDENTIAL_TTL`, default `PT1H`)
  - `ring-timeout` (`VEIL_RTC_RING_TIMEOUT`, default `PT45S`)
  - `disconnect-grace` (`VEIL_RTC_DISCONNECT_GRACE`, default `PT15S`)

## HTTP contract

All paths use the `/api/v1` prefix and require `Authorization: Bearer <accessToken>`.

| Method and path | Request and result |
| --- | --- |
| `GET /rtc/ice-servers` | Returns `{ iceServers, ttlSeconds }` with STUN entries and ephemeral TURN credentials when configured. |
| `GET /conversations/{id}/calls?limit=20` | Lists recent `CallSummaryView` records (`id`, `mediaType`, `status`, `endReason`, `durationSeconds`, `callerId`, `createdAt`, `endedAt`) for conversation members. |

## WebSocket signaling (`/api/v1/ws`)

Calls are restricted to `direct` conversations between non-blocked friends (`403 cannot_call_user`, `409 already_in_call`, `409 callee_busy`). Signaling uses an **offer-after-accept** flow so media negotiation starts only after a specific callee device accepts.

### Client-to-server frames

| Type | Payload |
| --- | --- |
| `call.invite` | `{ conversationId, mediaType: "audio" \| "video" }` |
| `call.accept` | `{ callId }` |
| `call.reject` | `{ callId }` |
| `call.cancel` | `{ callId }` |
| `call.hangup` | `{ callId }` |
| `call.offer` | `{ callId, sdp, iceRestart? }` |
| `call.answer` | `{ callId, sdp }` |
| `call.ice` | `{ callId, candidate, sdpMid?, sdpMLineIndex? }` |
| `call.media_state` | `{ callId, audioMuted, videoEnabled, screenSharing }` |
| `call.resume` | `{ callId }` (rebinds a participant's new `connectionId` after a transient WebSocket reconnect) |

### Server-to-client frames

| Type | Payload |
| --- | --- |
| `call.ringing` | `{ callId, conversationId, calleeId, mediaType }` (to caller's connection) |
| `call.incoming` | `{ callId, conversationId, caller, mediaType, createdAt }` (to all active callee connections, replayed if a callee connects while ringing) |
| `call.accepted` | `{ callId, conversationId }` (to caller's connection) |
| `call.answered_elsewhere` | `{ callId }` (to callee's other connections) |
| `call.offer` | `{ callId, sdp, iceRestart }` |
| `call.answer` | `{ callId, sdp }` |
| `call.ice` | `{ callId, candidate, sdpMid, sdpMLineIndex }` |
| `call.media_state` | `{ callId, audioMuted, videoEnabled, screenSharing }` |
| `call.ended` | `{ callId, conversationId, reason, durationSeconds }` |

## Call history and failure handling

- Flyway `V4__calls_and_call_messages.sql` adds the `calls` table and `messages.kind` (`'text' | 'call'`) + `messages.call_id`.
- When a call reaches a terminal state (`ended`, `rejected`, `missed`, `cancelled`, `failed`), the backend updates `calls`, inserts an immutable `kind = 'call'` message into the conversation, and broadcasts `message.new` to both participants.
- Unanswered calls expire after `ring-timeout` (`45s`) as `missed` (`timeout`).
- If an active participant's WebSocket drops, the server waits `disconnect-grace` (`15s`) for `call.resume` before terminating the call as `failed` (`connection_lost`).
- On the web client, `CallStore` uses Perfect Negotiation (`caller` impolite, `callee` polite), buffers remote ICE candidates until `setRemoteDescription`, swaps tracks cleanly via `RTCRtpSender.replaceTrack` for screen sharing and device switching, and attempts an ICE restart when `iceConnectionState` transitions to `disconnected` or `failed`.
