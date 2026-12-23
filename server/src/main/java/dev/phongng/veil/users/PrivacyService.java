package dev.phongng.veil.users;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import dev.phongng.veil.api.ApiProblem;

@Service
public class PrivacyService {
	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final ApplicationEventPublisher events;
	private final Clock clock;

	public PrivacyService(JdbcClient db, TransactionTemplate transaction, ApplicationEventPublisher events, Clock clock) {
		this.db = db;
		this.transaction = transaction;
		this.events = events;
		this.clock = clock;
	}

	public record PrivacyPreferences(boolean discoverable, boolean allowFriendRequests,
			boolean showOnlineStatus, boolean showReadReceipts) {}

	public record PrivacyPresenceChanged(UUID userId, boolean showOnlineStatus) {}

	public PrivacyPreferences get(UUID userId) {
		return db.sql("""
				SELECT discoverable, allow_friend_requests, show_online_status, show_read_receipts
				FROM user_privacy_preferences WHERE user_id = ?
				""").param(userId)
				.query((rs, row) -> new PrivacyPreferences(
						rs.getBoolean(1), rs.getBoolean(2), rs.getBoolean(3), rs.getBoolean(4)))
				.optional()
				.orElseGet(() -> new PrivacyPreferences(true, true, true, true));
	}

	public PrivacyPreferences update(UUID userId, Boolean discoverable, Boolean allowFriendRequests,
			Boolean showOnlineStatus, Boolean showReadReceipts) {
		if (discoverable == null && allowFriendRequests == null
				&& showOnlineStatus == null && showReadReceipts == null) {
			throw ApiProblem.field("privacy", "Provide at least one privacy preference to update.");
		}
		record UpdateResult(PrivacyPreferences prefs, boolean presenceChanged) {}
		var now = OffsetDateTime.now(clock);
		UpdateResult result = transaction.execute(status -> {
			PrivacyPreferences current = get(userId);
			PrivacyPreferences next = new PrivacyPreferences(
					discoverable != null ? discoverable : current.discoverable(),
					allowFriendRequests != null ? allowFriendRequests : current.allowFriendRequests(),
					showOnlineStatus != null ? showOnlineStatus : current.showOnlineStatus(),
					showReadReceipts != null ? showReadReceipts : current.showReadReceipts());
			db.sql("""
					INSERT INTO user_privacy_preferences
					(user_id, discoverable, allow_friend_requests, show_online_status, show_read_receipts, updated_at)
					VALUES (?, ?, ?, ?, ?, ?)
					ON CONFLICT (user_id) DO UPDATE SET
						discoverable = EXCLUDED.discoverable,
						allow_friend_requests = EXCLUDED.allow_friend_requests,
						show_online_status = EXCLUDED.show_online_status,
						show_read_receipts = EXCLUDED.show_read_receipts,
						updated_at = EXCLUDED.updated_at
					""").params(userId, next.discoverable(), next.allowFriendRequests(),
					next.showOnlineStatus(), next.showReadReceipts(), now).update();
			return new UpdateResult(next, current.showOnlineStatus() != next.showOnlineStatus());
		});
		if (result != null) {
			events.publishEvent(new NotificationPreferencesService.PreferencesUpdated(userId, "privacy"));
			if (result.presenceChanged()) {
				events.publishEvent(new PrivacyPresenceChanged(userId, result.prefs().showOnlineStatus()));
			}
		}
		return result != null ? result.prefs() : get(userId);
	}

	public boolean showsOnlineStatus(UUID userId) {
		return db.sql("SELECT show_online_status FROM user_privacy_preferences WHERE user_id = ?")
				.param(userId).query(Boolean.class).optional().orElse(true);
	}

	public boolean canExchangeReadReceipts(UUID a, UUID b) {
		Integer disabled = db.sql("""
				SELECT COUNT(*) FROM user_privacy_preferences
				WHERE user_id IN (?, ?) AND show_read_receipts = FALSE
				""").params(a, b).query(Integer.class).single();
		return disabled == 0;
	}
}
