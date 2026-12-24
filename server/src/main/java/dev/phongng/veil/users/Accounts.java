package dev.phongng.veil.users;

import java.util.Locale;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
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

	public record Profile(UUID id, String username, String displayName, boolean hasAvatar) {}
	public record ProfileUpdated(UUID userId) {}
	private record Credentials(UUID id, String hash) {}

	public static String normalize(String username) {
		return username == null ? "" : username.strip().toLowerCase(Locale.ROOT);
	}

	public Profile register(String username, String password, String displayName) {
		String validUser = validUsername(username);
		String validDisplay = validDisplayName(displayName);
		validPassword(password, "password");
		UUID id = UUID.randomUUID();
		String hash = passwords.encode(password);
		try {
			transaction.executeWithoutResult(status -> {
				db.sql("INSERT INTO users VALUES (?, ?, ?, ?)").params(id, validUser, validDisplay, hash).update();
				db.sql("INSERT INTO user_privacy_preferences (user_id) VALUES (?)").param(id).update();
			});
		}
		catch (DuplicateKeyException ex) {
			throw ApiProblem.usernameTaken();
		}
		return new Profile(id, validUser, validDisplay, false);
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
				SELECT u.id, u.username, u.display_name, a.user_id IS NOT NULL
				FROM users u LEFT JOIN user_avatars a ON a.user_id = u.id WHERE u.id = ?
				""").param(id).query((rs, row) -> new Profile(rs.getObject(1, UUID.class),
						rs.getString(2), rs.getString(3), rs.getBoolean(4))).single();
	}

	public Profile update(UUID id, String username, String displayName) {
		if (username == null && displayName == null) {
			throw ApiProblem.field("profile", "Provide a username or display name.");
		}
		try {
			db.sql("UPDATE users SET username = COALESCE(?, username), display_name = COALESCE(?, display_name) WHERE id = ?")
					.param(username == null ? null : validUsername(username))
					.param(displayName == null ? null : validDisplayName(displayName))
					.param(id).update();
		}
		catch (DuplicateKeyException ex) {
			throw ApiProblem.usernameTaken();
		}
		events.publishEvent(new ProfileUpdated(id));
		return profile(id);
	}

	public void changePassword(UUID userId, String currentPassword, String newPassword) {
		if (currentPassword == null || currentPassword.isEmpty() || currentPassword.length() > 256) {
			throw new ApiProblem(org.springframework.http.HttpStatus.UNAUTHORIZED,
					"invalid_credentials", "Current password is incorrect.");
		}
		validPassword(newPassword, "newPassword");
		String existingHash = db.sql("SELECT password_hash FROM users WHERE id = ?")
				.param(userId).query(String.class).optional()
				.orElseThrow(ApiProblem::unauthorized);
		if (!passwords.matches(currentPassword, existingHash)) {
			throw new ApiProblem(org.springframework.http.HttpStatus.UNAUTHORIZED,
					"invalid_credentials", "Current password is incorrect.");
		}
		if (newPassword.equals(currentPassword)) {
			throw ApiProblem.field("newPassword", "Choose a different password from your current one.");
		}
		String newHash = passwords.encode(newPassword);
		db.sql("UPDATE users SET password_hash = ? WHERE id = ?").params(newHash, userId).update();
	}

	private static void validPassword(String password, String fieldName) {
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
