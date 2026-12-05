# Veil — Software Requirements

**Version:** 0.1.0  
**Status:** Draft

## 1. Purpose

This document defines the functional and non-functional requirements of Veil, a cross-platform communication application focused on privacy, real-time communication, and reliable networking.

## 2. Project Objectives

- Provide reliable real-time communication between users.
- Support private and group conversations.
- Enable voice calls, video calls, and screen sharing.
- Support web, mobile, and desktop platforms.
- Protect user privacy and communication data.
- Demonstrate practical network programming and backend engineering concepts.

## 3. Supported Platforms

| Platform | Client |
|---|---|
| Web | Angular |
| Android and iOS | Flutter |
| Linux, Windows, and macOS | Electron |

Platform support may be introduced incrementally throughout development.

## 4. Functional Requirements

### FR-01 — Authentication

The system shall allow users to:

- Register an account.
- Sign in and sign out.
- Maintain authenticated sessions.
- Refresh expired access tokens.
- Revoke active sessions.

### FR-02 — User Management

The system shall allow users to:

- View and update their profiles.
- Configure usernames, display names, and avatars.
- Search for other users.
- Configure account privacy preferences.

### FR-03 — Social System

The system shall allow users to:

- Send friend requests.
- Accept or reject friend requests.
- Remove friends.
- Block and unblock other users.
- View their friend list.

### FR-04 — Private Messaging

The system shall allow users to:

- Start private conversations.
- Send and receive messages in real time.
- Retrieve conversation history.
- Edit and delete authorized messages.
- Receive message delivery and read statuses.
- View typing indicators.

### FR-05 — Group Conversations

The system shall allow users to:

- Create group conversations.
- Invite and remove members.
- Leave group conversations.
- Send and receive group messages.
- Manage group roles and permissions.

### FR-06 — Attachments

The system shall allow users to:

- Send images and files.
- Download authorized attachments.
- Preview supported media formats.

The system shall validate attachment types, sizes, and access permissions.

### FR-07 — User Presence

The system shall support:

- Online and offline status.
- Real-time presence updates.
- Multiple active devices.
- Configurable presence visibility.

### FR-08 — Voice Communication

The system shall allow users to:

- Initiate and receive voice calls.
- Accept or reject incoming calls.
- Mute and unmute microphones.
- Terminate active calls.

### FR-09 — Video Communication

The system shall allow users to:

- Initiate and receive video calls.
- Enable or disable cameras.
- Switch available media devices.
- Share their screens.

### FR-10 — Cross-device Synchronization

The system shall support:

- Multiple authenticated devices.
- Message history synchronization.
- Read status synchronization.
- Recovery of messages received while offline.

### FR-11 — Notifications

The system shall support notifications for:

- Incoming messages.
- Friend requests.
- Incoming calls.
- Missed calls.

Users shall be able to configure notification preferences.

### FR-12 — AI Integration

Optional AI functionality may include:

- Message translation.
- Conversation summarization.
- An interactive AI assistant.

AI features shall require explicit user consent before conversation content is processed by an external AI provider.

## 5. Non-functional Requirements

### NFR-01 — Security

- Passwords shall be stored using secure password hashing algorithms.
- Production network traffic shall be encrypted using TLS.
- Protected resources shall require authentication and authorization.
- Users shall only access conversations and resources for which they have permission.
- Sensitive credentials shall not be committed to version control.
- The system shall implement appropriate rate limiting and input validation.

### NFR-02 — Reliability

- Messages acknowledged as persisted shall survive application restarts.
- Clients shall attempt to reconnect after unexpected disconnections.
- The system shall prevent duplicate message persistence.
- Clients shall recover missed messages after reconnection.
- Network failures shall be handled gracefully.

### NFR-03 — Performance

Initial development targets:

| Metric | Target |
|---|---|
| Concurrent WebSocket connections | At least 100 |
| Message delivery latency | Below 200 ms at p95 under normal local test conditions |
| API response latency | Below 500 ms at p95 under normal test load |

