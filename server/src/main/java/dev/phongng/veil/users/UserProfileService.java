package dev.phongng.veil.users;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.realtime.PresenceService;
import dev.phongng.veil.social.SocialService;

@Service
public class UserProfileService {
	private static final int MUTUAL_LIMIT = 20;

	private final JdbcClient db;
	private final SocialService social;
	private final PrivacyService privacy;
	private final PresenceService presence;
	private final Banners banners;

	public UserProfileService(JdbcClient db, SocialService social, PrivacyService privacy,
			PresenceService presence, Banners banners) {
		this.db = db;
		this.social = social;
		this.privacy = privacy;
		this.presence = presence;
		this.banners = banners;
	}

	public record MutualGroup(UUID id, String title, int memberCount) {}

	public record PublicProfile(
			UUID id,
			String username,
			String displayName,
			String bio,
			String statusText,
			boolean hasAvatar,
			boolean hasBanner,
			OffsetDateTime createdAt,
			boolean self,
			String relationship,
			UUID requestId,
			OffsetDateTime friendsSince,
			boolean online,
			String presenceStatus,
			List<SocialService.UserSummary> mutualFriends,
			int mutualFriendCount,
			List<MutualGroup> mutualGroups,
			int mutualGroupCount) {}

	private record UserRow(
			UUID id,
			String username,
			String displayName,
			String bio,
			String statusText,
			boolean hasAvatar,
			boolean hasBanner,
			OffsetDateTime createdAt) {}

	private record RelRow(String relationship, UUID requestId, OffsetDateTime friendsSince) {}

	public PublicProfile getByUsername(UUID viewerId, String rawUsername) {
		String username = Accounts.normalize(rawUsername);
		if (username.isEmpty()) {
			throw ApiProblem.missing();
		}
		UUID targetId = db.sql("SELECT id FROM users WHERE username = ?")
				.param(username).query(UUID.class).optional().orElseThrow(ApiProblem::missing);
		return getById(viewerId, targetId);
	}

	public PublicProfile getById(UUID viewerId, UUID targetId) {
		if (targetId == null) {
			throw ApiProblem.missing();
		}
		if (!viewerId.equals(targetId) && social.isBlockedEitherWay(viewerId, targetId)) {
			throw ApiProblem.missing();
		}
		UserRow user = db.sql("""
				SELECT u.id, u.username, u.display_name, u.bio, u.status_text,
				       a.user_id IS NOT NULL, b.user_id IS NOT NULL, u.created_at
				FROM users u
				LEFT JOIN user_avatars a ON a.user_id = u.id
				LEFT JOIN user_banners b ON b.user_id = u.id
				WHERE u.id = ?
				""").param(targetId)
				.query((rs, row) -> new UserRow(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getString(3),
						rs.getString(4),
						rs.getString(5),
						rs.getBoolean(6),
						rs.getBoolean(7),
						rs.getObject(8, OffsetDateTime.class)))
				.optional().orElseThrow(ApiProblem::missing);

		boolean self = viewerId.equals(targetId);
		RelRow rel = self ? new RelRow("self", null, null) : relationship(viewerId, targetId);
		boolean areFriends = "friends".equals(rel.relationship());

		boolean canSeeMedia = self || privacy.canViewAvatar(viewerId, targetId, areFriends);
		boolean visibleAvatar = canSeeMedia && user.hasAvatar();
		boolean visibleBanner = canSeeMedia && user.hasBanner();

		String presenceStatus = PresenceService.STATUS_OFFLINE;
		if (self || (areFriends && privacy.showsOnlineStatus(targetId))) {
			presenceStatus = presence.presenceStatuses(List.of(targetId))
					.getOrDefault(targetId, PresenceService.STATUS_OFFLINE);
		}
		boolean online = !PresenceService.STATUS_OFFLINE.equals(presenceStatus);

		List<SocialService.UserSummary> mutualFriends = List.of();
		int mutualFriendCount = 0;
		List<MutualGroup> mutualGroups = List.of();
		int mutualGroupCount = 0;
		if (!self) {
			mutualFriendCount = countMutualFriends(viewerId, targetId);
			if (mutualFriendCount > 0) {
				mutualFriends = findMutualFriends(viewerId, targetId);
			}
			mutualGroupCount = countMutualGroups(viewerId, targetId);
			if (mutualGroupCount > 0) {
				mutualGroups = findMutualGroups(viewerId, targetId);
			}
		}

		return new PublicProfile(
				user.id(),
				user.username(),
				user.displayName(),
				user.bio(),
				user.statusText(),
				visibleAvatar,
				visibleBanner,
				user.createdAt(),
				self,
				rel.relationship(),
				rel.requestId(),
				rel.friendsSince(),
				online,
				presenceStatus,
				mutualFriends,
				mutualFriendCount,
				mutualGroups,
				mutualGroupCount);
	}

