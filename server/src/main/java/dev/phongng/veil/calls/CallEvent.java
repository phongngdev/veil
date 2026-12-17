package dev.phongng.veil.calls;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import dev.phongng.veil.messaging.MessagingService;
import dev.phongng.veil.social.SocialService;

public sealed interface CallEvent {
	record Ringing(UUID callerConnectionId, UUID callId, UUID conversationId, UUID calleeId, String mediaType)
			implements CallEvent {}

	record Incoming(UUID targetUserId, UUID targetConnectionId, UUID callId, UUID conversationId,
			SocialService.UserSummary caller, String mediaType, OffsetDateTime createdAt)
			implements CallEvent {}

	record Accepted(UUID callerConnectionId, UUID callId, UUID conversationId) implements CallEvent {}

	record AnsweredElsewhere(UUID calleeId, UUID acceptedConnectionId, UUID callId) implements CallEvent {}

	record Offer(UUID targetConnectionId, UUID callId, String sdp, boolean iceRestart) implements CallEvent {}

	record Answer(UUID targetConnectionId, UUID callId, String sdp) implements CallEvent {}

	record IceCandidate(UUID targetConnectionId, UUID callId, String candidate, String sdpMid,
			Integer sdpMLineIndex) implements CallEvent {}

	record MediaState(UUID targetConnectionId, UUID callId, boolean audioMuted, boolean videoEnabled,
			boolean screenSharing) implements CallEvent {}

	record Ended(UUID callerId, UUID callerConnectionId, UUID calleeId, UUID calleeConnectionId,
			UUID callId, UUID conversationId, String reason, Integer durationSeconds)
			implements CallEvent {}

	record CallMessageCreated(List<UUID> recipientUserIds, MessagingService.MessageView message)
			implements CallEvent {}
}
