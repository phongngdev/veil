package dev.phongng.veil.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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
class GroupFlowTests {
	private static final String PASSWORD = "correct horse battery staple";

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private ObjectMapper json;

	@Autowired
	private JdbcClient db;

	@Autowired
	private MessagingService messaging;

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
	void groupCreationRolesInvitesTransferLeaveAndBlockBehavior() throws Exception {
		UserSession alice = createSession("Alice");
		UserSession bob = createSession("Bob");
		UserSession carol = createSession("Carol");
		UserSession dave = createSession("Dave");

		befriend(alice, bob);
		befriend(alice, carol);

		// Create group with Alice (owner) and Bob (member)
		MvcResult created = mockMvc.perform(post("/api/v1/conversations/groups")
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"title", "Veil Core",
						"memberIds", List.of(bob.id().toString()),
						"allowMemberInvite", false,
						"inviteLinksEnabled", true))))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.kind").value("group"))
				.andExpect(jsonPath("$.title").value("Veil Core"))
				.andExpect(jsonPath("$.myRole").value("owner"))
				.andExpect(jsonPath("$.memberCount").value(2))
				.andExpect(jsonPath("$.canSend").value(true))
				.andReturn();

		UUID groupId = UUID.fromString(json.readTree(created.getResponse().getContentAsString()).get("id").asString());
		createdConversationIds.add(groupId);

		// Bob (member) cannot invite when allowMemberInvite is false
		mockMvc.perform(post("/api/v1/conversations/" + groupId + "/invites")
				.header(HttpHeaders.AUTHORIZATION, bearer(bob))
				.contentType(MediaType.APPLICATION_JSON)
				.content("{}"))
				.andExpect(status().isForbidden());

		// Alice promotes Bob to admin and adds Carol directly
		mockMvc.perform(patch("/api/v1/conversations/" + groupId + "/members/" + bob.id())
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("role", "admin"))))
				.andExpect(status().isNoContent());

		mockMvc.perform(post("/api/v1/conversations/" + groupId + "/members")
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("userId", carol.id().toString()))))
				.andExpect(status().isNoContent());

		// Non-friend Dave cannot be directly added by Alice
		mockMvc.perform(post("/api/v1/conversations/" + groupId + "/members")
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("userId", dave.id().toString()))))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("cannot_invite_user"));

		// Bob (now admin) creates a 1-use invite link; Dave previews and joins
		MvcResult inviteRes = mockMvc.perform(post("/api/v1/conversations/" + groupId + "/invites")
				.header(HttpHeaders.AUTHORIZATION, bearer(bob))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("expiresInHours", 24, "maxUses", 1))))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.code").isNotEmpty())
				.andReturn();
		JsonNode inviteNode = json.readTree(inviteRes.getResponse().getContentAsString());
		String code = inviteNode.get("code").asString();
		UUID inviteId = UUID.fromString(inviteNode.get("id").asString());

		mockMvc.perform(get("/api/v1/invites/" + code)
				.header(HttpHeaders.AUTHORIZATION, bearer(dave)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.title").value("Veil Core"))
				.andExpect(jsonPath("$.alreadyMember").value(false));

		mockMvc.perform(post("/api/v1/invites/" + code + "/join")
				.header(HttpHeaders.AUTHORIZATION, bearer(dave)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.id").value(groupId.toString()))
				.andExpect(jsonPath("$.memberCount").value(4));

		// Carol blocks Bob, yet both can still message in the shared group
		mockMvc.perform(put("/api/v1/blocks/" + bob.id())
				.header(HttpHeaders.AUTHORIZATION, bearer(carol)))
				.andExpect(status().isNoContent());

		var carolMsg = messaging.sendMessage(carol.id(), groupId, UUID.randomUUID(), "Still visible in group");
		assertThat(carolMsg.message().body()).isEqualTo("Still visible in group");
		assertThat(messaging.getMessages(bob.id(), groupId, null, null, 20).messages())
				.extracting(MessagingService.MessageView::body)
				.contains("Still visible in group");

		// Expired invite returns 410 Gone
		MvcResult invite2Res = mockMvc.perform(post("/api/v1/conversations/" + groupId + "/invites")
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content("{}"))
				.andExpect(status().isCreated())
				.andReturn();
		String expiredCode = json.readTree(invite2Res.getResponse().getContentAsString()).get("code").asString();
		db.sql("UPDATE group_invites SET expires_at = ? WHERE code = ?")
				.params(OffsetDateTime.now().minusMinutes(5), expiredCode).update();

		mockMvc.perform(get("/api/v1/invites/" + expiredCode)
				.header(HttpHeaders.AUTHORIZATION, bearer(dave)))
				.andExpect(status().isGone())
				.andExpect(jsonPath("$.code").value("invite_expired"));

		// Revoke an active invite
		MvcResult invite3Res = mockMvc.perform(post("/api/v1/conversations/" + groupId + "/invites")
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content("{}"))
				.andExpect(status().isCreated())
				.andReturn();
		JsonNode invite3Node = json.readTree(invite3Res.getResponse().getContentAsString());
		mockMvc.perform(delete("/api/v1/conversations/" + groupId + "/invites/" + invite3Node.get("id").asString())
				.header(HttpHeaders.AUTHORIZATION, bearer(alice)))
				.andExpect(status().isNoContent());
		mockMvc.perform(get("/api/v1/invites/" + invite3Node.get("code").asString())
				.header(HttpHeaders.AUTHORIZATION, bearer(dave)))
				.andExpect(status().isGone())
				.andExpect(jsonPath("$.code").value("invite_revoked"));

		// Admin Bob can remove member Dave, cannot remove owner Alice
		mockMvc.perform(delete("/api/v1/conversations/" + groupId + "/members/" + dave.id())
				.header(HttpHeaders.AUTHORIZATION, bearer(bob)))
				.andExpect(status().isNoContent());
		mockMvc.perform(delete("/api/v1/conversations/" + groupId + "/members/" + alice.id())
				.header(HttpHeaders.AUTHORIZATION, bearer(bob)))
				.andExpect(status().isForbidden());

		// Invite at maxUses (1) rejects new joiner (Dave after removal)
		mockMvc.perform(post("/api/v1/invites/" + code + "/join")
				.header(HttpHeaders.AUTHORIZATION, bearer(dave)))
				.andExpect(status().isGone())
				.andExpect(jsonPath("$.code").value("invite_max_uses_reached"));
		assertThat(inviteId).isNotNull();

		// Owner Alice cannot leave without transferring or confirming dissolve
		mockMvc.perform(post("/api/v1/conversations/" + groupId + "/leave")
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content("{}"))
				.andExpect(status().isConflict())
				.andExpect(jsonPath("$.code").value("owner_must_transfer_or_dissolve"));

		// Transfer ownership to Bob, then Alice (now admin) leaves normally
		mockMvc.perform(post("/api/v1/conversations/" + groupId + "/transfer-ownership")
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("newOwnerUserId", bob.id().toString()))))
				.andExpect(status().isNoContent());

		mockMvc.perform(post("/api/v1/conversations/" + groupId + "/leave")
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content("{}"))
				.andExpect(status().isNoContent());

		// New owner Bob dissolves the group on leave
		mockMvc.perform(post("/api/v1/conversations/" + groupId + "/leave")
				.header(HttpHeaders.AUTHORIZATION, bearer(bob))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("dissolve", true))))
				.andExpect(status().isNoContent());

		// Group is now read-only for Carol
		mockMvc.perform(get("/api/v1/conversations")
				.header(HttpHeaders.AUTHORIZATION, bearer(carol)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].canSend").value(false))
				.andExpect(jsonPath("$[0].dissolvedAt").isNotEmpty());
	}

	private record UserSession(UUID id, String accessToken) {}

	private UserSession createSession(String displayName) throws Exception {
		String username = "t_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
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
				.content(json.writeValueAsString(Map.of("username", username, "password", PASSWORD))))
				.andExpect(status().isOk())
				.andReturn();
		String token = json.readTree(login.getResponse().getContentAsString()).get("accessToken").asString();
		return new UserSession(id, token);
	}

	private void befriend(UserSession a, UserSession b) throws Exception {
		MvcResult req = mockMvc.perform(post("/api/v1/friends/requests")
				.header(HttpHeaders.AUTHORIZATION, bearer(a))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("targetUserId", b.id().toString()))))
				.andExpect(status().isCreated())
				.andReturn();
		String requestId = json.readTree(req.getResponse().getContentAsString())
				.get("request").get("id").asString();
		mockMvc.perform(post("/api/v1/friends/requests/" + requestId + "/accept")
				.header(HttpHeaders.AUTHORIZATION, bearer(b)))
				.andExpect(status().isOk());
	}

	private static String bearer(UserSession session) {
		return "Bearer " + session.accessToken();
	}
}
