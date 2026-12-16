package dev.phongng.veil.realtime;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.auth.Sessions;
import dev.phongng.veil.messaging.GroupEvent;
import dev.phongng.veil.messaging.MessagingService;
import dev.phongng.veil.social.SocialEvent;
import dev.phongng.veil.social.SocialService;
import dev.phongng.veil.users.PrivacyService;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
class VeilWebSocketHandler extends TextWebSocketHandler {
	private static final Logger LOG = LoggerFactory.getLogger(VeilWebSocketHandler.class);
	private static final long HEARTBEAT_INTERVAL_MS = 25_000;

	private final WsSessionRegistry registry;
	private final PresenceService presence;
	private final SocialService social;
	private final MessagingService messaging;
	private final PrivacyService privacy;
	private final ObjectMapper json;
	private final Clock clock;

	VeilWebSocketHandler(WsSessionRegistry registry, PresenceService presence, SocialService social,
			MessagingService messaging, PrivacyService privacy, ObjectMapper json, Clock clock) {
		this.registry = registry;
		this.presence = presence;
		this.social = social;
		this.messaging = messaging;
		this.privacy = privacy;
		this.json = json;
		this.clock = clock;
	}

	record InboundFrame(String type, String requestId, JsonNode payload) {}
	record HelloPayload(UUID connectionId, UUID userId, long heartbeatIntervalMs) {}
	record ErrorPayload(String code, String detail) {}
	record SendPayload(UUID conversationId, UUID clientMessageId, String body, List<UUID> attachmentIds) {}
	record EditPayload(UUID conversationId, UUID messageId, String body) {}
	record DeletePayload(UUID conversationId, UUID messageId) {}
	record MessageAckPayload(UUID clientMessageId, boolean duplicate, MessagingService.MessageView message) {}
	record MessageNewPayload(MessagingService.MessageView message) {}
	record MessageUpdatedPayload(MessagingService.MessageView message) {}
	record MessageDeletedPayload(UUID conversationId, UUID messageId, OffsetDateTime deletedAt, UUID deletedBy) {}
	record TypingPayload(UUID conversationId) {}
	record TypingUpdatePayload(UUID conversationId, UUID userId, boolean typing) {}
	record ReceiptPayload(UUID conversationId, long seq) {}
	record ReceiptUpdatePayload(UUID conversationId, UUID userId, long deliveredSeq, Long readSeq) {}
	record PresenceStatusPayload(String status) {}
	record PresenceUpdatePayload(UUID userId, boolean online, String status) {}

	@Override
	public void afterConnectionEstablished(WebSocketSession session) {
		Sessions.Principal principal = principal(session);
		UUID connectionId = connectionId(session);
		if (principal == null || connectionId == null) {
			return;
		}
		registry.register(session, principal, connectionId);
		registry.sendToConnection(connectionId, envelope("hello", null,
				new HelloPayload(connectionId, principal.userId(), HEARTBEAT_INTERVAL_MS)));
		presence.connect(principal.userId(), connectionId).ifPresent(nextStatus -> {
			if (privacy.showsOnlineStatus(principal.userId())) {
				broadcastPresence(principal.userId(), nextStatus);
			}
		});
	}

	@Override
	protected void handleTextMessage(WebSocketSession session, TextMessage message) {
		Sessions.Principal principal = principal(session);
		UUID connectionId = connectionId(session);
		if (principal == null || connectionId == null) {
			return;
		}
		registry.touch(connectionId);
		InboundFrame frame;
		try {
			frame = json.readValue(message.getPayload(), InboundFrame.class);
		}
		catch (JacksonException ex) {
			sendError(connectionId, null, "invalid_frame", "Malformed WebSocket message.");
			return;
		}
		if (frame == null || frame.type() == null) {
			sendError(connectionId, null, "invalid_frame", "Message type is required.");
			return;
		}
		try {
			switch (frame.type()) {
				case "ping" -> {
					presence.heartbeat(principal.userId(), connectionId);
					registry.sendToConnection(connectionId, envelope("pong", frame.requestId(), Map.of()));
				}
				case "message.send" -> handleSend(principal, connectionId, frame);
				case "message.edit" -> handleEdit(principal, frame);
				case "message.delete" -> handleDelete(principal, frame);
				case "typing.start" -> handleTyping(principal, frame, true);
				case "typing.stop" -> handleTyping(principal, frame, false);
				case "receipt.delivered" -> handleReceipt(principal, frame, false);
				case "receipt.read" -> handleReceipt(principal, frame, true);
				case "presence.status" -> handlePresenceStatus(principal, connectionId, frame);
				default -> sendError(connectionId, frame.requestId(), "unsupported_type", "Unsupported message type.");
			}
		}
		catch (ApiProblem ex) {
			String code = String.valueOf(ex.getBody().getProperties() != null
					? ex.getBody().getProperties().getOrDefault("code", "request_failed")
					: "request_failed");
			sendError(connectionId, frame.requestId(), code, ex.getBody().getDetail());
		}
		catch (JacksonException ex) {
			sendError(connectionId, frame.requestId(), "invalid_payload", "Invalid frame payload.");
		}
		catch (RuntimeException ex) {
			LOG.warn("WebSocket handler error type={}", frame.type(), ex);
			sendError(connectionId, frame.requestId(), "internal_error", "Unable to process request.");
		}
	}

