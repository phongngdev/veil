package dev.phongng.veil.realtime;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.redis.core.ReactiveStringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.auth.Sessions;

@Service
public class WsTicketService {
	private static final Duration REDIS_TIMEOUT = Duration.ofSeconds(2);
	private static final Duration TICKET_TTL = Duration.ofSeconds(30);
	private static final int TICKET_LIMIT_PER_MIN = 60;
	private static final String KEY_PREFIX = "veil:ws:ticket:";
	private static final String LIMIT_PREFIX = "veil:ws:ticket:limit:";
	private static final SecureRandom RANDOM = new SecureRandom();
	private static final RedisScript<Long> INCREMENT = RedisScript.of("""
			local count = redis.call('INCR', KEYS[1])
			if count == 1 then redis.call('EXPIRE', KEYS[1], 60) end
			if count > tonumber(ARGV[1]) then return redis.call('TTL', KEYS[1]) end
			return -1
			""", Long.class);
	private static final RedisScript<String> GET_AND_DELETE = RedisScript.of("""
			local val = redis.call('GET', KEYS[1])
			if val then redis.call('DEL', KEYS[1]) end
			return val
			""", String.class);

	private final ReactiveStringRedisTemplate redis;
	private final Sessions sessions;

	public WsTicketService(ReactiveStringRedisTemplate redis, Sessions sessions) {
		this.redis = redis;
		this.sessions = sessions;
	}

	public record TicketView(String ticket, long expiresIn) {}

	public TicketView issue(Sessions.Principal principal) {
		enforceLimit(principal.userId());
		String raw = randomToken();
		String key = KEY_PREFIX + digestHex(raw);
		String value = principal.userId() + ":" + principal.sessionId();
		try {
			Boolean ok = redis.opsForValue().set(key, value, TICKET_TTL).timeout(REDIS_TIMEOUT).block();
			if (!Boolean.TRUE.equals(ok)) {
				throw unavailable();
			}
		}
		catch (ApiProblem ex) {
			throw ex;
		}
		catch (RuntimeException ex) {
			throw unavailable();
		}
		return new TicketView(raw, TICKET_TTL.toSeconds());
	}

	public Optional<Sessions.Principal> consume(String ticket) {
		if (ticket == null || ticket.length() != 43 || !ticket.matches("[A-Za-z0-9_-]+")) {
			return Optional.empty();
		}
		String key = KEY_PREFIX + digestHex(ticket);
		String value;
		try {
			value = redis.execute(GET_AND_DELETE, List.of(key), List.of())
					.singleOrEmpty().timeout(REDIS_TIMEOUT).block();
		}
		catch (RuntimeException ex) {
			return Optional.empty();
		}
		if (value == null) {
			return Optional.empty();
		}
		int sep = value.indexOf(':');
		if (sep <= 0 || sep >= value.length() - 1) {
			return Optional.empty();
		}
		try {
			UUID userId = UUID.fromString(value.substring(0, sep));
			UUID sessionId = UUID.fromString(value.substring(sep + 1));
			if (!sessions.isSessionActive(sessionId)) {
				return Optional.empty();
			}
			return Optional.of(new Sessions.Principal(userId, sessionId));
		}
		catch (IllegalArgumentException ex) {
			return Optional.empty();
		}
	}

	private void enforceLimit(UUID userId) {
		Long ttl;
		try {
			ttl = redis.execute(INCREMENT, List.of(LIMIT_PREFIX + userId),
					List.of(Integer.toString(TICKET_LIMIT_PER_MIN)))
					.single().timeout(REDIS_TIMEOUT).block();
		}
		catch (RuntimeException ex) {
			throw unavailable();
		}
		if (ttl != null && ttl >= 0) {
			var error = new ApiProblem(HttpStatus.TOO_MANY_REQUESTS, "rate_limited", "Try again shortly.");
			error.getHeaders().set(HttpHeaders.RETRY_AFTER, Long.toString(Math.max(1, ttl)));
			throw error;
		}
	}

	private static ApiProblem unavailable() {
		return new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "realtime_unavailable",
				"Real-time service is temporarily unavailable.");
	}

	private static String randomToken() {
		byte[] bytes = new byte[32];
		RANDOM.nextBytes(bytes);
		return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
	}

	private static String digestHex(String token) {
		try {
			byte[] hash = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII));
			return HexFormat.of().formatHex(hash);
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex);
		}
	}
}
