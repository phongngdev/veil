package dev.phongng.veil.messaging;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1/conversations")
class ConversationsController {
	private final MessagingService messaging;

	ConversationsController(MessagingService messaging) {
		this.messaging = messaging;
	}

	record OpenDirect(UUID peerUserId) {}
	record MarkRead(long lastReadSeq) {}
	record ReadState(UUID conversationId, long lastReadSeq, long deliveredSeq) {}
	record EditMessage(String body, Integer encryptionVersion, String ciphertext, String nonce,
			UUID senderKeyId, UUID recipientKeyId) {}
	record UpdateNotifications(Boolean muted) {}
	record ToggleReaction(String emoji) {}
	record ReactionsState(UUID conversationId, UUID messageId,
			List<MessagingService.ReactionSummaryView> reactions) {}

	@GetMapping
	List<MessagingService.ConversationView> list(@AuthenticationPrincipal Sessions.Principal principal) {
		return messaging.listConversations(principal.userId());
	}

	@PostMapping(path = "/direct", consumes = "application/json")
	MessagingService.ConversationView openDirect(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody OpenDirect body) {
		return messaging.openDirectConversation(principal.userId(), body.peerUserId());
	}

	@GetMapping("/{conversationId}/messages")
	MessagingService.MessagePage messages(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestParam(required = false) Long beforeSeq,
			@RequestParam(required = false) Long afterSeq,
			@RequestParam(required = false) OffsetDateTime updatedSince,
			@RequestParam(defaultValue = "50") int limit) {
		return messaging.getMessages(principal.userId(), conversationId, beforeSeq, afterSeq, updatedSince, limit);
	}

	@PatchMapping(path = "/{conversationId}/notifications", consumes = "application/json")
	MessagingService.NotificationState updateNotifications(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestBody UpdateNotifications body) {
		return messaging.updateConversationNotifications(principal.userId(), conversationId, body.muted());
	}

	@PostMapping(path = "/{conversationId}/read", consumes = "application/json")
	ReadState markRead(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestBody MarkRead body) {
		var event = messaging.markRead(principal.userId(), conversationId, body.lastReadSeq());
		return new ReadState(conversationId, event.ownReadSeq(), event.deliveredSeq());
	}

	@PatchMapping(path = "/{conversationId}/messages/{messageId}", consumes = "application/json")
	MessagingService.MessageView editMessage(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId,
			@RequestBody EditMessage body) {
		MessagingService.EncryptedEnvelope envelope =
				(body.encryptionVersion() != null && body.encryptionVersion() == 1)
						? new MessagingService.EncryptedEnvelope(1, body.ciphertext(), body.nonce(),
								body.senderKeyId(), body.recipientKeyId())
						: null;
		return messaging.editMessage(principal.userId(), conversationId, messageId, body.body(), envelope);
	}

	@DeleteMapping("/{conversationId}/messages/{messageId}")
	MessagingService.DeleteResult deleteMessage(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId) {
		return messaging.deleteMessage(principal.userId(), conversationId, messageId);
	}

	@PutMapping(path = "/{conversationId}/messages/{messageId}/reactions", consumes = "application/json")
	ReactionsState toggleReaction(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId,
			@RequestBody ToggleReaction body) {
		var reactions = messaging.toggleReaction(principal.userId(), conversationId, messageId, body.emoji());
		return new ReactionsState(conversationId, messageId, reactions);
	}
}
