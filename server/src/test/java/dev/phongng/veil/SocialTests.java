package dev.phongng.veil;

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
class SocialTests {
	private static final String PASSWORD = "correct horse battery staple";

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private ObjectMapper json;

	@Autowired
	private JdbcClient db;

	private final List<UUID> createdUserIds = new ArrayList<>();

	@AfterEach
	void cleanUp() {
		for (UUID userId : createdUserIds) {
			db.sql("DELETE FROM users WHERE id = ?").param(userId).update();
		}
		createdUserIds.clear();
	}

	@Test
	void searchRespectsEscapingDiscoverableAndBlocks() throws Exception {
		TestUser alice = registerAndLogin("Alice_One");
		TestUser bob = registerAndLogin("Bob_100%");
		TestUser carol = registerAndLogin("Carol_Hidden");

		mockMvc.perform(patch("/api/v1/users/me/privacy")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + carol.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("discoverable", false))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.discoverable").value(false));

		mockMvc.perform(get("/api/v1/users/search")
				.param("q", "100%")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.length()").value(1))
				.andExpect(jsonPath("$[0].id").value(bob.id().toString()));

		mockMvc.perform(get("/api/v1/users/search")
				.param("q", "Carol")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.length()").value(0));

		mockMvc.perform(put("/api/v1/blocks/" + bob.id())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/users/search")
				.param("q", "Bob")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.length()").value(0));
	}

	@Test
	void friendRequestLifecycleMutualAutoAcceptAndBlockCascade() throws Exception {
		TestUser alice = registerAndLogin("Alice");
		TestUser bob = registerAndLogin("Bob");

		// Bob sends friend request to Alice -> 201 pending
		MvcResult reqRes = mockMvc.perform(post("/api/v1/friends/requests")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("targetUserId", alice.id()))))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.status").value("pending"))
				.andReturn();
		String reqId = json.readTree(reqRes.getResponse().getContentAsString()).get("request").get("id").asString();

		// Duplicate outgoing request -> 409
		mockMvc.perform(post("/api/v1/friends/requests")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("targetUserId", alice.id()))))
				.andExpect(status().isConflict())
				.andExpect(jsonPath("$.code").value("request_already_sent"));

		// Alice sends request to Bob -> mutual auto-accept -> 200 accepted
		mockMvc.perform(post("/api/v1/friends/requests")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("targetUserId", bob.id()))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.status").value("accepted"))
				.andExpect(jsonPath("$.friend.id").value(bob.id().toString()));

		assertThat(reqId).isNotBlank();

		mockMvc.perform(get("/api/v1/friends")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.length()").value(1))
				.andExpect(jsonPath("$[0].id").value(bob.id().toString()));

		// Block cascades friendship removal and blocks future requests neutrally
		mockMvc.perform(put("/api/v1/blocks/" + bob.id())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/friends")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.length()").value(0));

		mockMvc.perform(post("/api/v1/friends/requests")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("targetUserId", alice.id()))))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("cannot_add_user"));

		// Unblock restores ability to request, plus test cancel & reject
		mockMvc.perform(delete("/api/v1/blocks/" + bob.id())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isNoContent());

		MvcResult secondReq = mockMvc.perform(post("/api/v1/friends/requests")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("targetUserId", alice.id()))))
				.andExpect(status().isCreated())
				.andReturn();
		String secondId = json.readTree(secondReq.getResponse().getContentAsString()).get("request").get("id").asString();

		mockMvc.perform(delete("/api/v1/friends/requests/" + secondId)
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken()))
				.andExpect(status().isNoContent());
	}

	@Test
	void peerAvatarHidesWhenBlocked() throws Exception {
		TestUser alice = registerAndLogin("Alice");
		TestUser bob = registerAndLogin("Bob");

		var img = new BufferedImage(8, 8, BufferedImage.TYPE_INT_ARGB);
		var bytes = new ByteArrayOutputStream();
		ImageIO.write(img, "png", bytes);
		var file = new MockMultipartFile("file", "avatar.png", "image/png", bytes.toByteArray());

		mockMvc.perform(MockMvcRequestBuilders.multipart("/api/v1/users/me/avatar")
				.file(file)
				.with(req -> {
					req.setMethod("PUT");
					return req;
				})
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken()))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/users/" + bob.id() + "/avatar")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isNotFound());

		mockMvc.perform(patch("/api/v1/users/me/privacy")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("avatarVisibility", "everyone"))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.avatarVisibility").value("everyone"));

		mockMvc.perform(get("/api/v1/users/" + bob.id() + "/avatar")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk());

		mockMvc.perform(put("/api/v1/blocks/" + bob.id())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/users/" + bob.id() + "/avatar")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isNotFound());
	}

	private TestUser registerAndLogin(String displayName) throws Exception {
		String username = "u_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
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
		return new TestUser(id, username, node.get("accessToken").asString(), node.get("sessionId").asString());
	}

	private record TestUser(UUID id, String username, String accessToken, String sessionId) {}
}
