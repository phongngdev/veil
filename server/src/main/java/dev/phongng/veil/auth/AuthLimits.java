package dev.phongng.veil.auth;

import java.time.Duration;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import dev.phongng.veil.security.RateLimiter;
import dev.phongng.veil.users.Accounts;

@Component
class AuthLimits {
	private static final Duration WINDOW = Duration.ofMinutes(1);
	private final RateLimiter rateLimiter;
	private final int registerLimit;
	private final int loginLimit;
	private final int refreshLimit;
	private final int usernameLimit;

	AuthLimits(RateLimiter rateLimiter,
			@Value("${veil.auth.register-limit:10}") int registerLimit,
			@Value("${veil.auth.login-limit:60}") int loginLimit,
			@Value("${veil.auth.refresh-limit:120}") int refreshLimit,
			@Value("${veil.auth.username-limit:10}") int usernameLimit) {
		this.rateLimiter = rateLimiter;
		this.registerLimit = registerLimit;
		this.loginLimit = loginLimit;
		this.refreshLimit = refreshLimit;
		this.usernameLimit = usernameLimit;
	}

	void register(String ip) {
		check("register:ip:" + ip, registerLimit, "auth_register", ip);
	}

	void login(String ip, String username) {
		check("login:ip:" + ip, loginLimit, "auth_login_ip", ip);
		String normalized = Accounts.normalize(username);
		if (normalized.matches("[a-z0-9_]{3,32}")) {
			check("login:user:" + normalized, usernameLimit, "auth_login_user", normalized);
		}
	}

	void refresh(String ip) {
		check("refresh:ip:" + ip, refreshLimit, "auth_refresh", ip);
	}

	private void check(String key, int limit, String scope, String subject) {
		rateLimiter.enforceHttp(
				"veil:auth:" + key,
				limit,
				WINDOW,
				true,
				scope,
				subject,
				"rate_limit_unavailable",
				"Authentication is temporarily unavailable.");
	}
}
