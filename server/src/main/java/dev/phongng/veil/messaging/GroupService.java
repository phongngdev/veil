package dev.phongng.veil.messaging;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashSet;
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
import dev.phongng.veil.social.SocialService;
import dev.phongng.veil.users.PrivacyService;

@Service
public class GroupService {
	public static final int MAX_GROUP_TITLE = 100;
	public static final int MAX_GROUP_MEMBERS = 100;
	public static final int DEFAULT_INVITE_HOURS = 24;
	public static final int MAX_INVITE_HOURS = 720;

	private static final SecureRandom RANDOM = new SecureRandom();

	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final SocialService social;
	private final PrivacyService privacy;
	private final PresenceService presence;
	private final MessagingService messaging;
	private final ApplicationEventPublisher events;
	private final Clock clock;

	public GroupService(JdbcClient db, TransactionTemplate transaction, SocialService social,
			PrivacyService privacy, PresenceService presence, MessagingService messaging,
			ApplicationEventPublisher events, Clock clock) {
		this.db = db;
		this.transaction = transaction;
		this.social = social;
		this.privacy = privacy;
		this.presence = presence;
		this.messaging = messaging;
		this.events = events;
		this.clock = clock;
	}

	public record GroupMemberView(UUID userId, String username, String displayName, boolean hasAvatar,
			String role, OffsetDateTime joinedAt, long lastReadSeq, boolean online, String presenceStatus) {}

	public record GroupInviteView(UUID id, String code, UUID createdBy, OffsetDateTime expiresAt,
			Integer maxUses, int useCount, OffsetDateTime createdAt) {}

	public record InvitePreviewView(String code, UUID conversationId, String title, int memberCount,
			OffsetDateTime expiresAt, boolean alreadyMember) {}

