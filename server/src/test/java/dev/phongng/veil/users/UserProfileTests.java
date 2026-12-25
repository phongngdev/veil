package dev.phongng.veil.users;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
class UserProfileTests {
	private static final String PASSWORD = "correct horse battery staple";

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private ObjectMapper json;

	@Autowired
	private JdbcClient db;

	private final List<UUID> createdUserIds = new ArrayList<>();
	private final List<UUID> createdConversationIds = new ArrayList<>();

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
	void updateAndClearBioStatusAndManageBanner() throws Exception {
		TestUser alice = registerAndLogin("Alice");

		mockMvc.perform(patch("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"bio", "Building Veil",
						"statusText", "Online & coding"))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.bio").value("Building Veil"))
				.andExpect(jsonPath("$.statusText").value("Online & coding"))
				.andExpect(jsonPath("$.hasBanner").value(false))
				.andExpect(jsonPath("$.createdAt").isNotEmpty());

		// Validation rejects overly long status
		mockMvc.perform(patch("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("statusText", "x".repeat(81)))))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("validation_failed"));

		// Blank string clears bio while leaving status untouched
		mockMvc.perform(patch("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("bio", "   "))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.bio").doesNotExist())
				.andExpect(jsonPath("$.statusText").value("Online & coding"));

		// Upload banner, fetch, then delete
		byte[] png = makePng(1600, 400);
		var file = new MockMultipartFile("file", "banner.png", "image/png", png);
		mockMvc.perform(MockMvcRequestBuilders.multipart("/api/v1/users/me/banner")
				.file(file)
				.with(req -> {
					req.setMethod("PUT");
					return req;
				})
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token()))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.hasBanner").value(true));

		byte[] stored = mockMvc.perform(get("/api/v1/users/me/banner")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token()))
				.andExpect(status().isOk())
				.andReturn().getResponse().getContentAsByteArray();
		assertThat(stored).isNotEmpty();

		mockMvc.perform(delete("/api/v1/users/me/banner")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token()))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/users/me/banner")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token()))
				.andExpect(status().isNotFound());
	}

	@Test
	void publicProfileShowsMutualsAndRespectsPrivacyAndBlocks() throws Exception {
		TestUser alice = registerAndLogin("Alice");
		TestUser bob = registerAndLogin("Bob");
		TestUser carol = registerAndLogin("Carol");

		// Upload banner for Alice (default avatarVisibility = 'friends')
		var file = new MockMultipartFile("file", "banner.png", "image/png", makePng(400, 120));
		mockMvc.perform(MockMvcRequestBuilders.multipart("/api/v1/users/me/banner")
				.file(file)
				.with(req -> {
					req.setMethod("PUT");
					return req;
				})
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token()))
				.andExpect(status().isNoContent());

		// Non-friend Bob cannot see Alice's banner
		mockMvc.perform(get("/api/v1/users/by-username/" + alice.username())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.token()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.self").value(false))
				.andExpect(jsonPath("$.relationship").value("none"))
				.andExpect(jsonPath("$.hasBanner").value(false));
		mockMvc.perform(get("/api/v1/users/" + alice.id() + "/banner")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.token()))
				.andExpect(status().isNotFound());

		// Alice & Bob become friends; both are friends with Carol -> Carol is mutual friend
		becomeFriends(alice, bob);
		becomeFriends(alice, carol);
		becomeFriends(bob, carol);

		// Create a shared group containing Alice and Bob
		MvcResult groupRes = mockMvc.perform(post("/api/v1/conversations/groups")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"title", "Veil Crew",
						"memberIds", List.of(bob.id())))))
				.andExpect(status().isCreated())
				.andReturn();
		UUID groupId = UUID.fromString(json.readTree(groupRes.getResponse().getContentAsString()).get("id").asString());
		createdConversationIds.add(groupId);

		// Now Bob sees Alice's banner, friendship, mutual friend Carol, and mutual group Veil Crew
		mockMvc.perform(get("/api/v1/users/by-username/" + alice.username())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.token()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.relationship").value("friends"))
				.andExpect(jsonPath("$.friendsSince").isNotEmpty())
				.andExpect(jsonPath("$.hasBanner").value(true))
				.andExpect(jsonPath("$.mutualFriendCount").value(1))
				.andExpect(jsonPath("$.mutualFriends[0].username").value(carol.username()))
				.andExpect(jsonPath("$.mutualGroupCount").value(1))
				.andExpect(jsonPath("$.mutualGroups[0].title").value("Veil Crew"));

		mockMvc.perform(get("/api/v1/users/" + alice.id() + "/banner")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.token()))
				.andExpect(status().isOk());

		// Block hides profile and banner with 404
		mockMvc.perform(put("/api/v1/blocks/" + bob.id())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.token()))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/users/by-username/" + alice.username())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.token()))
				.andExpect(status().isNotFound());
		mockMvc.perform(get("/api/v1/users/" + alice.id() + "/banner")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.token()))
				.andExpect(status().isNotFound());
	}

	private void becomeFriends(TestUser a, TestUser b) throws Exception {
		MvcResult req = mockMvc.perform(post("/api/v1/friends/requests")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + a.token())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("targetUserId", b.id()))))
				.andExpect(status().isCreated())
				.andReturn();
		String reqId = json.readTree(req.getResponse().getContentAsString()).get("request").get("id").asString();
		mockMvc.perform(post("/api/v1/friends/requests/" + reqId + "/accept")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + b.token()))
				.andExpect(status().isOk());
	}

	private TestUser registerAndLogin(String displayName) throws Exception {
		String username = "p_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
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

		MvcResult login = mockMvc.perform(post("/api/v1/auth/native/login")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", username,
						"password", PASSWORD))))
				.andExpect(status().isOk())
				.andReturn();
		JsonNode node = json.readTree(login.getResponse().getContentAsString());
		return new TestUser(id, username, node.get("accessToken").asString());
	}

	private static byte[] makePng(int width, int height) throws Exception {
		var img = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
		var bytes = new ByteArrayOutputStream();
		ImageIO.write(img, "png", bytes);
		return bytes.toByteArray();
	}

	private record TestUser(UUID id, String username, String token) {}
}
