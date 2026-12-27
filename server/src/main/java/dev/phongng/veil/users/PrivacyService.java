package dev.phongng.veil.users;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.security.SecurityAuditLogger;

@Service
public class PrivacyService {
	public static final String VISIBILITY_EVERYONE = "everyone";
	public static final String VISIBILITY_FRIENDS = "friends";
	public static final String VISIBILITY_NOBODY = "nobody";

	private static final Set<String> AVATAR_VISIBILITIES = Set.of(VISIBILITY_EVERYONE, VISIBILITY_FRIENDS, VISIBILITY_NOBODY);
	private static final Set<String> CONTACT_PERMISSIONS = Set.of(VISIBILITY_FRIENDS, VISIBILITY_NOBODY);

	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final ApplicationEventPublisher events;
	private final SecurityAuditLogger audit;
	private final Clock clock;

	public PrivacyService(JdbcClient db, TransactionTemplate transaction, ApplicationEventPublisher events,
			SecurityAuditLogger audit, Clock clock) {
		this.db = db;
		this.transaction = transaction;
		this.events = events;
		this.audit = audit;
		this.clock = clock;
	}

	public record PrivacyPreferences(
			boolean discoverable,
			boolean allowFriendRequests,
			boolean showOnlineStatus,
			boolean showReadReceipts,
			boolean showTypingIndicators,
			String avatarVisibility,
			String callPermission,
			String groupInvitePermission,
			boolean aiEnabled,
			boolean aiTranslationEnabled,
			boolean aiSummarizationEnabled,
			boolean aiAssistantEnabled,
			OffsetDateTime aiConsentUpdatedAt) {}

	public record PrivacyPresenceChanged(UUID userId, boolean showOnlineStatus) {}

	public PrivacyPreferences get(UUID userId) {
		return db.sql("""
				SELECT discoverable, allow_friend_requests, show_online_status, show_read_receipts,
				       show_typing_indicators, avatar_visibility, call_permission, group_invite_permission,
				       ai_enabled, ai_translation_enabled, ai_summarization_enabled, ai_assistant_enabled,
				       ai_consent_updated_at
				FROM user_privacy_preferences WHERE user_id = ?
				""").param(userId)
				.query((rs, row) -> new PrivacyPreferences(
						rs.getBoolean(1),
						rs.getBoolean(2),
						rs.getBoolean(3),
						rs.getBoolean(4),
						rs.getBoolean(5),
						rs.getString(6),
						rs.getString(7),
						rs.getString(8),
						rs.getBoolean(9),
						rs.getBoolean(10),
						rs.getBoolean(11),
						rs.getBoolean(12),
						rs.getObject(13, OffsetDateTime.class)))
				.optional()
				.orElseGet(() -> new PrivacyPreferences(
						true, true, true, true, true,
						VISIBILITY_FRIENDS, VISIBILITY_FRIENDS, VISIBILITY_FRIENDS,
						false, false, false, false, null));
	}

	public PrivacyPreferences update(UUID userId, Boolean discoverable, Boolean allowFriendRequests,
			Boolean showOnlineStatus, Boolean showReadReceipts) {
		return update(userId, discoverable, allowFriendRequests, showOnlineStatus, showReadReceipts,
				null, null, null, null, null, null, null, null);
	}

	public PrivacyPreferences update(UUID userId, Boolean discoverable, Boolean allowFriendRequests,
			Boolean showOnlineStatus, Boolean showReadReceipts,
			Boolean showTypingIndicators, String avatarVisibility,
			String callPermission, String groupInvitePermission) {
		return update(userId, discoverable, allowFriendRequests, showOnlineStatus, showReadReceipts,
				showTypingIndicators, avatarVisibility, callPermission, groupInvitePermission,
				null, null, null, null);
	}

