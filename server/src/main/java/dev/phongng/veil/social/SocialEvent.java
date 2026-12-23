package dev.phongng.veil.social;

import java.util.UUID;

public sealed interface SocialEvent {
	record FriendRequestReceived(UUID senderId, UUID recipientId, SocialService.FriendRequestView incomingRequest,
			SocialService.FriendRequestView outgoingRequest) implements SocialEvent {}
	record FriendRequestAccepted(UUID accepterId, UUID requesterId, UUID requestId) implements SocialEvent {}
	record FriendRequestRejected(UUID senderId, UUID rejecterId, UUID requestId) implements SocialEvent {}
	record FriendRequestCancelled(UUID recipientId, UUID cancellerId, UUID requestId) implements SocialEvent {}
	record FriendRemoved(UUID actorId, UUID peerId) implements SocialEvent {}
	record RelationshipUpdated(UUID actorId, UUID peerUserId, boolean notifyPeer) implements SocialEvent {}
}
