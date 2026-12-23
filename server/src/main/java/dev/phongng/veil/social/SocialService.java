package dev.phongng.veil.social;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.realtime.PresenceService;

@Service
public class SocialService {
	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final ApplicationEventPublisher events;
	private final PresenceService presence;
	private final Clock clock;

	public SocialService(JdbcClient db, TransactionTemplate transaction,
			ApplicationEventPublisher events, PresenceService presence, Clock clock) {
		this.db = db;
		this.transaction = transaction;
		this.events = events;
		this.presence = presence;
		this.clock = clock;
	}

	public record UserSummary(UUID id, String username, String displayName, boolean hasAvatar) {}
	public record UserSearchResult(UUID id, String username, String displayName, boolean hasAvatar,
			String relationship, UUID requestId) {}
	public record FriendView(UUID id, String username, String displayName, boolean hasAvatar,
			OffsetDateTime friendsSince, boolean online, String presenceStatus) {}
	public record FriendRequestView(UUID id, UserSummary peer, OffsetDateTime createdAt) {}
	public record FriendRequestsView(List<FriendRequestView> incoming, List<FriendRequestView> outgoing) {}
	public record FriendRequestResult(String status, FriendRequestView request, FriendView friend) {}
	public record BlockedUserView(UUID id, String username, String displayName, boolean hasAvatar,
			OffsetDateTime blockedAt) {}

	public static UUID low(UUID a, UUID b) {
		return compareUnsigned(a, b) <= 0 ? a : b;
	}

	public static UUID high(UUID a, UUID b) {
		return compareUnsigned(a, b) <= 0 ? b : a;
	}

	public static int compareUnsigned(UUID a, UUID b) {
		int msb = Long.compareUnsigned(a.getMostSignificantBits(), b.getMostSignificantBits());
		return msb != 0 ? msb : Long.compareUnsigned(a.getLeastSignificantBits(), b.getLeastSignificantBits());
	}

	public boolean areFriends(UUID a, UUID b) {
		if (a.equals(b)) {
			return false;
		}
		return db.sql("SELECT 1 FROM friendships WHERE user_low = ? AND user_high = ?")
				.params(low(a, b), high(a, b)).query(Integer.class).optional().isPresent();
	}

	public boolean isBlockedEitherWay(UUID a, UUID b) {
		if (a.equals(b)) {
			return false;
		}
		return db.sql("""
				SELECT 1 FROM user_blocks
				WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
				LIMIT 1
				""").params(a, b, b, a).query(Integer.class).optional().isPresent();
	}

	public boolean canSendDirectMessage(UUID a, UUID b) {
		return areFriends(a, b) && !isBlockedEitherWay(a, b);
	}

	public List<UUID> friendIds(UUID userId) {
		return db.sql("""
				SELECT CASE WHEN user_low = ? THEN user_high ELSE user_low END
				FROM friendships WHERE user_low = ? OR user_high = ?
				""").params(userId, userId, userId).query(UUID.class).list();
	}

	public Optional<UserSummary> findUserSummary(UUID userId) {
		return db.sql("""
				SELECT u.id, u.username, u.display_name, a.user_id IS NOT NULL
				FROM users u LEFT JOIN user_avatars a ON a.user_id = u.id
				WHERE u.id = ?
				""").param(userId).query((rs, row) -> new UserSummary(
				rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getBoolean(4)))
				.optional();
	}

