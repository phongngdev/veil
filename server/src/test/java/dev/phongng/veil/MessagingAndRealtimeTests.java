package dev.phongng.veil;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.net.http.WebSocketHandshakeException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class MessagingAndRealtimeTests {
	private static final String PASSWORD = "correct horse battery staple";
	private static final String ORIGIN = "http://localhost:4200";

	@LocalServerPort
	private int port;

	@Autowired
	private ObjectMapper json;

	@Autowired
	private JdbcClient db;

	private final HttpClient http = HttpClient.newHttpClient();
	private final List<UUID> createdUserIds = new ArrayList<>();

	@AfterEach
	void cleanUp() {
		for (UUID userId : createdUserIds) {
			db.sql("DELETE FROM users WHERE id = ?").param(userId).update();
		}
		createdUserIds.clear();
	}

	@Test
	void wsTicketEnforcesOneTimeUseAndOriginCheck() throws Exception {
		TestUser alice = registerAndLogin("Alice");
		String ticket = mintTicket(alice.accessToken());

		// Bad Origin is rejected
		CompletableFuture<WebSocket> rejectedOrigin = http.newWebSocketBuilder()
				.header("Origin", "https://evil.example")
				.buildAsync(URI.create(wsUrl(ticket)), new TestWsListener());
		try {
			rejectedOrigin.get(5, TimeUnit.SECONDS);
			throw new AssertionError("Expected handshake rejection for mismatched Origin");
		}
		catch (ExecutionException ex) {
			assertThat(ex.getCause()).isInstanceOf(WebSocketHandshakeException.class);
		}

		// Valid ticket + matching Origin succeeds and receives hello
		var listener = new TestWsListener();
		WebSocket ws = http.newWebSocketBuilder()
				.header("Origin", ORIGIN)
				.buildAsync(URI.create(wsUrl(ticket)), listener)
				.get(5, TimeUnit.SECONDS);
		JsonNode hello = listener.awaitType("hello");
		assertThat(hello.get("payload").get("userId").asString()).isEqualTo(alice.id().toString());
		ws.sendClose(WebSocket.NORMAL_CLOSURE, "done").get(5, TimeUnit.SECONDS);

		// Reusing the consumed ticket fails
		CompletableFuture<WebSocket> reused = http.newWebSocketBuilder()
				.header("Origin", ORIGIN)
				.buildAsync(URI.create(wsUrl(ticket)), new TestWsListener());
		try {
			reused.get(5, TimeUnit.SECONDS);
			throw new AssertionError("Expected handshake rejection for reused ticket");
		}
		catch (ExecutionException ex) {
			assertThat(ex.getCause()).isInstanceOf(WebSocketHandshakeException.class);
		}
	}

	@Test
	void messagingIdempotencySyncReceiptsPresenceAndSessionRevocation() throws Exception {
		TestUser alice = registerAndLogin("Alice");
		TestUser bob = registerAndLogin("Bob");

		// Become friends
		HttpResponse<String> reqRes = postJson("/api/v1/friends/requests", alice.accessToken(),
				Map.of("targetUserId", bob.id()));
		String reqId = json.readTree(reqRes.body()).get("request").get("id").asString();
		postJson("/api/v1/friends/requests/" + reqId + "/accept", bob.accessToken(), Map.of());

		// Open direct conversation
		HttpResponse<String> convRes = postJson("/api/v1/conversations/direct", alice.accessToken(),
				Map.of("peerUserId", bob.id()));
		assertThat(convRes.statusCode()).isEqualTo(200);
		String convId = json.readTree(convRes.body()).get("id").asString();

		// Connect both over WS
		var aliceWsListener = new TestWsListener();
		WebSocket aliceWs = connectWs(alice.accessToken(), aliceWsListener);
		aliceWsListener.awaitType("hello");

		var bobWsListener = new TestWsListener();
		WebSocket bobWs = connectWs(bob.accessToken(), bobWsListener);
		bobWsListener.awaitType("hello");

		JsonNode presenceOn = aliceWsListener.awaitType("presence.update");
		assertThat(presenceOn.get("payload").get("online").asBoolean()).isTrue();
		assertThat(presenceOn.get("payload").get("status").asString()).isEqualTo("online");

		// Heartbeat ping -> pong
		aliceWs.sendText(json.writeValueAsString(Map.of(
				"type", "ping", "requestId", "p-1", "payload", Map.of())), true);
		JsonNode pong = aliceWsListener.awaitType("pong");
		assertThat(pong.get("requestId").asString()).isEqualTo("p-1");

		// Bob goes away -> Alice receives presence.update(status: away) and GET /friends reflects it
		bobWs.sendText(json.writeValueAsString(Map.of(
				"type", "presence.status", "requestId", "st-1", "payload", Map.of("status", "away"))), true);
		JsonNode presenceAway = aliceWsListener.awaitType("presence.update");
		assertThat(presenceAway.get("payload").get("online").asBoolean()).isTrue();
		assertThat(presenceAway.get("payload").get("status").asString()).isEqualTo("away");

		JsonNode friendsAway = json.readTree(getJson("/api/v1/friends", alice.accessToken()).body());
		assertThat(friendsAway.get(0).get("presenceStatus").asString()).isEqualTo("away");

		// Bob returns online
		bobWs.sendText(json.writeValueAsString(Map.of(
				"type", "presence.status", "requestId", "st-2", "payload", Map.of("status", "online"))), true);
		JsonNode presenceBack = aliceWsListener.awaitType("presence.update");
		assertThat(presenceBack.get("payload").get("status").asString()).isEqualTo("online");

		// Friends list shows Bob online, then hiding online status pushes presence.update(false, offline)
		JsonNode friendsList = json.readTree(getJson("/api/v1/friends", alice.accessToken()).body());
		assertThat(friendsList.get(0).get("online").asBoolean()).isTrue();

		patchJson("/api/v1/users/me/privacy", bob.accessToken(), Map.of("showOnlineStatus", false));
		JsonNode presenceOff = aliceWsListener.awaitType("presence.update");
		assertThat(presenceOff.get("payload").get("online").asBoolean()).isFalse();
		assertThat(presenceOff.get("payload").get("status").asString()).isEqualTo("offline");

		// Send message #1 and verify duplicate prevention with same clientMessageId
		UUID clientMsg1 = UUID.randomUUID();
		aliceWs.sendText(json.writeValueAsString(Map.of(
				"type", "message.send",
				"requestId", "m-1",
				"payload", Map.of("conversationId", convId, "clientMessageId", clientMsg1, "body", "Hello Bob"))), true);

		JsonNode ack1 = aliceWsListener.awaitType("message.ack");
		assertThat(ack1.get("payload").get("duplicate").asBoolean()).isFalse();
		assertThat(ack1.get("payload").get("message").get("seq").asLong()).isEqualTo(1L);

		JsonNode pushed1 = bobWsListener.awaitType("message.new");
		assertThat(pushed1.get("payload").get("message").get("body").asString()).isEqualTo("Hello Bob");

		// Resend same clientMessageId -> duplicate = true, seq stays 1
		aliceWs.sendText(json.writeValueAsString(Map.of(
				"type", "message.send",
				"requestId", "m-1-dup",
				"payload", Map.of("conversationId", convId, "clientMessageId", clientMsg1, "body", "Hello Bob"))), true);
		JsonNode ackDup = aliceWsListener.awaitType("message.ack");
		assertThat(ackDup.get("payload").get("duplicate").asBoolean()).isTrue();
		assertThat(ackDup.get("payload").get("message").get("seq").asLong()).isEqualTo(1L);

		// Send message #2 and check beforeSeq / afterSeq sync
		aliceWs.sendText(json.writeValueAsString(Map.of(
				"type", "message.send",
				"requestId", "m-2",
				"payload", Map.of("conversationId", convId, "clientMessageId", UUID.randomUUID(), "body", "Second"))), true);
		aliceWsListener.awaitType("message.ack");
		bobWsListener.awaitType("message.new");

		JsonNode afterPage = json.readTree(getJson(
				"/api/v1/conversations/" + convId + "/messages?afterSeq=1", bob.accessToken()).body());
		assertThat(afterPage.get("messages").size()).isEqualTo(1);
		assertThat(afterPage.get("messages").get(0).get("seq").asLong()).isEqualTo(2L);

		JsonNode beforePage = json.readTree(getJson(
				"/api/v1/conversations/" + convId + "/messages?beforeSeq=2", bob.accessToken()).body());
		assertThat(beforePage.get("messages").size()).isEqualTo(1);
		assertThat(beforePage.get("messages").get(0).get("seq").asLong()).isEqualTo(1L);

		// Bob marks read -> Alice gets receipt.update with readSeq=2
		bobWs.sendText(json.writeValueAsString(Map.of(
				"type", "receipt.read",
				"requestId", "r-1",
				"payload", Map.of("conversationId", convId, "seq", 2))), true);
		JsonNode receipt = aliceWsListener.awaitType("receipt.update");
		assertThat(receipt.get("payload").get("readSeq").asLong()).isEqualTo(2L);

		// Bob disables showReadReceipts -> conversation view masks peerLastReadSeq to 0
		patchJson("/api/v1/users/me/privacy", bob.accessToken(), Map.of("showReadReceipts", false));
		JsonNode convsAfterPrivacy = json.readTree(getJson("/api/v1/conversations", alice.accessToken()).body());
		assertThat(convsAfterPrivacy.get(0).get("peerLastReadSeq").asLong()).isEqualTo(0L);

		// Block keeps history read-only
		putEmpty("/api/v1/blocks/" + bob.id(), alice.accessToken());
		JsonNode convsAfterBlock = json.readTree(getJson("/api/v1/conversations", alice.accessToken()).body());
		assertThat(convsAfterBlock.get(0).get("canSend").asBoolean()).isFalse();
		JsonNode historyAfterBlock = json.readTree(getJson(
				"/api/v1/conversations/" + convId + "/messages", alice.accessToken()).body());
		assertThat(historyAfterBlock.get("messages").size()).isEqualTo(2);

		// Revoking Alice's session closes her WebSocket with 4001
		HttpRequest deleteReq = HttpRequest.newBuilder(URI.create(httpUrl("/api/v1/auth/sessions/" + alice.sessionId())))
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + alice.accessToken())
				.DELETE()
				.build();
		HttpResponse<String> revokeRes = http.send(deleteReq, HttpResponse.BodyHandlers.ofString());
		assertThat(revokeRes.statusCode()).isEqualTo(204);

		int closeCode = aliceWsListener.awaitCloseCode();
		assertThat(closeCode).isEqualTo(4001);

		bobWs.sendClose(WebSocket.NORMAL_CLOSURE, "done").get(5, TimeUnit.SECONDS);
	}

	private WebSocket connectWs(String accessToken, TestWsListener listener) throws Exception {
		String ticket = mintTicket(accessToken);
		return http.newWebSocketBuilder()
				.header("Origin", ORIGIN)
				.buildAsync(URI.create(wsUrl(ticket)), listener)
				.get(5, TimeUnit.SECONDS);
	}

	private String mintTicket(String accessToken) throws Exception {
		HttpResponse<String> res = postJson("/api/v1/ws/ticket", accessToken, Map.of());
		assertThat(res.statusCode()).isEqualTo(200);
		return json.readTree(res.body()).get("ticket").asString();
	}

	private TestUser registerAndLogin(String displayName) throws Exception {
		String username = "rt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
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
		return new TestUser(id, username, node.get("accessToken").asString(), node.get("sessionId").asString());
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

	private HttpResponse<String> putEmpty(String path, String bearer) throws Exception {
		HttpRequest req = HttpRequest.newBuilder(URI.create(httpUrl(path)))
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + bearer)
				.PUT(HttpRequest.BodyPublishers.noBody())
				.build();
		return http.send(req, HttpResponse.BodyHandlers.ofString());
	}

	private String httpUrl(String path) {
		return "http://localhost:" + port + path;
	}

	private String wsUrl(String ticket) {
		return "ws://localhost:" + port + "/api/v1/ws?ticket=" + ticket;
	}

	private record TestUser(UUID id, String username, String accessToken, String sessionId) {}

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
			long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
			while (System.nanoTime() < deadline) {
				JsonNode frame = frames.poll(500, TimeUnit.MILLISECONDS);
				if (frame != null && expectedType.equals(frame.get("type").asString())) {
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
