# Veil — Development Roadmap

**Version:** 0.1.0  
**Status:** In development

## 1. Project Overview

Veil is a privacy-oriented, cross-platform communication application designed to provide reliable real-time messaging, voice calls, video calls, and screen sharing.

The project emphasizes network programming, backend engineering, security, and communication across multiple platforms.

## 2. Technology Stack

| Component | Technology |
|---|---|
| Backend | Java 25, Spring Boot, Maven |
| Web | Angular, Tailwind CSS |
| Mobile | Flutter |
| Desktop | Electron |
| Database | PostgreSQL |
| Cache and Presence | Redis |
| Real-time Communication | WebSocket |
| Media Communication | WebRTC |
| Infrastructure | Docker Compose |
| Development Environment | Nix Flakes, direnv |

## 3. Development Milestones

### M0 — Project Foundation

- [x] Initialize repository structure.
- [x] Configure Nix development environment.
- [x] Configure direnv integration.
- [x] Initialize backend project.
- [x] Initialize web client.
- [x] Initialize mobile client.
- [x] Configure PostgreSQL and Redis using Docker Compose.
- [x] Finalize Git configuration.
- [x] Define project roadmap and requirements.

### M1 — Authentication and User Management
See [M1 authentication and API](M1-AUTHENTICATION.md) for the v0.2.0 contract and release verification.

- [x] User registration.
- [x] User authentication.
- [x] Access and refresh tokens.
- [x] Session management.
- [x] User profiles.
- [x] Authentication and authorization tests.

### M2 — Social System
See [M2 and M3 social system and messaging](M2-M3-SOCIAL-MESSAGING.md) for the v0.3.0 – v0.4.0 contract.

- [x] User discovery and search.
- [x] Friend requests.
- [x] Friend list management.
- [x] User blocking.
- [x] Privacy preferences.

### M3 — Real-time Messaging

- [x] WebSocket connection management.
- [x] Private conversations.
- [x] Real-time text messaging.
- [x] Persistent message history.
- [x] Online and offline presence.
- [x] Typing indicators.
- [x] Message delivery and read receipts.
- [x] Automatic reconnection.
- [x] Offline message synchronization.
- [x] Duplicate message prevention.

### M4 — Group Conversations and Attachments
See [M4 group conversations and attachments](M4-GROUPS-ATTACHMENTS.md) for the v0.5.0 contract.

- [x] Group conversation creation.
- [x] Group membership management.
- [x] Group roles and permissions.
- [x] Group messaging.
- [x] Message editing and deletion.
- [x] Image and file sharing.
- [x] Attachment validation.

### M5 — Voice and Video Communication
See [M5 voice and video communication](M5-VOICE-VIDEO.md) for the v0.6.0 contract.

- [x] WebRTC signaling.
- [x] Session negotiation.
- [x] ICE candidate exchange.
- [x] STUN and TURN integration.
- [x] One-to-one voice calls.
- [x] One-to-one video calls.
- [x] Screen sharing.
- [x] Connection failure handling.

### M6 — Cross-platform Experience
See [M6 cross-platform experience](M6-CROSS-PLATFORM.md) for the v0.7.0 contract.

- [x] Complete Flutter mobile client.
- [x] Integrate Angular client with Electron.
- [x] Cross-device message synchronization.
- [x] Platform-specific notifications.
- [x] Desktop and mobile integration.
- [x] Cross-platform compatibility testing.

### M7 — Privacy and Security Enhancement
See [M7 privacy and security](M7-PRIVACY-SECURITY.md) and [M7 E2EE evaluation](M7-E2EE-EVALUATION.md) for the v0.8.0 contract.

- [x] Device and session management.
- [x] Granular privacy settings.
- [x] Abuse prevention and rate limiting.
- [x] Security testing.
- [x] Evaluate end-to-end encryption protocols.
- [x] Implement end-to-end encryption if feasible.

### M8 — AI Integration
See [M8 AI integration](M8-AI-INTEGRATION.md) for the v0.9.0 contract, LiteRT-LM setup, and privacy policy.

- [x] Evaluate AI providers and local models.
- [x] Optional message translation.
- [x] Optional conversation summarization.
- [x] Optional AI assistant.
- [x] User consent and AI privacy controls.

### M9 — Testing and Deployment
See [M9 testing and deployment](M9-TESTING-DEPLOYMENT.md) and [Final demo and report guide](DEMO-AND-REPORT.md) for the v1.0.0 verification results and deployment setup.

- [x] Unit and integration testing.
- [x] End-to-end testing.
- [x] Concurrent connection testing.
- [x] Network failure and recovery testing.
- [x] Performance benchmarking.
- [x] Production deployment configuration.
- [x] Technical documentation.
- [ ] Final demonstration and academic report.

## 4. Release Targets

| Release | Target |
|---|---|
| v0.1.0 | Project foundation |
| v0.2.0 | Authentication and user management |
| v0.3.0 | Social system |
| v0.4.0 | Private messaging |
| v0.5.0 | Group conversations and attachments |
| v0.6.0 | Voice and video communication |
| v0.7.0 | Cross-platform experience |
| v0.8.0 | Privacy and security enhancements |
| v0.9.0 | Optional AI integration and stabilization |
| v1.0.0 | Academic project release |

## 5. Development Principles

- Prioritize reliable communication over feature quantity.
- Develop the backend and web client as the initial reference implementation.
- Maintain consistent communication contracts across platforms.
- Incorporate security and testing throughout development.
- Keep the architecture modular and maintainable.
- Avoid premature optimization and unnecessary infrastructure complexity.
- Document important architectural decisions.
- Review and update milestones as the project evolves.

## 6. Future Considerations

The following features are outside the initial release scope:

- Group voice and video calls.
- Persistent voice channels.
- Federation.
- Bots and third-party integrations.
- Advanced end-to-end encryption across multiple devices.
- Large-scale distributed infrastructure.
