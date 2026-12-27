# Veil

Veil is a privacy-oriented, cross-platform communication application built for reliable real-time messaging, group conversations, file sharing, voice/video calls, and screen sharing.

## Tech Stack

| Component | Technology |
| --- | --- |
| Backend | Java 25, Spring Boot, Maven, Flyway |
| Web | Angular 22, Tailwind CSS, Vitest |
| Mobile | Flutter (Android / iOS) |
| Desktop | Electron |
| Data & State | PostgreSQL 18, Redis 8 |
| Real-time & Media | WebSocket, WebRTC, Coturn (STUN/TURN) |
| Deployment | Docker Compose, Nginx |

## Quick Start (Development)

```bash
# Start PostgreSQL, Redis, and Coturn
just up

# Run backend (dev profile) and web client
just server
just web

# Optional: desktop (Electron) or mobile (Flutter)
just desktop
just mobile
```

Run checks and tests:

```bash
just check
just test
```

## Production Deployment

```bash
cp infra/.env.prod.example infra/.env.prod
# Fill in production secrets and domains in infra/.env.prod
docker compose -f infra/compose.prod.yaml --env-file infra/.env.prod up -d --build
```

See [docs/M9-TESTING-DEPLOYMENT.md](docs/M9-TESTING-DEPLOYMENT.md) for deployment details, TLS termination, backups, and measured benchmark results.

## Documentation

- [Roadmap](docs/ROADMAP.md)
- [Software Requirements](docs/REQUIREMENTS.md)
- [M9 Testing, Benchmarks, and Deployment](docs/M9-TESTING-DEPLOYMENT.md)
- [Final Demonstration & Academic Report Guide](docs/DEMO-AND-REPORT.md)
- Milestone specs: [M1](docs/M1-AUTHENTICATION.md), [M2–M3](docs/M2-M3-SOCIAL-MESSAGING.md), [M4](docs/M4-GROUPS-ATTACHMENTS.md), [M5](docs/M5-VOICE-VIDEO.md), [M6](docs/M6-CROSS-PLATFORM.md), [M7](docs/M7-PRIVACY-SECURITY.md), [M7 E2EE](docs/M7-E2EE-EVALUATION.md), [M8 AI](docs/M8-AI-INTEGRATION.md)
