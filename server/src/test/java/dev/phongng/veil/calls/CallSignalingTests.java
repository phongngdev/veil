package dev.phongng.veil.calls;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.messaging.GroupService;
import dev.phongng.veil.messaging.MessagingService;
import dev.phongng.veil.social.SocialService;
import dev.phongng.veil.users.Accounts;

@SpringBootTest(properties = {
		"veil.rtc.stun-urls=stun:localhost:3478",
		"veil.rtc.turn-urls=turn:localhost:3478?transport=udp",
		"veil.rtc.turn-shared-secret=test_secret"
})
class CallSignalingTests {
	@Autowired
	private Accounts accounts;

	@Autowired
	private SocialService social;

	@Autowired
	private MessagingService messaging;

	@Autowired
	private GroupService groups;

	@Autowired
	private CallService calls;

	@Autowired
	private JdbcClient db;

	@Autowired
	private EventRecorder recorder;

	private UUID aliceId;
	private UUID bobId;
	private UUID carolId;
	private UUID directConvId;

	@TestConfiguration
	static class Config {
		@Bean
		EventRecorder eventRecorder() {
			return new EventRecorder();
		}
	}

	static class EventRecorder {
		final List<CallEvent> events = new CopyOnWriteArrayList<>();

		@EventListener
		void onCallEvent(CallEvent event) {
			events.add(event);
		}

		void clear() {
			events.clear();
		}
	}

	@BeforeEach
	void setUp() {
		recorder.clear();
		String suffix = UUID.randomUUID().toString().substring(0, 8);
		aliceId = accounts.register("alice_" + suffix, "correct-horse-battery", "Alice").id();
		bobId = accounts.register("bob_" + suffix, "correct-horse-battery", "Bob").id();
		carolId = accounts.register("carol_" + suffix, "correct-horse-battery", "Carol").id();

		var req = social.sendRequest(aliceId, bobId);
		social.acceptRequest(bobId, req.request().id());
		directConvId = messaging.openDirectConversation(aliceId, bobId).id();
	}

	@AfterEach
	void cleanUp() {
		db.sql("DELETE FROM conversations WHERE created_by = ?").param(aliceId).update();
		for (UUID userId : List.of(aliceId, bobId, carolId)) {
			db.sql("DELETE FROM users WHERE id = ?").param(userId).update();
		}
	}

	@Test
	void fullCallLifecyclePersistsCallAndImmutableSystemMessage() {
		UUID aliceConn = UUID.randomUUID();
		UUID bobConn = UUID.randomUUID();

		CallSummaryView ringing = calls.invite(aliceId, aliceConn, directConvId, "video");
		assertEquals("ringing", ringing.status());
		assertTrue(recorder.events.stream().anyMatch(e -> e instanceof CallEvent.Ringing));
		assertTrue(recorder.events.stream().anyMatch(e -> e instanceof CallEvent.Incoming));

		calls.accept(bobId, bobConn, ringing.id());
		assertTrue(recorder.events.stream().anyMatch(e -> e instanceof CallEvent.Accepted));
		assertTrue(recorder.events.stream().anyMatch(e -> e instanceof CallEvent.AnsweredElsewhere));

		calls.relayOffer(aliceId, aliceConn, ringing.id(), "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n", false);
		calls.relayAnswer(bobId, bobConn, ringing.id(), "v=0\r\no=- 2 2 IN IP4 127.0.0.1\r\n");
		calls.relayIce(aliceId, aliceConn, ringing.id(), "candidate:1 1 UDP 2122260223 127.0.0.1 50000 typ host", "0", 0);
		calls.relayMediaState(bobId, bobConn, ringing.id(), true, false, false);

		assertTrue(recorder.events.stream().anyMatch(e -> e instanceof CallEvent.Offer));
		assertTrue(recorder.events.stream().anyMatch(e -> e instanceof CallEvent.Answer));
		assertTrue(recorder.events.stream().anyMatch(e -> e instanceof CallEvent.IceCandidate));
		assertTrue(recorder.events.stream().anyMatch(e -> e instanceof CallEvent.MediaState));

		calls.hangup(aliceId, ringing.id());
		assertTrue(recorder.events.stream().anyMatch(e -> e instanceof CallEvent.Ended));
		assertTrue(recorder.events.stream().anyMatch(e -> e instanceof CallEvent.CallMessageCreated));

		List<CallSummaryView> history = calls.listConversationCalls(aliceId, directConvId, 10);
		assertEquals(1, history.size());
		assertEquals("ended", history.getFirst().status());
		assertEquals("hangup", history.getFirst().endReason());
		assertNotNull(history.getFirst().durationSeconds());

		MessagingService.MessagePage page = messaging.getMessages(bobId, directConvId, null, null, 20);
		assertEquals(1, page.messages().size());
		MessagingService.MessageView callMsg = page.messages().getFirst();
		assertEquals("call", callMsg.kind());
		assertNotNull(callMsg.call());
		assertEquals(ringing.id(), callMsg.call().id());

		assertThrows(ApiProblem.class, () -> messaging.editMessage(aliceId, directConvId, callMsg.id(), "edit"));
		assertThrows(ApiProblem.class, () -> messaging.deleteMessage(aliceId, directConvId, callMsg.id()));
	}

