package dev.phongng.veil.realtime;

import java.time.Clock;
import java.time.Duration;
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
import dev.phongng.veil.calls.CallEvent;
import dev.phongng.veil.calls.CallService;
import dev.phongng.veil.e2ee.E2eeService;
import dev.phongng.veil.messaging.GroupEvent;
import dev.phongng.veil.messaging.MessagingService;
import dev.phongng.veil.security.RateLimitProperties;
import dev.phongng.veil.security.RateLimiter;
import dev.phongng.veil.security.SecurityAuditLogger;
import dev.phongng.veil.social.SocialEvent;
import dev.phongng.veil.social.SocialService;
import dev.phongng.veil.users.Accounts;
import dev.phongng.veil.users.NotificationPreferencesService;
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
	private final CallService calls;
	private final RateLimiter rateLimiter;
	private final RateLimitProperties rateLimitProperties;
	private final SecurityAuditLogger audit;
	private final ObjectMapper json;
	private final Clock clock;

	VeilWebSocketHandler(WsSessionRegistry registry, PresenceService presence, SocialService social,
			MessagingService messaging, PrivacyService privacy, CallService calls,
			RateLimiter rateLimiter, RateLimitProperties rateLimitProperties,
			SecurityAuditLogger audit, ObjectMapper json, Clock clock) {
		this.registry = registry;
		this.presence = presence;
		this.social = social;
		this.messaging = messaging;
		this.privacy = privacy;
		this.calls = calls;
		this.rateLimiter = rateLimiter;
		this.rateLimitProperties = rateLimitProperties;
		this.audit = audit;
		this.json = json;
		this.clock = clock;
	}

	record InboundFrame(String type, String requestId, JsonNode payload) {}
	record HelloPayload(UUID connectionId, UUID userId, long heartbeatIntervalMs) {}
	record ErrorPayload(String code, String detail) {}
	record SendPayload(UUID conversationId, UUID clientMessageId, String body, List<UUID> attachmentIds,
			UUID replyToMessageId, Integer encryptionVersion, String ciphertext, String nonce,
			UUID senderKeyId, UUID recipientKeyId) {}
	record EditPayload(UUID conversationId, UUID messageId, String body,
			Integer encryptionVersion, String ciphertext, String nonce,
			UUID senderKeyId, UUID recipientKeyId) {}
	record DeletePayload(UUID conversationId, UUID messageId) {}
	record ReactPayload(UUID conversationId, UUID messageId, String emoji) {}
	record MessageAckPayload(UUID clientMessageId, boolean duplicate, MessagingService.MessageView message) {}
	record MessageNewPayload(MessagingService.MessageView message) {}
	record MessageUpdatedPayload(MessagingService.MessageView message) {}
	record MessageDeletedPayload(UUID conversationId, UUID messageId, OffsetDateTime deletedAt, UUID deletedBy) {}
	record MessageReactionsUpdatedPayload(UUID conversationId, UUID messageId,
			List<MessagingService.ReactionSummaryView> reactions) {}
	record TypingPayload(UUID conversationId) {}
	record TypingUpdatePayload(UUID conversationId, UUID userId, boolean typing) {}
	record ReceiptPayload(UUID conversationId, long seq) {}
	record ReceiptUpdatePayload(UUID conversationId, UUID userId, long deliveredSeq, Long readSeq) {}
	record PresenceStatusPayload(String status) {}
	record PresenceUpdatePayload(UUID userId, boolean online, String status) {}
	record CallInvitePayload(UUID conversationId, String mediaType) {}
	record CallIdPayload(UUID callId) {}
	record CallOfferPayload(UUID callId, String sdp, Boolean iceRestart) {}
	record CallAnswerPayload(UUID callId, String sdp) {}
	record CallIcePayload(UUID callId, String candidate, String sdpMid, Integer sdpMLineIndex) {}
	record CallMediaStatePayload(UUID callId, boolean audioMuted, boolean videoEnabled, boolean screenSharing) {}
	record CallRingingPayload(UUID callId, UUID conversationId, UUID calleeId, String mediaType) {}
	record CallIncomingPayload(UUID callId, UUID conversationId, SocialService.UserSummary caller,
			String mediaType, OffsetDateTime createdAt) {}
	record CallOfferRelayPayload(UUID callId, String sdp, boolean iceRestart) {}
	record CallAnswerRelayPayload(UUID callId, String sdp) {}
	record CallIceRelayPayload(UUID callId, String candidate, String sdpMid, Integer sdpMLineIndex) {}
	record CallMediaStateRelayPayload(UUID callId, boolean audioMuted, boolean videoEnabled, boolean screenSharing) {}
	record CallEndedPayload(UUID callId, UUID conversationId, String reason, Integer durationSeconds) {}

	@Override
	public void afterConnectionEstablished(WebSocketSession session) {
		Sessions.Principal principal = principal(session);
		UUID connectionId = connectionId(session);
		if (principal == null || connectionId == null) {
			return;
		}
		if (!registry.tryRegister(session, principal, connectionId, rateLimitProperties.getWsMaxConnectionsPerUser())) {
			audit.wsConnectionLimitExceeded(principal.userId(), registry.countForUser(principal.userId()));
			registry.closeQuietly(session, WsSessionRegistry.CLOSE_TOO_MANY_CONNECTIONS);
			return;
		}
		registry.sendToConnection(connectionId, envelope("hello", null,
				new HelloPayload(connectionId, principal.userId(), HEARTBEAT_INTERVAL_MS)));
		presence.connect(principal.userId(), connectionId).ifPresent(nextStatus -> {
			if (privacy.showsOnlineStatus(principal.userId())) {
				broadcastPresence(principal.userId(), nextStatus);
			}
		});
		calls.onConnectionEstablished(principal.userId(), connectionId);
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
		if (!allowFrame(principal.userId(), connectionId, frame)) {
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
				case "message.react" -> handleReact(principal, frame);
				case "typing.start" -> handleTyping(principal, frame, true);
				case "typing.stop" -> handleTyping(principal, frame, false);
				case "receipt.delivered" -> handleReceipt(principal, frame, false);
				case "receipt.read" -> handleReceipt(principal, frame, true);
				case "presence.status" -> handlePresenceStatus(principal, connectionId, frame);
				case "call.invite" -> handleCallInvite(principal, connectionId, frame);
				case "call.accept" -> handleCallAccept(principal, connectionId, frame);
				case "call.reject" -> handleCallReject(principal, frame);
				case "call.cancel" -> handleCallCancel(principal, frame);
				case "call.hangup" -> handleCallHangup(principal, frame);
				case "call.offer" -> handleCallOffer(principal, connectionId, frame);
				case "call.answer" -> handleCallAnswer(principal, connectionId, frame);
				case "call.ice" -> handleCallIce(principal, connectionId, frame);
				case "call.media_state" -> handleCallMediaState(principal, connectionId, frame);
				case "call.resume" -> handleCallResume(principal, connectionId, frame);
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
		calls.onConnectionClosed(principal.userId(), connectionId);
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
	void onReactionsUpdated(MessagingService.ReactionsUpdatedEvent event) {
		registry.sendToUsers(event.recipientUserIds(),
				envelope("message.reactions.updated", null,
						new MessageReactionsUpdatedPayload(event.conversationId(), event.messageId(),
								event.reactions())));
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
	void onConversationCreated(MessagingService.ConversationCreatedEvent event) {
		registry.sendToUsers(event.recipientUserIds(),
				envelope("conversation.created", null, Map.of("conversationId", event.conversationId())));
	}

	@EventListener
	void onConversationE2eeUpdated(E2eeService.ConversationE2eeUpdatedEvent event) {
		registry.sendToUsers(event.recipientUserIds(),
				envelope("conversation.e2ee.updated", null,
						Map.of("conversationId", event.conversationId(), "e2eeEnabled", event.e2eeEnabled())));
	}

	@EventListener
	void onConversationNotificationUpdated(MessagingService.ConversationNotificationUpdatedEvent event) {
		registry.sendToUser(event.userId(),
				envelope("conversation.notification.updated", null,
						Map.of("conversationId", event.conversationId(), "muted", event.muted())));
	}

	@EventListener
	void onPreferencesUpdated(NotificationPreferencesService.PreferencesUpdated event) {
		registry.sendToUser(event.userId(),
				envelope("preferences.updated", null, Map.of("scope", event.scope())));
	}

	@EventListener
	void onProfileUpdated(Accounts.ProfileUpdated event) {
		registry.sendToUser(event.userId(),
				envelope("profile.updated", null, Map.of("userId", event.userId())));
	}

	@EventListener
	void onSocialEvent(SocialEvent event) {
		switch (event) {
			case SocialEvent.FriendRequestReceived e -> {
				registry.sendToUser(e.recipientId(),
						envelope("social.friend_request.received", null, e.incomingRequest()));
				registry.sendToUser(e.senderId(),
						envelope("social.friend_request.sent", null, e.outgoingRequest()));
			}
			case SocialEvent.FriendRequestAccepted e -> {
				var payload = Map.of("requestId", e.requestId(), "accepterId", e.accepterId(),
						"requesterId", e.requesterId());
				registry.sendToUsers(List.of(e.accepterId(), e.requesterId()),
						envelope("social.friend_request.accepted", null, payload));
			}
			case SocialEvent.FriendRequestRejected e ->
				registry.sendToUsers(List.of(e.senderId(), e.rejecterId()),
						envelope("social.friend_request.rejected", null, Map.of("requestId", e.requestId())));
			case SocialEvent.FriendRequestCancelled e ->
				registry.sendToUsers(List.of(e.recipientId(), e.cancellerId()),
						envelope("social.friend_request.cancelled", null, Map.of("requestId", e.requestId())));
			case SocialEvent.FriendRemoved e ->
				registry.sendToUsers(List.of(e.actorId(), e.peerId()), envelope("social.friend.removed", null,
						Map.of("actorId", e.actorId(), "peerId", e.peerId())));
			case SocialEvent.RelationshipUpdated e -> {
				registry.sendToUser(e.actorId(), envelope("social.relationship.updated", null,
						Map.of("peerUserId", e.peerUserId())));
				if (e.notifyPeer()) {
					registry.sendToUser(e.peerUserId(), envelope("social.relationship.updated", null,
							Map.of("peerUserId", e.actorId())));
				}
			}
		}
	}

	@EventListener
	void onCallEvent(CallEvent event) {
		switch (event) {
			case CallEvent.Ringing e ->
				registry.sendToConnection(e.callerConnectionId(), envelope("call.ringing", null,
						new CallRingingPayload(e.callId(), e.conversationId(), e.calleeId(), e.mediaType())));
			case CallEvent.Incoming e -> {
				WsEnvelope msg = envelope("call.incoming", null,
						new CallIncomingPayload(e.callId(), e.conversationId(), e.caller(), e.mediaType(), e.createdAt()));
				if (e.targetConnectionId() != null) {
					registry.sendToConnection(e.targetConnectionId(), msg);
				}
				else {
					registry.sendToUser(e.targetUserId(), msg);
				}
			}
			case CallEvent.Accepted e ->
				registry.sendToConnection(e.callerConnectionId(), envelope("call.accepted", null,
						Map.of("callId", e.callId(), "conversationId", e.conversationId())));
			case CallEvent.AnsweredElsewhere e ->
				registry.sendToUserExcept(e.calleeId(), e.acceptedConnectionId(),
						envelope("call.answered_elsewhere", null, Map.of("callId", e.callId())));
			case CallEvent.Offer e ->
				registry.sendToConnection(e.targetConnectionId(), envelope("call.offer", null,
						new CallOfferRelayPayload(e.callId(), e.sdp(), e.iceRestart())));
			case CallEvent.Answer e ->
				registry.sendToConnection(e.targetConnectionId(), envelope("call.answer", null,
						new CallAnswerRelayPayload(e.callId(), e.sdp())));
			case CallEvent.IceCandidate e ->
				registry.sendToConnection(e.targetConnectionId(), envelope("call.ice", null,
						new CallIceRelayPayload(e.callId(), e.candidate(), e.sdpMid(), e.sdpMLineIndex())));
			case CallEvent.MediaState e ->
				registry.sendToConnection(e.targetConnectionId(), envelope("call.media_state", null,
						new CallMediaStateRelayPayload(e.callId(), e.audioMuted(), e.videoEnabled(), e.screenSharing())));
			case CallEvent.Ended e -> {
				WsEnvelope msg = envelope("call.ended", null,
						new CallEndedPayload(e.callId(), e.conversationId(), e.reason(), e.durationSeconds()));
				if (e.callerConnectionId() != null) {
					registry.sendToConnection(e.callerConnectionId(), msg);
				}
				else {
					registry.sendToUser(e.callerId(), msg);
				}
				if (e.calleeConnectionId() != null) {
					registry.sendToConnection(e.calleeConnectionId(), msg);
				}
				else {
					registry.sendToUser(e.calleeId(), msg);
				}
			}
			case CallEvent.CallMessageCreated e ->
				registry.sendToUsers(e.recipientUserIds(), envelope("message.new", null,
						new MessageNewPayload(e.message())));
		}
	}

	private void handleSend(Sessions.Principal principal, UUID connectionId, InboundFrame frame)
			throws JacksonException {
		SendPayload payload = decodePayload(frame.payload(), SendPayload.class);
		MessagingService.EncryptedEnvelope envelope =
				(payload.encryptionVersion() != null && payload.encryptionVersion() == 1)
						? new MessagingService.EncryptedEnvelope(1, payload.ciphertext(), payload.nonce(),
								payload.senderKeyId(), payload.recipientKeyId())
						: null;
		var result = messaging.sendMessage(principal.userId(), payload.conversationId(),
				payload.clientMessageId(), payload.body(), payload.attachmentIds(),
				payload.replyToMessageId(), envelope);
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
		MessagingService.EncryptedEnvelope envelope =
				(payload.encryptionVersion() != null && payload.encryptionVersion() == 1)
						? new MessagingService.EncryptedEnvelope(1, payload.ciphertext(), payload.nonce(),
								payload.senderKeyId(), payload.recipientKeyId())
						: null;
		messaging.editMessage(principal.userId(), payload.conversationId(), payload.messageId(),
				payload.body(), envelope);
	}

	private void handleDelete(Sessions.Principal principal, InboundFrame frame) throws JacksonException {
		DeletePayload payload = decodePayload(frame.payload(), DeletePayload.class);
		messaging.deleteMessage(principal.userId(), payload.conversationId(), payload.messageId());
	}

	private void handleReact(Sessions.Principal principal, InboundFrame frame) throws JacksonException {
		ReactPayload payload = decodePayload(frame.payload(), ReactPayload.class);
		messaging.toggleReaction(principal.userId(), payload.conversationId(), payload.messageId(), payload.emoji());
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

	private void handleCallInvite(Sessions.Principal principal, UUID connectionId, InboundFrame frame)
			throws JacksonException {
		CallInvitePayload payload = decodePayload(frame.payload(), CallInvitePayload.class);
		calls.invite(principal.userId(), connectionId, payload.conversationId(), payload.mediaType());
	}

	private void handleCallAccept(Sessions.Principal principal, UUID connectionId, InboundFrame frame)
			throws JacksonException {
		CallIdPayload payload = decodePayload(frame.payload(), CallIdPayload.class);
		calls.accept(principal.userId(), connectionId, payload.callId());
	}

	private void handleCallReject(Sessions.Principal principal, InboundFrame frame) throws JacksonException {
		CallIdPayload payload = decodePayload(frame.payload(), CallIdPayload.class);
		calls.reject(principal.userId(), payload.callId());
	}

	private void handleCallCancel(Sessions.Principal principal, InboundFrame frame) throws JacksonException {
		CallIdPayload payload = decodePayload(frame.payload(), CallIdPayload.class);
		calls.cancel(principal.userId(), payload.callId());
	}

	private void handleCallHangup(Sessions.Principal principal, InboundFrame frame) throws JacksonException {
		CallIdPayload payload = decodePayload(frame.payload(), CallIdPayload.class);
		calls.hangup(principal.userId(), payload.callId());
	}

	private void handleCallOffer(Sessions.Principal principal, UUID connectionId, InboundFrame frame)
			throws JacksonException {
		CallOfferPayload payload = decodePayload(frame.payload(), CallOfferPayload.class);
		calls.relayOffer(principal.userId(), connectionId, payload.callId(), payload.sdp(),
				Boolean.TRUE.equals(payload.iceRestart()));
	}

	private void handleCallAnswer(Sessions.Principal principal, UUID connectionId, InboundFrame frame)
			throws JacksonException {
		CallAnswerPayload payload = decodePayload(frame.payload(), CallAnswerPayload.class);
		calls.relayAnswer(principal.userId(), connectionId, payload.callId(), payload.sdp());
	}

	private void handleCallIce(Sessions.Principal principal, UUID connectionId, InboundFrame frame)
			throws JacksonException {
		CallIcePayload payload = decodePayload(frame.payload(), CallIcePayload.class);
		calls.relayIce(principal.userId(), connectionId, payload.callId(), payload.candidate(),
				payload.sdpMid(), payload.sdpMLineIndex());
	}

	private void handleCallMediaState(Sessions.Principal principal, UUID connectionId, InboundFrame frame)
			throws JacksonException {
		CallMediaStatePayload payload = decodePayload(frame.payload(), CallMediaStatePayload.class);
		calls.relayMediaState(principal.userId(), connectionId, payload.callId(),
				payload.audioMuted(), payload.videoEnabled(), payload.screenSharing());
	}

	private void handleCallResume(Sessions.Principal principal, UUID connectionId, InboundFrame frame)
			throws JacksonException {
		CallIdPayload payload = decodePayload(frame.payload(), CallIdPayload.class);
		calls.resume(principal.userId(), connectionId, payload.callId());
	}

	private void broadcastPresence(UUID userId, String status) {
		List<UUID> friends = social.friendIds(userId);
		if (!friends.isEmpty()) {
			boolean online = !PresenceService.STATUS_OFFLINE.equals(status);
			registry.sendToUsers(friends, envelope("presence.update", null,
					new PresenceUpdatePayload(userId, online, status)));
		}
	}

	private boolean allowFrame(UUID userId, UUID connectionId, InboundFrame frame) {
		String bucket;
		long limit;
		switch (frame.type()) {
			case "message.send", "message.edit", "message.delete" -> {
				bucket = "msg";
				limit = rateLimitProperties.getWsMessage();
			}
			case "message.react" -> {
				bucket = "react";
				limit = rateLimitProperties.getWsReaction();
			}
			case "typing.start", "typing.stop" -> {
				bucket = "typing";
				limit = rateLimitProperties.getWsTyping();
			}
			case "call.invite" -> {
				bucket = "call_inv";
				limit = rateLimitProperties.getWsCallInvite();
			}
			case "call.offer", "call.answer", "call.ice" -> {
				bucket = "call_sig";
				limit = rateLimitProperties.getWsCallSignal();
			}
			default -> {
				return true;
			}
		}
		RateLimiter.Decision decision = rateLimiter.check(
				"veil:rl:ws:" + bucket + ":" + userId, limit, Duration.ofMinutes(1), false);
		if (!decision.allowed()) {
			audit.rateLimited("ws_" + bucket, userId.toString(), decision.retryAfterSeconds());
			registry.sendToConnection(connectionId, envelope("error", frame.requestId(), Map.of(
					"code", "rate_limited",
					"detail", "Too many requests. Please slow down.",
					"retryAfterSeconds", decision.retryAfterSeconds())));
			return false;
		}
		return true;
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
