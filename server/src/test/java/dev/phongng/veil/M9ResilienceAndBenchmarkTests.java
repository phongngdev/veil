package dev.phongng.veil;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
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
class M9ResilienceAndBenchmarkTests {
	private static final String PASSWORD = "correct horse battery staple";
	private static final String ORIGIN = "http://localhost:4200";
	private static final int CONCURRENT_USERS = 5;
	private static final int CONNECTIONS_PER_USER = 20;
	private static final int BENCHMARK_WARMUP = 5;
	private static final int BENCHMARK_SAMPLES = 60;

	@LocalServerPort
	private int port;

	@Autowired
	private ObjectMapper json;

	@Autowired
	private JdbcClient db;

	private final HttpClient http = HttpClient.newHttpClient();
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
	void concurrentWebSocketConnectionsMeetNfr03Target() throws Exception {
		List<TestUser> users = new ArrayList<>();
		for (int i = 0; i < CONCURRENT_USERS; i++) {
			users.add(registerAndLogin("LoadUser " + i));
		}

		TestUser sender = users.get(0);
		TestUser receiver = users.get(1);
		String convId = befriendAndOpenDirect(sender, receiver);

		List<WebSocket> sockets = new ArrayList<>(CONCURRENT_USERS * CONNECTIONS_PER_USER);
		List<TestWsListener> receiverListeners = new ArrayList<>(CONNECTIONS_PER_USER);
		try {
			List<CompletableFuture<WebSocket>> futures = new ArrayList<>();
			List<TestWsListener> allListeners = new ArrayList<>();
			for (int u = 0; u < CONCURRENT_USERS; u++) {
				TestUser user = users.get(u);
				for (int c = 0; c < CONNECTIONS_PER_USER; c++) {
					String ticket = mintTicket(user.accessToken());
					var listener = new TestWsListener();
					allListeners.add(listener);
					if (u == 1) {
						receiverListeners.add(listener);
					}
					futures.add(http.newWebSocketBuilder()
							.header("Origin", ORIGIN)
							.buildAsync(URI.create(wsUrl(ticket)), listener));
				}
			}

			for (CompletableFuture<WebSocket> future : futures) {
				sockets.add(future.get(10, TimeUnit.SECONDS));
			}
			for (TestWsListener listener : allListeners) {
				listener.awaitType("hello");
			}
			assertThat(sockets).hasSize(100);

			// Broadcast from sender and verify all 20 connections of receiver receive it
			sockets.get(0).sendText(json.writeValueAsString(Map.of(
					"type", "message.send",
					"requestId", "load-fanout-1",
					"payload", Map.of(
							"conversationId", convId,
							"clientMessageId", UUID.randomUUID(),
							"body", "Fanout check"))), true);

			int deliveredCount = 0;
			for (TestWsListener listener : receiverListeners) {
				JsonNode pushed = listener.awaitType("message.new");
				assertThat(pushed.get("payload").get("message").get("body").asString()).isEqualTo("Fanout check");
				deliveredCount++;
			}
			assertThat(deliveredCount).isEqualTo(CONNECTIONS_PER_USER);
			System.out.printf("M9_BENCHMARK concurrent_ws=%d delivered_fanout=%d/%d%n",
					sockets.size(), deliveredCount, CONNECTIONS_PER_USER);
		}
		finally {
			for (WebSocket ws : sockets) {
				try {
					ws.sendClose(WebSocket.NORMAL_CLOSURE, "done");
				}
				catch (Exception ignored) {
				}
			}
		}
	}

