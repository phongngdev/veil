package dev.phongng.veil.auth;
import dev.phongng.veil.api.ApiProblem;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class Sessions {
	private static final Logger LOG = LoggerFactory.getLogger(Sessions.class);
	private static final SecureRandom RANDOM = new SecureRandom();
	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final ApplicationEventPublisher events;
	private final Clock clock;
	private final Duration accessLifetime;
	private final Duration idleLifetime;
	private final Duration absoluteLifetime;

	public Sessions(JdbcClient db, TransactionTemplate transaction, ApplicationEventPublisher events, Clock clock,
			@Value("${veil.auth.access-lifetime:PT10M}") Duration accessLifetime,
			@Value("${veil.auth.idle-lifetime:P7D}") Duration idleLifetime,
			@Value("${veil.auth.absolute-lifetime:P30D}") Duration absoluteLifetime) {
		this.db = db;
		this.transaction = transaction;
		this.events = events;
		this.clock = clock;
		this.accessLifetime = accessLifetime;
		this.idleLifetime = idleLifetime;
		this.absoluteLifetime = absoluteLifetime;
	}

	public record Principal(UUID userId, UUID sessionId) {}
	public record SessionRevoked(UUID sessionId) {}
	public record Tokens(String accessToken, long expiresIn, UUID sessionId, String refreshToken,
			OffsetDateTime refreshExpiresAt) {}
	public record SessionView(UUID id, String clientType, OffsetDateTime createdAt,
			OffsetDateTime lastRefreshedAt, OffsetDateTime expiresAt, boolean current) {}
	private record Refresh(UUID sessionId, OffsetDateTime usedAt, OffsetDateTime idleExpiry,
			OffsetDateTime absoluteExpiry, OffsetDateTime revokedAt) {}

	public Tokens login(UUID user, String client, String previousRefresh) {
		UUID[] revoked = new UUID[1];
		Tokens tokens = transaction.execute(status -> {
			revoked[0] = logoutLocked(previousRefresh, client);
			var now = now();
			var deadline = now.plus(absoluteLifetime);
			var idle = earlier(now.plus(idleLifetime), deadline);
			UUID id = UUID.randomUUID();
			db.sql("""
					INSERT INTO auth_sessions
					(id, user_id, client_type, created_at, last_refreshed_at, idle_expires_at, expires_at)
					VALUES (?, ?, ?, ?, ?, ?, ?)
					""").params(id, user, client, now, now, idle, deadline).update();
			LOG.info("Session created id={} client={}", id, client);
			return issue(id, now, idle);
		});
		if (revoked[0] != null) {
			events.publishEvent(new SessionRevoked(revoked[0]));
		}
		return tokens;
	}

	public Tokens refresh(String token, String client) {
		UUID[] revoked = new UUID[1];
		Tokens tokens = transaction.execute(status -> {
			var candidate = lockRefresh(token, client);
			var now = now();
			if (candidate.isEmpty()) {
				return null;
			}
			var refresh = candidate.get();
			if (refresh.revokedAt() != null || !now.isBefore(refresh.idleExpiry())) {
				return null;
			}
			if (refresh.usedAt() != null) {
				revokeLocked(refresh.sessionId(), now);
				revoked[0] = refresh.sessionId();
				LOG.warn("Refresh token reuse revoked session id={}", refresh.sessionId());
				return null;
			}
			var idle = earlier(now.plus(idleLifetime), refresh.absoluteExpiry());
			db.sql("UPDATE refresh_tokens SET used_at = ? WHERE digest = ?")
					.params(now, digest(token)).update();
			db.sql("UPDATE auth_sessions SET last_refreshed_at = ?, idle_expires_at = ? WHERE id = ?")
					.params(now, idle, refresh.sessionId()).update();
			return issue(refresh.sessionId(), now, idle);
		});
		if (revoked[0] != null) {
			events.publishEvent(new SessionRevoked(revoked[0]));
		}
		if (tokens == null) {
			throw ApiProblem.unauthorized();
		}
		return tokens;
	}

	public boolean isSessionActive(UUID sessionId) {
		if (sessionId == null) {
			return false;
		}
		return db.sql("""
				SELECT 1 FROM auth_sessions
				WHERE id = ? AND revoked_at IS NULL AND idle_expires_at > ?
				""").params(sessionId, now()).query(Integer.class).optional().isPresent();
	}

	public Optional<Principal> authenticate(String token) {
		if (!validToken(token)) {
			return Optional.empty();
		}
		var now = now();
		return db.sql("""
				SELECT s.user_id, s.id FROM access_tokens a
				JOIN auth_sessions s ON s.id = a.session_id
				WHERE a.digest = ? AND a.expires_at > ? AND s.idle_expires_at > ? AND s.revoked_at IS NULL
				""").params(digest(token), now, now)
				.query((rs, row) -> new Principal(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)))
				.optional();
	}

	public List<SessionView> list(Principal principal) {
		return db.sql("""
				SELECT id, client_type, created_at, last_refreshed_at, idle_expires_at
				FROM auth_sessions WHERE user_id = ? AND revoked_at IS NULL AND idle_expires_at > ?
				ORDER BY created_at DESC, id
				""").params(principal.userId(), now()).query((rs, row) -> {
			var id = rs.getObject(1, UUID.class);
			return new SessionView(id, rs.getString(2), rs.getObject(3, OffsetDateTime.class),
					rs.getObject(4, OffsetDateTime.class), rs.getObject(5, OffsetDateTime.class),
					id.equals(principal.sessionId()));
		}).list();
	}

	public void revoke(Principal principal, UUID id) {
		int changed = db.sql("""
				UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ? AND id = ?
				""").params(now(), principal.userId(), id).update();
		if (changed == 0) {
			throw ApiProblem.missing();
		}
		LOG.info("Session revoked id={}", id);
		events.publishEvent(new SessionRevoked(id));
	}

	public void logout(String token, String client, UUID expectedSession) {
		UUID revoked = transaction.execute(status -> lockRefresh(token, client).map(refresh -> {
			if (expectedSession != null && !expectedSession.equals(refresh.sessionId())) {
				throw new ApiProblem(HttpStatus.CONFLICT, "session_changed", "The active session changed.");
			}
			revokeLocked(refresh.sessionId(), now());
			LOG.info("Session signed out id={}", refresh.sessionId());
			return refresh.sessionId();
		}).orElse(null));
		if (revoked != null) {
			events.publishEvent(new SessionRevoked(revoked));
		}
	}

	private UUID logoutLocked(String token, String client) {
		return lockRefresh(token, client).map(refresh -> {
			revokeLocked(refresh.sessionId(), now());
			return refresh.sessionId();
		}).orElse(null);
	}

	private Optional<Refresh> lockRefresh(String token, String client) {
		if (!validToken(token)) {
			return Optional.empty();
		}
		byte[] hash = digest(token);
		var session = db.sql("""
				SELECT s.id FROM auth_sessions s JOIN refresh_tokens r ON r.session_id = s.id
				WHERE r.digest = ? AND s.client_type = ? FOR UPDATE OF s
				""").params(hash, client).query(UUID.class).optional();
		// A competing rotation can commit while the first statement waits for the session lock.
		return session.flatMap(id -> db.sql("""
				SELECT r.used_at, s.idle_expires_at, s.expires_at, s.revoked_at
				FROM auth_sessions s JOIN refresh_tokens r ON r.session_id = s.id
				WHERE s.id = ? AND r.digest = ?
				""").params(id, hash).query((rs, row) -> new Refresh(id, rs.getObject(1, OffsetDateTime.class),
						rs.getObject(2, OffsetDateTime.class), rs.getObject(3, OffsetDateTime.class),
						rs.getObject(4, OffsetDateTime.class))).optional());
	}

	private void revokeLocked(UUID id, OffsetDateTime now) {
		db.sql("UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
				.params(now, id).update();
	}

	private Tokens issue(UUID id, OffsetDateTime now, OffsetDateTime idleExpiry) {
		String access = randomToken();
		String refresh = randomToken();
		var accessExpiry = earlier(now.plus(accessLifetime), idleExpiry);
		db.sql("INSERT INTO access_tokens VALUES (?, ?, ?)").params(digest(access), id, accessExpiry).update();
		db.sql("INSERT INTO refresh_tokens (digest, session_id) VALUES (?, ?)").params(digest(refresh), id).update();
		return new Tokens(access, Duration.between(now, accessExpiry).toSeconds(), id, refresh, idleExpiry);
	}

	@Scheduled(fixedDelayString = "${veil.auth.cleanup-delay:PT1M}")
	void cleanup() {
		var now = now();
		db.sql("""
				DELETE FROM access_tokens WHERE digest IN
				(SELECT digest FROM access_tokens WHERE expires_at <= ? ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED)
				""").param(now).update();
		db.sql("""
				DELETE FROM auth_sessions WHERE id IN
				(SELECT id FROM auth_sessions WHERE expires_at <= ? ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED)
				""").param(now).update();
	}

	private OffsetDateTime now() {
		return OffsetDateTime.now(clock);
	}

	private static OffsetDateTime earlier(OffsetDateTime first, OffsetDateTime second) {
		return first.isBefore(second) ? first : second;
	}

	private static boolean validToken(String token) {
		return token != null && token.length() == 43 && token.matches("[A-Za-z0-9_-]+");
	}

	private static String randomToken() {
		byte[] entropy = new byte[32];
		RANDOM.nextBytes(entropy);
		return Base64.getUrlEncoder().withoutPadding().encodeToString(entropy);
	}

	private static byte[] digest(String token) {
		try {
			return MessageDigest.getInstance("SHA-256").digest(token.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex);
		}
	}
}
