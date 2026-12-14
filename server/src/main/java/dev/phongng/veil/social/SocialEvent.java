package dev.phongng.veil.social;

import java.util.UUID;

public sealed interface SocialEvent {
	record FriendRequestReceived(UUID recipientId, SocialService.FriendRequestView request) implements SocialEvent {}
	record FriendRequestAccepted(UUID accepterId, UUID requesterId, UUID requestId) implements SocialEvent {}
	record FriendRequestRejected(UUID senderId, UUID requestId) implements SocialEvent {}
	record FriendRequestCancelled(UUID recipientId, UUID requestId) implements SocialEvent {}
	record FriendRemoved(UUID actorId, UUID peerId) implements SocialEvent {}
	record RelationshipUpdated(UUID affectedUserId, UUID peerUserId) implements SocialEvent {}
}