	@Test
	void networkFailureReconnectOfflineSyncAndIdempotency() throws Exception {
		TestUser alice = registerAndLogin("Alice Sync");
		TestUser bob = registerAndLogin("Bob Sync");
		String convId = befriendAndOpenDirect(alice, bob);

		var aliceListener = new TestWsListener();
		var bobListener = new TestWsListener();
		WebSocket aliceWs = connectWs(alice.accessToken(), aliceListener);
		WebSocket bobWs = connectWs(bob.accessToken(), bobListener);
		aliceListener.awaitType("hello");
		bobListener.awaitType("hello");

		// Baseline message #1 while both are connected
		aliceWs.sendText(json.writeValueAsString(Map.of(
				"type", "message.send",
				"requestId", "sync-1",
				"payload", Map.of("conversationId", convId, "clientMessageId", UUID.randomUUID(), "body", "Msg 1"))), true);
		aliceListener.awaitType("message.ack");
		long lastSeenSeq = bobListener.awaitType("message.new").get("payload").get("message").get("seq").asLong();
		assertThat(lastSeenSeq).isEqualTo(1L);

		// Simulate abrupt network drop for Bob
		bobWs.abort();

		// Alice sends message #2, retries with same clientMessageId, then sends message #3
		UUID clientMsg2 = UUID.randomUUID();
		aliceWs.sendText(json.writeValueAsString(Map.of(
				"type", "message.send",
				"requestId", "sync-2",
				"payload", Map.of("conversationId", convId, "clientMessageId", clientMsg2, "body", "Msg 2"))), true);
		JsonNode ack2 = aliceListener.awaitType("message.ack");
		assertThat(ack2.get("payload").get("duplicate").asBoolean()).isFalse();

		aliceWs.sendText(json.writeValueAsString(Map.of(
				"type", "message.send",
				"requestId", "sync-2-retry",
				"payload", Map.of("conversationId", convId, "clientMessageId", clientMsg2, "body", "Msg 2"))), true);
		JsonNode ack2Dup = aliceListener.awaitType("message.ack");
		assertThat(ack2Dup.get("payload").get("duplicate").asBoolean()).isTrue();
		assertThat(ack2Dup.get("payload").get("message").get("seq").asLong()).isEqualTo(2L);

		aliceWs.sendText(json.writeValueAsString(Map.of(
				"type", "message.send",
				"requestId", "sync-3",
				"payload", Map.of("conversationId", convId, "clientMessageId", UUID.randomUUID(), "body", "Msg 3"))), true);
		JsonNode ack3 = aliceListener.awaitType("message.ack");
		assertThat(ack3.get("payload").get("message").get("seq").asLong()).isEqualTo(3L);

		// Verify DB contains exactly 3 unique messages (no duplicates)
		Long rowCount = db.sql("SELECT count(*) FROM messages WHERE conversation_id = ?")
				.param(UUID.fromString(convId))
				.query(Long.class)
				.single();
		assertThat(rowCount).isEqualTo(3L);

		// Bob reconnects with a fresh ticket and syncs missed messages after seq 1
		var bobReconnectedListener = new TestWsListener();
		WebSocket bobReconnectedWs = connectWs(bob.accessToken(), bobReconnectedListener);
		bobReconnectedListener.awaitType("hello");

		HttpResponse<String> syncRes = getJson(
				"/api/v1/conversations/" + convId + "/messages?afterSeq=" + lastSeenSeq,
				bob.accessToken());
		assertThat(syncRes.statusCode()).isEqualTo(200);
		JsonNode messages = json.readTree(syncRes.body()).get("messages");
		assertThat(messages.size()).isEqualTo(2);
		assertThat(messages.get(0).get("seq").asLong()).isEqualTo(2L);
		assertThat(messages.get(0).get("body").asString()).isEqualTo("Msg 2");
		assertThat(messages.get(1).get("seq").asLong()).isEqualTo(3L);
		assertThat(messages.get(1).get("body").asString()).isEqualTo("Msg 3");

		System.out.printf("M9_BENCHMARK offline_sync_recovered=%d db_rows=%d duplicates=0%n",
				messages.size(), rowCount);

		aliceWs.sendClose(WebSocket.NORMAL_CLOSURE, "done").get(5, TimeUnit.SECONDS);
		bobReconnectedWs.sendClose(WebSocket.NORMAL_CLOSURE, "done").get(5, TimeUnit.SECONDS);
	}

