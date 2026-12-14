package dev.phongng.veil.auth;
import dev.phongng.veil.api.ApiProblem;

import java.time.Duration;
import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.ReactiveStringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import dev.phongng.veil.users.Accounts;

@Component
class AuthLimits {
	private static final RedisScript<Long> INCREMENT = RedisScript.of("""
			local count = redis.call('INCR', KEYS[1])
			if count == 1 then redis.call('EXPIRE', KEYS[1], 60) end
			if count > tonumber(ARGV[1]) then return redis.call('TTL', KEYS[1]) end
			return -1
			""", Long.class);
	private final ReactiveStringRedisTemplate redis;
	private final int registerLimit;
	private final int loginLimit;
	private final int refreshLimit;
	private final int usernameLimit;

	AuthLimits(ReactiveStringRedisTemplate redis,
			@Value("${veil.auth.register-limit:10}") int registerLimit,
			@Value("${veil.auth.login-limit:60}") int loginLimit,
			@Value("${veil.auth.refresh-limit:120}") int refreshLimit,
			@Value("${veil.auth.username-limit:10}") int usernameLimit) {
		this.redis = redis;
		this.registerLimit = registerLimit;
		this.loginLimit = loginLimit;
		this.refreshLimit = refreshLimit;
		this.usernameLimit = usernameLimit;
	}

	void register(String ip) {
		check("register:ip:" + ip, registerLimit);
	}

	void login(String ip, String username) {
		check("login:ip:" + ip, loginLimit);
		String normalized = Accounts.normalize(username);
		if (normalized.matches("[a-z0-9_]{3,32}")) {
			check("login:user:" + normalized, usernameLimit);
		}
	}

	void refresh(String ip) {
		check("refresh:ip:" + ip, refreshLimit);
	}

	private void check(String key, int limit) {
		Long ttl;
		try {
			ttl = redis.execute(INCREMENT, List.of("veil:auth:" + key), List.of(Integer.toString(limit)))
					.single().timeout(Duration.ofSeconds(2)).block();
		}
		catch (RuntimeException ex) {
			throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "rate_limit_unavailable",
					"Authentication is temporarily unavailable.");
		}
		if (ttl != null && ttl >= 0) {
			var error = new ApiProblem(HttpStatus.TOO_MANY_REQUESTS, "rate_limited", "Try again shortly.");
			error.getHeaders().set(HttpHeaders.RETRY_AFTER, Long.toString(Math.max(1, ttl)));
			throw error;
		}
	}
}
