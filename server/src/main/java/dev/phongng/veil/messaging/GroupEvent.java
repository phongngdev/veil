package dev.phongng.veil.messaging;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public sealed interface GroupEvent {
	record GroupUpdated(UUID conversationId, List<UUID> recipientUserIds) implements GroupEvent {}

	record MemberJoined(UUID conversationId, UUID userId, List<UUID> recipientUserIds) implements GroupEvent {}

	record MemberRemoved(UUID conversationId, UUID userId, UUID actorId,
			List<UUID> recipientUserIds) implements GroupEvent {}

	record MemberRoleUpdated(UUID conversationId, UUID userId, String role,
			List<UUID> recipientUserIds) implements GroupEvent {}

	record GroupDissolved(UUID conversationId, OffsetDateTime dissolvedAt,
			List<UUID> recipientUserIds) implements GroupEvent {}
}