	@Test
	void apiAndWebSocketLatencyMeetNfr03Targets() throws Exception {
		TestUser alice = registerAndLogin("Alice Bench");
		TestUser bob = registerAndLogin("Bob Bench");
		String convId = befriendAndOpenDirect(alice, bob);

		var aliceListener = new TestWsListener();
		var bobListener = new TestWsListener();
		WebSocket aliceWs = connectWs(alice.accessToken(), aliceListener);
		WebSocket bobWs = connectWs(bob.accessToken(), bobListener);
		aliceListener.awaitType("hello");
		bobListener.awaitType("hello");

		// Warm up REST API
		for (int i = 0; i < BENCHMARK_WARMUP; i++) {
			assertThat(getJson("/api/v1/conversations", alice.accessToken()).statusCode()).isEqualTo(200);
		}

		// Measure REST API latency
		double[] apiLatenciesMs = new double[BENCHMARK_SAMPLES];
		for (int i = 0; i < BENCHMARK_SAMPLES; i++) {
			long start = System.nanoTime();
			HttpResponse<String> res = getJson("/api/v1/conversations", alice.accessToken());
			long elapsed = System.nanoTime() - start;
			assertThat(res.statusCode()).isEqualTo(200);
			apiLatenciesMs[i] = elapsed / 1_000_000.0;
		}
		Arrays.sort(apiLatenciesMs);
		double apiP50 = percentile(apiLatenciesMs, 50);
		double apiP95 = percentile(apiLatenciesMs, 95);
		double apiP99 = percentile(apiLatenciesMs, 99);
		System.out.printf("M9_BENCHMARK api_get_conversations samples=%d p50_ms=%.2f p95_ms=%.2f p99_ms=%.2f%n",
				BENCHMARK_SAMPLES, apiP50, apiP95, apiP99);

		// Warm up WebSocket message delivery
		for (int i = 0; i < BENCHMARK_WARMUP; i++) {
			aliceWs.sendText(json.writeValueAsString(Map.of(
					"type", "message.send",
					"requestId", "warm-" + i,
					"payload", Map.of("conversationId", convId, "clientMessageId", UUID.randomUUID(), "body", "warm-" + i))), true);
			aliceListener.awaitType("message.ack");
			bobListener.awaitType("message.new");
		}

		// Measure end-to-end WebSocket delivery latency (send -> recipient onText)
		double[] wsLatenciesMs = new double[BENCHMARK_SAMPLES];
		for (int i = 0; i < BENCHMARK_SAMPLES; i++) {
			long start = System.nanoTime();
			aliceWs.sendText(json.writeValueAsString(Map.of(
					"type", "message.send",
					"requestId", "bench-" + i,
					"payload", Map.of("conversationId", convId, "clientMessageId", UUID.randomUUID(), "body", "bench-" + i))), true);
			StampedFrame pushed = bobListener.awaitStampedType("message.new");
			wsLatenciesMs[i] = (pushed.receivedAtNanos() - start) / 1_000_000.0;
			aliceListener.awaitType("message.ack");
		}
		Arrays.sort(wsLatenciesMs);
		double wsP50 = percentile(wsLatenciesMs, 50);
		double wsP95 = percentile(wsLatenciesMs, 95);
		double wsP99 = percentile(wsLatenciesMs, 99);
		System.out.printf("M9_BENCHMARK ws_message_delivery samples=%d p50_ms=%.2f p95_ms=%.2f p99_ms=%.2f%n",
				BENCHMARK_SAMPLES, wsP50, wsP95, wsP99);

		assertThat(apiP95).isLessThan(500.0);
		assertThat(wsP95).isLessThan(200.0);

		aliceWs.sendClose(WebSocket.NORMAL_CLOSURE, "done").get(5, TimeUnit.SECONDS);
		bobWs.sendClose(WebSocket.NORMAL_CLOSURE, "done").get(5, TimeUnit.SECONDS);
	}

	private static double percentile(double[] sorted, int pct) {
		int index = (int) Math.ceil((pct / 100.0) * sorted.length) - 1;
		int clamped = Math.max(0, Math.min(sorted.length - 1, index));
		return sorted[clamped];
	}

	private String befriendAndOpenDirect(TestUser a, TestUser b) throws Exception {
		HttpResponse<String> reqRes = postJson("/api/v1/friends/requests", a.accessToken(),
				Map.of("targetUserId", b.id()));
		assertThat(reqRes.statusCode()).isEqualTo(201);
		String reqId = json.readTree(reqRes.body()).get("request").get("id").asString();
		assertThat(postJson("/api/v1/friends/requests/" + reqId + "/accept", b.accessToken(), Map.of()).statusCode())
				.isEqualTo(200);

		HttpResponse<String> convRes = postJson("/api/v1/conversations/direct", a.accessToken(),
				Map.of("peerUserId", b.id()));
		assertThat(convRes.statusCode()).isEqualTo(200);
		String convId = json.readTree(convRes.body()).get("id").asString();
		createdConversationIds.add(UUID.fromString(convId));
		return convId;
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
		String username = "m9_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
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
		return new TestUser(id, username, json.readTree(login.body()).get("accessToken").asString());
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

	private String httpUrl(String path) {
		return "http://localhost:" + port + path;
	}

	private String wsUrl(String ticket) {
		return "ws://localhost:" + port + "/api/v1/ws?ticket=" + ticket;
	}

	private record TestUser(UUID id, String username, String accessToken) {}

	private record StampedFrame(JsonNode node, long receivedAtNanos) {}

	private final class TestWsListener implements WebSocket.Listener {
		private final BlockingQueue<StampedFrame> frames = new LinkedBlockingQueue<>();
		private final StringBuilder buffer = new StringBuilder();

		@Override
		public void onOpen(WebSocket webSocket) {
			webSocket.request(1);
		}

		@Override
		public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
			buffer.append(data);
			if (last) {
				long now = System.nanoTime();
				String text = buffer.toString();
				buffer.setLength(0);
				try {
					frames.add(new StampedFrame(json.readTree(text), now));
				}
				catch (Exception ignored) {
				}
			}
			webSocket.request(1);
			return null;
		}

		JsonNode awaitType(String expectedType) throws Exception {
			return awaitStampedType(expectedType).node();
		}

		StampedFrame awaitStampedType(String expectedType) throws Exception {
			long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
			while (System.nanoTime() < deadline) {
				StampedFrame frame = frames.poll(500, TimeUnit.MILLISECONDS);
				if (frame != null && expectedType.equals(frame.node().get("type").asString())) {
					return frame;
				}
			}
			throw new AssertionError("Timed out waiting for WS frame type=" + expectedType);
		}
	}
}
