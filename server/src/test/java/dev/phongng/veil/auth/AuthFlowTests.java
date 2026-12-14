package dev.phongng.veil.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.servlet.http.Cookie;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
class AuthFlowTests {
	private static final String WEB_ORIGIN = "http://localhost:4200";
	private static final String PASSWORD = "correct horse battery staple";

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private ObjectMapper json;

	@Autowired
	private JdbcClient db;

	private final List<UUID> createdUserIds = new ArrayList<>();

	@AfterEach
	void cleanUpUsers() {
		for (UUID userId : createdUserIds) {
			db.sql("DELETE FROM users WHERE id = ?").param(userId).update();
		}
		createdUserIds.clear();
	}

	@Test
	void registerRejectsInvalidAndDuplicateUsername() throws Exception {
		String username = uniqueUsername();

		mockMvc.perform(post("/api/v1/auth/register")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", username,
						"password", "too short",
						"displayName", "Alice"))))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("validation_failed"))
				.andExpect(jsonPath("$.errors.password").isNotEmpty());

		MvcResult created = mockMvc.perform(post("/api/v1/auth/register")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", username.toUpperCase(),
						"password", PASSWORD,
						"displayName", "Alice"))))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.id").isNotEmpty())
				.andExpect(jsonPath("$.username").value(username))
				.andExpect(jsonPath("$.displayName").value("Alice"))
				.andExpect(jsonPath("$.hasAvatar").value(false))
				.andReturn();

		JsonNode profile = json.readTree(created.getResponse().getContentAsString());
		createdUserIds.add(UUID.fromString(profile.get("id").asString()));

		mockMvc.perform(post("/api/v1/auth/register")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", username.toUpperCase(),
						"password", PASSWORD,
						"displayName", "Alice Two"))))
				.andExpect(status().isConflict())
				.andExpect(jsonPath("$.code").value("username_taken"));
	}

	@Test
	void protectedEndpointsRequireAuthentication() throws Exception {
		mockMvc.perform(get("/api/v1/users/me"))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("unauthorized"));

		mockMvc.perform(get("/api/v1/auth/sessions")
				.header(HttpHeaders.AUTHORIZATION, "Bearer invalid-token"))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("unauthorized"));
	}

	@Test
	void nativeLoginRefreshAndReuseRevokesSession() throws Exception {
		String username = registerUser("Alice");
		JsonNode login = nativeLogin(username);
		String access1 = login.get("accessToken").asString();
		String refresh1 = login.get("refreshToken").asString();
		String sessionId = login.get("sessionId").asString();

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + access1))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.username").value(username))
				.andExpect(jsonPath("$.displayName").value("Alice"));

		MvcResult refreshed = mockMvc.perform(post("/api/v1/auth/native/refresh")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("refreshToken", refresh1))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.sessionId").value(sessionId))
				.andReturn();

		JsonNode rotated = json.readTree(refreshed.getResponse().getContentAsString());
		String access2 = rotated.get("accessToken").asString();
		String refresh2 = rotated.get("refreshToken").asString();
		assertThat(access2).isNotEqualTo(access1);
		assertThat(refresh2).isNotEqualTo(refresh1);

		mockMvc.perform(post("/api/v1/auth/native/refresh")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("refreshToken", refresh1))))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("unauthorized"));

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + access2))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("unauthorized"));
	}

	@Test
	void crossAccountSessionRevocationReturnsNotFoundAndOwnRevokeWorks() throws Exception {
		String alice = registerUser("Alice");
		String bob = registerUser("Bob");
		JsonNode alice1 = nativeLogin(alice);
		JsonNode alice2 = nativeLogin(alice);
		JsonNode bobSession = nativeLogin(bob);

		mockMvc.perform(delete("/api/v1/auth/sessions/" + alice1.get("sessionId").asString())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bobSession.get("accessToken").asString()))
				.andExpect(status().isNotFound())
				.andExpect(jsonPath("$.code").value("not_found"));

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice1.get("accessToken").asString()))
				.andExpect(status().isOk());

		mockMvc.perform(get("/api/v1/auth/sessions")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice1.get("accessToken").asString()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.length()").value(2));

		String secondSessionId = alice2.get("sessionId").asString();
		mockMvc.perform(delete("/api/v1/auth/sessions/" + secondSessionId)
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice1.get("accessToken").asString()))
				.andExpect(status().isNoContent());

		mockMvc.perform(delete("/api/v1/auth/sessions/" + secondSessionId)
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice1.get("accessToken").asString()))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice2.get("accessToken").asString()))
				.andExpect(status().isUnauthorized());

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice1.get("accessToken").asString()))
				.andExpect(status().isOk());
	}

	@Test
	void webFlowRequiresOriginAndCsrfAndUpdatesProfile() throws Exception {
		String username = registerUser("Alice");

		mockMvc.perform(post("/api/v1/auth/web/login")
				.header(HttpHeaders.ORIGIN, WEB_ORIGIN)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("username", username, "password", PASSWORD))))
				.andExpect(status().isForbidden());

		MvcResult csrfResult = mockMvc.perform(get("/api/v1/auth/web/csrf"))
				.andExpect(status().isNoContent())
				.andReturn();
		String xsrfToken = cookieValue(csrfResult, "XSRF-TOKEN");
		assertThat(xsrfToken).isNotBlank();

		mockMvc.perform(post("/api/v1/auth/web/login")
				.header(HttpHeaders.ORIGIN, "http://evil.example")
				.cookie(new Cookie("XSRF-TOKEN", xsrfToken))
				.header("X-XSRF-TOKEN", xsrfToken)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("username", username, "password", PASSWORD))))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("origin_rejected"));

		MvcResult loginResult = mockMvc.perform(post("/api/v1/auth/web/login")
				.header(HttpHeaders.ORIGIN, WEB_ORIGIN)
				.cookie(new Cookie("XSRF-TOKEN", xsrfToken))
				.header("X-XSRF-TOKEN", xsrfToken)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("username", username, "password", PASSWORD))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.accessToken").isNotEmpty())
				.andExpect(jsonPath("$.sessionId").isNotEmpty())
				.andReturn();

		String refreshHeader = setCookieHeader(loginResult, "veil_refresh");
		assertThat(refreshHeader).contains("HttpOnly", "SameSite=Strict", "Path=/api/v1/auth/web");
		String refreshCookie = cookieValue(loginResult, "veil_refresh");
		String accessToken = json.readTree(loginResult.getResponse().getContentAsString())
				.get("accessToken").asString();

		mockMvc.perform(patch("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("displayName", "Alice Updated"))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.displayName").value("Alice Updated"));

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.displayName").value("Alice Updated"));

		mockMvc.perform(post("/api/v1/auth/web/logout")
				.header(HttpHeaders.ORIGIN, WEB_ORIGIN)
				.cookie(new Cookie("XSRF-TOKEN", xsrfToken), new Cookie("veil_refresh", refreshCookie))
				.header("X-XSRF-TOKEN", xsrfToken))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken))
				.andExpect(status().isUnauthorized());
	}

	private String registerUser(String displayName) throws Exception {
		String username = uniqueUsername();
		MvcResult result = mockMvc.perform(post("/api/v1/auth/register")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", username,
						"password", PASSWORD,
						"displayName", displayName))))
				.andExpect(status().isCreated())
				.andReturn();
		JsonNode profile = json.readTree(result.getResponse().getContentAsString());
		createdUserIds.add(UUID.fromString(profile.get("id").asString()));
		return profile.get("username").asString();
	}

	private JsonNode nativeLogin(String username) throws Exception {
		MvcResult result = mockMvc.perform(post("/api/v1/auth/native/login")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", username,
						"password", PASSWORD))))
				.andExpect(status().isOk())
				.andReturn();
		return json.readTree(result.getResponse().getContentAsString());
	}

	private static String uniqueUsername() {
		return "t_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
	}

	private static String setCookieHeader(MvcResult result, String name) {
		return result.getResponse().getHeaders(HttpHeaders.SET_COOKIE).stream()
				.filter(header -> header.startsWith(name + "="))
				.findFirst()
				.orElseThrow(() -> new AssertionError("Missing Set-Cookie header for " + name));
	}

	private static String cookieValue(MvcResult result, String name) {
		String header = result.getResponse().getHeaders(HttpHeaders.SET_COOKIE).stream()
				.filter(item -> item.startsWith(name + "="))
				.findFirst()
				.orElse(null);
		if (header != null) {
			int start = name.length() + 1;
			int end = header.indexOf(';', start);
			return end >= 0 ? header.substring(start, end) : header.substring(start);
		}
		Cookie cookie = result.getResponse().getCookie(name);
		if (cookie != null) {
			return cookie.getValue();
		}
		throw new AssertionError("Missing cookie " + name);
	}
}
