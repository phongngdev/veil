package dev.phongng.veil.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import dev.phongng.veil.calls.CallService;
import dev.phongng.veil.messaging.MessagingService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
		"veil.rate-limit.user-search=2",
		"veil.rate-limit.ws-typing=2",
		"veil.rate-limit.ws-max-connections-per-user=2"
})
@AutoConfigureMockMvc
class SecurityHardeningTests {
	private static final String PASSWORD = "correct horse battery staple";
	private static final String NEW_PASSWORD = "a brand new very strong password";

	@LocalServerPort
	int port;

	@Autowired
	MockMvc mockMvc;

	@Autowired
	ObjectMapper json;

	@Autowired
	JdbcClient db;

	@Autowired
	MessagingService messaging;

	@Autowired
	CallService calls;

	private final List<UUID> createdUserIds = new ArrayList<>();
	private final List<UUID> createdConversationIds = new ArrayList<>();
	private final HttpClient httpClient = HttpClient.newHttpClient();

	@AfterEach
	void cleanUp() {
		for (UUID convId : createdConversationIds) {
			db.sql("DELETE FROM conversations WHERE id = ?").param(convId).update();
		}
		createdConversationIds.clear();
		for (UUID userId : createdUserIds) {
			db.sql("DELETE FROM users WHERE id = ?").param(userId).update();
		}
		createdUserIds.clear();
	}

