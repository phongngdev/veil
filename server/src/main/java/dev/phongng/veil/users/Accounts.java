package dev.phongng.veil.users;

import java.time.OffsetDateTime;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import dev.phongng.veil.api.ApiProblem;

@Service
public class Accounts {
	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final PasswordEncoder passwords;
	private final ApplicationEventPublisher events;
	private final String dummyHash;

	public Accounts(JdbcClient db, TransactionTemplate transaction, PasswordEncoder passwords,
			ApplicationEventPublisher events) {
		this.db = db;
		this.transaction = transaction;
		this.passwords = passwords;
		this.events = events;
		this.dummyHash = passwords.encode(UUID.randomUUID().toString());
	}

	public record Profile(UUID id, String username, String displayName, boolean hasAvatar,
			String email, boolean emailVerified, boolean securityAlertsEnabled,
			String bio, String statusText, boolean hasBanner, OffsetDateTime createdAt) {
		public Profile(UUID id, String username, String displayName, boolean hasAvatar) {
			this(id, username, displayName, hasAvatar, null, false, true, null, null, false, null);
		}

		public Profile(UUID id, String username, String displayName, boolean hasAvatar,
				String email, boolean emailVerified, boolean securityAlertsEnabled) {
			this(id, username, displayName, hasAvatar, email, emailVerified, securityAlertsEnabled,
					null, null, false, null);
		}
	}
	public record VerifiedEmailAccount(UUID id, String displayName, String email, boolean securityAlertsEnabled) {}
	public record ProfileUpdated(UUID userId) {}
	private record Credentials(UUID id, String hash) {}

	public static String normalize(String username) {
		return username == null ? "" : username.strip().toLowerCase(Locale.ROOT);
	}

	public static String normalizeEmail(String email) {
		return email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
	}

	public Profile register(String username, String password, String displayName) {
		return register(username, password, displayName, null);
	}

	public Profile register(String username, String password, String displayName, String email) {
		String validUser = validUsername(username);
		String validDisplay = validDisplayName(displayName);
		validPassword(password, "password");
		String validEmail = (email == null || email.isBlank()) ? null : validEmail(email);
		UUID id = UUID.randomUUID();
		String hash = passwords.encode(password);
		try {
			transaction.executeWithoutResult(status -> {
				db.sql("INSERT INTO users (id, username, display_name, password_hash, email) VALUES (?, ?, ?, ?, ?)")
						.params(id, validUser, validDisplay, hash, validEmail).update();
				db.sql("INSERT INTO user_privacy_preferences (user_id) VALUES (?)").param(id).update();
			});
		}
		catch (DuplicateKeyException ex) {
			String msg = ex.getMessage() == null ? "" : ex.getMessage().toLowerCase(Locale.ROOT);
			if (msg.contains("users_email_unique_idx") || msg.contains("(email)")) {
				throw emailTaken();
			}
			throw ApiProblem.usernameTaken();
		}
		return new Profile(id, validUser, validDisplay, false, validEmail, false, true,
				null, null, false, OffsetDateTime.now());
	}

	public UUID authenticate(String username, String password) {
		if (password == null || password.length() > 256) {
			throw ApiProblem.unauthorized();
		}
		var credentials = db.sql("SELECT id, password_hash FROM users WHERE username = ?")
				.param(normalize(username)).query((rs, row) ->
						new Credentials(rs.getObject(1, UUID.class), rs.getString(2))).optional();
		boolean matches = passwords.matches(password, credentials.map(Credentials::hash).orElse(dummyHash));
		if (!matches || credentials.isEmpty()) {
			throw ApiProblem.unauthorized();
		}
		return credentials.get().id();
	}

	public Profile profile(UUID id) {
		return db.sql("""
				SELECT u.id, u.username, u.display_name, a.user_id IS NOT NULL,
				       u.email, u.email_verified_at IS NOT NULL, u.security_alerts_enabled,
				       u.bio, u.status_text, b.user_id IS NOT NULL, u.created_at
				FROM users u
				LEFT JOIN user_avatars a ON a.user_id = u.id
				LEFT JOIN user_banners b ON b.user_id = u.id
				WHERE u.id = ?
				""").param(id).query((rs, row) -> new Profile(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getString(3),
						rs.getBoolean(4),
						rs.getString(5),
						rs.getBoolean(6),
						rs.getBoolean(7),
						rs.getString(8),
						rs.getString(9),
						rs.getBoolean(10),
						rs.getObject(11, OffsetDateTime.class)))
				.single();
	}

	public Profile setEmail(UUID userId, String email) {
		String validEmail = validEmail(email);
		try {
			db.sql("UPDATE users SET email = ?, email_verified_at = NULL WHERE id = ?")
					.params(validEmail, userId).update();
		}
		catch (DuplicateKeyException ex) {
			throw emailTaken();
		}
		return profile(userId);
	}

	public Profile removeEmail(UUID userId) {
		db.sql("UPDATE users SET email = NULL, email_verified_at = NULL WHERE id = ?")
				.param(userId).update();
		return profile(userId);
	}

	public Profile markEmailVerified(UUID userId, String email) {
		db.sql("""
				UPDATE users SET email_verified_at = now()
				WHERE id = ? AND email = ?
				""").params(userId, email).update();
		return profile(userId);
	}

	public Profile setSecurityAlertsEnabled(UUID userId, boolean enabled) {
		db.sql("UPDATE users SET security_alerts_enabled = ? WHERE id = ?")
				.params(enabled, userId).update();
		return profile(userId);
	}