	public PrivacyPreferences update(UUID userId, Boolean discoverable, Boolean allowFriendRequests,
			Boolean showOnlineStatus, Boolean showReadReceipts,
			Boolean showTypingIndicators, String avatarVisibility,
			String callPermission, String groupInvitePermission,
			Boolean aiEnabled, Boolean aiTranslationEnabled,
			Boolean aiSummarizationEnabled, Boolean aiAssistantEnabled) {
		if (discoverable == null && allowFriendRequests == null
				&& showOnlineStatus == null && showReadReceipts == null
				&& showTypingIndicators == null && avatarVisibility == null
				&& callPermission == null && groupInvitePermission == null
				&& aiEnabled == null && aiTranslationEnabled == null
				&& aiSummarizationEnabled == null && aiAssistantEnabled == null) {
			throw ApiProblem.field("privacy", "Provide at least one privacy preference to update.");
		}
		String nextAvatar = avatarVisibility != null
				? validateEnum(avatarVisibility, AVATAR_VISIBILITIES, "avatarVisibility",
						"Use 'everyone', 'friends', or 'nobody'.")
				: null;
		String nextCalls = callPermission != null
				? validateEnum(callPermission, CONTACT_PERMISSIONS, "callPermission",
						"Use 'friends' or 'nobody'.")
				: null;
		String nextGroupInvites = groupInvitePermission != null
				? validateEnum(groupInvitePermission, CONTACT_PERMISSIONS, "groupInvitePermission",
						"Use 'friends' or 'nobody'.")
				: null;

		record UpdateResult(PrivacyPreferences prefs, boolean presenceChanged, boolean aiConsentChanged) {}
		var now = OffsetDateTime.now(clock);
		UpdateResult result = transaction.execute(status -> {
			PrivacyPreferences current = get(userId);
			boolean nextAiEnabled = aiEnabled != null ? aiEnabled : current.aiEnabled();
			boolean nextAiTranslation = aiTranslationEnabled != null
					? aiTranslationEnabled : current.aiTranslationEnabled();
			boolean nextAiSummarization = aiSummarizationEnabled != null
					? aiSummarizationEnabled : current.aiSummarizationEnabled();
			boolean nextAiAssistant = aiAssistantEnabled != null
					? aiAssistantEnabled : current.aiAssistantEnabled();
			boolean aiConsentChanged = nextAiEnabled != current.aiEnabled()
					|| nextAiTranslation != current.aiTranslationEnabled()
					|| nextAiSummarization != current.aiSummarizationEnabled()
					|| nextAiAssistant != current.aiAssistantEnabled();
			OffsetDateTime nextAiConsentUpdatedAt = aiConsentChanged ? now : current.aiConsentUpdatedAt();

			PrivacyPreferences next = new PrivacyPreferences(
					discoverable != null ? discoverable : current.discoverable(),
					allowFriendRequests != null ? allowFriendRequests : current.allowFriendRequests(),
					showOnlineStatus != null ? showOnlineStatus : current.showOnlineStatus(),
					showReadReceipts != null ? showReadReceipts : current.showReadReceipts(),
					showTypingIndicators != null ? showTypingIndicators : current.showTypingIndicators(),
					nextAvatar != null ? nextAvatar : current.avatarVisibility(),
					nextCalls != null ? nextCalls : current.callPermission(),
					nextGroupInvites != null ? nextGroupInvites : current.groupInvitePermission(),
					nextAiEnabled,
					nextAiTranslation,
					nextAiSummarization,
					nextAiAssistant,
					nextAiConsentUpdatedAt);
			db.sql("""
					INSERT INTO user_privacy_preferences
					(user_id, discoverable, allow_friend_requests, show_online_status, show_read_receipts,
					 show_typing_indicators, avatar_visibility, call_permission, group_invite_permission,
					 ai_enabled, ai_translation_enabled, ai_summarization_enabled, ai_assistant_enabled,
					 ai_consent_updated_at, updated_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
					ON CONFLICT (user_id) DO UPDATE SET
						discoverable = EXCLUDED.discoverable,
						allow_friend_requests = EXCLUDED.allow_friend_requests,
						show_online_status = EXCLUDED.show_online_status,
						show_read_receipts = EXCLUDED.show_read_receipts,
						show_typing_indicators = EXCLUDED.show_typing_indicators,
						avatar_visibility = EXCLUDED.avatar_visibility,
						call_permission = EXCLUDED.call_permission,
						group_invite_permission = EXCLUDED.group_invite_permission,
						ai_enabled = EXCLUDED.ai_enabled,
						ai_translation_enabled = EXCLUDED.ai_translation_enabled,
						ai_summarization_enabled = EXCLUDED.ai_summarization_enabled,
						ai_assistant_enabled = EXCLUDED.ai_assistant_enabled,
						ai_consent_updated_at = EXCLUDED.ai_consent_updated_at,
						updated_at = EXCLUDED.updated_at
					""").params(userId, next.discoverable(), next.allowFriendRequests(),
					next.showOnlineStatus(), next.showReadReceipts(),
					next.showTypingIndicators(), next.avatarVisibility(),
					next.callPermission(), next.groupInvitePermission(),
					next.aiEnabled(), next.aiTranslationEnabled(),
					next.aiSummarizationEnabled(), next.aiAssistantEnabled(),
					next.aiConsentUpdatedAt(), now).update();
			return new UpdateResult(next, current.showOnlineStatus() != next.showOnlineStatus(), aiConsentChanged);
		});
		if (result != null) {
			events.publishEvent(new NotificationPreferencesService.PreferencesUpdated(userId, "privacy"));
			if (result.presenceChanged()) {
				events.publishEvent(new PrivacyPresenceChanged(userId, result.prefs().showOnlineStatus()));
			}
			if (result.aiConsentChanged()) {
				var p = result.prefs();
				audit.aiConsentUpdated(userId, p.aiEnabled(), p.aiTranslationEnabled(),
						p.aiSummarizationEnabled(), p.aiAssistantEnabled());
			}
		}
		return result != null ? result.prefs() : get(userId);
	}

