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

import dev.phongng.veil.users.Accounts;

@RestController
@RequestMapping("/api/v1/auth")
class AuthController {
	private static final String WEB_PATH = "/api/v1/auth/web";
	private static final String COOKIE = "veil_refresh";
	private final Accounts accounts;
	private final Sessions sessions;
	private final AuthLimits limits;
	private final boolean secureCookies;
	private final String webOrigin;
	private final Clock clock;

	AuthController(Accounts accounts, Sessions sessions, AuthLimits limits, Clock clock,
			@Value("${veil.auth.secure-cookies:true}") boolean secureCookies,
			@Value("${veil.auth.web-origin:http://localhost:4200}") String webOrigin) {
		this.accounts = accounts;
		this.sessions = sessions;
		this.limits = limits;
		this.clock = clock;
		this.secureCookies = secureCookies;
		this.webOrigin = webOrigin;
	}

	record Registration(String username, String password, String displayName) {}
	record Login(String username, String password) {}
	record Refresh(String refreshToken) {}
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
		return webTokens(sessions.login(user, "web", previous), response);
	}

	@PostMapping("/web/refresh")
	Access webRefresh(@CookieValue(name = COOKIE, required = false) String token,
			HttpServletRequest request, HttpServletResponse response) {
		verifyOrigin(request);
		limits.refresh(request.getRemoteAddr());
		try {
			return webTokens(sessions.refresh(token, "web"), response);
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
		return nativeTokens(sessions.login(login(body, request), "native", null));
	}

	@PostMapping(path = "/native/refresh", consumes = "application/json")
	NativeAccess nativeRefresh(@RequestBody Refresh body, HttpServletRequest request) {
		limits.refresh(request.getRemoteAddr());
		return nativeTokens(sessions.refresh(body.refreshToken(), "native"));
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

	@DeleteMapping("/sessions/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void revoke(@AuthenticationPrincipal Sessions.Principal principal, @PathVariable UUID id) {
		sessions.revoke(principal, id);
	}

	private UUID login(Login body, HttpServletRequest request) {
		limits.login(request.getRemoteAddr(), body.username());
		return accounts.authenticate(body.username(), body.password());
	}

	private void verifyOrigin(HttpServletRequest request) {
		if (!webOrigin.equals(request.getHeader(HttpHeaders.ORIGIN))) {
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