	public List<UserSearchResult> searchUsers(UUID currentUserId, String rawQuery, int requestedLimit) {
		String trimmed = rawQuery == null ? "" : rawQuery.strip();
		int codePoints = trimmed.codePointCount(0, trimmed.length());
		if (codePoints < 2 || codePoints > 64) {
			throw ApiProblem.field("q", "Enter 2 to 64 characters to search.");
		}
		int limit = Math.clamp(requestedLimit, 1, 20);
		String escaped = trimmed.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
		String pattern = "%" + escaped + "%";
		return db.sql("""
				SELECT u.id, u.username, u.display_name, a.user_id IS NOT NULL,
					CASE
						WHEN f.user_low IS NOT NULL THEN 'friends'
						WHEN req_in.id IS NOT NULL THEN 'incoming_request'
						WHEN req_out.id IS NOT NULL THEN 'outgoing_request'
						ELSE 'none'
					END AS rel,
					COALESCE(req_in.id, req_out.id) AS req_id
				FROM users u
				LEFT JOIN user_avatars a ON a.user_id = u.id
				LEFT JOIN user_privacy_preferences p ON p.user_id = u.id
				LEFT JOIN friendships f
					ON f.user_low = LEAST(u.id, ?) AND f.user_high = GREATEST(u.id, ?)
				LEFT JOIN friend_requests req_in
					ON req_in.sender_id = u.id AND req_in.recipient_id = ?
				LEFT JOIN friend_requests req_out
					ON req_out.sender_id = ? AND req_out.recipient_id = u.id
				WHERE u.id <> ?
					AND COALESCE(p.discoverable, TRUE) = TRUE
					AND NOT EXISTS (
						SELECT 1 FROM user_blocks b
						WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
							OR (b.blocker_id = u.id AND b.blocked_id = ?)
					)
					AND (u.username ILIKE ? ESCAPE '\\' OR u.display_name ILIKE ? ESCAPE '\\')
				ORDER BY (LOWER(u.username) = LOWER(?)) DESC, u.username ASC
				LIMIT ?
				""").params(currentUserId, currentUserId, currentUserId, currentUserId, currentUserId,
				currentUserId, currentUserId, pattern, pattern, trimmed, limit)
				.query((rs, row) -> new UserSearchResult(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getString(3),
						rs.getBoolean(4),
						rs.getString(5),
						rs.getObject(6, UUID.class)))
				.list();
	}

	public FriendRequestsView listRequests(UUID userId) {
		var incoming = db.sql("""
				SELECT r.id, u.id, u.username, u.display_name, a.user_id IS NOT NULL, r.created_at
				FROM friend_requests r
				JOIN users u ON u.id = r.sender_id
				LEFT JOIN user_avatars a ON a.user_id = u.id
				WHERE r.recipient_id = ?
				ORDER BY r.created_at DESC
				""").param(userId).query((rs, row) -> new FriendRequestView(
				rs.getObject(1, UUID.class),
				new UserSummary(rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getBoolean(5)),
				rs.getObject(6, OffsetDateTime.class))).list();
		var outgoing = db.sql("""
				SELECT r.id, u.id, u.username, u.display_name, a.user_id IS NOT NULL, r.created_at
				FROM friend_requests r
				JOIN users u ON u.id = r.recipient_id
				LEFT JOIN user_avatars a ON a.user_id = u.id
				WHERE r.sender_id = ?
				ORDER BY r.created_at DESC
				""").param(userId).query((rs, row) -> new FriendRequestView(
				rs.getObject(1, UUID.class),
				new UserSummary(rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getBoolean(5)),
				rs.getObject(6, OffsetDateTime.class))).list();
		return new FriendRequestsView(incoming, outgoing);
	}

	public FriendRequestResult sendRequest(UUID senderId, UUID targetUserId) {
		if (targetUserId == null || senderId.equals(targetUserId)) {
			throw ApiProblem.field("targetUserId", "Choose another user.");
		}
		record Outcome(FriendRequestResult result, SocialEvent event) {}
		Outcome outcome = transaction.execute(status -> {
			UserSummary target = findUserSummary(targetUserId).orElseThrow(ApiProblem::missing);
			lockPair(senderId, targetUserId);
			if (isBlockedEitherWay(senderId, targetUserId) || !allowsFriendRequests(targetUserId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_add_user",
						"You cannot send a friend request to this user.");
			}
			if (areFriends(senderId, targetUserId)) {
				throw new ApiProblem(HttpStatus.CONFLICT, "already_friends", "You are already friends.");
			}
			var now = now();
			Optional<UUID> oppositeId = db.sql("""
					SELECT id FROM friend_requests WHERE sender_id = ? AND recipient_id = ?
					""").params(targetUserId, senderId).query(UUID.class).optional();
			if (oppositeId.isPresent()) {
				UUID reqId = oppositeId.get();
				db.sql("DELETE FROM friend_requests WHERE id = ?").param(reqId).update();
				db.sql("INSERT INTO friendships (user_low, user_high, created_at) VALUES (?, ?, ?)")
						.params(low(senderId, targetUserId), high(senderId, targetUserId), now).update();
				String statusValue = presence.statusForUser(targetUserId);
				var friend = new FriendView(target.id(), target.username(), target.displayName(),
						target.hasAvatar(), now, !PresenceService.STATUS_OFFLINE.equals(statusValue), statusValue);
				return new Outcome(new FriendRequestResult("accepted", null, friend),
						new SocialEvent.FriendRequestAccepted(senderId, targetUserId, reqId));
			}
			boolean alreadySent = db.sql("""
					SELECT 1 FROM friend_requests WHERE sender_id = ? AND recipient_id = ?
					""").params(senderId, targetUserId).query(Integer.class).optional().isPresent();
			if (alreadySent) {
				throw new ApiProblem(HttpStatus.CONFLICT, "request_already_sent",
						"A friend request is already pending.");
			}
			UUID reqId = UUID.randomUUID();
			db.sql("INSERT INTO friend_requests (id, sender_id, recipient_id, created_at) VALUES (?, ?, ?, ?)")
					.params(reqId, senderId, targetUserId, now).update();
			UserSummary sender = findUserSummary(senderId).orElseThrow(ApiProblem::missing);
			var outgoingView = new FriendRequestView(reqId, target, now);
			var incomingView = new FriendRequestView(reqId, sender, now);
			return new Outcome(new FriendRequestResult("pending", outgoingView, null),
					new SocialEvent.FriendRequestReceived(senderId, targetUserId, incomingView, outgoingView));
		});
		if (outcome != null && outcome.event() != null) {
			events.publishEvent(outcome.event());
		}
		return outcome.result();
	}

