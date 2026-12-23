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
public class NotificationPreferencesService {
	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final ApplicationEventPublisher events;
	private final Clock clock;

	public NotificationPreferencesService(JdbcClient db, TransactionTemplate transaction,
			ApplicationEventPublisher events, Clock clock) {
		this.db = db;
		this.transaction = transaction;
		this.events = events;
		this.clock = clock;
	}

	public record NotificationPreferences(boolean messagesEnabled, boolean friendRequestsEnabled,
			boolean callsEnabled, boolean soundEnabled, boolean showPreview) {}

	public record PreferencesUpdated(UUID userId, String scope) {}

	public NotificationPreferences get(UUID userId) {
		return db.sql("""
				SELECT messages_enabled, friend_requests_enabled, calls_enabled, sound_enabled, show_preview
				FROM user_notification_preferences WHERE user_id = ?
				""").param(userId)
				.query((rs, row) -> new NotificationPreferences(
						rs.getBoolean(1), rs.getBoolean(2), rs.getBoolean(3),
						rs.getBoolean(4), rs.getBoolean(5)))
				.optional()
				.orElseGet(() -> new NotificationPreferences(true, true, true, true, true));
	}

	public NotificationPreferences update(UUID userId, Boolean messagesEnabled, Boolean friendRequestsEnabled,
			Boolean callsEnabled, Boolean soundEnabled, Boolean showPreview) {
		if (messagesEnabled == null && friendRequestsEnabled == null
				&& callsEnabled == null && soundEnabled == null && showPreview == null) {
			throw ApiProblem.field("notifications", "Provide at least one notification preference to update.");
		}
		var now = OffsetDateTime.now(clock);
		NotificationPreferences updated = transaction.execute(status -> {
			NotificationPreferences current = get(userId);
			NotificationPreferences next = new NotificationPreferences(
					messagesEnabled != null ? messagesEnabled : current.messagesEnabled(),
					friendRequestsEnabled != null ? friendRequestsEnabled : current.friendRequestsEnabled(),
					callsEnabled != null ? callsEnabled : current.callsEnabled(),
					soundEnabled != null ? soundEnabled : current.soundEnabled(),
					showPreview != null ? showPreview : current.showPreview());
			db.sql("""
					INSERT INTO user_notification_preferences
					(user_id, messages_enabled, friend_requests_enabled, calls_enabled, sound_enabled, show_preview, updated_at)
					VALUES (?, ?, ?, ?, ?, ?, ?)
					ON CONFLICT (user_id) DO UPDATE SET
						messages_enabled = EXCLUDED.messages_enabled,
						friend_requests_enabled = EXCLUDED.friend_requests_enabled,
						calls_enabled = EXCLUDED.calls_enabled,
						sound_enabled = EXCLUDED.sound_enabled,
						show_preview = EXCLUDED.show_preview,
						updated_at = EXCLUDED.updated_at
					""").params(userId, next.messagesEnabled(), next.friendRequestsEnabled(),
					next.callsEnabled(), next.soundEnabled(), next.showPreview(), now).update();
			return next;
		});
		events.publishEvent(new PreferencesUpdated(userId, "notifications"));
		return updated != null ? updated : get(userId);
	}
}
