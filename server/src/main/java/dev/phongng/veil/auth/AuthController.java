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

import dev.phongng.veil.mail.EmailVerificationService;
import dev.phongng.veil.mail.MailService;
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
	private final EmailVerificationService verification;
	private final MailService mailService;
	private final RateLimiter rateLimiter;
	private final RateLimitProperties rateLimitProperties;
	private final SecurityAuditLogger audit;
	private final boolean secureCookies;
	private final String webOrigin;
	private final Clock clock;

	AuthController(Accounts accounts, Sessions sessions, AuthLimits limits,
			EmailVerificationService verification, MailService mailService,
			RateLimiter rateLimiter, RateLimitProperties rateLimitProperties,
			SecurityAuditLogger audit, Clock clock,
			@Value("${veil.auth.secure-cookies:true}") boolean secureCookies,
			@Value("${veil.auth.web-origin:http://localhost:4200}") String webOrigin) {
		this.accounts = accounts;
		this.sessions = sessions;
		this.limits = limits;
		this.verification = verification;
		this.mailService = mailService;
		this.rateLimiter = rateLimiter;
		this.rateLimitProperties = rateLimitProperties;
		this.audit = audit;
		this.clock = clock;
		this.secureCookies = secureCookies;
		this.webOrigin = webOrigin;
	}

	record Registration(String username, String password, String displayName, String email) {}
	record Login(String username, String password, String deviceName, String platform) {}
	record Refresh(String refreshToken) {}
	record ChangePassword(String currentPassword, String newPassword) {}
	record ForgotPassword(String email) {}
	record ResetPassword(String email, String code, String newPassword) {}
	record RevokeOthersResult(int revokedCount) {}
	record Access(String accessToken, long expiresIn, UUID sessionId) {}
	record NativeAccess(String accessToken, long expiresIn, UUID sessionId, String refreshToken) {}

	@PostMapping(path = "/register", consumes = "application/json")
	@ResponseStatus(HttpStatus.CREATED)
	Accounts.Profile register(@RequestBody Registration body, HttpServletRequest request) {
		limits.register(request.getRemoteAddr());
		Accounts.Profile profile = accounts.register(body.username(), body.password(), body.displayName(), body.email());
		if (profile.email() != null) {
			String code = verification.issueCode(profile.id(), profile.email(),
					EmailVerificationService.PURPOSE_VERIFY_EMAIL);
			mailService.sendVerificationOtp(profile.email(), profile.displayName(), code);
		}
		return profile;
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
		var meta = metadata(body, request, "web");
		boolean knownDevice = sessions.isKnownDevice(user, meta);
		Access access = webTokens(sessions.login(user, "web", previous, meta), response);
		if (!knownDevice) {
			notifyNewDevice(user, meta);
		}
		return access;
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
		var user = login(body, request);
		var meta = metadata(body, request, "native");
		boolean knownDevice = sessions.isKnownDevice(user, meta);
		NativeAccess access = nativeTokens(sessions.login(user, "native", null, meta));
		if (!knownDevice) {
			notifyNewDevice(user, meta);
		}
		return access;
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
		notifyPasswordChanged(principal.userId(), false);
	}

	@PostMapping(path = "/password/forgot", consumes = "application/json")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void forgotPassword(@RequestBody ForgotPassword body, HttpServletRequest request) {
		String ip = request.getRemoteAddr();
		String normalizedEmail = Accounts.normalizeEmail(body.email());
		rateLimiter.enforceHttp(
				"veil:auth:password-forgot:ip:" + ip,
				rateLimitProperties.getPasswordForgotIp(),
				Duration.ofMinutes(1),
				true,
				"password_forgot_ip",
				ip,
				"rate_limit_unavailable",
				"Authentication is temporarily unavailable.");
		if (!normalizedEmail.isEmpty()) {
			rateLimiter.enforceHttp(
					"veil:auth:password-forgot:email:" + normalizedEmail,
					rateLimitProperties.getPasswordForgotEmail(),
					Duration.ofMinutes(1),
					true,
					"password_forgot_email",
					normalizedEmail,
					"rate_limit_unavailable",
					"Authentication is temporarily unavailable.");
		}
		accounts.findVerifiedByEmail(normalizedEmail).ifPresent(target -> {
			String code = verification.issueCode(target.id(), target.email(),
					EmailVerificationService.PURPOSE_PASSWORD_RESET);
			mailService.sendPasswordResetOtp(target.email(), target.displayName(), code);
			audit.passwordResetRequested(target.id(), ip);
		});
	}

	@PostMapping(path = "/password/reset", consumes = "application/json")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void resetPassword(@RequestBody ResetPassword body, HttpServletRequest request) {
		String ip = request.getRemoteAddr();
		String email = Accounts.normalizeEmail(body.email());
		rateLimiter.enforceHttp(
				"veil:auth:password-reset:ip:" + ip,
				rateLimitProperties.getPasswordReset(),
				Duration.ofMinutes(1),
				true,
				"password_reset_ip",
				ip,
				"rate_limit_unavailable",
				"Authentication is temporarily unavailable.");
		if (!email.isEmpty()) {
			rateLimiter.enforceHttp(
					"veil:auth:password-reset:email:" + email,
					rateLimitProperties.getPasswordReset(),
					Duration.ofMinutes(1),
					true,
					"password_reset_email",
					email,
					"rate_limit_unavailable",
					"Authentication is temporarily unavailable.");
		}
		Accounts.validPassword(body.newPassword(), "newPassword");
		var target = accounts.findVerifiedByEmail(email)
				.orElseThrow(() -> new ApiProblem(HttpStatus.BAD_REQUEST, "invalid_verification_code",
						"The verification code is invalid or has expired."));
		verification.verifyCode(target.id(), target.email(),
				EmailVerificationService.PURPOSE_PASSWORD_RESET, body.code());
		accounts.resetPassword(target.id(), body.newPassword());
		int revoked = sessions.revokeAllSessions(target.id());
		audit.passwordResetCompleted(target.id(), revoked);
		if (target.securityAlertsEnabled()) {
			mailService.sendPasswordChangedAlert(target.email(), target.displayName(), OffsetDateTime.now(clock), true);
		}
	}

	private void notifyNewDevice(UUID userId, Sessions.SessionMetadata meta) {
		accounts.findAlertTarget(userId).ifPresent(target ->
				mailService.sendNewDeviceAlert(target.email(), target.displayName(),
						meta.deviceName(), meta.platform(), meta.ipAddress(), OffsetDateTime.now(clock)));
	}

	private void notifyPasswordChanged(UUID userId, boolean wasReset) {
		accounts.findAlertTarget(userId).ifPresent(target ->
				mailService.sendPasswordChangedAlert(target.email(), target.displayName(),
						OffsetDateTime.now(clock), wasReset));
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
