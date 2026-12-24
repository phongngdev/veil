package dev.phongng.veil.realtime;

import java.io.IOException;
import java.time.Clock;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;

import dev.phongng.veil.auth.Sessions;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

@Component
class WsSessionRegistry {
	private static final Logger LOG = LoggerFactory.getLogger(WsSessionRegistry.class);
	private static final long HEARTBEAT_TIMEOUT_MS = 65_000;
	static final CloseStatus CLOSE_SESSION_REVOKED = new CloseStatus(4001, "session_revoked");
	static final CloseStatus CLOSE_HEARTBEAT_TIMEOUT = new CloseStatus(4002, "heartbeat_timeout");
	static final CloseStatus CLOSE_TOO_MANY_CONNECTIONS = new CloseStatus(4003, "too_many_connections");

	record ManagedSocket(WebSocketSession raw, WebSocketSession sender,
			Sessions.Principal principal, UUID connectionId, AtomicLong lastActivityMs) {}

	private final Map<UUID, ManagedSocket> byConnection = new ConcurrentHashMap<>();
	private final Map<UUID, Set<UUID>> byUser = new ConcurrentHashMap<>();
	private final Map<UUID, Set<UUID>> bySession = new ConcurrentHashMap<>();
	private final Sessions sessions;
	private final ObjectMapper json;
	private final Clock clock;

	WsSessionRegistry(Sessions sessions, ObjectMapper json, Clock clock) {
		this.sessions = sessions;
		this.json = json;
		this.clock = clock;
	}

	int countForUser(UUID userId) {
		Set<UUID> conns = byUser.get(userId);
		return conns == null ? 0 : conns.size();
	}

	boolean tryRegister(WebSocketSession session, Sessions.Principal principal, UUID connectionId, int maxPerUser) {
		synchronized (this) {
			if (countForUser(principal.userId()) >= maxPerUser) {
				return false;
			}
			register(session, principal, connectionId);
			return true;
		}
	}

	ManagedSocket register(WebSocketSession session, Sessions.Principal principal, UUID connectionId) {
		var decorator = new ConcurrentWebSocketSessionDecorator(session, 5_000, 262_144);
		var managed = new ManagedSocket(session, decorator, principal, connectionId,
				new AtomicLong(clock.millis()));
		byConnection.put(connectionId, managed);
		byUser.computeIfAbsent(principal.userId(), ignored -> ConcurrentHashMap.newKeySet()).add(connectionId);
		bySession.computeIfAbsent(principal.sessionId(), ignored -> ConcurrentHashMap.newKeySet()).add(connectionId);
		return managed;
	}

	void unregister(UUID connectionId) {
		ManagedSocket removed = byConnection.remove(connectionId);
		if (removed == null) {
			return;
		}
		byUser.computeIfPresent(removed.principal().userId(), (k, set) -> {
			set.remove(connectionId);
			return set.isEmpty() ? null : set;
		});
		bySession.computeIfPresent(removed.principal().sessionId(), (k, set) -> {
			set.remove(connectionId);
			return set.isEmpty() ? null : set;
		});
	}

	void touch(UUID connectionId) {
		ManagedSocket socket = byConnection.get(connectionId);
		if (socket != null) {
			socket.lastActivityMs().set(clock.millis());
		}
	}

	void sendToConnection(UUID connectionId, WsEnvelope envelope) {
		ManagedSocket socket = byConnection.get(connectionId);
		if (socket == null) {
			return;
		}
		String payload = encode(envelope);
		if (payload != null) {
			sendText(socket, payload);
		}
	}

	void sendToUser(UUID userId, WsEnvelope envelope) {
		sendToUserExcept(userId, null, envelope);
	}

	void sendToUserExcept(UUID userId, UUID excludedConnectionId, WsEnvelope envelope) {
		Set<UUID> conns = byUser.get(userId);
		if (conns == null || conns.isEmpty()) {
			return;
		}
		String payload = encode(envelope);
		if (payload == null) {
			return;
		}
		for (UUID connId : List.copyOf(conns)) {
			if (connId.equals(excludedConnectionId)) {
				continue;
			}
			ManagedSocket socket = byConnection.get(connId);
			if (socket != null) {
				sendText(socket, payload);
			}
		}
	}

	void sendToUsers(Collection<UUID> userIds, WsEnvelope envelope) {
		if (userIds == null || userIds.isEmpty()) {
			return;
		}
		String payload = encode(envelope);
		if (payload == null) {
			return;
		}
		for (UUID userId : userIds) {
			Set<UUID> conns = byUser.get(userId);
			if (conns == null) {
				continue;
			}
			for (UUID connId : List.copyOf(conns)) {
				ManagedSocket socket = byConnection.get(connId);
				if (socket != null) {
					sendText(socket, payload);
				}
			}
		}
	}

	@EventListener
	void onSessionRevoked(Sessions.SessionRevoked event) {
		Set<UUID> conns = bySession.get(event.sessionId());
		if (conns == null || conns.isEmpty()) {
			return;
		}
		for (UUID connId : List.copyOf(conns)) {
			ManagedSocket socket = byConnection.get(connId);
			if (socket != null) {
				closeQuietly(socket.raw(), CLOSE_SESSION_REVOKED);
			}
		}
	}

	@Scheduled(fixedDelay = 15_000)
	void sweepIdleConnections() {
		long cutoff = clock.millis() - HEARTBEAT_TIMEOUT_MS;
		for (ManagedSocket socket : List.copyOf(byConnection.values())) {
			if (socket.lastActivityMs().get() < cutoff) {
				closeQuietly(socket.raw(), CLOSE_HEARTBEAT_TIMEOUT);
			}
			else if (!sessions.isSessionActive(socket.principal().sessionId())) {
				closeQuietly(socket.raw(), CLOSE_SESSION_REVOKED);
			}
		}
	}

	private String encode(WsEnvelope envelope) {
		try {
			return json.writeValueAsString(envelope);
		}
		catch (JacksonException ex) {
			LOG.warn("Failed to encode WebSocket envelope type={}", envelope.type());
			return null;
		}
	}

	private void sendText(ManagedSocket socket, String payload) {
		if (!socket.raw().isOpen()) {
			return;
		}
		try {
			socket.sender().sendMessage(new TextMessage(payload));
		}
		catch (IOException | RuntimeException ex) {
			LOG.debug("WebSocket send failed connectionId={}", socket.connectionId());
		}
	}

	void closeQuietly(WebSocketSession session, CloseStatus status) {
		try {
			if (session.isOpen()) {
				session.close(status);
			}
		}
		catch (IOException ignored) {
		}
	}
}