	public Optional<VerifiedEmailAccount> findVerifiedByEmail(String email) {
		String normalized = normalizeEmail(email);
		if (normalized.isEmpty()) {
			return Optional.empty();
		}
		return db.sql("""
				SELECT id, display_name, email, security_alerts_enabled
				FROM users
				WHERE email = ? AND email_verified_at IS NOT NULL
				""").param(normalized)
				.query((rs, row) -> new VerifiedEmailAccount(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getString(3),
						rs.getBoolean(4)))
				.optional();
	}

	public Optional<VerifiedEmailAccount> findAlertTarget(UUID userId) {
		return db.sql("""
				SELECT id, display_name, email, security_alerts_enabled
				FROM users
				WHERE id = ? AND email IS NOT NULL AND email_verified_at IS NOT NULL AND security_alerts_enabled = TRUE
				""").param(userId)
				.query((rs, row) -> new VerifiedEmailAccount(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getString(3),
						rs.getBoolean(4)))
				.optional();
	}

	public void resetPassword(UUID userId, String newPassword) {
		validPassword(newPassword, "newPassword");
		String newHash = passwords.encode(newPassword);
		db.sql("UPDATE users SET password_hash = ? WHERE id = ?").params(newHash, userId).update();
	}

	public Profile update(UUID id, String username, String displayName) {
		return update(id, username, displayName, null, null);
	}

	public Profile update(UUID id, String username, String displayName, String bio, String statusText) {
		if (username == null && displayName == null && bio == null && statusText == null) {
			throw ApiProblem.field("profile", "Provide at least one profile field to update.");
		}
		String nextUsername = username == null ? null : validUsername(username);
		String nextDisplay = displayName == null ? null : validDisplayName(displayName);
		boolean updateBio = bio != null;
		String nextBio = updateBio ? validOptionalText(bio, "bio", 240) : null;
		boolean updateStatus = statusText != null;
		String nextStatus = updateStatus ? validOptionalText(statusText, "statusText", 80) : null;
		try {
			db.sql("""
					UPDATE users
					SET username = COALESCE(?, username),
					    display_name = COALESCE(?, display_name),
					    bio = CASE WHEN ? THEN ? ELSE bio END,
					    status_text = CASE WHEN ? THEN ? ELSE status_text END
					WHERE id = ?
					""")
					.param(nextUsername)
					.param(nextDisplay)
					.param(updateBio)
					.param(nextBio)
					.param(updateStatus)
					.param(nextStatus)
					.param(id).update();
		}
		catch (DuplicateKeyException ex) {
			throw ApiProblem.usernameTaken();
		}
		events.publishEvent(new ProfileUpdated(id));
		return profile(id);
	}

	private static String validOptionalText(String input, String fieldName, int maxCodePoints) {
		String trimmed = input.strip();
		if (trimmed.isEmpty()) {
			return null;
		}
		if (trimmed.indexOf(0) >= 0 || trimmed.codePointCount(0, trimmed.length()) > maxCodePoints) {
			throw ApiProblem.field(fieldName, "Use up to " + maxCodePoints + " characters.");
		}
		return trimmed;
	}

	public void changePassword(UUID userId, String currentPassword, String newPassword) {
		if (currentPassword == null || currentPassword.isEmpty() || currentPassword.length() > 256) {
			throw new ApiProblem(HttpStatus.UNAUTHORIZED,
					"invalid_credentials", "Current password is incorrect.");
		}
		validPassword(newPassword, "newPassword");
		String existingHash = db.sql("SELECT password_hash FROM users WHERE id = ?")
				.param(userId).query(String.class).optional()
				.orElseThrow(ApiProblem::unauthorized);
		if (!passwords.matches(currentPassword, existingHash)) {
			throw new ApiProblem(HttpStatus.UNAUTHORIZED,
					"invalid_credentials", "Current password is incorrect.");
		}
		if (newPassword.equals(currentPassword)) {
			throw ApiProblem.field("newPassword", "Choose a different password from your current one.");
		}
		String newHash = passwords.encode(newPassword);
		db.sql("UPDATE users SET password_hash = ? WHERE id = ?").params(newHash, userId).update();
	}

	public static String validEmail(String input) {
		String email = normalizeEmail(input);
		if (email.isEmpty() || email.length() > 254
				|| email.indexOf(0) >= 0
				|| !email.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")) {
			throw ApiProblem.field("email", "Enter a valid email address.");
		}
		return email;
	}

	private static ApiProblem emailTaken() {
		return new ApiProblem(HttpStatus.CONFLICT, "email_taken", "This email address is already in use.");
	}

	public static void validPassword(String password, String fieldName) {
		if (password == null || password.length() > 256
				|| password.codePointCount(0, password.length()) < 15
				|| password.codePointCount(0, password.length()) > 128) {
			throw ApiProblem.field(fieldName, "Use 15 to 128 characters.");
		}
	}

	private static String validUsername(String input) {
		String username = normalize(input);
		if (!username.matches("[a-z0-9_]{3,32}")) {
			throw ApiProblem.field("username", "Use 3 to 32 letters, numbers, or underscores.");
		}
		return username;
	}

	private static String validDisplayName(String input) {
		String value = input == null ? "" : input.strip();
		if (value.isEmpty() || value.indexOf(0) >= 0 || value.codePointCount(0, value.length()) > 64) {
			throw ApiProblem.field("displayName", "Use 1 to 64 characters.");
		}
		return value;
	}
}