	@Test
	void enforcesBusyGroupAndBlockRestrictions() {
		UUID groupConvId = groups.createGroup(aliceId, "Group Chat", List.of(bobId), true, true).id();
		assertThrows(ApiProblem.class, () -> calls.invite(aliceId, UUID.randomUUID(), groupConvId, "audio"));

		assertThrows(ApiProblem.class, () -> calls.invite(aliceId, UUID.randomUUID(), directConvId, "fax"));

		UUID aliceConn = UUID.randomUUID();
		CallSummaryView active = calls.invite(aliceId, aliceConn, directConvId, "audio");

		var req2 = social.sendRequest(carolId, bobId);
		social.acceptRequest(bobId, req2.request().id());
		UUID carolBobConv = messaging.openDirectConversation(carolId, bobId).id();

		assertThrows(ApiProblem.class, () -> calls.invite(carolId, UUID.randomUUID(), carolBobConv, "audio"));

		calls.reject(bobId, active.id());
		List<CallSummaryView> history = calls.listConversationCalls(aliceId, directConvId, 10);
		assertEquals("rejected", history.getFirst().status());

		social.blockUser(aliceId, bobId);
		assertThrows(ApiProblem.class, () -> calls.invite(aliceId, aliceConn, directConvId, "audio"));
	}

	@Test
	void supportsResumeAcrossReconnectAndIncomingReplay() {
		UUID aliceConn = UUID.randomUUID();
		CallSummaryView ringing = calls.invite(aliceId, aliceConn, directConvId, "audio");

		UUID bobLateConn = UUID.randomUUID();
		recorder.clear();
		calls.onConnectionEstablished(bobId, bobLateConn);
		assertTrue(recorder.events.stream().anyMatch(e ->
				e instanceof CallEvent.Incoming inc && bobLateConn.equals(inc.targetConnectionId())));

		calls.accept(bobId, bobLateConn, ringing.id());
		calls.onConnectionClosed(bobId, bobLateConn);

		UUID bobResumedConn = UUID.randomUUID();
		calls.resume(bobId, bobResumedConn, ringing.id());
		recorder.clear();
		calls.relayOffer(aliceId, aliceConn, ringing.id(), "v=0\r\n", true);
		assertTrue(recorder.events.stream().anyMatch(e ->
				e instanceof CallEvent.Offer offer && bobResumedConn.equals(offer.targetConnectionId()) && offer.iceRestart()));

		calls.hangup(bobId, ringing.id());
		Integer remaining = db.sql("SELECT COUNT(*) FROM calls WHERE id = ? AND status = 'ended'")
				.param(ringing.id()).query(Integer.class).single();
		assertEquals(1, remaining);
		assertFalse(calls.listConversationCalls(aliceId, directConvId, 5).isEmpty());
	}
}
