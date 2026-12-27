# M9 — Testing, Benchmarking, and Production Deployment

**Release Target:** `v1.0.0`  
**Status:** Technical verification complete; final live demo and academic report pending.

## 1. Architecture Overview

Veil separates persistent state, transient real-time state, media relay, and optional local AI into modular components:

```text
Web (Angular) / Desktop (Electron) / Mobile (Flutter)
        │                          │
        ├─ HTTP/HTTPS (REST API) ──┼──► Nginx Reverse Proxy (client/web)
        ├─ WS/WSS (/api/v1/ws) ────┘         │
        │                                    ▼
        │                          Spring Boot Server (Java 25)
        │                            ├── PostgreSQL 18 (users, messages, groups, attachments metadata, Flyway migrations)
        │                            ├── Redis 8 (presence, WS tickets, rate limits, pub/sub state)
        │                            ├── Local Disk / Volume (validated attachment blobs)
        │                            └── Optional AI Endpoint (LiteRT-LM local or external OpenAI-compatible API)
        │
        └─ WebRTC Media (P2P / Relay) ──► Coturn (STUN / TURN, time-limited HMAC credentials)
```

- **Authentication & Sessions:** Access/refresh tokens with cookie + CSRF protection for web and bearer/refresh tokens for native clients, plus per-session revocation (closes active WebSockets with code `4001`).
- **Real-time Messaging:** One-time WS ticket handshake with Origin validation, heartbeats (`ping`/`pong`), `clientMessageId` idempotency, sequence-based history sync (`afterSeq`/`beforeSeq`), delivery and read receipts, and presence updates.
- **Groups & Attachments:** Role-based group permissions (`owner`/`admin`/`member`), invite links, magic-byte attachment validation, and authorization-checked downloads (`nosniff`, CSP `default-src 'none'`).
- **Security & Privacy:** Rate limiting across HTTP and WS operations, granular privacy settings, blocking, and optional client-side E2EE (`docs/M7-E2EE-EVALUATION.md`, `docs/M7-PRIVACY-SECURITY.md`).
- **AI Integration:** Optional translation, summarization, and assistant behind explicit consent and configurable local/external providers (`docs/M8-AI-INTEGRATION.md`).

## 2. Automated Test Summary

All automated suites were executed against the repository baseline and M9 additions on `2026-12-27`.

| Component | Command | Result | Notes |
| --- | --- | --- | --- |
| Backend (`server`) — Baseline | `./mvnw test` | **39 passed**, 0 failed, 0 skipped | Includes auth, social, messaging, groups, attachments, calls/ICE, E2EE, AI, security hardening, and notifications |
| Backend (`server`) — M9 Suites | `./mvnw test -Dtest=M9EndToEndTests,M9ResilienceAndBenchmarkTests` | **5 passed**, 0 failed, 0 skipped | End-to-end journey, health check, 100 concurrent WS, network drop/sync/idempotency, API & WS latency benchmarks |
| Web (`client/web`) | `pnpm test --watch=false` | **45 passed** (17 files), 0 failed | Angular TestBed + Vitest |
| Web (`client/web`) — Build | `pnpm build` | **Succeeded** | Production build emitted to `client/web/dist/web/browser` (initial bundle warning: 567.97 kB vs 500 kB budget; CommonJS warning for `qrcode`) |
| Mobile (`client/mobile`) | `flutter analyze && flutter test` | **No issues**, **24 passed**, 0 failed | Unit and widget tests including E2EE, call signaling, notifications, stickers, and face avatar |

**Total automated tests executed and passing:** **113** (`server`: 44, `client/web`: 45, `client/mobile`: 24).

### Key M9 Test Suites

- [`M9EndToEndTests.java`](../server/src/test/java/dev/phongng/veil/M9EndToEndTests.java)
  - Public `GET /api/v1/health` returns `200` with `{"status":"UP"}`.
  - Full user journey across REST and WebSocket: register/login (native auth), profile fetch & user search, friend request/accept, direct conversation, real-time messaging, delivered & read receipts, edit & delete message, group creation & real-time group messaging, PNG attachment upload & authorized download, unauthorized download blocked (`403`/`404`), token refresh rotation, and session revocation closing WS with `4001` and rejecting further API calls with `401`.
- [`M9ResilienceAndBenchmarkTests.java`](../server/src/test/java/dev/phongng/veil/M9ResilienceAndBenchmarkTests.java)
  - **Concurrency:** 5 users × 20 authenticated WS connections = **100 active concurrent connections**; all handshakes complete and all 20 connections of the recipient receive the broadcast message.
  - **Network failure & recovery:** Abruptly aborts recipient's WS (`abort()`), sends offline messages including a retried `clientMessageId`, verifies zero duplicate rows in PostgreSQL, reconnects with a fresh ticket, and recovers all missed messages in order via `?afterSeq=1`.
  - **Performance benchmarks:** Measures 60 sequential REST calls and 60 end-to-end WS deliveries after 5 warmup iterations.

## 3. Performance, Concurrency, and Resilience Results

Measured locally on macOS against Spring Boot (`RANDOM_PORT`) with Docker Compose PostgreSQL 18 and Redis 8 (`server/src/test/java/dev/phongng/veil/M9ResilienceAndBenchmarkTests.java`).

