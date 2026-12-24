# End-to-End Encryption Evaluation (`M7 — Phase 2`)

## 1. Purpose

This document evaluates end-to-end encryption (E2EE) options for Veil (`v0.8.0`) and justifies the selected opt-in 1-to-1 protocol implemented alongside the core M7 security enhancements.

## 2. Options Evaluated

| Criterion | Signal Protocol (X3DH + Double Ratchet + Sender Keys) | Veil v1: X25519 + HKDF-SHA-256 + AES-256-GCM (Opt-in 1-1) |
| --- | --- | --- |
| **Forward secrecy** | Strong per-message forward secrecy and post-compromise security | Session/key-rotation level only (static identity key until rotated) |
| **Cross-platform implementation cost** | Very high: requires audited Signal libraries or complex ratchet state machines across Web, Electron, and Flutter | Moderate: native `Web Crypto API` on Web/Electron and `cryptography` package on Flutter with identical byte-level vectors |
| **Multi-device & offline sync** | Complex: per-device sessions, prekey bundles, out-of-order skipped message keys, conflict resolution | Simple: single active identity key per user stored locally; server relays opaque ciphertext envelopes and retains normal `seq` sync |
| **Group chat support** | Requires Sender Keys / MLS (major complexity) | Deferred outside v1.0 scope per `docs/ROADMAP.md` |
| **M8 AI compatibility** | Server cannot inspect plaintext; AI must be opt-in client-side | Identical: encrypted direct threads keep `body = ""` on the server so server-side AI features remain disabled for E2EE chats |

## 3. Decision

For Veil v0.8.0 / v1.0, implement **opt-in 1-to-1 E2EE using `X25519 + HKDF-SHA-256 + AES-256-GCM`**:

- **Key Agreement:** `X25519` (RFC 7748), 32-byte raw public keys encoded as Base64.
- **Key Derivation:** `HKDF-SHA-256` with `ikm = sharedSecret`, `salt = UTF8(conversationId)`, `info = UTF8("veil-e2ee-v1")`, output 32 bytes.
- **Authenticated Encryption:** `AES-256-GCM` with 12-byte random nonce and Associated Authenticated Data (`AAD = UTF8(conversationId + ":" + clientMessageId)`). Ciphertext is stored as `Base64(cipherBytes || 16-byte tag)`.
- **Key Verification (Safety Number):** Sort both Base64 public keys lexicographically, compute `SHA-256(UTF8(first + ":" + second))`, and display the first 16 bytes as 8 groups of 4 uppercase hex characters.

## 4. Threat Model

### Protected against
- **Passive or honest-but-curious server / database exposure:** PostgreSQL stores `body = ""` and only the opaque `ciphertext` and `nonce`.
- **Cross-conversation replay or message-ID substitution:** `AAD` binds every ciphertext to both `conversationId` and `clientMessageId`.
- **Ciphertext tampering:** AES-GCM 128-bit authentication tag rejects any modification.
- **Active key substitution (MITM):** Participants can compare Safety Numbers out-of-band.
- **Deleted encrypted message retention:** Deleting a message clears `ciphertext`, `nonce`, `sender_key_id`, `recipient_key_id`, and resets `encryption_version = 0`.

### Known trade-offs & future work
- No per-message Double Ratchet forward secrecy (compromising a user's long-term private key exposes past messages encrypted under that key).
- One active key per user (not per device): if a user signs in on a new device without transferring the local key, older encrypted messages show *"Unable to decrypt on this device"*.
- Group chats, attachments, and server-side message search are not encrypted in v1.0.
- Full multi-device X3DH + Double Ratchet / MLS remains a documented future consideration in `docs/ROADMAP.md`.
