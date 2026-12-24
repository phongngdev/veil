package dev.phongng.veil.e2ee;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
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

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.messaging.MessagingService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
class E2eeFlowTests {
	private static final String PASSWORD = "correct horse battery staple";
	private static final SecureRandom RANDOM = new SecureRandom();

	@Autowired
	MockMvc mockMvc;

	@Autowired
	ObjectMapper json;

	@Autowired
	JdbcClient db;

	@Autowired
	MessagingService messaging;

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
	void keyRegistrationRotationBlockHidingAndValidation() throws Exception {
		TestUser alice = registerAndLogin("Alice");
		TestUser bob = registerAndLogin("Bob");

		// Reject invalid length
		mockMvc.perform(put("/api/v1/e2ee/keys")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("publicKey", Base64.getEncoder().encodeToString(new byte[16])))))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("validation_failed"));

		String key1 = randomKeyB64();
		MvcResult reg1 = mockMvc.perform(put("/api/v1/e2ee/keys")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("publicKey", key1))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.publicKey").value(key1))
				.andReturn();
		String id1 = json.readTree(reg1.getResponse().getContentAsString()).get("id").asString();

		// Idempotent re-register with same key returns same id
		mockMvc.perform(put("/api/v1/e2ee/keys")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("publicKey", key1))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.id").value(id1));

		// Rotate key produces a new active key
		String key2 = randomKeyB64();
		MvcResult reg2 = mockMvc.perform(put("/api/v1/e2ee/keys")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("publicKey", key2))))
				.andExpect(status().isOk())
				.andReturn();
		String id2 = json.readTree(reg2.getResponse().getContentAsString()).get("id").asString();
		assertThat(id2).isNotEqualTo(id1);

		// Bob can fetch Alice's active key until blocked
		mockMvc.perform(get("/api/v1/e2ee/users/" + alice.id() + "/key")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.id").value(id2));

		mockMvc.perform(put("/api/v1/blocks/" + bob.id())
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/e2ee/users/" + alice.id() + "/key")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bob.accessToken()))
				.andExpect(status().isNotFound());
	}

	@Test
	void optInDirectE2eeToggleEncryptedStorageSpoofRejectionAndDeleteWipe() throws Exception {
		TestUser alice = registerAndLogin("Alice");
		TestUser bob = registerAndLogin("Bob");
		becomeFriends(alice, bob);
		UUID directId = openDirect(alice, bob);

		UUID aliceKeyId = registerKey(alice, randomKeyB64());

		// Toggle fails when peer has not registered a key yet
		mockMvc.perform(patch("/api/v1/conversations/" + directId + "/e2ee")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("enabled", true))))
				.andExpect(status().isConflict())
				.andExpect(jsonPath("$.code").value("e2ee_keys_required"));

		UUID bobKeyId = registerKey(bob, randomKeyB64());

		// Toggle succeeds when both have active keys
		mockMvc.perform(patch("/api/v1/conversations/" + directId + "/e2ee")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("enabled", true))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.e2eeEnabled").value(true));

		// Group chat rejects E2EE toggle
		MvcResult groupRes = mockMvc.perform(post("/api/v1/conversations/groups")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("title", "No E2EE Group", "memberIds", List.of(bob.id())))))
				.andExpect(status().isCreated())
				.andReturn();
		UUID groupId = UUID.fromString(json.readTree(groupRes.getResponse().getContentAsString()).get("id").asString());
		createdConversationIds.add(groupId);

		mockMvc.perform(patch("/api/v1/conversations/" + groupId + "/e2ee")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("enabled", true))))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("e2ee_unsupported"));

		// Send encrypted message -> server stores blank body and opaque ciphertext/nonce
		String ciphertext = Base64.getEncoder().encodeToString("opaque-ciphertext-bytes".getBytes());
		String nonce = randomNonceB64();
		var envelope = new MessagingService.EncryptedEnvelope(1, ciphertext, nonce, aliceKeyId, bobKeyId);
		var sent = messaging.sendMessage(alice.id(), directId, UUID.randomUUID(), "should-never-be-stored",
				List.of(), null, envelope);
		UUID msgId = sent.message().id();
		assertThat(sent.message().body()).isEmpty();
		assertThat(sent.message().encryptionVersion()).isEqualTo(1);
		assertThat(sent.message().ciphertext()).isEqualTo(ciphertext);

		String storedBody = db.sql("SELECT body FROM messages WHERE id = ?").param(msgId).query(String.class).single();
		String storedCipher = db.sql("SELECT ciphertext FROM messages WHERE id = ?").param(msgId).query(String.class).single();
		assertThat(storedBody).isEmpty();
		assertThat(storedCipher).isEqualTo(ciphertext);

		// Spoofed senderKeyId belonging to Bob is rejected
		var spoofed = new MessagingService.EncryptedEnvelope(1, ciphertext, nonce, bobKeyId, bobKeyId);
		org.junit.jupiter.api.Assertions.assertThrows(ApiProblem.class,
				() -> messaging.sendMessage(alice.id(), directId, UUID.randomUUID(), "", List.of(), null, spoofed));

		// Deleting message wipes ciphertext and nonce from DB
		mockMvc.perform(delete("/api/v1/conversations/" + directId + "/messages/" + msgId)
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk());

		Integer encVersion = db.sql("SELECT encryption_version FROM messages WHERE id = ?")
				.param(msgId).query(Integer.class).single();
		String wipedCipher = db.sql("SELECT ciphertext FROM messages WHERE id = ?")
				.param(msgId).query(String.class).optional().orElse(null);
		assertThat(encVersion).isEqualTo(0);
		assertThat(wipedCipher).isNull();
	}

	private UUID registerKey(TestUser user, String pubB64) throws Exception {
		MvcResult res = mockMvc.perform(put("/api/v1/e2ee/keys")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + user.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("publicKey", pubB64))))
				.andExpect(status().isOk())
				.andReturn();
		return UUID.fromString(json.readTree(res.getResponse().getContentAsString()).get("id").asString());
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

	private TestUser registerAndLogin(String displayName) throws Exception {
		String username = "e_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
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
		JsonNode node = json.readTree(login.getResponse().getContentAsString());
		return new TestUser(id, node.get("accessToken").asString());
	}

	private static String randomKeyB64() {
		byte[] bytes = new byte[32];
		RANDOM.nextBytes(bytes);
		return Base64.getEncoder().encodeToString(bytes);
	}

	private static String randomNonceB64() {
		byte[] bytes = new byte[12];
		RANDOM.nextBytes(bytes);
		return Base64.getEncoder().encodeToString(bytes);
	}

	private record TestUser(UUID id, String accessToken) {}
}
