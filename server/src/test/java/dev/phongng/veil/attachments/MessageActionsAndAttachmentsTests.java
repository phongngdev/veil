package dev.phongng.veil.attachments;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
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

import dev.phongng.veil.messaging.MessagingService;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
class MessageActionsAndAttachmentsTests {
	private static final String PASSWORD = "correct horse battery staple";

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private ObjectMapper json;

	@Autowired
	private JdbcClient db;

	@Autowired
	private MessagingService messaging;

	@Autowired
	private AttachmentStorage storage;

	private final List<UUID> createdUserIds = new ArrayList<>();
	private final List<UUID> createdConversationIds = new ArrayList<>();
	private final List<String> createdStorageKeys = new ArrayList<>();

	@AfterEach
	void cleanUp() {
		for (String key : createdStorageKeys) {
			storage.deleteQuietly(key);
		}
		createdStorageKeys.clear();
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
	void messageEditDeleteAndAttachmentValidationLifecycle() throws Exception {
		UserSession alice = createSession("Alice");
		UserSession bob = createSession("Bob");
		UserSession outsider = createSession("Outsider");
		befriend(alice, bob);

		MvcResult groupRes = mockMvc.perform(post("/api/v1/conversations/groups")
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"title", "Files & Edits",
						"memberIds", List.of(bob.id().toString())))))
				.andExpect(status().isCreated())
				.andReturn();
		UUID groupId = UUID.fromString(json.readTree(groupRes.getResponse().getContentAsString()).get("id").asString());
		createdConversationIds.add(groupId);

		// Spoofed HTML file disguised as .png must be rejected by magic bytes validator
		MockMultipartFile spoofed = new MockMultipartFile(
				"file",
				"evil.png",
				"image/png",
				"<html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8));
		mockMvc.perform(multipart("/api/v1/conversations/" + groupId + "/attachments")
				.file(spoofed)
				.header(HttpHeaders.AUTHORIZATION, bearer(bob)))
				.andExpect(status().isUnsupportedMediaType())
				.andExpect(jsonPath("$.code").value("unsupported_attachment_type"));

		// Valid PNG upload succeeds
		byte[] pngBytes = createPngBytes();
		MockMultipartFile validPng = new MockMultipartFile("file", "photo.png", "image/png", pngBytes);
		MvcResult pngUpload = mockMvc.perform(multipart("/api/v1/conversations/" + groupId + "/attachments")
				.file(validPng)
				.header(HttpHeaders.AUTHORIZATION, bearer(bob)))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.image").value(true))
				.andExpect(jsonPath("$.width").value(2))
				.andExpect(jsonPath("$.height").value(2))
				.andExpect(jsonPath("$.contentType").value("image/png"))
				.andReturn();
		UUID pngId = UUID.fromString(json.readTree(pngUpload.getResponse().getContentAsString()).get("id").asString());
		recordKey(pngId);

		// Valid PDF upload succeeds
		MockMultipartFile validPdf = new MockMultipartFile(
				"file", "report.pdf", "application/pdf", "%PDF-1.4\n%test".getBytes(StandardCharsets.US_ASCII));
		MvcResult pdfUpload = mockMvc.perform(multipart("/api/v1/conversations/" + groupId + "/attachments")
				.file(validPdf)
				.header(HttpHeaders.AUTHORIZATION, bearer(bob)))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.image").value(false))
				.andExpect(jsonPath("$.contentType").value("application/pdf"))
				.andReturn();
		UUID pdfId = UUID.fromString(json.readTree(pdfUpload.getResponse().getContentAsString()).get("id").asString());
		recordKey(pdfId);

		// Bob attaches both files to a message (empty body allowed when attachments present)
		var sent = messaging.sendMessage(bob.id(), groupId, UUID.randomUUID(), "", List.of(pngId, pdfId));
		UUID messageId = sent.message().id();
		assertThat(sent.message().attachments()).hasSize(2);

		// Member Alice can download PNG inline with security headers
		mockMvc.perform(get("/api/v1/attachments/" + pngId)
				.header(HttpHeaders.AUTHORIZATION, bearer(alice)))
				.andExpect(status().isOk())
				.andExpect(header().string("X-Content-Type-Options", "nosniff"))
				.andExpect(header().string("Content-Security-Policy", "default-src 'none'"))
				.andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, org.hamcrest.Matchers.startsWith("inline")));

		// Non-member outsider gets 404
		mockMvc.perform(get("/api/v1/attachments/" + pngId)
				.header(HttpHeaders.AUTHORIZATION, bearer(outsider)))
				.andExpect(status().isNotFound());

		// Only author Bob can edit Bob's message; owner Alice cannot edit Bob's message
		mockMvc.perform(patch("/api/v1/conversations/" + groupId + "/messages/" + messageId)
				.header(HttpHeaders.AUTHORIZATION, bearer(alice))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("body", "Hacked"))))
				.andExpect(status().isForbidden());

		mockMvc.perform(patch("/api/v1/conversations/" + groupId + "/messages/" + messageId)
				.header(HttpHeaders.AUTHORIZATION, bearer(bob))
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("body", "Updated caption"))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.body").value("Updated caption"))
				.andExpect(jsonPath("$.editedAt").isNotEmpty());

		// Owner Alice deletes Bob's message, which also revokes attachment downloads
		mockMvc.perform(delete("/api/v1/conversations/" + groupId + "/messages/" + messageId)
				.header(HttpHeaders.AUTHORIZATION, bearer(alice)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.deletedAt").isNotEmpty());

		mockMvc.perform(get("/api/v1/attachments/" + pngId)
				.header(HttpHeaders.AUTHORIZATION, bearer(alice)))
				.andExpect(status().isNotFound());

		mockMvc.perform(get("/api/v1/conversations/" + groupId + "/messages")
				.header(HttpHeaders.AUTHORIZATION, bearer(alice)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.messages[0].body").value(""))
				.andExpect(jsonPath("$.messages[0].deletedAt").isNotEmpty())
				.andExpect(jsonPath("$.messages[0].attachments.length()").value(0));
	}

	private void recordKey(UUID attachmentId) {
		db.sql("SELECT storage_key FROM attachments WHERE id = ?")
				.param(attachmentId).query(String.class).optional().ifPresent(createdStorageKeys::add);
	}

	private static byte[] createPngBytes() throws Exception {
		var img = new BufferedImage(2, 2, BufferedImage.TYPE_INT_ARGB);
		var out = new ByteArrayOutputStream();
		ImageIO.write(img, "png", out);
		return out.toByteArray();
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