	public FriendView acceptRequest(UUID userId, UUID requestId) {
		record Outcome(FriendView friend, SocialEvent event) {}
		Outcome outcome = transaction.execute(status -> {
			UUID senderId = db.sql("""
					SELECT sender_id FROM friend_requests WHERE id = ? AND recipient_id = ?
					""").params(requestId, userId).query(UUID.class).optional().orElseThrow(ApiProblem::missing);
			lockPair(userId, senderId);
			int deleted = db.sql("DELETE FROM friend_requests WHERE id = ? AND recipient_id = ?")
					.params(requestId, userId).update();
			if (deleted == 0) {
				throw ApiProblem.missing();
			}
			if (isBlockedEitherWay(userId, senderId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_add_user",
						"You cannot accept a friend request from this user.");
			}
			var now = now();
			db.sql("""
					INSERT INTO friendships (user_low, user_high, created_at) VALUES (?, ?, ?)
					ON CONFLICT DO NOTHING
					""").params(low(userId, senderId), high(userId, senderId), now).update();
			UserSummary peer = findUserSummary(senderId).orElseThrow(ApiProblem::missing);
			String statusValue = presence.statusForUser(senderId);
			var view = new FriendView(peer.id(), peer.username(), peer.displayName(),
					peer.hasAvatar(), now, !PresenceService.STATUS_OFFLINE.equals(statusValue), statusValue);
			return new Outcome(view, new SocialEvent.FriendRequestAccepted(userId, senderId, requestId));
		});
		if (outcome != null) {
			events.publishEvent(outcome.event());
			return outcome.friend();
		}
		throw ApiProblem.missing();
	}

	public void rejectRequest(UUID userId, UUID requestId) {
		UUID senderId = transaction.execute(status -> {
			UUID sender = db.sql("""
					SELECT sender_id FROM friend_requests WHERE id = ? AND recipient_id = ?
					""").params(requestId, userId).query(UUID.class).optional().orElseThrow(ApiProblem::missing);
			db.sql("DELETE FROM friend_requests WHERE id = ? AND recipient_id = ?")
					.params(requestId, userId).update();
			return sender;
		});
		if (senderId != null) {
			events.publishEvent(new SocialEvent.FriendRequestRejected(senderId, userId, requestId));
		}
	}

	public void cancelRequest(UUID userId, UUID requestId) {
		UUID recipientId = transaction.execute(status -> {
			UUID recipient = db.sql("""
					SELECT recipient_id FROM friend_requests WHERE id = ? AND sender_id = ?
					""").params(requestId, userId).query(UUID.class).optional().orElseThrow(ApiProblem::missing);
			db.sql("DELETE FROM friend_requests WHERE id = ? AND sender_id = ?")
					.params(requestId, userId).update();
			return recipient;
		});
		if (recipientId != null) {
			events.publishEvent(new SocialEvent.FriendRequestCancelled(recipientId, userId, requestId));
		}
	}