| Metric | NFR-03 / NFR-02 Target | Measured Result | Status |
| --- | --- | --- | --- |
| Concurrent WebSocket connections | ≥ 100 | **100** (5 users × 20 connections), **20/20** fanout delivered | Pass |
| Offline sync & duplicate prevention | 0 lost, 0 duplicates | **2/2** missed messages recovered, **3** DB rows total, **0** duplicates | Pass |
| REST API latency (`GET /api/v1/conversations`, n=60) | p95 < 500 ms | p50: **6.63 ms**, p95: **8.99 ms**, p99: **12.46 ms** | Pass |
| WS message delivery latency (send → `onText`, n=60) | p95 < 200 ms | p50: **5.45 ms**, p95: **9.16 ms**, p99: **13.71 ms** | Pass |

> Localhost loopback results establish a strong baseline and exclude public WAN latency, TLS termination overhead, and NAT traversal delays. Re-run under your target staging environment before production SLA sign-off.

## 4. Production Deployment Guide

### Deployment Artifacts

| File | Purpose |
| --- | --- |
| [`server/src/main/java/dev/phongng/veil/api/HealthController.java`](../server/src/main/java/dev/phongng/veil/api/HealthController.java) | Unauthenticated `GET /api/v1/health` returning `{"status":"UP"}` |
| [`server/src/main/resources/application-prod.yaml`](../server/src/main/resources/application-prod.yaml) | Production Spring profile (disables embedded Docker Compose, enables forwarded headers, env-driven DB/Redis/cookies/storage) |
| [`server/Dockerfile`](../server/Dockerfile) | Multi-stage Java 25 build → non-root JRE 25 runtime with healthcheck |
| [`client/web/nginx.conf`](../client/web/nginx.conf) | Static SPA serving, 26 MB upload limit, `/api/` reverse proxy, `/api/v1/ws` WebSocket upgrade proxy |
| [`client/web/Dockerfile`](../client/web/Dockerfile) | Multi-stage Node 22 + pnpm build → Nginx 1.27 Alpine runtime |
| [`infra/compose.prod.yaml`](../infra/compose.prod.yaml) | Full stack: `postgres`, `redis`, `coturn`, `server`, `web` with healthchecks and named volumes |
| [`infra/.env.prod.example`](../infra/.env.prod.example) | Environment variable template for production secrets and endpoints |

### Verification Run

- `cd server && ./mvnw package -DskipTests` — **BUILD SUCCESS** (`server-0.0.1-SNAPSHOT.jar`).
- `docker compose -f infra/compose.prod.yaml --env-file infra/.env.prod.example config --quiet` — **Exit 0** (valid syntax).

### Launch Steps

1. Copy the environment template and fill in strong unique secrets:
   ```bash
   cp infra/.env.prod.example infra/.env.prod
   ```
   Set at minimum: `VEIL_WEB_ORIGIN`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `VEIL_RTC_REALM`, `VEIL_RTC_STUN_URLS`, `VEIL_RTC_TURN_URLS`, and `VEIL_RTC_TURN_SHARED_SECRET`.
2. Build and start the stack:
   ```bash
   docker compose -f infra/compose.prod.yaml --env-file infra/.env.prod up -d --build
   ```
3. Verify health:
   ```bash
   docker compose -f infra/compose.prod.yaml ps
   curl -fsS http://127.0.0.1/api/v1/health
   ```
4. **TLS Reverse Proxy:** Terminate HTTPS/WSS in front of the `web` service (e.g., Caddy, Nginx, or Cloudflare Tunnel), forwarding `X-Forwarded-Proto: https` and WebSocket `Upgrade`/`Connection` headers. Keep `VEIL_AUTH_SECURE_COOKIES=true` when serving over HTTPS.
5. **Backups:** Schedule periodic backups for Docker named volumes:
   - `postgres_data` via `pg_dump`
   - `attachments_data` via snapshot or `rsync`/`tar`
   - `redis_data` is ephemeral/recoverable (presence, tickets, rate limits).

### Firewall / Ports

- `80/tcp` (or `443/tcp` at the TLS proxy) — Web UI, REST API, and WebSocket.
- `3478/udp`, `3478/tcp` — Coturn STUN/TURN.
- `49152-49200/udp` — Coturn relay media range.

## 5. Manual Verification Checklist (Hardware / Native OS)

The items below require physical devices, OS permissions, or local model runtimes and should be verified manually before the final demo:

- [ ] **WebRTC Voice/Video Calls & Screen Share:** Two browsers/devices verify audio, camera toggle, screen sharing, mute/unmute, and TURN relay connectivity.
- [ ] **Flutter Mobile Client:** Test login, messaging, push/local notifications, camera/mic permissions, and E2EE sync on an Android/iOS device or simulator.
- [ ] **Electron Desktop Client:** Test `just desktop` against the running web/server stack, including desktop notifications and window lifecycle.
- [ ] **Local AI (LiteRT-LM):** If demonstrating M8 offline AI, start `litert-lm serve` at `http://127.0.0.1:9379/v1` with `VEIL_AI_ENABLED=true` and verify consent prompt, translation, summarization, and assistant chat.
- [ ] **SMTP Email Flows (Optional):** If enabled, verify OTP email verification and password reset delivery.
