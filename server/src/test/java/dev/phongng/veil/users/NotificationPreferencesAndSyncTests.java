package dev.phongng.veil.users;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.OffsetDateTime;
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
import dev.phongng.veil.messaging.MessagingService;
import dev.phongng.veil.social.SocialEvent;
import dev.phongng.veil.social.SocialService;

@SpringBootTest
class NotificationPreferencesAndSyncTests {
	@Autowired
	private Accounts accounts;

	@Autowired
	private NotificationPreferencesService notificationPrefs;

	@Autowired
	private PrivacyService privacy;

	@Autowired
	private SocialService social;

	@Autowired
	private MessagingService messaging;

	@Autowired
	private JdbcClient db;

	@Autowired
	private EventRecorder recorder;

	private UUID aliceId;
	private UUID bobId;

	@TestConfiguration
	static class Config {
		@Bean
		EventRecorder eventRecorder() {
			return new EventRecorder();
		}
	}

	static class EventRecorder {
		final List<Object> events = new CopyOnWriteArrayList<>();

		@EventListener
		void onPreferences(NotificationPreferencesService.PreferencesUpdated event) {
			events.add(event);
		}

		@EventListener
		void onProfile(Accounts.ProfileUpdated event) {
			events.add(event);
		}

		@EventListener
		void onConversationCreated(MessagingService.ConversationCreatedEvent event) {
			events.add(event);
		}

		@EventListener
		void onConversationNotifications(MessagingService.ConversationNotificationUpdatedEvent event) {
			events.add(event);
		}

		@EventListener
		void onReactionsUpdated(MessagingService.ReactionsUpdatedEvent event) {
			events.add(event);
		}

		@EventListener
		void onSocial(SocialEvent event) {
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
	}

	@AfterEach
	void cleanUp() {
		for (UUID userId : List.of(aliceId, bobId)) {
			db.sql("DELETE FROM users WHERE id = ?").param(userId).update();
		}
	}

	@Test
	void notificationPreferencesDefaultUpdateAndEmitSyncEvents() {
		var defaults = notificationPrefs.get(aliceId);
		assertTrue(defaults.messagesEnabled());
		assertTrue(defaults.friendRequestsEnabled());
		assertTrue(defaults.callsEnabled());
		assertTrue(defaults.soundEnabled());
		assertTrue(defaults.showPreview());

		assertThrows(ApiProblem.class,
				() -> notificationPrefs.update(aliceId, null, null, null, null, null));

		var updated = notificationPrefs.update(aliceId, false, null, null, false, false);
		assertFalse(updated.messagesEnabled());
		assertTrue(updated.friendRequestsEnabled());
		assertTrue(updated.callsEnabled());
		assertFalse(updated.soundEnabled());
		assertFalse(updated.showPreview());

		assertTrue(recorder.events.stream().anyMatch(e ->
				e instanceof NotificationPreferencesService.PreferencesUpdated p
						&& aliceId.equals(p.userId()) && "notifications".equals(p.scope())));

		privacy.update(aliceId, false, null, null, null);
		assertTrue(recorder.events.stream().anyMatch(e ->
				e instanceof NotificationPreferencesService.PreferencesUpdated p
						&& aliceId.equals(p.userId()) && "privacy".equals(p.scope())));

		accounts.update(aliceId, null, "Alice Updated");
		assertTrue(recorder.events.stream().anyMatch(e ->
				e instanceof Accounts.ProfileUpdated p && aliceId.equals(p.userId())));
	}

	@Test
	void updatedSinceDeltaSyncAndConversationMuteAndSocialFanOut() throws InterruptedException {
		var reqResult = social.sendRequest(aliceId, bobId);
		UUID reqId = reqResult.request().id();
		assertTrue(recorder.events.stream().anyMatch(e ->
				e instanceof SocialEvent.FriendRequestReceived r
						&& aliceId.equals(r.senderId()) && bobId.equals(r.recipientId())));

		social.acceptRequest(bobId, reqId);
		var conv = messaging.openDirectConversation(aliceId, bobId);
		assertFalse(conv.muted());
		assertTrue(recorder.events.stream().anyMatch(e ->
				e instanceof MessagingService.ConversationCreatedEvent c
						&& conv.id().equals(c.conversationId())));

		var muteState = messaging.updateConversationNotifications(aliceId, conv.id(), true);
		assertTrue(muteState.muted());
		assertTrue(messaging.getConversationForUser(aliceId, conv.id()).muted());
		assertFalse(messaging.getConversationForUser(bobId, conv.id()).muted());
		assertTrue(recorder.events.stream().anyMatch(e ->
				e instanceof MessagingService.ConversationNotificationUpdatedEvent n
						&& aliceId.equals(n.userId()) && conv.id().equals(n.conversationId()) && n.muted()));

		var msg1 = messaging.sendMessage(aliceId, conv.id(), UUID.randomUUID(), "Initial");
		OffsetDateTime checkpoint = msg1.message().createdAt();
		Thread.sleep(5);
		messaging.editMessage(aliceId, conv.id(), msg1.message().id(), "Edited");
		var msg2 = messaging.sendMessage(bobId, conv.id(), UUID.randomUUID(), "Temp");
		messaging.deleteMessage(bobId, conv.id(), msg2.message().id());

		var delta = messaging.getMessages(aliceId, conv.id(), null, null, checkpoint, 50);
		assertEquals(2, delta.messages().size());
		assertEquals("Edited", delta.messages().get(0).body());
		assertTrue(delta.messages().get(1).deletedAt() != null);

		assertThrows(ApiProblem.class,
				() -> messaging.getMessages(aliceId, conv.id(), 1L, null, checkpoint, 50));

		// Reply hydration + reaction toggle + updatedSince sync
		var reply = messaging.sendMessage(bobId, conv.id(), UUID.randomUUID(), "Replying!",
				List.of(), msg1.message().id());
		assertEquals(msg1.message().id(), reply.message().replyTo().id());
		assertEquals("Edited", reply.message().replyTo().body());

		OffsetDateTime beforeReact = reply.message().createdAt();
		Thread.sleep(5);
		var reacted = messaging.toggleReaction(aliceId, conv.id(), reply.message().id(), "❤️");
		assertEquals(1, reacted.size());
		assertEquals("❤️", reacted.getFirst().emoji());
		assertEquals(List.of(aliceId), reacted.getFirst().userIds());
		assertTrue(recorder.events.stream().anyMatch(e ->
				e instanceof MessagingService.ReactionsUpdatedEvent r
						&& reply.message().id().equals(r.messageId()) && r.reactions().size() == 1));

		var reactionDelta = messaging.getMessages(bobId, conv.id(), null, null, beforeReact, 50);
		assertEquals(1, reactionDelta.messages().size());
		assertEquals(1, reactionDelta.messages().getFirst().reactions().size());

		var unreacted = messaging.toggleReaction(aliceId, conv.id(), reply.message().id(), "❤️");
		assertTrue(unreacted.isEmpty());
	}
}
