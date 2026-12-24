package dev.phongng.veil.security;

import java.time.Duration;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.ReactiveStringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import dev.phongng.veil.api.ApiProblem;

@Component
public class RateLimiter {
	private static final Logger LOG = LoggerFactory.getLogger(RateLimiter.class);
	private static final Duration REDIS_TIMEOUT = Duration.ofSeconds(2);
	private static final RedisScript<List> FIXED_WINDOW = RedisScript.of("""
			local count = redis.call('INCR', KEYS[1])
			local windowMs = tonumber(ARGV[2])
			if count == 1 then
				redis.call('PEXPIRE', KEYS[1], windowMs)
			end
			local pttl = redis.call('PTTL', KEYS[1])
			if pttl < 0 then
				redis.call('PEXPIRE', KEYS[1], windowMs)
				pttl = windowMs
			end
			return { count, pttl }
			""", List.class);

	private final ReactiveStringRedisTemplate redis;
	private final SecurityAuditLogger audit;

	public RateLimiter(ReactiveStringRedisTemplate redis, SecurityAuditLogger audit) {
		this.redis = redis;
		this.audit = audit;
	}

	public record Decision(boolean allowed, long remaining, long retryAfterSeconds) {}

	public Decision check(String key, long limit, Duration window, boolean failClosed) {
		long windowMs = Math.max(1_000L, window.toMillis());
		List<?> result;
		try {
			result = redis.execute(FIXED_WINDOW, List.of(key), List.of(Long.toString(limit), Long.toString(windowMs)))
					.single()
					.timeout(REDIS_TIMEOUT)
					.block();
		}
		catch (RuntimeException ex) {
			if (failClosed) {
				throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "rate_limit_unavailable",
						"Service is temporarily unavailable.");
			}
			LOG.warn("Rate limiter Redis error for key={} (failing open): {}", key, ex.getMessage());
			return new Decision(true, limit, 0);
		}
		if (result == null || result.size() < 2) {
			if (failClosed) {
				throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "rate_limit_unavailable",
						"Service is temporarily unavailable.");
			}
			return new Decision(true, limit, 0);
		}
		long count = toLong(result.get(0));
		long pttlMs = Math.max(1L, toLong(result.get(1)));
		long retryAfterSeconds = Math.max(1L, (pttlMs + 999L) / 1000L);
		if (count > limit) {
			return new Decision(false, 0, retryAfterSeconds);
		}
		return new Decision(true, Math.max(0L, limit - count), 0);
	}

	public void enforceHttp(String key, long limit, Duration window, boolean failClosed,
			String auditScope, String auditSubject) {
		Decision decision = check(key, limit, window, failClosed);
		if (!decision.allowed()) {
			audit.rateLimited(auditScope, auditSubject, decision.retryAfterSeconds());
			var error = new ApiProblem(HttpStatus.TOO_MANY_REQUESTS, "rate_limited", "Try again shortly.");
			error.getHeaders().set(HttpHeaders.RETRY_AFTER, Long.toString(decision.retryAfterSeconds()));
			throw error;
		}
	}

	public void enforceHttp(String key, long limit, Duration window, boolean failClosed,
			String auditScope, String auditSubject, String unavailableCode, String unavailableDetail) {
		Decision decision;
		try {
			decision = check(key, limit, window, failClosed);
		}
		catch (ApiProblem ex) {
			if (ex.getStatusCode() == HttpStatus.SERVICE_UNAVAILABLE) {
				throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, unavailableCode, unavailableDetail);
			}
			throw ex;
		}
		if (!decision.allowed()) {
			audit.rateLimited(auditScope, auditSubject, decision.retryAfterSeconds());
			var error = new ApiProblem(HttpStatus.TOO_MANY_REQUESTS, "rate_limited", "Try again shortly.");
			error.getHeaders().set(HttpHeaders.RETRY_AFTER, Long.toString(decision.retryAfterSeconds()));
			throw error;
		}
	}

	private static long toLong(Object value) {
		if (value instanceof Number number) {
			return number.longValue();
		}
		return Long.parseLong(String.valueOf(value));
	}
}