	@Override
	public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
		Sessions.Principal principal = principal(session);
		UUID connectionId = connectionId(session);
		if (principal == null || connectionId == null) {
			return;
		}
		registry.unregister(connectionId);
		presence.disconnect(principal.userId(), connectionId).ifPresent(nextStatus -> {
			if (privacy.showsOnlineStatus(principal.userId())) {
				broadcastPresence(principal.userId(), nextStatus);
			}
		});
	}

	@EventListener
	void onPrivacyPresenceChanged(PrivacyService.PrivacyPresenceChanged event) {
		String effective = presence.currentEffectiveStatus(event.userId());
		if (!PresenceService.STATUS_OFFLINE.equals(effective)) {
			broadcastPresence(event.userId(),
					event.showOnlineStatus() ? effective : PresenceService.STATUS_OFFLINE);
		}
	}

	@EventListener
	void onReceiptEvent(MessagingService.ReceiptEvent event) {
		registry.sendToUser(event.actorId(), envelope("receipt.update", null,
				new ReceiptUpdatePayload(event.conversationId(), event.actorId(),
						event.deliveredSeq(), event.ownReadSeq())));
		for (MessagingService.RecipientReceipt recipient : event.recipients()) {
			registry.sendToUser(recipient.userId(), envelope("receipt.update", null,
					new ReceiptUpdatePayload(event.conversationId(), event.actorId(),
							recipient.deliveredSeq(), recipient.visibleReadSeq())));
		}
	}

	@EventListener
	void onMessageUpdated(MessagingService.MessageUpdatedEvent event) {
		registry.sendToUsers(event.recipientUserIds(),
				envelope("message.updated", null, new MessageUpdatedPayload(event.message())));
	}

	@EventListener
	void onMessageDeleted(MessagingService.MessageDeletedEvent event) {
		registry.sendToUsers(event.recipientUserIds(),
				envelope("message.deleted", null,
						new MessageDeletedPayload(event.conversationId(), event.messageId(),
								event.deletedAt(), event.deletedBy())));
	}

	@EventListener
	void onGroupEvent(GroupEvent event) {
		switch (event) {
			case GroupEvent.GroupUpdated e ->
				registry.sendToUsers(e.recipientUserIds(), envelope("group.updated", null,
						Map.of("conversationId", e.conversationId())));
			case GroupEvent.MemberJoined e ->
				registry.sendToUsers(e.recipientUserIds(), envelope("group.member.joined", null,
						Map.of("conversationId", e.conversationId(), "userId", e.userId())));
			case GroupEvent.MemberRemoved e ->
				registry.sendToUsers(e.recipientUserIds(), envelope("group.member.removed", null,
						Map.of("conversationId", e.conversationId(), "userId", e.userId(), "actorId", e.actorId())));
			case GroupEvent.MemberRoleUpdated e ->
				registry.sendToUsers(e.recipientUserIds(), envelope("group.member.role_updated", null,
						Map.of("conversationId", e.conversationId(), "userId", e.userId(), "role", e.role())));
			case GroupEvent.GroupDissolved e ->
				registry.sendToUsers(e.recipientUserIds(), envelope("group.dissolved", null,
						Map.of("conversationId", e.conversationId(), "dissolvedAt", e.dissolvedAt())));
		}
	}

	@EventListener
	void onSocialEvent(SocialEvent event) {
		switch (event) {
			case SocialEvent.FriendRequestReceived e ->
				registry.sendToUser(e.recipientId(), envelope("social.friend_request.received", null, e.request()));
			case SocialEvent.FriendRequestAccepted e -> {
				var payload = Map.of("requestId", e.requestId(), "accepterId", e.accepterId(),
						"requesterId", e.requesterId());
				registry.sendToUsers(List.of(e.accepterId(), e.requesterId()),
						envelope("social.friend_request.accepted", null, payload));
			}
			case SocialEvent.FriendRequestRejected e ->
				registry.sendToUser(e.senderId(), envelope("social.friend_request.rejected", null,
						Map.of("requestId", e.requestId())));
			case SocialEvent.FriendRequestCancelled e ->
				registry.sendToUser(e.recipientId(), envelope("social.friend_request.cancelled", null,
						Map.of("requestId", e.requestId())));
			case SocialEvent.FriendRemoved e ->
				registry.sendToUsers(List.of(e.actorId(), e.peerId()), envelope("social.friend.removed", null,
						Map.of("actorId", e.actorId(), "peerId", e.peerId())));
			case SocialEvent.RelationshipUpdated e ->
				registry.sendToUser(e.affectedUserId(), envelope("social.relationship.updated", null,
						Map.of("peerUserId", e.peerUserId())));
		}
	}

	private void handleSend(Sessions.Principal principal, UUID connectionId, InboundFrame frame)
			throws JacksonException {
		SendPayload payload = decodePayload(frame.payload(), SendPayload.class);
		var result = messaging.sendMessage(principal.userId(), payload.conversationId(),
				payload.clientMessageId(), payload.body(), payload.attachmentIds());
		registry.sendToConnection(connectionId, envelope("message.ack", frame.requestId(),
				new MessageAckPayload(payload.clientMessageId(), result.duplicate(), result.message())));
		if (!result.duplicate()) {
			var push = envelope("message.new", null, new MessageNewPayload(result.message()));
			registry.sendToUserExcept(principal.userId(), connectionId, push);
			registry.sendToUsers(result.recipientUserIds(), push);
		}
	}

	private void handleEdit(Sessions.Principal principal, InboundFrame frame) throws JacksonException {
		EditPayload payload = decodePayload(frame.payload(), EditPayload.class);
		messaging.editMessage(principal.userId(), payload.conversationId(), payload.messageId(), payload.body());
	}

	private void handleDelete(Sessions.Principal principal, InboundFrame frame) throws JacksonException {
		DeletePayload payload = decodePayload(frame.payload(), DeletePayload.class);
		messaging.deleteMessage(principal.userId(), payload.conversationId(), payload.messageId());
	}

	private void handleTyping(Sessions.Principal principal, InboundFrame frame, boolean typing)
			throws JacksonException {
		TypingPayload payload = decodePayload(frame.payload(), TypingPayload.class);
		List<UUID> recipients = messaging.recipientsForTyping(principal.userId(), payload.conversationId());
		if (!recipients.isEmpty()) {
			registry.sendToUsers(recipients, envelope("typing.update", null,
					new TypingUpdatePayload(payload.conversationId(), principal.userId(), typing)));
		}
	}

	private void handleReceipt(Sessions.Principal principal, InboundFrame frame, boolean read)
			throws JacksonException {
		ReceiptPayload payload = decodePayload(frame.payload(), ReceiptPayload.class);
		if (read) {
			messaging.markRead(principal.userId(), payload.conversationId(), payload.seq());
		}
		else {
			messaging.markDelivered(principal.userId(), payload.conversationId(), payload.seq());
		}
	}

	private void handlePresenceStatus(Sessions.Principal principal, UUID connectionId, InboundFrame frame)
			throws JacksonException {
		PresenceStatusPayload payload = decodePayload(frame.payload(), PresenceStatusPayload.class);
		String status = payload.status();
		if (!PresenceService.STATUS_ONLINE.equals(status) && !PresenceService.STATUS_AWAY.equals(status)) {
			throw ApiProblem.field("status", "Status must be 'online' or 'away'.");
		}
		presence.setStatus(principal.userId(), connectionId, status).ifPresent(nextStatus -> {
			if (privacy.showsOnlineStatus(principal.userId())) {
				broadcastPresence(principal.userId(), nextStatus);
			}
		});
	}

	private void broadcastPresence(UUID userId, String status) {
		List<UUID> friends = social.friendIds(userId);
		if (!friends.isEmpty()) {
			boolean online = !PresenceService.STATUS_OFFLINE.equals(status);
			registry.sendToUsers(friends, envelope("presence.update", null,
					new PresenceUpdatePayload(userId, online, status)));
		}
	}

	private void sendError(UUID connectionId, String requestId, String code, String detail) {
		registry.sendToConnection(connectionId, envelope("error", requestId, new ErrorPayload(code, detail)));
	}

	private <T> T decodePayload(JsonNode node, Class<T> type) throws JacksonException {
		if (node == null || node.isNull()) {
			throw ApiProblem.field("payload", "Payload is required.");
		}
		return json.treeToValue(node, type);
	}

	private WsEnvelope envelope(String type, String requestId, Object payload) {
		return new WsEnvelope(type, requestId, OffsetDateTime.now(clock), payload);
	}

	private static Sessions.Principal principal(WebSocketSession session) {
		return (Sessions.Principal) session.getAttributes().get(WsHandshakeInterceptor.ATTR_PRINCIPAL);
	}

	private static UUID connectionId(WebSocketSession session) {
		return (UUID) session.getAttributes().get(WsHandshakeInterceptor.ATTR_CONNECTION_ID);
	}
}