	public List<FriendView> listFriends(UUID userId) {
		record Row(UUID id, String username, String displayName, boolean hasAvatar, OffsetDateTime since) {}
		List<Row> rows = db.sql("""
				SELECT u.id, u.username, u.display_name, a.user_id IS NOT NULL, f.created_at
				FROM friendships f
				JOIN users u ON u.id = CASE WHEN f.user_low = ? THEN f.user_high ELSE f.user_low END
				LEFT JOIN user_avatars a ON a.user_id = u.id
				WHERE f.user_low = ? OR f.user_high = ?
				ORDER BY LOWER(u.display_name) ASC, u.username ASC
				""").params(userId, userId, userId)
				.query((rs, row) -> new Row(rs.getObject(1, UUID.class), rs.getString(2),
						rs.getString(3), rs.getBoolean(4), rs.getObject(5, OffsetDateTime.class)))
				.list();
		Map<UUID, String> statuses = presence.presenceStatuses(rows.stream().map(Row::id).toList());
		return rows.stream().map(r -> {
			String presenceStatus = statuses.getOrDefault(r.id(), PresenceService.STATUS_OFFLINE);
			return new FriendView(r.id(), r.username(), r.displayName(), r.hasAvatar(), r.since(),
					!PresenceService.STATUS_OFFLINE.equals(presenceStatus), presenceStatus);
		}).toList();
	}

	public void removeFriend(UUID userId, UUID targetUserId) {
		if (targetUserId == null || userId.equals(targetUserId)) {
			throw ApiProblem.missing();
		}
		int deleted = db.sql("DELETE FROM friendships WHERE user_low = ? AND user_high = ?")
				.params(low(userId, targetUserId), high(userId, targetUserId)).update();
		if (deleted == 0) {
			throw ApiProblem.missing();
		}
		events.publishEvent(new SocialEvent.FriendRemoved(userId, targetUserId));
	}

	public List<BlockedUserView> listBlocks(UUID userId) {
		return db.sql("""
				SELECT u.id, u.username, u.display_name, a.user_id IS NOT NULL, b.created_at
				FROM user_blocks b
				JOIN users u ON u.id = b.blocked_id
				LEFT JOIN user_avatars a ON a.user_id = u.id
				WHERE b.blocker_id = ?
				ORDER BY b.created_at DESC
				""").param(userId).query((rs, row) -> new BlockedUserView(
				rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
				rs.getBoolean(4), rs.getObject(5, OffsetDateTime.class))).list();
	}

	public void blockUser(UUID blockerId, UUID targetUserId) {
		if (targetUserId == null || blockerId.equals(targetUserId)) {
			throw ApiProblem.field("userId", "You cannot block yourself.");
		}
		boolean affectedPeer = Boolean.TRUE.equals(transaction.execute(status -> {
			if (findUserSummary(targetUserId).isEmpty()) {
				throw ApiProblem.missing();
			}
			lockPair(blockerId, targetUserId);
			db.sql("""
					INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)
					ON CONFLICT DO NOTHING
					""").params(blockerId, targetUserId, now()).update();
			int removedFriend = db.sql("DELETE FROM friendships WHERE user_low = ? AND user_high = ?")
					.params(low(blockerId, targetUserId), high(blockerId, targetUserId)).update();
			int removedReqs = db.sql("""
					DELETE FROM friend_requests
					WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
					""").params(blockerId, targetUserId, targetUserId, blockerId).update();
			return removedFriend > 0 || removedReqs > 0;
		}));
		events.publishEvent(new SocialEvent.RelationshipUpdated(blockerId, targetUserId, affectedPeer));
	}

	public void unblockUser(UUID blockerId, UUID targetUserId) {
		int deleted = db.sql("DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?")
				.params(blockerId, targetUserId).update();
		if (deleted > 0) {
			events.publishEvent(new SocialEvent.RelationshipUpdated(blockerId, targetUserId, false));
		}
	}

	private boolean allowsFriendRequests(UUID userId) {
		return db.sql("SELECT allow_friend_requests FROM user_privacy_preferences WHERE user_id = ?")
				.param(userId).query(Boolean.class).optional().orElse(true);
	}

	private void lockPair(UUID a, UUID b) {
		String key = "social:" + low(a, b) + ":" + high(a, b);
		db.sql("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))").param(key).query(Object.class).optional();
	}

	private OffsetDateTime now() {
		return OffsetDateTime.now(clock);
	}
}