	@Test
	void securityHeadersArePresentOnApiResponses() throws Exception {
		TestUser alice = registerAndLogin("Alice", "Laptop Chrome", "web");

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk())
				.andExpect(header().string("X-Content-Type-Options", "nosniff"))
				.andExpect(header().string("X-Frame-Options", "DENY"))
				.andExpect(header().string("Referrer-Policy", "no-referrer"))
				.andExpect(header().exists("Cache-Control"))
				.andExpect(header().string("Permissions-Policy", "camera=(), microphone=(), geolocation=()"));
	}

	@Test
	void sessionMetadataRevokeOthersClosesWebSocketAndPasswordChangeRevokesOthers() throws Exception {
		TestUser alice1 = registerAndLogin("Alice", "Work Laptop", "desktop");
		TestUser alice2 = login(alice1.username(), PASSWORD, "Pixel 9", "android", alice1.id());

		// Sessions list contains device metadata
		mockMvc.perform(get("/api/v1/auth/sessions")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice1.accessToken()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.length()").value(2))
				.andExpect(jsonPath("$[?(@.platform == 'desktop')].deviceName").value("Work Laptop"))
				.andExpect(jsonPath("$[?(@.platform == 'android')].deviceName").value("Pixel 9"));

		// Connect WebSocket for alice2
		WsProbe ws2 = connectWs(alice2.accessToken());
		assertThat(ws2.awaitType("hello", 5)).isNotNull();

		// Revoke all other sessions from alice1 -> closes alice2 WS with 4001
		mockMvc.perform(delete("/api/v1/auth/sessions")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice1.accessToken()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.revokedCount").value(1));

		assertThat(ws2.closeCode.get(5, TimeUnit.SECONDS)).isEqualTo(4001);

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice2.accessToken()))
				.andExpect(status().isUnauthorized());

		// Password change: create another session, test wrong password, then valid change
		TestUser alice3 = login(alice1.username(), PASSWORD, "iPad", "ios", alice1.id());
		mockMvc.perform(post("/api/v1/auth/password")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice1.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"currentPassword", "wrong password value",
						"newPassword", NEW_PASSWORD))))
				.andExpect(status().isUnauthorized());

		mockMvc.perform(post("/api/v1/auth/password")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice1.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"currentPassword", PASSWORD,
						"newPassword", NEW_PASSWORD))))
				.andExpect(status().isNoContent());

		// Current session stays valid, other session is revoked
		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice1.accessToken()))
				.andExpect(status().isOk());
		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice3.accessToken()))
				.andExpect(status().isUnauthorized());

		// Old password rejected, new password accepted
		mockMvc.perform(post("/api/v1/auth/native/login")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("username", alice1.username(), "password", PASSWORD))))
				.andExpect(status().isUnauthorized());
		mockMvc.perform(post("/api/v1/auth/native/login")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("username", alice1.username(), "password", NEW_PASSWORD))))
				.andExpect(status().isOk());
	}

	@Test
	void granularPrivacyControlsAreEnforcedAcrossAvatarTypingCallsAndGroups() throws Exception {
		TestUser alice = registerAndLogin("Alice", "Alice Web", "web");
		TestUser bob = registerAndLogin("Bob", "Bob Web", "web");
		TestUser carol = registerAndLogin("Carol", "Carol Web", "web");

		// Upload avatar for Bob
		var img = new BufferedImage(8, 8, BufferedImage.TYPE_INT_ARGB);
		var bytes = new ByteArrayOutputStream();
		ImageIO.write(img, "png", bytes);
		var avatar = new MockMultipartFile("file", "avatar.png", "image/png", bytes.toByteArray());
		mockMvc.perform(MockMvcRequestBuilders.multipart("/api/v1/users/me/avatar")
				.file(avatar)
				.with(req -> {
					req.setMethod("PUT");
					return req;
				})
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken()))
				.andExpect(status().isNoContent());

		// Default avatarVisibility = 'friends': non-friend Alice gets 404
		mockMvc.perform(get("/api/v1/users/" + bob.id() + "/avatar")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isNotFound());

		// Make Alice and Bob friends -> Alice sees Bob's avatar
		becomeFriends(alice, bob);
		mockMvc.perform(get("/api/v1/users/" + bob.id() + "/avatar")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk());

		// Invalid enum rejected with 400
		mockMvc.perform(patch("/api/v1/users/me/privacy")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("avatarVisibility", "invalid"))))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("validation_failed"));

		// Set avatarVisibility=nobody, showTypingIndicators=false, callPermission=nobody, groupInvitePermission=nobody
		mockMvc.perform(patch("/api/v1/users/me/privacy")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"avatarVisibility", "nobody",
						"showTypingIndicators", false,
						"callPermission", "nobody",
						"groupInvitePermission", "nobody"))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.avatarVisibility").value("nobody"))
				.andExpect(jsonPath("$.showTypingIndicators").value(false))
				.andExpect(jsonPath("$.callPermission").value("nobody"))
				.andExpect(jsonPath("$.groupInvitePermission").value("nobody"));

		// Friend Alice can no longer see Bob's avatar
		mockMvc.perform(get("/api/v1/users/" + bob.id() + "/avatar")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isNotFound());

		// Open direct conversation: typing recipients suppressed, call invite denied
		UUID directId = openDirect(alice, bob);
		assertThat(messaging.recipientsForTyping(bob.id(), directId)).isEmpty();
		assertThat(messaging.recipientsForTyping(alice.id(), directId)).containsExactly(bob.id());

		org.junit.jupiter.api.Assertions.assertThrows(
				dev.phongng.veil.api.ApiProblem.class,
				() -> calls.invite(alice.id(), UUID.randomUUID(), directId, "audio"));

		// Group creation with Bob fails due to groupInvitePermission=nobody
		mockMvc.perform(post("/api/v1/conversations/groups")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("title", "Test Group", "memberIds", List.of(bob.id())))))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("cannot_add_to_group"));

		// Blocked-owner invite join is rejected
		MvcResult groupRes = mockMvc.perform(post("/api/v1/conversations/groups")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("title", "Private Club", "memberIds", List.of()))))
				.andExpect(status().isCreated())
				.andReturn();
		UUID groupId = UUID.fromString(json.readTree(groupRes.getResponse().getContentAsString()).get("id").asString());
		createdConversationIds.add(groupId);

		MvcResult inviteRes = mockMvc.perform(post("/api/v1/conversations/" + groupId + "/invites")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isCreated())
				.andReturn();
		String code = json.readTree(inviteRes.getResponse().getContentAsString()).get("code").asString();

		mockMvc.perform(put("/api/v1/blocks/" + carol.id())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isNoContent());

		mockMvc.perform(post("/api/v1/invites/" + code + "/join")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + carol.accessToken()))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("cannot_join_group"));
	}

	@Test
	void idorAndRateLimitingAndWsConnectionLimitAreEnforced() throws Exception {
		TestUser alice = registerAndLogin("Alice", "Alice Web", "web");
		TestUser bob = registerAndLogin("Bob", "Bob Web", "web");
		TestUser carol = registerAndLogin("Carol", "Carol Web", "web");

		becomeFriends(alice, bob);
		UUID directId = openDirect(alice, bob);

		// Carol cannot read Alice/Bob direct messages or revoke Bob's session
		mockMvc.perform(get("/api/v1/conversations/" + directId + "/messages")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + carol.accessToken()))
				.andExpect(status().isNotFound());
		mockMvc.perform(delete("/api/v1/auth/sessions/" + bob.sessionId())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + carol.accessToken()))
				.andExpect(status().isNotFound());

		// HTTP rate limit on search (configured to 2/min in this test class)
		mockMvc.perform(get("/api/v1/users/search").param("q", "ab")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk());
		mockMvc.perform(get("/api/v1/users/search").param("q", "ab")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk());
		mockMvc.perform(get("/api/v1/users/search").param("q", "ab")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().exists(HttpHeaders.RETRY_AFTER))
				.andExpect(jsonPath("$.code").value("rate_limited"));

		// WebSocket connection limit (configured to 2) and frame rate limit (typing=2)
		WsProbe ws1 = connectWs(alice.accessToken());
		assertThat(ws1.awaitType("hello", 5)).isNotNull();
		WsProbe ws2 = connectWs(alice.accessToken());
		assertThat(ws2.awaitType("hello", 5)).isNotNull();
		WsProbe ws3 = connectWs(alice.accessToken());
		assertThat(ws3.closeCode.get(5, TimeUnit.SECONDS)).isEqualTo(4003);

		String typingFrame = json.writeValueAsString(Map.of(
				"type", "typing.start",
				"requestId", "t1",
				"payload", Map.of("conversationId", directId.toString())));
		ws1.send(typingFrame);
		ws1.send(typingFrame);
		ws1.send(typingFrame);
		JsonNode errorFrame = ws1.awaitType("error", 5);
		assertThat(errorFrame).isNotNull();
		assertThat(errorFrame.get("payload").get("code").asString()).isEqualTo("rate_limited");

		ws1.close();
		ws2.close();
	}

	private void becomeFriends(TestUser a, TestUser b) throws Exception {
		MvcResult req = mockMvc.perform(post("/api/v1/friends/requests")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + a.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("targetUserId", b.id()))))
				.andExpect(status().isCreated())
				.andReturn();
		String reqId = json.readTree(req.getResponse().getContentAsString()).get("request").get("id").asString();
		mockMvc.perform(post("/api/v1/friends/requests/" + reqId + "/accept")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + b.accessToken()))
				.andExpect(status().isOk());
	}

	private UUID openDirect(TestUser a, TestUser b) throws Exception {
		MvcResult conv = mockMvc.perform(post("/api/v1/conversations/direct")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + a.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("peerUserId", b.id()))))
				.andExpect(status().isOk())
				.andReturn();
		UUID id = UUID.fromString(json.readTree(conv.getResponse().getContentAsString()).get("id").asString());
		createdConversationIds.add(id);
		return id;
	}

	private TestUser registerAndLogin(String displayName, String deviceName, String platform) throws Exception {
		String username = "s_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
		MvcResult reg = mockMvc.perform(post("/api/v1/auth/register")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", username,
						"password", PASSWORD,
						"displayName", displayName))))
				.andExpect(status().isCreated())
				.andReturn();
		UUID id = UUID.fromString(json.readTree(reg.getResponse().getContentAsString()).get("id").asString());
		createdUserIds.add(id);
		return login(username, PASSWORD, deviceName, platform, id);
	}

	private TestUser login(String username, String password, String deviceName, String platform, UUID userId)
			throws Exception {
		MvcResult login = mockMvc.perform(post("/api/v1/auth/native/login")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", username,
						"password", password,
						"deviceName", deviceName,
						"platform", platform))))
				.andExpect(status().isOk())
				.andReturn();
		JsonNode node = json.readTree(login.getResponse().getContentAsString());
		return new TestUser(userId, username, node.get("accessToken").asString(), node.get("sessionId").asString());
	}

	private WsProbe connectWs(String accessToken) throws Exception {
		MvcResult ticketRes = mockMvc.perform(post("/api/v1/ws/ticket")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken))
				.andExpect(status().isOk())
				.andReturn();
		String ticket = json.readTree(ticketRes.getResponse().getContentAsString()).get("ticket").asString();
		WsProbe probe = new WsProbe(json);
		WebSocket socket = httpClient.newWebSocketBuilder()
				.buildAsync(URI.create("ws://localhost:" + port + "/api/v1/ws?ticket=" + ticket), probe)
				.get(5, TimeUnit.SECONDS);
		probe.socket = socket;
		return probe;
	}

	private record TestUser(UUID id, String username, String accessToken, String sessionId) {}

	private static final class WsProbe implements WebSocket.Listener {
		private final ObjectMapper json;
		final BlockingQueue<JsonNode> frames = new LinkedBlockingQueue<>();
		final CompletableFuture<Integer> closeCode = new CompletableFuture<>();
		private final StringBuilder buffer = new StringBuilder();
		WebSocket socket;

		WsProbe(ObjectMapper json) {
			this.json = json;
		}

		@Override
		public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
			buffer.append(data);
			if (last) {
				try {
					frames.add(json.readTree(buffer.toString()));
				}
				catch (Exception ignored) {
				}
				buffer.setLength(0);
			}
			webSocket.request(1);
			return null;
		}

		@Override
		public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
			closeCode.complete(statusCode);
			return null;
		}

		void send(String text) {
			socket.sendText(text, true);
		}

		JsonNode awaitType(String type, long timeoutSeconds) throws InterruptedException {
			long deadline = System.currentTimeMillis() + timeoutSeconds * 1000L;
			while (System.currentTimeMillis() < deadline) {
				long remaining = deadline - System.currentTimeMillis();
				JsonNode frame = frames.poll(Math.max(1L, remaining), TimeUnit.MILLISECONDS);
				if (frame == null) {
					return null;
				}
				if (type.equals(frame.path("type").asString())) {
					return frame;
				}
			}
			return null;
		}

		void close() {
			if (socket != null) {
				socket.sendClose(WebSocket.NORMAL_CLOSURE, "done");
			}
		}
	}
}