	public byte[] getBanner(UUID viewerId, UUID targetId) {
		if (targetId == null) {
			throw ApiProblem.missing();
		}
		if (!viewerId.equals(targetId)) {
			if (social.isBlockedEitherWay(viewerId, targetId)) {
				throw ApiProblem.missing();
			}
			boolean areFriends = social.areFriends(viewerId, targetId);
			if (!privacy.canViewAvatar(viewerId, targetId, areFriends)) {
				throw ApiProblem.missing();
			}
		}
		return banners.get(targetId);
	}

	private RelRow relationship(UUID viewerId, UUID targetId) {
		var friendship = db.sql("SELECT created_at FROM friendships WHERE user_low = ? AND user_high = ?")
				.params(SocialService.low(viewerId, targetId), SocialService.high(viewerId, targetId))
				.query(OffsetDateTime.class).optional();
		if (friendship.isPresent()) {
			return new RelRow("friends", null, friendship.get());
		}
		var incoming = db.sql("SELECT id FROM friend_requests WHERE sender_id = ? AND recipient_id = ?")
				.params(targetId, viewerId).query(UUID.class).optional();
		if (incoming.isPresent()) {
			return new RelRow("incoming_request", incoming.get(), null);
		}
		var outgoing = db.sql("SELECT id FROM friend_requests WHERE sender_id = ? AND recipient_id = ?")
				.params(viewerId, targetId).query(UUID.class).optional();
		if (outgoing.isPresent()) {
			return new RelRow("outgoing_request", outgoing.get(), null);
		}
		return new RelRow("none", null, null);
	}

	private int countMutualFriends(UUID viewerId, UUID targetId) {
		Integer count = db.sql("""
				SELECT COUNT(*)
				FROM (
					SELECT CASE WHEN user_low = ? THEN user_high ELSE user_low END AS fid
					FROM friendships WHERE user_low = ? OR user_high = ?
				) f1
				JOIN (
					SELECT CASE WHEN user_low = ? THEN user_high ELSE user_low END AS fid
					FROM friendships WHERE user_low = ? OR user_high = ?
				) f2 ON f1.fid = f2.fid
				WHERE NOT EXISTS (
					SELECT 1 FROM user_blocks b
					WHERE (b.blocker_id = ? AND b.blocked_id = f1.fid)
					   OR (b.blocker_id = f1.fid AND b.blocked_id = ?)
				)
				""").params(viewerId, viewerId, viewerId, targetId, targetId, targetId, viewerId, viewerId)
				.query(Integer.class).single();
		return count == null ? 0 : count;
	}

	private List<SocialService.UserSummary> findMutualFriends(UUID viewerId, UUID targetId) {
		return db.sql("""
				SELECT u.id, u.username, u.display_name, a.user_id IS NOT NULL
				FROM (
					SELECT CASE WHEN user_low = ? THEN user_high ELSE user_low END AS fid
					FROM friendships WHERE user_low = ? OR user_high = ?
				) f1
				JOIN (
					SELECT CASE WHEN user_low = ? THEN user_high ELSE user_low END AS fid
					FROM friendships WHERE user_low = ? OR user_high = ?
				) f2 ON f1.fid = f2.fid
				JOIN users u ON u.id = f1.fid
				LEFT JOIN user_avatars a ON a.user_id = u.id
				WHERE NOT EXISTS (
					SELECT 1 FROM user_blocks b
					WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
					   OR (b.blocker_id = u.id AND b.blocked_id = ?)
				)
				ORDER BY LOWER(u.display_name) ASC, u.username ASC
				LIMIT ?
				""").params(viewerId, viewerId, viewerId, targetId, targetId, targetId, viewerId, viewerId, MUTUAL_LIMIT)
				.query((rs, row) -> new SocialService.UserSummary(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getString(3),
						rs.getBoolean(4)))
				.list();
	}

	private int countMutualGroups(UUID viewerId, UUID targetId) {
		Integer count = db.sql("""
				SELECT COUNT(*)
				FROM conversations c
				JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
				JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
				WHERE c.kind = 'group' AND c.dissolved_at IS NULL
				""").params(viewerId, targetId).query(Integer.class).single();
		return count == null ? 0 : count;
	}

	private List<MutualGroup> findMutualGroups(UUID viewerId, UUID targetId) {
		return db.sql("""
				SELECT c.id, c.title,
				       (SELECT COUNT(*) FROM conversation_members cm WHERE cm.conversation_id = c.id)::int
				FROM conversations c
				JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
				JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
				WHERE c.kind = 'group' AND c.dissolved_at IS NULL
				ORDER BY LOWER(c.title) ASC, c.id ASC
				LIMIT ?
				""").params(viewerId, targetId, MUTUAL_LIMIT)
				.query((rs, row) -> new MutualGroup(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getInt(3)))
				.list();
	}
}