	public boolean showsOnlineStatus(UUID userId) {
		return db.sql("SELECT show_online_status FROM user_privacy_preferences WHERE user_id = ?")
				.param(userId).query(Boolean.class).optional().orElse(true);
	}

	public boolean showsTypingIndicators(UUID userId) {
		return db.sql("SELECT show_typing_indicators FROM user_privacy_preferences WHERE user_id = ?")
				.param(userId).query(Boolean.class).optional().orElse(true);
	}

	public boolean canViewAvatar(UUID viewerId, UUID targetUserId, boolean areFriends) {
		if (viewerId.equals(targetUserId)) {
			return true;
		}
		String visibility = db.sql("SELECT avatar_visibility FROM user_privacy_preferences WHERE user_id = ?")
				.param(targetUserId).query(String.class).optional().orElse(VISIBILITY_FRIENDS);
		return switch (visibility) {
			case VISIBILITY_EVERYONE -> true;
			case VISIBILITY_FRIENDS -> areFriends;
			default -> false;
		};
	}

	public boolean allowsCalls(UUID userId) {
		String permission = db.sql("SELECT call_permission FROM user_privacy_preferences WHERE user_id = ?")
				.param(userId).query(String.class).optional().orElse(VISIBILITY_FRIENDS);
		return VISIBILITY_FRIENDS.equals(permission);
	}

	public boolean allowsGroupInvites(UUID userId) {
		String permission = db.sql("SELECT group_invite_permission FROM user_privacy_preferences WHERE user_id = ?")
				.param(userId).query(String.class).optional().orElse(VISIBILITY_FRIENDS);
		return VISIBILITY_FRIENDS.equals(permission);
	}

	public boolean canExchangeReadReceipts(UUID a, UUID b) {
		Integer disabled = db.sql("""
				SELECT COUNT(*) FROM user_privacy_preferences
				WHERE user_id IN (?, ?) AND show_read_receipts = FALSE
				""").params(a, b).query(Integer.class).single();
		return disabled == 0;
	}

	private static String validateEnum(String raw, Set<String> allowed, String field, String message) {
		String normalized = raw.strip().toLowerCase(Locale.ROOT);
		if (!allowed.contains(normalized)) {
			throw ApiProblem.field(field, message);
		}
		return normalized;
	}
}