	public MessagingService.ConversationView createGroup(UUID creatorId, String rawTitle, List<UUID> memberIds,
			Boolean allowMemberInvite, Boolean inviteLinksEnabled) {
		String title = normalizeTitle(rawTitle);
		boolean allowInvite = allowMemberInvite == null || allowMemberInvite;
		boolean linksEnabled = inviteLinksEnabled == null || inviteLinksEnabled;

		List<UUID> initialMembers = new ArrayList<>();
		if (memberIds != null) {
			for (UUID id : new LinkedHashSet<>(memberIds)) {
				if (id != null && !id.equals(creatorId)) {
					initialMembers.add(id);
				}
			}
		}
		if (1 + initialMembers.size() > MAX_GROUP_MEMBERS) {
			throw ApiProblem.field("memberIds", "Groups can have at most 100 members.");
		}

		UUID conversationId = transaction.execute(status -> {
			for (UUID memberId : initialMembers) {
				if (social.findUserSummary(memberId).isEmpty()) {
					throw ApiProblem.field("memberIds", "One or more selected users were not found.");
				}
				if (!social.canSendDirectMessage(creatorId, memberId)) {
					throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_invite_user",
							"You can only add friends directly to a group.");
				}
				if (!privacy.allowsGroupInvites(memberId)) {
					throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_add_to_group",
							"This user does not allow group invitations.");
				}
			}

			UUID newId = UUID.randomUUID();
			var now = now();
			db.sql("""
					INSERT INTO conversations (
						id, kind, title, created_by, allow_member_invite, invite_links_enabled,
						last_seq, created_at, updated_at
					) VALUES (?, 'group', ?, ?, ?, ?, 0, ?, ?)
					""").params(newId, title, creatorId, allowInvite, linksEnabled, now, now).update();

			db.sql("""
					INSERT INTO conversation_members (conversation_id, user_id, joined_at, role)
					VALUES (?, ?, ?, 'owner')
					""").params(newId, creatorId, now).update();

			for (UUID memberId : initialMembers) {
				db.sql("""
						INSERT INTO conversation_members (conversation_id, user_id, joined_at, role)
						VALUES (?, ?, ?, 'member')
						""").params(newId, memberId, now).update();
			}
			return newId;
		});

		List<UUID> allMembers = new ArrayList<>(1 + initialMembers.size());
		allMembers.add(creatorId);
		allMembers.addAll(initialMembers);
		events.publishEvent(new GroupEvent.GroupUpdated(conversationId, allMembers));

		return messaging.getConversationForUser(creatorId, conversationId);
	}

	public List<GroupMemberView> listMembers(UUID userId, UUID conversationId) {
		requireGroupMember(userId, conversationId);
		boolean actorShowsReceipts = privacy.get(userId).showReadReceipts();

		record Row(UUID userId, String username, String displayName, boolean hasAvatar,
				String role, OffsetDateTime joinedAt, long lastReadSeq,
				boolean showOnlineStatus, boolean showReadReceipts) {}

		List<Row> rows = db.sql("""
				SELECT u.id, u.username, u.display_name, a.user_id IS NOT NULL,
					m.role, m.joined_at, m.last_read_seq,
					COALESCE(p.show_online_status, TRUE), COALESCE(p.show_read_receipts, TRUE)
				FROM conversation_members m
				JOIN users u ON u.id = m.user_id
				LEFT JOIN user_avatars a ON a.user_id = u.id
				LEFT JOIN user_privacy_preferences p ON p.user_id = u.id
				WHERE m.conversation_id = ?
				ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
					LOWER(u.display_name) ASC, u.username ASC
				""").param(conversationId).query((rs, row) -> new Row(
				rs.getObject(1, UUID.class),
				rs.getString(2),
				rs.getString(3),
				rs.getBoolean(4),
				rs.getString(5),
				rs.getObject(6, OffsetDateTime.class),
				rs.getLong(7),
				rs.getBoolean(8),
				rs.getBoolean(9))).list();

		List<UUID> visibleIds = rows.stream()
				.filter(Row::showOnlineStatus)
				.map(Row::userId)
				.toList();
		Map<UUID, String> statuses = visibleIds.isEmpty() ? Map.of() : presence.presenceStatuses(visibleIds);

		return rows.stream().map(r -> {
			String status = r.showOnlineStatus()
					? statuses.getOrDefault(r.userId(), PresenceService.STATUS_OFFLINE)
					: PresenceService.STATUS_OFFLINE;
			boolean online = !PresenceService.STATUS_OFFLINE.equals(status);
			long visibleReadSeq = (r.userId().equals(userId) || (actorShowsReceipts && r.showReadReceipts()))
					? r.lastReadSeq()
					: 0L;
			return new GroupMemberView(r.userId(), r.username(), r.displayName(), r.hasAvatar(),
					r.role(), r.joinedAt(), visibleReadSeq, online, status);
		}).toList();
	}

	public MessagingService.ConversationView updateGroup(UUID actorId, UUID conversationId, String rawTitle,
			Boolean allowMemberInvite, Boolean inviteLinksEnabled) {
		if (rawTitle == null && allowMemberInvite == null && inviteLinksEnabled == null) {
			throw ApiProblem.field("group", "Provide at least one group field to update.");
		}
		String title = rawTitle != null ? normalizeTitle(rawTitle) : null;

		List<UUID> recipients = transaction.execute(status -> {
			GroupInfo group = lockGroup(conversationId);
			requireActive(group);
			String actorRole = requireGroupMember(actorId, conversationId);
			if (!isAdminOrOwner(actorRole)) {
				throw forbidden("Only group owners and admins can update group settings.");
			}
			String nextTitle = title != null ? title : group.title();
			boolean nextAllowInvite = allowMemberInvite != null ? allowMemberInvite : group.allowMemberInvite();
			boolean nextLinksEnabled = inviteLinksEnabled != null ? inviteLinksEnabled : group.inviteLinksEnabled();

			db.sql("""
					UPDATE conversations
					SET title = ?, allow_member_invite = ?, invite_links_enabled = ?, updated_at = ?
					WHERE id = ?
					""").params(nextTitle, nextAllowInvite, nextLinksEnabled, now(), conversationId).update();
			return allMemberIds(conversationId);
		});

		if (recipients != null) {
			events.publishEvent(new GroupEvent.GroupUpdated(conversationId, recipients));
		}
		return messaging.getConversationForUser(actorId, conversationId);
	}

	public void addMember(UUID actorId, UUID conversationId, UUID targetUserId) {
		if (targetUserId == null) {
			throw ApiProblem.field("userId", "User ID is required.");
		}
		List<UUID> recipients = transaction.execute(status -> {
			GroupInfo group = lockGroup(conversationId);
			requireActive(group);
			String actorRole = requireGroupMember(actorId, conversationId);
			if (!isAdminOrOwner(actorRole) && !group.allowMemberInvite()) {
				throw forbidden("Only group owners and admins can add members.");
			}
			if (social.findUserSummary(targetUserId).isEmpty()) {
				throw ApiProblem.missing();
			}
			if (findRole(conversationId, targetUserId).isPresent()) {
				throw new ApiProblem(HttpStatus.CONFLICT, "already_member", "User is already in this group.");
			}
			if (!social.canSendDirectMessage(actorId, targetUserId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_invite_user",
						"You can only add friends directly to this group.");
			}
			if (!privacy.allowsGroupInvites(targetUserId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_add_to_group",
						"This user does not allow group invitations.");
			}
			int count = memberCount(conversationId);
			if (count >= MAX_GROUP_MEMBERS) {
				throw new ApiProblem(HttpStatus.CONFLICT, "group_full", "This group has reached the member limit.");
			}
			var now = now();
			db.sql("""
					INSERT INTO conversation_members (conversation_id, user_id, joined_at, role)
					VALUES (?, ?, ?, 'member')
					""").params(conversationId, targetUserId, now).update();
			db.sql("UPDATE conversations SET updated_at = ? WHERE id = ?")
					.params(now, conversationId).update();
			return allMemberIds(conversationId);
		});

		if (recipients != null) {
			events.publishEvent(new GroupEvent.MemberJoined(conversationId, targetUserId, recipients));
		}
	}

	public void updateMemberRole(UUID actorId, UUID conversationId, UUID targetUserId, String rawRole) {
		if (!"admin".equals(rawRole) && !"member".equals(rawRole)) {
			throw ApiProblem.field("role", "Role must be 'admin' or 'member'.");
		}
		if (actorId.equals(targetUserId)) {
			throw ApiProblem.field("userId", "Use ownership transfer to change your own role.");
		}
		List<UUID> recipients = transaction.execute(status -> {
			GroupInfo group = lockGroup(conversationId);
			requireActive(group);
			String actorRole = requireGroupMember(actorId, conversationId);
			if (!"owner".equals(actorRole)) {
				throw forbidden("Only the group owner can change member roles.");
			}
			String targetRole = findRole(conversationId, targetUserId).orElseThrow(ApiProblem::missing);
			if ("owner".equals(targetRole)) {
				throw forbidden("Cannot change the owner's role.");
			}
			db.sql("""
					UPDATE conversation_members SET role = ?
					WHERE conversation_id = ? AND user_id = ?
					""").params(rawRole, conversationId, targetUserId).update();
			return allMemberIds(conversationId);
		});

		if (recipients != null) {
			events.publishEvent(new GroupEvent.MemberRoleUpdated(conversationId, targetUserId, rawRole, recipients));
		}
	}

	public void removeMember(UUID actorId, UUID conversationId, UUID targetUserId) {
		if (actorId.equals(targetUserId)) {
			throw ApiProblem.field("userId", "Use leave to exit the group.");
		}
		List<UUID> recipients = transaction.execute(status -> {
			GroupInfo group = lockGroup(conversationId);
			requireActive(group);
			String actorRole = requireGroupMember(actorId, conversationId);
			String targetRole = findRole(conversationId, targetUserId).orElseThrow(ApiProblem::missing);

			boolean allowed = ("owner".equals(actorRole) && !"owner".equals(targetRole))
					|| ("admin".equals(actorRole) && "member".equals(targetRole));
			if (!allowed) {
				throw forbidden("You do not have permission to remove this member.");
			}
			List<UUID> affected = allMemberIds(conversationId);
			db.sql("DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?")
					.params(conversationId, targetUserId).update();
			db.sql("UPDATE conversations SET updated_at = ? WHERE id = ?")
					.params(now(), conversationId).update();
			return affected;
		});

		if (recipients != null) {
			events.publishEvent(new GroupEvent.MemberRemoved(conversationId, targetUserId, actorId, recipients));
		}
	}

	public void transferOwnership(UUID actorId, UUID conversationId, UUID newOwnerUserId) {
		if (newOwnerUserId == null || actorId.equals(newOwnerUserId)) {
			throw ApiProblem.field("newOwnerUserId", "Choose another member to become owner.");
		}
		List<UUID> recipients = transaction.execute(status -> {
			GroupInfo group = lockGroup(conversationId);
			requireActive(group);
			String actorRole = requireGroupMember(actorId, conversationId);
			if (!"owner".equals(actorRole)) {
				throw forbidden("Only the group owner can transfer ownership.");
			}
			if (findRole(conversationId, newOwnerUserId).isEmpty()) {
				throw ApiProblem.missing();
			}
			db.sql("UPDATE conversation_members SET role = 'admin' WHERE conversation_id = ? AND user_id = ?")
					.params(conversationId, actorId).update();
			db.sql("UPDATE conversation_members SET role = 'owner' WHERE conversation_id = ? AND user_id = ?")
					.params(conversationId, newOwnerUserId).update();
			return allMemberIds(conversationId);
		});

		if (recipients != null) {
			events.publishEvent(new GroupEvent.MemberRoleUpdated(conversationId, actorId, "admin", recipients));
			events.publishEvent(new GroupEvent.MemberRoleUpdated(conversationId, newOwnerUserId, "owner", recipients));
		}
	}

	public void leaveGroup(UUID actorId, UUID conversationId, boolean dissolve) {
		GroupEvent event = transaction.execute(status -> {
			GroupInfo group = lockGroup(conversationId);
			String actorRole = requireGroupMember(actorId, conversationId);
			List<UUID> currentMembers = allMemberIds(conversationId);

			if (group.dissolvedAt() != null || !"owner".equals(actorRole)) {
				db.sql("DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?")
						.params(conversationId, actorId).update();
				return new GroupEvent.MemberRemoved(conversationId, actorId, actorId, currentMembers);
			}

			if (currentMembers.size() > 1 && !dissolve) {
				throw new ApiProblem(HttpStatus.CONFLICT, "owner_must_transfer_or_dissolve",
						"Transfer ownership or confirm dissolving the group before leaving.");
			}

			var now = now();
			db.sql("UPDATE conversations SET dissolved_at = ?, updated_at = ? WHERE id = ?")
					.params(now, now, conversationId).update();
			return new GroupEvent.GroupDissolved(conversationId, now, currentMembers);
		});

		if (event != null) {
			events.publishEvent(event);
		}
	}

	public List<GroupInviteView> listInvites(UUID actorId, UUID conversationId) {
		GroupInfo group = findGroup(conversationId);
		String actorRole = requireGroupMember(actorId, conversationId);
		if (!isAdminOrOwner(actorRole) && !group.allowMemberInvite()) {
			throw forbidden("You do not have permission to view group invites.");
		}
		var now = now();
		return db.sql("""
				SELECT id, code, created_by, expires_at, max_uses, use_count, created_at
				FROM group_invites
				WHERE conversation_id = ?
					AND revoked_at IS NULL
					AND expires_at > ?
					AND (max_uses IS NULL OR use_count < max_uses)
				ORDER BY created_at DESC
				""").params(conversationId, now).query((rs, row) -> new GroupInviteView(
				rs.getObject(1, UUID.class),
				rs.getString(2),
				rs.getObject(3, UUID.class),
				rs.getObject(4, OffsetDateTime.class),
				rs.getObject(5, Integer.class),
				rs.getInt(6),
				rs.getObject(7, OffsetDateTime.class))).list();
	}

	public GroupInviteView createInvite(UUID actorId, UUID conversationId, Integer expiresInHours, Integer maxUses) {
		int hours = expiresInHours == null ? DEFAULT_INVITE_HOURS : expiresInHours;
		if (hours < 1 || hours > MAX_INVITE_HOURS) {
			throw ApiProblem.field("expiresInHours", "Invite expiration must be between 1 and 720 hours.");
		}
		if (maxUses != null && maxUses < 1) {
			throw ApiProblem.field("maxUses", "Max uses must be at least 1.");
		}

		return transaction.execute(status -> {
			GroupInfo group = lockGroup(conversationId);
			requireActive(group);
			String actorRole = requireGroupMember(actorId, conversationId);
			if (!isAdminOrOwner(actorRole) && !group.allowMemberInvite()) {
				throw forbidden("Only group owners and admins can create invite links.");
			}
			if (!group.inviteLinksEnabled()) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "invite_links_disabled",
						"Invite links are disabled for this group.");
			}

			UUID inviteId = UUID.randomUUID();
			String code = generateInviteCode();
			var now = now();
			var expiresAt = now.plusHours(hours);
			db.sql("""
					INSERT INTO group_invites (
						id, conversation_id, code, created_by, expires_at, max_uses, use_count, created_at
					) VALUES (?, ?, ?, ?, ?, ?, 0, ?)
					""").params(inviteId, conversationId, code, actorId, expiresAt, maxUses, now).update();

			return new GroupInviteView(inviteId, code, actorId, expiresAt, maxUses, 0, now);
		});
	}

	public void revokeInvite(UUID actorId, UUID conversationId, UUID inviteId) {
		transaction.executeWithoutResult(status -> {
			GroupInfo group = lockGroup(conversationId);
			requireActive(group);
			String actorRole = requireGroupMember(actorId, conversationId);
			UUID createdBy = db.sql("""
					SELECT created_by FROM group_invites
					WHERE id = ? AND conversation_id = ? AND revoked_at IS NULL
					""").params(inviteId, conversationId).query(UUID.class).optional().orElseThrow(ApiProblem::missing);
			if (!isAdminOrOwner(actorRole) && !actorId.equals(createdBy)) {
				throw forbidden("You do not have permission to revoke this invite.");
			}
			db.sql("UPDATE group_invites SET revoked_at = ? WHERE id = ?")
					.params(now(), inviteId).update();
		});
	}

	public InvitePreviewView previewInvite(UUID userId, String code) {
		InviteRow invite = loadInviteByCode(code);
		validateInviteUsable(invite, false);
		boolean alreadyMember = findRole(invite.conversationId(), userId).isPresent();
		if (!alreadyMember && invite.maxUses() != null && invite.useCount() >= invite.maxUses()) {
			throw new ApiProblem(HttpStatus.GONE, "invite_max_uses_reached", "This invite link has reached its limit.");
		}
		int members = memberCount(invite.conversationId());
		return new InvitePreviewView(invite.code(), invite.conversationId(), invite.title(),
				members, invite.expiresAt(), alreadyMember);
	}

	public MessagingService.ConversationView joinByInvite(UUID userId, String code) {
		record JoinOutcome(UUID conversationId, boolean joined, List<UUID> recipients) {}
		JoinOutcome outcome = transaction.execute(status -> {
			InviteRow invite = db.sql("""
					SELECT gi.id, gi.conversation_id, gi.code, gi.expires_at, gi.max_uses, gi.use_count,
						gi.revoked_at, c.title, c.invite_links_enabled, c.dissolved_at
					FROM group_invites gi
					JOIN conversations c ON c.id = gi.conversation_id
					WHERE gi.code = ?
					FOR UPDATE OF gi, c
					""").param(code).query((rs, row) -> new InviteRow(
					rs.getObject(1, UUID.class),
					rs.getObject(2, UUID.class),
					rs.getString(3),
					rs.getObject(4, OffsetDateTime.class),
					rs.getObject(5, Integer.class),
					rs.getInt(6),
					rs.getObject(7, OffsetDateTime.class),
					rs.getString(8),
					rs.getBoolean(9),
					rs.getObject(10, OffsetDateTime.class)))
					.optional().orElseThrow(ApiProblem::missing);

			if (findRole(invite.conversationId(), userId).isPresent()) {
				return new JoinOutcome(invite.conversationId(), false, List.of());
			}

			validateInviteUsable(invite, true);
			UUID ownerId = db.sql("""
					SELECT user_id FROM conversation_members
					WHERE conversation_id = ? AND role = 'owner'
					LIMIT 1
					""").param(invite.conversationId()).query(UUID.class).optional().orElse(null);
			if (ownerId != null && social.isBlockedEitherWay(userId, ownerId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_join_group",
						"You cannot join this group.");
			}
			int count = memberCount(invite.conversationId());
			if (count >= MAX_GROUP_MEMBERS) {
				throw new ApiProblem(HttpStatus.CONFLICT, "group_full", "This group has reached the member limit.");
			}

			var now = now();
			db.sql("UPDATE group_invites SET use_count = use_count + 1 WHERE id = ?")
					.param(invite.id()).update();
			db.sql("""
					INSERT INTO conversation_members (conversation_id, user_id, joined_at, role)
					VALUES (?, ?, ?, 'member')
					""").params(invite.conversationId(), userId, now).update();
			db.sql("UPDATE conversations SET updated_at = ? WHERE id = ?")
					.params(now, invite.conversationId()).update();

			return new JoinOutcome(invite.conversationId(), true, allMemberIds(invite.conversationId()));
		});

		if (outcome != null && outcome.joined()) {
			events.publishEvent(new GroupEvent.MemberJoined(outcome.conversationId(), userId, outcome.recipients()));
		}
		return messaging.getConversationForUser(userId, outcome.conversationId());
	}

	private record GroupInfo(UUID id, String title, boolean allowMemberInvite,
			boolean inviteLinksEnabled, OffsetDateTime dissolvedAt) {}

	private record InviteRow(UUID id, UUID conversationId, String code, OffsetDateTime expiresAt,
			Integer maxUses, int useCount, OffsetDateTime revokedAt, String title,
			boolean inviteLinksEnabled, OffsetDateTime dissolvedAt) {}

	private InviteRow loadInviteByCode(String code) {
		if (code == null || code.isBlank()) {
			throw ApiProblem.missing();
		}
		return db.sql("""
				SELECT gi.id, gi.conversation_id, gi.code, gi.expires_at, gi.max_uses, gi.use_count,
					gi.revoked_at, c.title, c.invite_links_enabled, c.dissolved_at
				FROM group_invites gi
				JOIN conversations c ON c.id = gi.conversation_id
				WHERE gi.code = ?
				""").param(code).query((rs, row) -> new InviteRow(
				rs.getObject(1, UUID.class),
				rs.getObject(2, UUID.class),
				rs.getString(3),
				rs.getObject(4, OffsetDateTime.class),
				rs.getObject(5, Integer.class),
				rs.getInt(6),
				rs.getObject(7, OffsetDateTime.class),
				rs.getString(8),
				rs.getBoolean(9),
				rs.getObject(10, OffsetDateTime.class)))
				.optional().orElseThrow(ApiProblem::missing);
	}

	private void validateInviteUsable(InviteRow invite, boolean checkMaxUses) {
		if (invite.dissolvedAt() != null) {
			throw new ApiProblem(HttpStatus.GONE, "group_dissolved", "This group has been dissolved.");
		}
		if (!invite.inviteLinksEnabled()) {
			throw new ApiProblem(HttpStatus.GONE, "invite_links_disabled",
					"Invite links are disabled for this group.");
		}
		if (invite.revokedAt() != null) {
			throw new ApiProblem(HttpStatus.GONE, "invite_revoked", "This invite link has been revoked.");
		}
		if (!invite.expiresAt().isAfter(now())) {
			throw new ApiProblem(HttpStatus.GONE, "invite_expired", "This invite link has expired.");
		}
		if (checkMaxUses && invite.maxUses() != null && invite.useCount() >= invite.maxUses()) {
			throw new ApiProblem(HttpStatus.GONE, "invite_max_uses_reached",
					"This invite link has reached its usage limit.");
		}
	}

	private GroupInfo findGroup(UUID conversationId) {
		return db.sql("""
				SELECT id, title, allow_member_invite, invite_links_enabled, dissolved_at
				FROM conversations WHERE id = ? AND kind = 'group'
				""").param(conversationId).query((rs, row) -> new GroupInfo(
				rs.getObject(1, UUID.class),
				rs.getString(2),
				rs.getBoolean(3),
				rs.getBoolean(4),
				rs.getObject(5, OffsetDateTime.class)))
				.optional().orElseThrow(ApiProblem::missing);
	}

	private GroupInfo lockGroup(UUID conversationId) {
		return db.sql("""
				SELECT id, title, allow_member_invite, invite_links_enabled, dissolved_at
				FROM conversations WHERE id = ? AND kind = 'group' FOR UPDATE
				""").param(conversationId).query((rs, row) -> new GroupInfo(
				rs.getObject(1, UUID.class),
				rs.getString(2),
				rs.getBoolean(3),
				rs.getBoolean(4),
				rs.getObject(5, OffsetDateTime.class)))
				.optional().orElseThrow(ApiProblem::missing);
	}

	private String requireGroupMember(UUID userId, UUID conversationId) {
		return findRole(conversationId, userId).orElseThrow(ApiProblem::missing);
	}

	private Optional<String> findRole(UUID conversationId, UUID userId) {
		return db.sql("""
				SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?
				""").params(conversationId, userId).query(String.class).optional();
	}

	private int memberCount(UUID conversationId) {
		return db.sql("SELECT COUNT(*)::int FROM conversation_members WHERE conversation_id = ?")
				.param(conversationId).query(Integer.class).single();
	}

	private List<UUID> allMemberIds(UUID conversationId) {
		return db.sql("SELECT user_id FROM conversation_members WHERE conversation_id = ?")
				.param(conversationId).query(UUID.class).list();
	}

	private static String normalizeTitle(String rawTitle) {
		String title = rawTitle == null ? "" : rawTitle.strip();
		int len = title.codePointCount(0, title.length());
		if (len < 1 || len > MAX_GROUP_TITLE || title.indexOf(0) >= 0) {
			throw ApiProblem.field("title", "Group name must be between 1 and 100 characters.");
		}
		return title;
	}

	private static void requireActive(GroupInfo group) {
		if (group.dissolvedAt() != null) {
			throw new ApiProblem(HttpStatus.FORBIDDEN, "group_dissolved", "This group has been dissolved.");
		}
	}

	private static boolean isAdminOrOwner(String role) {
		return "owner".equals(role) || "admin".equals(role);
	}

	private static ApiProblem forbidden(String detail) {
		return new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", detail);
	}

	private static String generateInviteCode() {
		byte[] bytes = new byte[24];
		RANDOM.nextBytes(bytes);
		return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
	}

	private OffsetDateTime now() {
		return OffsetDateTime.now(clock);
	}
}
