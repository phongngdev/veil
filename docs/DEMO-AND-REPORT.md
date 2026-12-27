# Veil — Final Demonstration Script & Academic Report Guide

This guide helps prepare the `v1.0.0` academic demonstration and report based on the acceptance criteria in [REQUIREMENTS.md](REQUIREMENTS.md) and the verified results in [M9-TESTING-DEPLOYMENT.md](M9-TESTING-DEPLOYMENT.md).

## 1. Pre-Demo Checklist

1. Start infrastructure and services:
   - Option A (dev): `just up`, then `just server` and `just web` (or `just dev`).
   - Option B (production-like containers): configure `infra/.env.prod`, then run `docker compose -f infra/compose.prod.yaml --env-file infra/.env.prod up -d --build`.
2. Prepare two separate browser profiles (e.g., normal + incognito) for **Alice** and **Bob**, plus optionally a **third account (Eve)** for access-control checks.
3. Optional: have a Flutter mobile device/emulator or Electron desktop (`just desktop`) signed into **Bob** to show cross-device synchronization.
4. Optional: start `litert-lm serve` locally and enable `VEIL_AI_ENABLED=true` if demoing M8 AI features.
5. Check `http://localhost:8080/api/v1/health` returns `{"status":"UP"}`.

## 2. Live Demonstration Script (~10–15 minutes)

1. **Authentication & Sessions (M1, M7)**
   - Register/sign in Alice and Bob in separate browser sessions.
   - Show active device/session list and explain cookie + CSRF (web) vs bearer + refresh token rotation (native).
2. **Social System & Privacy (M2, M7)**
   - Search for Bob from Alice's account, send a friend request, accept on Bob's side.
   - Toggle online status / read receipts privacy setting and confirm peer visibility updates live.
3. **Real-Time Private Messaging & Receipts (M3)**
   - Open a DM, send messages back and forth, highlight typing indicators, delivery/read receipts, and online presence.
   - Edit and delete a message and show instant synchronization.
4. **Group Conversations & Attachments (M4)**
   - Create a group, adjust roles/permissions or generate an invite link.
   - Upload an image and a PDF; preview/download as a group member.
   - Briefly show that an unrelated user (Eve) or spoofed file upload is rejected.
5. **Network Resilience & Recovery (M3, M9)**
   - Temporarily disconnect Bob (offline mode in DevTools or close tab).
   - Send 2–3 messages from Alice.
   - Reconnect Bob and confirm missed messages appear in order with no duplicates.
6. **Voice / Video Call & Screen Sharing (M5)**
   - Start a 1-to-1 voice/video call between Alice and Bob, toggle mic/camera, and demonstrate screen sharing.
   - Explain WebSocket signaling + STUN/TURN (Coturn) with time-limited HMAC credentials.
7. **Cross-Platform & Security / AI Highlights (M6, M7, M8)**
   - Show mobile/desktop client receiving the same conversation history in real time.
   - Highlight optional E2EE safety number verification (and explain E2EE scope from [M7-E2EE-EVALUATION.md](M7-E2EE-EVALUATION.md)).
   - If enabled, show consent-gated AI translation or conversation summarization.
8. **Testing, Benchmarks & Deployment (M9)**
   - Walk through the measured metrics in [M9-TESTING-DEPLOYMENT.md](M9-TESTING-DEPLOYMENT.md):
     - **113 automated tests passing** (`server`: 44, `client/web`: 45, `client/mobile`: 24)
     - **100 concurrent WebSocket connections** (20/20 fanout delivered)
     - **API p95: 8.99 ms** (target < 500 ms)
     - **WS delivery p95: 9.16 ms** (target < 200 ms)
     - **0 lost / 0 duplicate messages** on reconnect sync
   - Show `infra/compose.prod.yaml`, `server/Dockerfile`, and `client/web/nginx.conf`.

## 3. Academic Report Outline

1. **Introduction & Objectives** — Problem statement, privacy/real-time goals, scope vs out-of-scope (from `REQUIREMENTS.md`).
2. **Requirements Analysis** — Functional requirements (FR-01 to FR-12), non-functional targets (NFR-01 to NFR-08), network protocol table.
3. **System & Network Architecture** — High-level diagram, separation of PostgreSQL (authoritative state) vs Redis (transient state), REST vs WebSocket vs WebRTC/STUN/TURN responsibilities.
4. **Protocol & Core Implementation** —
   - Auth/session lifecycle & CSRF/origin defenses
   - One-time WS ticket handshake, heartbeat, idempotent `clientMessageId`, sequence sync (`afterSeq`/`beforeSeq`)
   - Group RBAC & attachment magic-byte validation
   - WebRTC signaling & Coturn credential generation
   - Optional E2EE design & local AI consent model
5. **Cross-Platform Clients** — Angular web reference client, Electron desktop integration, Flutter mobile client sharing consistent contracts.
6. **Testing, Resilience & Performance Evaluation** — Test pyramid, E2E scenario, 100-connection load test, offline recovery test, latency table (p50/p95/p99 vs targets), limitations (localhost loopback vs WAN).
7. **Deployment & Operations** — Multi-stage Docker builds, Nginx reverse proxy, `compose.prod.yaml`, TLS termination, backup strategy, healthchecks.
8. **Conclusion & Future Work** — Acceptance criteria checklist, lessons learned, future items (group calls, multi-device E2EE, horizontal Redis pub/sub scaling, federation).