These are preliminary targets and shall be evaluated through load testing.

### NFR-04 — Privacy

- Access to private conversations shall be restricted to authorized participants.
- Users shall have control over configurable privacy settings.
- Sensitive message content shall not appear in application logs.
- Conversation data shall not be shared with external AI providers without user consent.
- End-to-end encryption shall be evaluated as an advanced privacy feature.

### NFR-05 — Maintainability

- The codebase shall use a modular architecture.
- Communication contracts shall be documented.
- Critical business logic shall be covered by automated tests.
- Important architectural decisions shall be recorded.
- Development dependencies shall be reproducible where practical.

### NFR-06 — Scalability

- Persistent data and temporary connection state shall be managed separately.
- The architecture should support future horizontal scaling.
- Redis may be used to coordinate distributed presence and real-time events.
- Scalability improvements shall be guided by measured performance.

### NFR-07 — Portability

- The backend shall operate independently of individual client platforms.
- Clients shall communicate through documented network interfaces.
- Local infrastructure shall be reproducible using Docker Compose.
- Client implementations shall maintain compatible communication contracts.

### NFR-08 — Usability

- The interface shall provide clear feedback for network and application states.
- Users shall be informed of failed message delivery.
- Navigation shall remain consistent across supported platforms.
- Interfaces shall accommodate different screen sizes.

## 6. Network Communication Requirements

| Protocol | Purpose |
|---|---|
| HTTP/HTTPS | Authentication, profiles, history, and resource management |
| WebSocket/WSS | Real-time messaging, presence, and signaling |
| WebRTC | Real-time audio, video, and screen sharing |
| STUN | Public network address discovery |
| TURN | Media relay when direct connectivity is unavailable |

The system shall address the following network programming concerns:

- Concurrent client connections.
- Connection lifecycle management.
- Heartbeats and connection timeouts.
- Message acknowledgements.
- Message ordering and synchronization.
- Reconnection and retry strategies.
- Idempotent message processing.
- WebRTC session negotiation.
- NAT traversal.
- Network failure recovery.

## 7. Data Management

### PostgreSQL

Responsible for persistent application data, including:

- User accounts and profiles.
- Social relationships.
- Conversations and memberships.
- Messages and attachments metadata.
- Session metadata.
- Call history, if implemented.

### Redis

Responsible for temporary and frequently accessed data, including:

- User presence.
- Temporary connection state.
- Rate limiting.
- Distributed real-time events, if required.

PostgreSQL shall remain the authoritative source of persistent application data.

## 8. Scope and Priorities

### Must Have

- Authentication and user management.
- Friend management.
- Private and group messaging.
- Persistent message history.
- Real-time communication.
- Reconnection and message recovery.
- Basic security and authorization.

### Should Have

- Voice and video calls.
- File and image sharing.
- Cross-device synchronization.
- Mobile and desktop clients.
- Notifications.

### Could Have

- Screen sharing.
- End-to-end encryption.
- AI integration.
- Advanced privacy controls.

### Out of Scope for the Initial Release

- Public social media feeds.
- Federation between independent servers.
- Large-scale public communities.
- Bot marketplaces.
- Large-scale group conferencing.

## 9. Acceptance Criteria

The academic project release shall demonstrate:

- Successful authentication of multiple users.
- Real-time private and group messaging.
- Persistent conversation history.
- Recovery from temporary network interruptions.
- Correct message delivery without duplicate persistence.
- Access control for private resources.
- Successful communication across supported client implementations.
- Voice and video communication if the corresponding milestone is completed.
- Documented network architecture and communication protocols.

## 10. Constraints

- Java and Spring Boot shall remain the primary backend technologies.
- Development shall prioritize the academic project's network programming objectives.
- Feature scope shall remain manageable for a single developer.
- New dependencies and infrastructure components shall be introduced only when justified.
- Requirements may evolve based on technical discoveries and academic deadlines.
