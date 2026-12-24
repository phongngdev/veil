package dev.phongng.veil.auth;
import dev.phongng.veil.api.ApiProblem;

import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

import dev.phongng.veil.security.RateLimitProperties;
import dev.phongng.veil.security.RateLimiter;
import dev.phongng.veil.security.SecurityAuditLogger;
import dev.phongng.veil.users.Accounts;

@RestController
@RequestMapping("/api/v1/auth")
class AuthController {
	private static final String WEB_PATH = "/api/v1/auth/web";
	private static final String COOKIE = "veil_refresh";
	private final Accounts accounts;
	private final Sessions sessions;
	private final AuthLimits limits;
	private final RateLimiter rateLimiter;
	private final RateLimitProperties rateLimitProperties;
	private final SecurityAuditLogger audit;
	private final boolean secureCookies;
	private final String webOrigin;
	private final Clock clock;

	AuthController(Accounts accounts, Sessions sessions, AuthLimits limits,
			RateLimiter rateLimiter, RateLimitProperties rateLimitProperties,
			SecurityAuditLogger audit, Clock clock,
			@Value("${veil.auth.secure-cookies:true}") boolean secureCookies,
			@Value("${veil.auth.web-origin:http://localhost:4200}") String webOrigin) {
		this.accounts = accounts;
		this.sessions = sessions;
		this.limits = limits;
		this.rateLimiter = rateLimiter;
		this.rateLimitProperties = rateLimitProperties;
		this.audit = audit;
		this.clock = clock;
		this.secureCookies = secureCookies;
		this.webOrigin = webOrigin;
	}

	record Registration(String username, String password, String displayName) {}
	record Login(String username, String password, String deviceName, String platform) {}
	record Refresh(String refreshToken) {}
	record ChangePassword(String currentPassword, String newPassword) {}
	record RevokeOthersResult(int revokedCount) {}
	record Access(String accessToken, long expiresIn, UUID sessionId) {}
	record NativeAccess(String accessToken, long expiresIn, UUID sessionId, String refreshToken) {}

	@PostMapping(path = "/register", consumes = "application/json")
	@ResponseStatus(HttpStatus.CREATED)
	Accounts.Profile register(@RequestBody Registration body, HttpServletRequest request) {
		limits.register(request.getRemoteAddr());
		return accounts.register(body.username(), body.password(), body.displayName());
	}

	@GetMapping("/web/csrf")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void csrf(CsrfToken token) {
		token.getToken();
	}

	@PostMapping(path = "/web/login", consumes = "application/json")
	Access webLogin(@RequestBody Login body, @CookieValue(name = COOKIE, required = false) String previous,
			HttpServletRequest request, HttpServletResponse response) {
		verifyOrigin(request);
		var user = login(body, request);
		return webTokens(sessions.login(user, "web", previous, metadata(body, request, "web")), response);
	}

	@PostMapping("/web/refresh")
	Access webRefresh(@CookieValue(name = COOKIE, required = false) String token,
			HttpServletRequest request, HttpServletResponse response) {
		verifyOrigin(request);
		limits.refresh(request.getRemoteAddr());
		try {
			return webTokens(sessions.refresh(token, "web",
					request.getHeader(HttpHeaders.USER_AGENT), request.getRemoteAddr()), response);
		}
		catch (ApiProblem ex) {
			if (ex.getStatusCode().value() == 401) {
				setCookie(response, "", Duration.ZERO);
			}
			throw ex;
		}
	}

	@PostMapping("/web/logout")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void webLogout(@CookieValue(name = COOKIE, required = false) String token,
			@RequestHeader(name = "X-Veil-Session", required = false) UUID expectedSession,
			HttpServletRequest request, HttpServletResponse response) {
		verifyOrigin(request);
		sessions.logout(token, "web", expectedSession);
		setCookie(response, "", Duration.ZERO);
	}

	@PostMapping(path = "/native/login", consumes = "application/json")
	NativeAccess nativeLogin(@RequestBody Login body, HttpServletRequest request) {
		return nativeTokens(sessions.login(login(body, request), "native", null, metadata(body, request, "native")));
	}

