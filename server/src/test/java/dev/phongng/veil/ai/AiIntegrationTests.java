package dev.phongng.veil.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.when;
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
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import dev.phongng.veil.messaging.MessagingService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
		"veil.ai.enabled=true",
		"veil.ai.provider-mode=local",
		"veil.ai.model=gemma-4-e2b"
})
class AiIntegrationTests {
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

	@Autowired
	AiProperties aiProperties;

	@MockitoBean
	AiClient aiClient;

	private final List<UUID> createdUserIds = new ArrayList<>();
	private final List<UUID> createdConversationIds = new ArrayList<>();

	@AfterEach
	void cleanUp() {
		aiProperties.setEnabled(true);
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
	void consentDefaultsEnforcementAndFeatures() throws Exception {
		TestUser alice = registerAndLogin("Alice");
		TestUser bob = registerAndLogin("Bob");
		TestUser mallory = registerAndLogin("Mallory");

		makeFriends(alice, bob);
		UUID convId = openDirect(alice, bob);
		var msg1 = messaging.sendMessage(alice.id(), convId, UUID.randomUUID(), "Xin chao ban, hom nay the nao?");
		messaging.sendMessage(bob.id(), convId, UUID.randomUUID(), "Minh khoe, cam on ban!");

		// Default privacy consent is false
		mockMvc.perform(get("/api/v1/users/me/privacy")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.aiEnabled").value(false))
				.andExpect(jsonPath("$.aiTranslationEnabled").value(false))
				.andExpect(jsonPath("$.aiSummarizationEnabled").value(false))
				.andExpect(jsonPath("$.aiAssistantEnabled").value(false));

		mockMvc.perform(get("/api/v1/ai/status")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.available").value(true))
				.andExpect(jsonPath("$.providerMode").value("local"))
				.andExpect(jsonPath("$.model").value("gemma-4-e2b"))
				.andExpect(jsonPath("$.consentEnabled").value(false));

		// Blocked without consent
		mockMvc.perform(post("/api/v1/ai/translate")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"conversationId", convId,
						"messageId", msg1.message().id(),
						"targetLanguage", "English"))))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("ai_consent_required"));

		mockMvc.perform(post("/api/v1/ai/summarize")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("conversationId", convId, "messageLimit", 10))))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("ai_consent_required"));

		mockMvc.perform(post("/api/v1/ai/assistant")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"messages", List.of(Map.of("role", "user", "content", "Hi"))))))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("ai_consent_required"));

		// Enable consent for Alice and Mallory
		enableAllAiConsent(alice);
		enableAllAiConsent(mallory);

		when(aiClient.complete(anyList(), anyInt(), anyDouble()))
				.thenReturn(new AiClient.CompletionResult("Hello friend, how are you today?", "gemma-4-e2b"));

		// Translate succeeds
		mockMvc.perform(post("/api/v1/ai/translate")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"conversationId", convId,
						"messageId", msg1.message().id(),
						"targetLanguage", "English"))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.messageId").value(msg1.message().id().toString()))
				.andExpect(jsonPath("$.targetLanguage").value("English"))
				.andExpect(jsonPath("$.translatedText").value("Hello friend, how are you today?"))
				.andExpect(jsonPath("$.model").value("gemma-4-e2b"));

		// Summarize succeeds
		when(aiClient.complete(anyList(), anyInt(), anyDouble()))
				.thenReturn(new AiClient.CompletionResult("- Greeting exchange", "gemma-4-e2b"));
		mockMvc.perform(post("/api/v1/ai/summarize")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("conversationId", convId, "messageLimit", 10))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.messageCount").value(2))
				.andExpect(jsonPath("$.summary").value("- Greeting exchange"));

		// Assistant succeeds
		when(aiClient.complete(anyList(), anyInt(), anyDouble()))
				.thenReturn(new AiClient.CompletionResult("I am Veil Assistant.", "gemma-4-e2b"));
		mockMvc.perform(post("/api/v1/ai/assistant")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"messages", List.of(Map.of("role", "user", "content", "Who are you?"))))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.reply").value("I am Veil Assistant."));

		// Non-member cannot translate or summarize
		mockMvc.perform(post("/api/v1/ai/translate")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + mallory.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"conversationId", convId,
						"messageId", msg1.message().id(),
						"targetLanguage", "English"))))
				.andExpect(status().isNotFound());

		mockMvc.perform(post("/api/v1/ai/summarize")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + mallory.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("conversationId", convId))))
				.andExpect(status().isNotFound());

		// E2EE conversation rejects translation and summarization
		registerE2eeKey(alice);
		registerE2eeKey(bob);
		mockMvc.perform(patch("/api/v1/conversations/" + convId + "/e2ee")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("enabled", true))))
				.andExpect(status().isOk());

		mockMvc.perform(post("/api/v1/ai/translate")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"conversationId", convId,
						"messageId", msg1.message().id(),
						"targetLanguage", "English"))))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("ai_e2ee_not_supported"));

		mockMvc.perform(post("/api/v1/ai/summarize")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("conversationId", convId))))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("ai_e2ee_not_supported"));

		// Disabled server returns 503
		aiProperties.setEnabled(false);
		mockMvc.perform(post("/api/v1/ai/assistant")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"messages", List.of(Map.of("role", "user", "content", "Hello"))))))
				.andExpect(status().isServiceUnavailable())
				.andExpect(jsonPath("$.code").value("ai_unavailable"));
	}

	@Test
	void cleanOutputStripsThoughtBlocks() {
		String raw = "<thought>thinking internally</thought>\nHello world!";
		assertThat(OpenAiCompatibleAiClient.cleanOutput(raw)).isEqualTo("Hello world!");
	}

	private void enableAllAiConsent(TestUser user) throws Exception {
		mockMvc.perform(patch("/api/v1/users/me/privacy")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + user.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"aiEnabled", true,
						"aiTranslationEnabled", true,
						"aiSummarizationEnabled", true,
						"aiAssistantEnabled", true))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.aiEnabled").value(true))
				.andExpect(jsonPath("$.aiConsentUpdatedAt").isNotEmpty());
	}

	private void registerE2eeKey(TestUser user) throws Exception {
		byte[] bytes = new byte[32];
		RANDOM.nextBytes(bytes);
		String key = Base64.getEncoder().encodeToString(bytes);
		mockMvc.perform(put("/api/v1/e2ee/keys")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + user.accessToken())
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("publicKey", key))))
				.andExpect(status().isOk());
	}

	private void makeFriends(TestUser a, TestUser b) throws Exception {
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
		String username = "a_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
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

	private record TestUser(UUID id, String accessToken) {}
}
