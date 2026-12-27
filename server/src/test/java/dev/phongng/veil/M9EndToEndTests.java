package dev.phongng.veil;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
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
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;

import dev.phongng.veil.attachments.AttachmentStorage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class M9EndToEndTests {
	private static final String PASSWORD = "correct horse battery staple";
	private static final String ORIGIN = "http://localhost:4200";

	@LocalServerPort
	private int port;

	@Autowired
	private ObjectMapper json;

	@Autowired
	private JdbcClient db;

	@Autowired
	private AttachmentStorage storage;

	private final HttpClient http = HttpClient.newHttpClient();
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
	void healthEndpointIsPublicAndReportsUp() throws Exception {
		HttpRequest req = HttpRequest.newBuilder(URI.create(httpUrl("/api/v1/health")))
				.GET()
				.build();
		HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
		assertThat(res.statusCode()).isEqualTo(200);
		assertThat(json.readTree(res.body()).get("status").asString()).isEqualTo("UP");
	}

	@Test
	void fullUserJourneyAcrossRestAndWebSocket() throws Exception {
		TestUser alice = registerAndLogin("Alice E2E");
		TestUser bob = registerAndLogin("Bob E2E");
		TestUser eve = registerAndLogin("Eve Outsider");

		// Profiles & user search
		HttpResponse<String> meRes = getJson("/api/v1/users/me", alice.accessToken());
		assertThat(meRes.statusCode()).isEqualTo(200);
		assertThat(json.readTree(meRes.body()).get("username").asString()).isEqualTo(alice.username());

		HttpResponse<String> searchRes = getJson("/api/v1/users/search?q=" + bob.username(), alice.accessToken());
		assertThat(searchRes.statusCode()).isEqualTo(200);
		assertThat(json.readTree(searchRes.body())).anySatisfy(node ->
				assertThat(node.get("id").asString()).isEqualTo(bob.id().toString()));

		// Friend request & accept
		HttpResponse<String> friendReqRes = postJson("/api/v1/friends/requests", alice.accessToken(),
				Map.of("targetUserId", bob.id()));
		assertThat(friendReqRes.statusCode()).isEqualTo(201);
		String requestId = json.readTree(friendReqRes.body()).get("request").get("id").asString();
		HttpResponse<String> acceptRes = postJson("/api/v1/friends/requests/" + requestId + "/accept",
				bob.accessToken(), Map.of());
		assertThat(acceptRes.statusCode()).isEqualTo(200);

		// Open direct conversation and connect both users over WS
		HttpResponse<String> directRes = postJson("/api/v1/conversations/direct", alice.accessToken(),
				Map.of("peerUserId", bob.id()));
		assertThat(directRes.statusCode()).isEqualTo(200);
		String directConvId = json.readTree(directRes.body()).get("id").asString();
		createdConversationIds.add(UUID.fromString(directConvId));

		var aliceListener = new TestWsListener();
		var bobListener = new TestWsListener();
		WebSocket aliceWs = connectWs(alice.accessToken(), aliceListener);
		WebSocket bobWs = connectWs(bob.accessToken(), bobListener);
		aliceListener.awaitType("hello");
		bobListener.awaitType("hello");

		// Send direct message over WS & verify delivery + read receipts
		aliceWs.sendText(json.writeValueAsString(Map.of(
				"type", "message.send",
				"requestId", "e2e-dm-1",
				"payload", Map.of(
						"conversationId", directConvId,
						"clientMessageId", UUID.randomUUID(),
						"body", "Xin chao Bob"))), true);
		JsonNode ack = aliceListener.awaitType("message.ack");
		String dmId = ack.get("payload").get("message").get("id").asString();
		long dmSeq = ack.get("payload").get("message").get("seq").asLong();
		assertThat(bobListener.awaitType("message.new").get("payload").get("message").get("body").asString())
				.isEqualTo("Xin chao Bob");

		bobWs.sendText(json.writeValueAsString(Map.of(
				"type", "receipt.delivered",
				"requestId", "e2e-del-1",
				"payload", Map.of("conversationId", directConvId, "seq", dmSeq))), true);
		JsonNode deliveredReceipt = aliceListener.awaitType("receipt.update");
		assertThat(deliveredReceipt.get("payload").get("deliveredSeq").asLong()).isGreaterThanOrEqualTo(dmSeq);

		bobWs.sendText(json.writeValueAsString(Map.of(
				"type", "receipt.read",
				"requestId", "e2e-read-1",
				"payload", Map.of("conversationId", directConvId, "seq", dmSeq))), true);
		JsonNode readReceipt = aliceListener.awaitTypeMatching("receipt.update",
				frame -> frame.get("payload").get("readSeq").asLong() >= dmSeq);
		assertThat(readReceipt.get("payload").get("readSeq").asLong()).isEqualTo(dmSeq);

		// Edit and delete the direct message
		HttpResponse<String> editRes = patchJson("/api/v1/conversations/" + directConvId + "/messages/" + dmId,
				alice.accessToken(), Map.of("body", "Xin chao Bob (edited)"));
		assertThat(editRes.statusCode()).isEqualTo(200);
		assertThat(json.readTree(editRes.body()).get("body").asString()).isEqualTo("Xin chao Bob (edited)");
		assertThat(json.readTree(editRes.body()).get("editedAt").isNull()).isFalse();

		HttpResponse<String> deleteRes = delete("/api/v1/conversations/" + directConvId + "/messages/" + dmId,
				alice.accessToken());
		assertThat(deleteRes.statusCode()).isEqualTo(200);
		assertThat(json.readTree(deleteRes.body()).get("deletedAt").isNull()).isFalse();

		// Create group conversation and send real-time group message
		HttpResponse<String> groupRes = postJson("/api/v1/conversations/groups", alice.accessToken(), Map.of(
				"title", "M9 E2E Group",
				"memberIds", List.of(bob.id().toString())));
		assertThat(groupRes.statusCode()).isEqualTo(201);
		String groupId = json.readTree(groupRes.body()).get("id").asString();
		createdConversationIds.add(UUID.fromString(groupId));

		aliceWs.sendText(json.writeValueAsString(Map.of(
				"type", "message.send",
				"requestId", "e2e-grp-1",
				"payload", Map.of(
						"conversationId", groupId,
						"clientMessageId", UUID.randomUUID(),
						"body", "Group hello"))), true);
		aliceListener.awaitTypeMatching("message.ack",
				frame -> groupId.equals(frame.get("payload").get("message").get("conversationId").asString()));
		JsonNode groupPush = bobListener.awaitTypeMatching("message.new",
				frame -> groupId.equals(frame.get("payload").get("message").get("conversationId").asString()));
		assertThat(groupPush.get("payload").get("message").get("body").asString()).isEqualTo("Group hello");

		// Upload attachment to group & enforce authorization for unrelated user Eve
		byte[] pngBytes = createPngBytes();
		HttpResponse<String> uploadRes = uploadPng("/api/v1/conversations/" + groupId + "/attachments",
				alice.accessToken(), "e2e.png", pngBytes);
		assertThat(uploadRes.statusCode()).isEqualTo(201);
		UUID attachmentId = UUID.fromString(json.readTree(uploadRes.body()).get("id").asString());
		db.sql("SELECT storage_key FROM attachments WHERE id = ?")
				.param(attachmentId).query(String.class).optional().ifPresent(createdStorageKeys::add);

		HttpResponse<byte[]> bobDownload = getBytes("/api/v1/attachments/" + attachmentId, bob.accessToken());
		assertThat(bobDownload.statusCode()).isEqualTo(200);
		assertThat(bobDownload.body()).isEqualTo(pngBytes);

		HttpResponse<byte[]> eveDownload = getBytes("/api/v1/attachments/" + attachmentId, eve.accessToken());
		assertThat(eveDownload.statusCode()).isIn(403, 404);

		// Refresh native token & verify rotation works
		HttpResponse<String> refreshRes = postJson("/api/v1/auth/native/refresh", null,
				Map.of("refreshToken", alice.refreshToken()));
		assertThat(refreshRes.statusCode()).isEqualTo(200);
		String refreshedAccessToken = json.readTree(refreshRes.body()).get("accessToken").asString();
		assertThat(refreshedAccessToken).isNotBlank();

		// Revoke session & verify revoked access token is rejected with 401
		HttpResponse<String> revokeRes = delete("/api/v1/auth/sessions/" + alice.sessionId(), refreshedAccessToken);
		assertThat(revokeRes.statusCode()).isEqualTo(204);
		assertThat(aliceListener.awaitCloseCode()).isEqualTo(4001);

		HttpResponse<String> afterRevoke = getJson("/api/v1/users/me", refreshedAccessToken);
		assertThat(afterRevoke.statusCode()).isEqualTo(401);

		bobWs.sendClose(WebSocket.NORMAL_CLOSURE, "done").get(5, TimeUnit.SECONDS);
	}

	private WebSocket connectWs(String accessToken, TestWsListener listener) throws Exception {
		HttpResponse<String> res = postJson("/api/v1/ws/ticket", accessToken, Map.of());
		assertThat(res.statusCode()).isEqualTo(200);
		String ticket = json.readTree(res.body()).get("ticket").asString();
		return http.newWebSocketBuilder()
				.header("Origin", ORIGIN)
				.buildAsync(URI.create("ws://localhost:" + port + "/api/v1/ws?ticket=" + ticket), listener)
				.get(5, TimeUnit.SECONDS);
	}

	private TestUser registerAndLogin(String displayName) throws Exception {
		String username = "e2e_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
		HttpResponse<String> reg = postJson("/api/v1/auth/register", null, Map.of(
				"username", username,
				"password", PASSWORD,
				"displayName", displayName));
		assertThat(reg.statusCode()).isEqualTo(201);
		UUID id = UUID.fromString(json.readTree(reg.body()).get("id").asString());
		createdUserIds.add(id);

		HttpResponse<String> login = postJson("/api/v1/auth/native/login", null, Map.of(
				"username", username,
				"password", PASSWORD));
		assertThat(login.statusCode()).isEqualTo(200);
		JsonNode node = json.readTree(login.body());
		return new TestUser(
				id,
				username,
				node.get("accessToken").asString(),
				node.get("refreshToken").asString(),
				node.get("sessionId").asString());
	}

	private HttpResponse<String> uploadPng(String path, String bearer, String filename, byte[] bytes)
			throws Exception {
		String boundary = "----VeilM9Boundary" + UUID.randomUUID().toString().replace("-", "");
		ByteArrayOutputStream body = new ByteArrayOutputStream();
		String header = "--" + boundary + "\r\n"
				+ "Content-Disposition: form-data; name=\"file\"; filename=\"" + filename + "\"\r\n"
				+ "Content-Type: image/png\r\n\r\n";
		String footer = "\r\n--" + boundary + "--\r\n";
		body.write(header.getBytes(StandardCharsets.UTF_8));
		body.write(bytes);
		body.write(footer.getBytes(StandardCharsets.UTF_8));

		HttpRequest req = HttpRequest.newBuilder(URI.create(httpUrl(path)))
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bearer)
				.header(HttpHeaders.CONTENT_TYPE, "multipart/form-data; boundary=" + boundary)
				.POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))
				.build();
		return http.send(req, HttpResponse.BodyHandlers.ofString());
	}

	private HttpResponse<byte[]> getBytes(String path, String bearer) throws Exception {
		HttpRequest req = HttpRequest.newBuilder(URI.create(httpUrl(path)))
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bearer)
				.GET()
				.build();
		return http.send(req, HttpResponse.BodyHandlers.ofByteArray());
	}

	private HttpResponse<String> getJson(String path, String bearer) throws Exception {
		HttpRequest req = HttpRequest.newBuilder(URI.create(httpUrl(path)))
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bearer)
				.GET()
				.build();
		return http.send(req, HttpResponse.BodyHandlers.ofString());
	}

	private HttpResponse<String> postJson(String path, String bearer, Object body) throws Exception {
		var builder = HttpRequest.newBuilder(URI.create(httpUrl(path)))
				.header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
				.POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
		if (bearer != null) {
			builder.header(HttpHeaders.AUTHORIZATION, "Bearer " + bearer);
		}
		return http.send(builder.build(), HttpResponse.BodyHandlers.ofString());
	}

	private HttpResponse<String> patchJson(String path, String bearer, Object body) throws Exception {
		HttpRequest req = HttpRequest.newBuilder(URI.create(httpUrl(path)))
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bearer)
				.header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
				.method("PATCH", HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)))
				.build();
		return http.send(req, HttpResponse.BodyHandlers.ofString());
	}

	private HttpResponse<String> delete(String path, String bearer) throws Exception {
		HttpRequest req = HttpRequest.newBuilder(URI.create(httpUrl(path)))
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bearer)
				.DELETE()
				.build();
		return http.send(req, HttpResponse.BodyHandlers.ofString());
	}

	private String httpUrl(String path) {
		return "http://localhost:" + port + path;
	}

	private static byte[] createPngBytes() throws Exception {
		var img = new BufferedImage(2, 2, BufferedImage.TYPE_INT_ARGB);
		var out = new ByteArrayOutputStream();
		ImageIO.write(img, "png", out);
		return out.toByteArray();
	}

	private record TestUser(UUID id, String username, String accessToken, String refreshToken, String sessionId) {}

	private final class TestWsListener implements WebSocket.Listener {
		private final BlockingQueue<JsonNode> frames = new LinkedBlockingQueue<>();
		private final CompletableFuture<Integer> closedCode = new CompletableFuture<>();
		private final StringBuilder buffer = new StringBuilder();

		@Override
		public void onOpen(WebSocket webSocket) {
			webSocket.request(1);
		}

		@Override
		public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
			buffer.append(data);
			if (last) {
				String text = buffer.toString();
				buffer.setLength(0);
				try {
					frames.add(json.readTree(text));
				}
				catch (Exception ignored) {
				}
			}
			webSocket.request(1);
			return null;
		}

		@Override
		public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
			closedCode.complete(statusCode);
			return null;
		}

		@Override
		public void onError(WebSocket webSocket, Throwable error) {
			closedCode.completeExceptionally(error);
		}

		JsonNode awaitType(String expectedType) throws Exception {
			return awaitTypeMatching(expectedType, frame -> true);
		}

		JsonNode awaitTypeMatching(String expectedType, java.util.function.Predicate<JsonNode> predicate)
				throws Exception {
			long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
			while (System.nanoTime() < deadline) {
				JsonNode frame = frames.poll(500, TimeUnit.MILLISECONDS);
				if (frame != null && expectedType.equals(frame.get("type").asString()) && predicate.test(frame)) {
					return frame;
				}
			}
			throw new AssertionError("Timed out waiting for WS frame type=" + expectedType);
		}

		int awaitCloseCode() throws Exception {
			return closedCode.get(5, TimeUnit.SECONDS);
		}
	}
}