	@PostMapping(path = "/native/refresh", consumes = "application/json")
	NativeAccess nativeRefresh(@RequestBody Refresh body, HttpServletRequest request) {
		limits.refresh(request.getRemoteAddr());
		return nativeTokens(sessions.refresh(body.refreshToken(), "native",
				request.getHeader(HttpHeaders.USER_AGENT), request.getRemoteAddr()));
	}

	@PostMapping(path = "/native/logout", consumes = "application/json")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void nativeLogout(@RequestBody Refresh body) {
		sessions.logout(body.refreshToken(), "native", null);
	}

	@GetMapping("/sessions")
	List<Sessions.SessionView> list(@AuthenticationPrincipal Sessions.Principal principal) {
		return sessions.list(principal);
	}

	@DeleteMapping("/sessions")
	RevokeOthersResult revokeOthers(@AuthenticationPrincipal Sessions.Principal principal) {
		int revoked = sessions.revokeOtherSessions(principal.userId(), principal.sessionId());
		audit.sessionsRevokedOthers(principal.userId(), principal.sessionId(), revoked);
		return new RevokeOthersResult(revoked);
	}

	@DeleteMapping("/sessions/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void revoke(@AuthenticationPrincipal Sessions.Principal principal, @PathVariable UUID id) {
		sessions.revoke(principal, id);
	}

	@PostMapping(path = "/password", consumes = "application/json")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void changePassword(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody ChangePassword body) {
		rateLimiter.enforceHttp(
				"veil:auth:password:user:" + principal.userId(),
				rateLimitProperties.getPasswordChange(),
				Duration.ofMinutes(1),
				true,
				"password_change",
				principal.userId().toString(),
				"rate_limit_unavailable",
				"Authentication is temporarily unavailable.");
		accounts.changePassword(principal.userId(), body.currentPassword(), body.newPassword());
		int revoked = sessions.revokeOtherSessions(principal.userId(), principal.sessionId());
		audit.passwordChanged(principal.userId(), principal.sessionId(), revoked);
	}

	private UUID login(Login body, HttpServletRequest request) {
		String ip = request.getRemoteAddr();
		limits.login(ip, body.username());
		try {
			return accounts.authenticate(body.username(), body.password());
		}
		catch (ApiProblem ex) {
			if (ex.getStatusCode().value() == 401) {
				audit.loginFailed(Accounts.normalize(body.username()), ip);
			}
			throw ex;
		}
	}

	private static Sessions.SessionMetadata metadata(Login body, HttpServletRequest request, String clientType) {
		return Sessions.SessionMetadata.sanitize(
				body.deviceName(),
				body.platform(),
				request.getHeader(HttpHeaders.USER_AGENT),
				request.getRemoteAddr(),
				clientType);
	}

	private void verifyOrigin(HttpServletRequest request) {
		String origin = request.getHeader(HttpHeaders.ORIGIN);
		if (!webOrigin.equals(origin)) {
			audit.originRejected(request.getRequestURI(), origin);
			throw new ApiProblem(HttpStatus.FORBIDDEN, "origin_rejected", "Request origin is forbidden.");
		}
	}

	private Access webTokens(Sessions.Tokens tokens, HttpServletResponse response) {
		setCookie(response, tokens.refreshToken(), Duration.between(OffsetDateTime.now(clock), tokens.refreshExpiresAt()));
		return new Access(tokens.accessToken(), tokens.expiresIn(), tokens.sessionId());
	}

	private NativeAccess nativeTokens(Sessions.Tokens tokens) {
		return new NativeAccess(tokens.accessToken(), tokens.expiresIn(), tokens.sessionId(), tokens.refreshToken());
	}

	private void setCookie(HttpServletResponse response, String value, Duration lifetime) {
		response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(COOKIE, value)
				.httpOnly(true).secure(secureCookies).sameSite("Strict").path(WEB_PATH)
				.maxAge(lifetime.isNegative() ? Duration.ZERO : lifetime).build().toString());
	}
}
