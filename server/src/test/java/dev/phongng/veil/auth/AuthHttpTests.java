package dev.phongng.veil.auth;

import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;

import jakarta.servlet.http.Cookie;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import dev.phongng.veil.mail.EmailVerificationService;
import dev.phongng.veil.mail.MailService;
import dev.phongng.veil.security.RateLimitProperties;
import dev.phongng.veil.security.RateLimiter;
import dev.phongng.veil.security.SecurityAuditLogger;
import dev.phongng.veil.users.Accounts;
import dev.phongng.veil.api.ApiProblem;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(controllers = AuthController.class, properties = {
		"spring.mvc.problemdetails.enabled=true",
		"veil.auth.secure-cookies=true"
})
@Import(SecurityConfiguration.class)
class AuthHttpTests {
	private static final String WEB = "/api/v1/auth/web";
	private static final String ORIGIN = "http://localhost:4200";

	@Autowired
	MockMvc mvc;

	@MockitoBean
	Accounts accounts;

	@MockitoBean
	Sessions sessions;

	@MockitoBean
	AuthLimits limits;

	@MockitoBean
	EmailVerificationService verification;

	@MockitoBean
	MailService mailService;

	@MockitoBean
	RateLimiter rateLimiter;

	@MockitoBean
	RateLimitProperties rateLimitProperties;

	@MockitoBean
	SecurityAuditLogger audit;

	@Test
	void webLoginNeedsCsrfAndTheConfiguredOrigin() throws Exception {
		var payload = """
				{"username":"alice","password":"a long password"}
				""";
		mvc.perform(post(WEB + "/login").header(HttpHeaders.ORIGIN, ORIGIN)
						.contentType("application/json").content(payload))
				.andExpect(status().isForbidden());
		Cookie csrf = csrf();
		mvc.perform(post(WEB + "/login").cookie(csrf).header("X-XSRF-TOKEN", csrf.getValue())
						.header(HttpHeaders.ORIGIN, "https://elsewhere.example")
						.contentType("application/json").content(payload))
				.andExpect(status().isForbidden());
		verifyNoInteractions(accounts, sessions);
	}

	@Test
	void webLoginKeepsRefreshTokenInHttpOnlyCookie() throws Exception {
		Cookie csrf = csrf();
		UUID user = UUID.randomUUID();
		UUID session = UUID.randomUUID();
		when(accounts.authenticate("alice", "a long password")).thenReturn(user);
		when(sessions.login(eq(user), eq("web"), isNull(), any(Sessions.SessionMetadata.class))).thenReturn(
				new Sessions.Tokens("access", 600, session, "refresh", OffsetDateTime.now().plusDays(7)));

		mvc.perform(post(WEB + "/login").cookie(csrf).header("X-XSRF-TOKEN", csrf.getValue())
						.header(HttpHeaders.ORIGIN, ORIGIN).contentType("application/json")
						.content("""
								{"username":"alice","password":"a long password"}
								"""))
				.andExpect(status().isOk())
				.andExpect(cookie().httpOnly("veil_refresh", true))
				.andExpect(cookie().secure("veil_refresh", true))
				.andExpect(cookie().path("veil_refresh", WEB))
				.andExpect(jsonPath("$.sessionId").value(session.toString()))
				.andExpect(jsonPath("$.refreshToken").doesNotExist());
	}

	@Test
	void sessionRevocationRequiresBearerAndPassesTheAuthenticatedOwner() throws Exception {
		String path = "/api/v1/auth/sessions/" + UUID.randomUUID();
		mvc.perform(delete(path)).andExpect(status().isUnauthorized());
		var principal = new Sessions.Principal(UUID.randomUUID(), UUID.randomUUID());
		when(sessions.authenticate("access")).thenReturn(Optional.of(principal));
		mvc.perform(delete(path).header(HttpHeaders.AUTHORIZATION, "Bearer access"))
				.andExpect(status().isNoContent());
		verify(sessions).revoke(eq(principal), any(UUID.class));
	}

	@Test
	void refreshFailureClearsTheWebCookieAndReturnsProblemDetails() throws Exception {
		Cookie csrf = csrf();
		when(sessions.refresh(eq("used"), eq("web"), any(), any())).thenThrow(ApiProblem.unauthorized());
		mvc.perform(post(WEB + "/refresh").cookie(csrf, new Cookie("veil_refresh", "used"))
						.header("X-XSRF-TOKEN", csrf.getValue()).header(HttpHeaders.ORIGIN, ORIGIN))
				.andExpect(status().isUnauthorized())
				.andExpect(cookie().maxAge("veil_refresh", 0))
				.andExpect(jsonPath("$.code").value("unauthorized"));
	}

	@Test
	void rateLimitingExposesTheRetryDeadline() throws Exception {
		var error = new ApiProblem(HttpStatus.TOO_MANY_REQUESTS, "rate_limited", "Try again shortly.");
		error.getHeaders().set(HttpHeaders.RETRY_AFTER, "45");
		doThrow(error).when(limits).register(anyString());
		mvc.perform(post("/api/v1/auth/register").contentType("application/json").content("{}"))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().string(HttpHeaders.RETRY_AFTER, "45"))
				.andExpect(jsonPath("$.code").value("rate_limited"));
	}

	private Cookie csrf() throws Exception {
		return mvc.perform(get(WEB + "/csrf"))
				.andExpect(status().isNoContent())
				.andExpect(cookie().exists("XSRF-TOKEN"))
				.andReturn().getResponse().getCookie("XSRF-TOKEN");
	}
}
