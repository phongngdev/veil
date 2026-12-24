package dev.phongng.veil.messaging;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.attachments.AttachmentService;
import dev.phongng.veil.calls.CallSummaryView;
import dev.phongng.veil.e2ee.E2eeService;
import dev.phongng.veil.realtime.PresenceService;
import dev.phongng.veil.social.SocialService;
import dev.phongng.veil.users.PrivacyService;

@Service
public class MessagingService {
	private static final int MAX_BODY_CODE_POINTS = 4000;
	private static final int MAX_CIPHERTEXT_LENGTH = 16_384;
	private static final int NONCE_BYTES = 12;

	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final SocialService social;
	private final PrivacyService privacy;
	private final PresenceService presence;
	private final AttachmentService attachments;
	private final E2eeService e2ee;
	private final ApplicationEventPublisher events;
	private final Clock clock;

	public MessagingService(JdbcClient db, TransactionTemplate transaction, SocialService social,
			PrivacyService privacy, PresenceService presence, AttachmentService attachments,
			E2eeService e2ee, ApplicationEventPublisher events, Clock clock) {
		this.db = db;
		this.transaction = transaction;
		this.social = social;
		this.privacy = privacy;
		this.presence = presence;
		this.attachments = attachments;
		this.e2ee = e2ee;
		this.events = events;
		this.clock = clock;
	}

	public record EncryptedEnvelope(int version, String ciphertext, String nonce,
			UUID senderKeyId, UUID recipientKeyId) {}

	public record ConversationPeer(UUID id, String username, String displayName, boolean hasAvatar,
			boolean online, String presenceStatus) {}

	public record ReplyPreviewView(UUID id, UUID senderId, String senderUsername, String senderDisplayName,
			String body, OffsetDateTime deletedAt, boolean hasAttachments, String kind,
			int encryptionVersion) {}

	public record ReactionSummaryView(String emoji, List<UUID> userIds) {}

	public record MessageView(UUID id, UUID conversationId, long seq, UUID senderId,
			String senderUsername, String senderDisplayName, UUID clientMessageId, String body,
			OffsetDateTime createdAt, OffsetDateTime editedAt, OffsetDateTime deletedAt,
			List<AttachmentService.AttachmentView> attachments, String kind, CallSummaryView call,
			ReplyPreviewView replyTo, List<ReactionSummaryView> reactions,
			int encryptionVersion, String ciphertext, String nonce,
			UUID senderKeyId, UUID recipientKeyId) {}

	public record ConversationView(UUID id, String kind, ConversationPeer peer, String title,
			String myRole, int memberCount, boolean allowMemberInvite, boolean inviteLinksEnabled,
			OffsetDateTime dissolvedAt, boolean canSend, MessageView lastMessage, long unreadCount,
			long lastSeq, long myLastReadSeq, long peerLastDeliveredSeq, long peerLastReadSeq,
			boolean muted, boolean e2eeEnabled, OffsetDateTime updatedAt) {}

	public record MessagePage(List<MessageView> messages, boolean hasMore) {}

	public record SendResult(MessageView message, List<UUID> recipientUserIds, boolean duplicate) {}

	public record RecipientReceipt(UUID userId, long deliveredSeq, Long visibleReadSeq) {}

	public record ReceiptEvent(UUID conversationId, UUID actorId, long deliveredSeq, long ownReadSeq,
			List<RecipientReceipt> recipients) {}

	public record MessageUpdatedEvent(MessageView message, List<UUID> recipientUserIds) {}

	public record MessageDeletedEvent(UUID conversationId, UUID messageId, OffsetDateTime deletedAt,
			UUID deletedBy, List<UUID> recipientUserIds) {}

	public record ReactionsUpdatedEvent(UUID conversationId, UUID messageId,
			List<ReactionSummaryView> reactions, List<UUID> recipientUserIds) {}

	public record ConversationCreatedEvent(UUID conversationId, List<UUID> recipientUserIds) {}

	public record ConversationNotificationUpdatedEvent(UUID userId, UUID conversationId, boolean muted) {}

	public record NotificationState(UUID conversationId, boolean muted) {}

	public record DeleteResult(UUID conversationId, UUID messageId, OffsetDateTime deletedAt, UUID deletedBy) {}

	public List<ConversationView> listConversations(UUID userId) {
		return loadConversations(userId, null);
	}

	public ConversationView getConversationForUser(UUID userId, UUID conversationId) {
		List<ConversationView> matches = loadConversations(userId, conversationId);
		if (matches.isEmpty()) {
			throw ApiProblem.missing();
		}
		return matches.getFirst();
	}

	public ConversationView openDirectConversation(UUID userId, UUID peerUserId) {
		if (peerUserId == null || userId.equals(peerUserId)) {
			throw ApiProblem.field("peerUserId", "Choose another user.");
		}
		if (social.findUserSummary(peerUserId).isEmpty()) {
			throw ApiProblem.missing();
		}
		UUID low = SocialService.low(userId, peerUserId);
		UUID high = SocialService.high(userId, peerUserId);

		record OpenOutcome(UUID id, boolean created) {}
		OpenOutcome outcome = transaction.execute(status -> {
			Optional<UUID> existing = db.sql("""
					SELECT id FROM conversations
					WHERE kind = 'direct' AND direct_user_low = ? AND direct_user_high = ?
					""").params(low, high).query(UUID.class).optional();
			if (existing.isPresent()) {
				return new OpenOutcome(existing.get(), false);
			}
			if (!social.canSendDirectMessage(userId, peerUserId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "not_friends",
						"You can only start conversations with friends.");
			}
			UUID newId = UUID.randomUUID();
			var now = now();
			int inserted = db.sql("""
					INSERT INTO conversations (id, kind, direct_user_low, direct_user_high, last_seq, created_at, updated_at)
					VALUES (?, 'direct', ?, ?, 0, ?, ?)
					ON CONFLICT (direct_user_low, direct_user_high) WHERE kind = 'direct' DO NOTHING
					""").params(newId, low, high, now, now).update();
			if (inserted == 0) {
				UUID existingId = db.sql("""
						SELECT id FROM conversations
						WHERE kind = 'direct' AND direct_user_low = ? AND direct_user_high = ?
						""").params(low, high).query(UUID.class).single();
				return new OpenOutcome(existingId, false);
			}
			db.sql("INSERT INTO conversation_members (conversation_id, user_id, joined_at) VALUES (?, ?, ?)")
					.params(newId, userId, now).update();
			db.sql("INSERT INTO conversation_members (conversation_id, user_id, joined_at) VALUES (?, ?, ?)")
					.params(newId, peerUserId, now).update();
			return new OpenOutcome(newId, true);
		});

		if (outcome.created()) {
			events.publishEvent(new ConversationCreatedEvent(outcome.id(), List.of(userId, peerUserId)));
		}
		return getConversationForUser(userId, outcome.id());
	}

	public MessagePage getMessages(UUID userId, UUID conversationId, Long beforeSeq, Long afterSeq,
			int requestedLimit) {
		return getMessages(userId, conversationId, beforeSeq, afterSeq, null, requestedLimit);
	}

	public MessagePage getMessages(UUID userId, UUID conversationId, Long beforeSeq, Long afterSeq,
			OffsetDateTime updatedSince, int requestedLimit) {
		if (updatedSince != null && (beforeSeq != null || afterSeq != null)) {
			throw ApiProblem.field("updatedSince", "Cannot combine updatedSince with beforeSeq or afterSeq.");
		}
		requireMembership(userId, conversationId);
		int limit = Math.clamp(requestedLimit, 1, 100);
		List<MessageRow> rows;
		if (updatedSince != null) {
			rows = db.sql("""
					SELECT m.id, m.conversation_id, m.seq, m.sender_id, u.username, u.display_name,
						m.client_message_id, m.body, m.created_at, m.edited_at, m.deleted_at,
						m.kind, m.call_id, m.reply_to_message_id,
						m.encryption_version, m.ciphertext, m.nonce, m.sender_key_id, m.recipient_key_id
					FROM messages m
					JOIN users u ON u.id = m.sender_id
					WHERE m.conversation_id = ? AND m.updated_at > ?
					ORDER BY m.updated_at ASC, m.seq ASC
					LIMIT ?
					""").params(conversationId, updatedSince, limit + 1)
					.query((rs, row) -> readMessageRow(rs)).list();
			boolean hasMore = rows.size() > limit;
			List<MessageRow> trimmed = hasMore ? rows.subList(0, limit) : rows;
			return new MessagePage(hydrateMessages(trimmed), hasMore);
		}
		if (afterSeq != null) {
			rows = db.sql("""
					SELECT m.id, m.conversation_id, m.seq, m.sender_id, u.username, u.display_name,
						m.client_message_id, m.body, m.created_at, m.edited_at, m.deleted_at,
						m.kind, m.call_id, m.reply_to_message_id,
						m.encryption_version, m.ciphertext, m.nonce, m.sender_key_id, m.recipient_key_id
					FROM messages m
					JOIN users u ON u.id = m.sender_id
					WHERE m.conversation_id = ? AND m.seq > ?
					ORDER BY m.seq ASC
					LIMIT ?
					""").params(conversationId, afterSeq, limit + 1)
					.query((rs, row) -> readMessageRow(rs)).list();
			boolean hasMore = rows.size() > limit;
			List<MessageRow> trimmed = hasMore ? rows.subList(0, limit) : rows;
			return new MessagePage(hydrateMessages(trimmed), hasMore);
		}
		if (beforeSeq != null) {
			rows = db.sql("""
					SELECT m.id, m.conversation_id, m.seq, m.sender_id, u.username, u.display_name,
						m.client_message_id, m.body, m.created_at, m.edited_at, m.deleted_at,
						m.kind, m.call_id, m.reply_to_message_id,
						m.encryption_version, m.ciphertext, m.nonce, m.sender_key_id, m.recipient_key_id
					FROM messages m
					JOIN users u ON u.id = m.sender_id
					WHERE m.conversation_id = ? AND m.seq < ?
					ORDER BY m.seq DESC
					LIMIT ?
					""").params(conversationId, beforeSeq, limit + 1)
					.query((rs, row) -> readMessageRow(rs)).list();
		}
		else {
			rows = db.sql("""
					SELECT m.id, m.conversation_id, m.seq, m.sender_id, u.username, u.display_name,
						m.client_message_id, m.body, m.created_at, m.edited_at, m.deleted_at,
						m.kind, m.call_id, m.reply_to_message_id,
						m.encryption_version, m.ciphertext, m.nonce, m.sender_key_id, m.recipient_key_id
					FROM messages m
					JOIN users u ON u.id = m.sender_id
					WHERE m.conversation_id = ?
					ORDER BY m.seq DESC
					LIMIT ?
					""").params(conversationId, limit + 1)
					.query((rs, row) -> readMessageRow(rs)).list();
		}
		boolean hasMore = rows.size() > limit;
		List<MessageRow> page = new ArrayList<>(hasMore ? rows.subList(0, limit) : rows);
		Collections.reverse(page);
		return new MessagePage(hydrateMessages(page), hasMore);
	}

	public SendResult sendMessage(UUID senderId, UUID conversationId, UUID clientMessageId, String rawBody) {
		return sendMessage(senderId, conversationId, clientMessageId, rawBody, List.of(), null);
	}

	public SendResult sendMessage(UUID senderId, UUID conversationId, UUID clientMessageId, String rawBody,
			List<UUID> attachmentIds) {
		return sendMessage(senderId, conversationId, clientMessageId, rawBody, attachmentIds, null);
	}

	public SendResult sendMessage(UUID senderId, UUID conversationId, UUID clientMessageId, String rawBody,
			List<UUID> attachmentIds, UUID replyToMessageId) {
		return sendMessage(senderId, conversationId, clientMessageId, rawBody, attachmentIds, replyToMessageId, null);
	}

	public SendResult sendMessage(UUID senderId, UUID conversationId, UUID clientMessageId, String rawBody,
			List<UUID> attachmentIds, UUID replyToMessageId, EncryptedEnvelope envelope) {
		if (conversationId == null) {
			throw ApiProblem.field("conversationId", "Conversation ID is required.");
		}
		if (clientMessageId == null) {
			throw ApiProblem.field("clientMessageId", "Client message ID is required.");
		}
		boolean encrypted = envelope != null && envelope.version() == 1;
		String body = encrypted ? "" : (rawBody == null ? "" : rawBody.strip());
		int len = body.codePointCount(0, body.length());
		boolean hasAttachments = attachmentIds != null && !attachmentIds.isEmpty();
		if (encrypted) {
			validateEncryptedEnvelopeShape(envelope);
		}
		else if (body.indexOf(0) >= 0 || len > MAX_BODY_CODE_POINTS || (!hasAttachments && len < 1)) {
			throw ApiProblem.field("body", "Message must be between 1 and 4000 characters.");
		}
		if (hasAttachments && attachmentIds.size() > AttachmentService.MAX_ATTACHMENTS_PER_MESSAGE) {
			throw ApiProblem.field("attachmentIds", "Attach at most 5 files per message.");
		}

		return transaction.execute(status -> {
			record ConvLock(String kind, long lastSeq, UUID low, UUID high, OffsetDateTime dissolvedAt) {}
			ConvLock conv = db.sql("""
					SELECT kind, last_seq, direct_user_low, direct_user_high, dissolved_at
					FROM conversations WHERE id = ? FOR UPDATE
					""").param(conversationId).query((rs, row) -> new ConvLock(
					rs.getString(1),
					rs.getLong(2),
					rs.getObject(3, UUID.class),
					rs.getObject(4, UUID.class),
					rs.getObject(5, OffsetDateTime.class)))
					.optional().orElseThrow(ApiProblem::missing);

			List<UUID> recipients;
			if ("direct".equals(conv.kind())) {
				if (!senderId.equals(conv.low()) && !senderId.equals(conv.high())) {
					throw ApiProblem.missing();
				}
				UUID peerId = senderId.equals(conv.low()) ? conv.high() : conv.low();
				if (!social.canSendDirectMessage(senderId, peerId)) {
					throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_send_message",
							"You cannot send messages in this conversation.");
				}
				if (encrypted) {
					validateEncryptedKeyOwnership(envelope, senderId, peerId);
				}
				recipients = List.of(peerId);
			}
			else {
				if (encrypted) {
					throw new ApiProblem(HttpStatus.BAD_REQUEST, "e2ee_unsupported",
							"End-to-end encryption is only supported for direct conversations.");
				}
				requireMembership(senderId, conversationId);
				if (conv.dissolvedAt() != null) {
					throw new ApiProblem(HttpStatus.FORBIDDEN, "group_dissolved",
							"This group has been dissolved.");
				}
				recipients = otherMemberIds(conversationId, senderId);
			}

			Optional<MessageRow> existing = db.sql("""
					SELECT m.id, m.conversation_id, m.seq, m.sender_id, u.username, u.display_name,
						m.client_message_id, m.body, m.created_at, m.edited_at, m.deleted_at,
						m.kind, m.call_id, m.reply_to_message_id,
						m.encryption_version, m.ciphertext, m.nonce, m.sender_key_id, m.recipient_key_id
					FROM messages m
					JOIN users u ON u.id = m.sender_id
					WHERE m.conversation_id = ? AND m.sender_id = ? AND m.client_message_id = ?
					""").params(conversationId, senderId, clientMessageId)
					.query((rs, row) -> readMessageRow(rs)).optional();
			if (existing.isPresent()) {
				return new SendResult(hydrateMessages(List.of(existing.get())).getFirst(), recipients, true);
			}

			if (replyToMessageId != null) {
				boolean replyExists = db.sql("""
						SELECT 1 FROM messages WHERE id = ? AND conversation_id = ?
						""").params(replyToMessageId, conversationId).query(Integer.class).optional().isPresent();
				if (!replyExists) {
					throw ApiProblem.field("replyToMessageId", "Replied message was not found in this conversation.");
				}
			}

			long nextSeq = conv.lastSeq() + 1;
			var now = now();
			UUID messageId = UUID.randomUUID();
			int encVersion = encrypted ? 1 : 0;
			String ciphertext = encrypted ? envelope.ciphertext() : null;
			String nonce = encrypted ? envelope.nonce() : null;
			UUID senderKeyId = encrypted ? envelope.senderKeyId() : null;
			UUID recipientKeyId = encrypted ? envelope.recipientKeyId() : null;

			db.sql("UPDATE conversations SET last_seq = ?, updated_at = ? WHERE id = ?")
					.params(nextSeq, now, conversationId).update();
			db.sql("""
					INSERT INTO messages (
						id, conversation_id, seq, sender_id, client_message_id, body,
						reply_to_message_id, encryption_version, ciphertext, nonce,
						sender_key_id, recipient_key_id, created_at, updated_at
					) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
					""").params(messageId, conversationId, nextSeq, senderId, clientMessageId, body,
					replyToMessageId, encVersion, ciphertext, nonce,
					senderKeyId, recipientKeyId, now, now).update();

			List<AttachmentService.AttachmentView> attached = attachments.attachToMessage(
					senderId, conversationId, messageId, attachmentIds);

			db.sql("""
					UPDATE conversation_members
					SET last_delivered_seq = GREATEST(last_delivered_seq, ?),
						last_read_seq = GREATEST(last_read_seq, ?)
					WHERE conversation_id = ? AND user_id = ?
					""").params(nextSeq, nextSeq, conversationId, senderId).update();

			SocialService.UserSummary sender = social.findUserSummary(senderId).orElseThrow(ApiProblem::missing);
			ReplyPreviewView replyTo = replyToMessageId == null ? null
					: loadReplyPreviews(Set.of(replyToMessageId)).get(replyToMessageId);
			var view = new MessageView(messageId, conversationId, nextSeq, senderId,
					sender.username(), sender.displayName(), clientMessageId, body, now, null, null,
					attached, "text", null, replyTo, List.of(),
					encVersion, ciphertext, nonce, senderKeyId, recipientKeyId);
			return new SendResult(view, recipients, false);
		});
	}

	public SendResult recordCallMessage(UUID conversationId, UUID callerId, CallSummaryView call) {
		if (conversationId == null || callerId == null || call == null) {
			throw ApiProblem.missing();
		}
		return transaction.execute(status -> {
			record ConvLock(String kind, long lastSeq, UUID low, UUID high) {}
			ConvLock conv = db.sql("""
					SELECT kind, last_seq, direct_user_low, direct_user_high
					FROM conversations WHERE id = ? FOR UPDATE
					""").param(conversationId).query((rs, row) -> new ConvLock(
					rs.getString(1),
					rs.getLong(2),
					rs.getObject(3, UUID.class),
					rs.getObject(4, UUID.class)))
					.optional().orElseThrow(ApiProblem::missing);

			List<UUID> recipients = otherMemberIds(conversationId, callerId);

			Optional<MessageRow> existing = db.sql("""
					SELECT m.id, m.conversation_id, m.seq, m.sender_id, u.username, u.display_name,
						m.client_message_id, m.body, m.created_at, m.edited_at, m.deleted_at,
						m.kind, m.call_id, m.reply_to_message_id,
						m.encryption_version, m.ciphertext, m.nonce, m.sender_key_id, m.recipient_key_id
					FROM messages m
					JOIN users u ON u.id = m.sender_id
					WHERE m.conversation_id = ? AND m.sender_id = ? AND m.client_message_id = ?
					""").params(conversationId, callerId, call.id())
					.query((rs, row) -> readMessageRow(rs)).optional();
			if (existing.isPresent()) {
				return new SendResult(hydrateMessages(List.of(existing.get())).getFirst(), recipients, true);
			}

			long nextSeq = conv.lastSeq() + 1;
			var now = now();
			UUID messageId = UUID.randomUUID();
			db.sql("UPDATE conversations SET last_seq = ?, updated_at = ? WHERE id = ?")
					.params(nextSeq, now, conversationId).update();
			db.sql("""
					INSERT INTO messages (
						id, conversation_id, seq, sender_id, client_message_id, body, kind, call_id, created_at, updated_at
					) VALUES (?, ?, ?, ?, ?, '', 'call', ?, ?, ?)
					""").params(messageId, conversationId, nextSeq, callerId, call.id(), call.id(), now, now).update();

			db.sql("""
					UPDATE conversation_members
					SET last_delivered_seq = GREATEST(last_delivered_seq, ?),
						last_read_seq = GREATEST(last_read_seq, ?)
					WHERE conversation_id = ? AND user_id = ?
					""").params(nextSeq, nextSeq, conversationId, callerId).update();

			SocialService.UserSummary sender = social.findUserSummary(callerId).orElseThrow(ApiProblem::missing);
			var view = new MessageView(messageId, conversationId, nextSeq, callerId,
					sender.username(), sender.displayName(), call.id(), "", now, null, null,
					List.of(), "call", call, null, List.of(),
					0, null, null, null, null);
			return new SendResult(view, recipients, false);
		});
	}

	public MessageView editMessage(UUID actorId, UUID conversationId, UUID messageId, String rawBody) {
		return editMessage(actorId, conversationId, messageId, rawBody, null);
	}

	public MessageView editMessage(UUID actorId, UUID conversationId, UUID messageId, String rawBody,
			EncryptedEnvelope envelope) {
		if (conversationId == null || messageId == null) {
			throw ApiProblem.missing();
		}
		boolean encrypted = envelope != null && envelope.version() == 1;
		String body = encrypted ? "" : (rawBody == null ? "" : rawBody.strip());
		int len = body.codePointCount(0, body.length());
		if (encrypted) {
			validateEncryptedEnvelopeShape(envelope);
		}
		else if (len < 1 || len > MAX_BODY_CODE_POINTS || body.indexOf(0) >= 0) {
			throw ApiProblem.field("body", "Message must be between 1 and 4000 characters.");
		}

		MessageUpdatedEvent event = transaction.execute(status -> {
			ConvAccess access = requireConversationAccess(actorId, conversationId);
			if (!access.canSend()) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_send_message",
						"You cannot edit messages in this conversation.");
			}
			MessageRow msg = findMessage(conversationId, messageId).orElseThrow(ApiProblem::missing);
			if (!"text".equals(msg.kind())) {
				throw new ApiProblem(HttpStatus.BAD_REQUEST, "call_message_immutable",
						"Call history messages cannot be edited or deleted.");
			}
			if (!actorId.equals(msg.senderId())) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "You can only edit your own messages.");
			}
			if (msg.deletedAt() != null) {
				throw new ApiProblem(HttpStatus.CONFLICT, "message_deleted", "Deleted messages cannot be edited.");
			}
			if (encrypted) {
				if (!"direct".equals(access.kind())) {
					throw new ApiProblem(HttpStatus.BAD_REQUEST, "e2ee_unsupported",
							"End-to-end encryption is only supported for direct conversations.");
				}
				UUID peerId = access.peerId();
				validateEncryptedKeyOwnership(envelope, actorId, peerId);
			}
			var now = now();
			int encVersion = encrypted ? 1 : 0;
			String ciphertext = encrypted ? envelope.ciphertext() : null;
			String nonce = encrypted ? envelope.nonce() : null;
			UUID senderKeyId = encrypted ? envelope.senderKeyId() : null;
			UUID recipientKeyId = encrypted ? envelope.recipientKeyId() : null;
			db.sql("""
					UPDATE messages
					SET body = ?, encryption_version = ?, ciphertext = ?, nonce = ?,
						sender_key_id = ?, recipient_key_id = ?, edited_at = ?, updated_at = ?
					WHERE id = ?
					""").params(body, encVersion, ciphertext, nonce,
					senderKeyId, recipientKeyId, now, now, messageId).update();
			MessageRow updated = new MessageRow(msg.id(), msg.conversationId(), msg.seq(), msg.senderId(),
					msg.senderUsername(), msg.senderDisplayName(), msg.clientMessageId(), body,
					msg.createdAt(), now, null, msg.kind(), msg.callId(), msg.replyToMessageId(),
					encVersion, ciphertext, nonce, senderKeyId, recipientKeyId);
			MessageView view = hydrateMessages(List.of(updated)).getFirst();
			return new MessageUpdatedEvent(view, allMemberIds(conversationId));
		});

		if (event != null) {
			events.publishEvent(event);
			return event.message();
		}
		throw ApiProblem.missing();
	}

	public DeleteResult deleteMessage(UUID actorId, UUID conversationId, UUID messageId) {
		if (conversationId == null || messageId == null) {
			throw ApiProblem.missing();
		}
		record Outcome(DeleteResult result, MessageDeletedEvent event) {}
		Outcome outcome = transaction.execute(status -> {
			ConvAccess access = requireConversationAccess(actorId, conversationId);
			MessageRow msg = findMessage(conversationId, messageId).orElseThrow(ApiProblem::missing);
			if (!"text".equals(msg.kind())) {
				throw new ApiProblem(HttpStatus.BAD_REQUEST, "call_message_immutable",
						"Call history messages cannot be edited or deleted.");
			}
			boolean isAuthor = actorId.equals(msg.senderId());
			if (!isAuthor) {
				if (!"group".equals(access.kind())) {
					throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden",
							"You can only delete your own messages.");
				}
				String senderRole = db.sql("""
						SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?
						""").params(conversationId, msg.senderId()).query(String.class).optional().orElse("member");
				boolean allowed = "owner".equals(access.actorRole())
						|| ("admin".equals(access.actorRole()) && "member".equals(senderRole));
				if (!allowed) {
					throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden",
							"You do not have permission to delete this message.");
				}
			}

			if (msg.deletedAt() != null) {
				UUID deletedBy = db.sql("SELECT deleted_by FROM messages WHERE id = ?")
						.param(messageId).query(UUID.class).optional().orElse(actorId);
				return new Outcome(new DeleteResult(conversationId, messageId, msg.deletedAt(), deletedBy), null);
			}

			var now = now();
			db.sql("""
					UPDATE messages
					SET body = '', encryption_version = 0, ciphertext = NULL, nonce = NULL,
						sender_key_id = NULL, recipient_key_id = NULL,
						deleted_at = ?, deleted_by = ?, updated_at = ?
					WHERE id = ?
					""").params(now, actorId, now, messageId).update();
			attachments.markDeletedForMessage(messageId);
			var result = new DeleteResult(conversationId, messageId, now, actorId);
			var event = new MessageDeletedEvent(conversationId, messageId, now, actorId,
					allMemberIds(conversationId));
			return new Outcome(result, event);
		});

		if (outcome != null && outcome.event() != null) {
			events.publishEvent(outcome.event());
		}
		return outcome.result();
	}

	public List<ReactionSummaryView> toggleReaction(UUID actorId, UUID conversationId, UUID messageId,
			String rawEmoji) {
		if (conversationId == null || messageId == null) {
			throw ApiProblem.missing();
		}
		String emoji = rawEmoji == null ? "" : rawEmoji.strip();
		int len = emoji.codePointCount(0, emoji.length());
		if (len < 1 || len > 16 || emoji.indexOf(0) >= 0 || emoji.chars().anyMatch(Character::isWhitespace)) {
			throw ApiProblem.field("emoji", "Provide a valid emoji reaction.");
		}

		ReactionsUpdatedEvent event = transaction.execute(status -> {
			ConvAccess access = requireConversationAccess(actorId, conversationId);
			if (!access.canSend()) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_send_message",
						"You cannot react to messages in this conversation.");
			}
			MessageRow msg = findMessage(conversationId, messageId).orElseThrow(ApiProblem::missing);
			if (!"text".equals(msg.kind())) {
				throw new ApiProblem(HttpStatus.BAD_REQUEST, "call_message_immutable",
						"Call history messages cannot receive reactions.");
			}
			if (msg.deletedAt() != null) {
				throw new ApiProblem(HttpStatus.CONFLICT, "message_deleted",
						"Deleted messages cannot receive reactions.");
			}
			int removed = db.sql("""
					DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?
					""").params(messageId, actorId, emoji).update();
			var now = now();
			if (removed == 0) {
				db.sql("""
						INSERT INTO message_reactions (message_id, user_id, emoji, created_at)
						VALUES (?, ?, ?, ?)
						ON CONFLICT DO NOTHING
						""").params(messageId, actorId, emoji, now).update();
			}
			db.sql("UPDATE messages SET updated_at = ? WHERE id = ?").params(now, messageId).update();
			List<ReactionSummaryView> reactions = loadReactionsByMessageIds(List.of(messageId))
					.getOrDefault(messageId, List.of());
			return new ReactionsUpdatedEvent(conversationId, messageId, reactions, allMemberIds(conversationId));
		});

		if (event != null) {
			events.publishEvent(event);
			return event.reactions();
		}
		return List.of();
	}

	public ReceiptEvent markDelivered(UUID userId, UUID conversationId, long seq) {
		return updateReceipt(userId, conversationId, seq, false);
	}

	public ReceiptEvent markRead(UUID userId, UUID conversationId, long seq) {
		return updateReceipt(userId, conversationId, seq, true);
	}

	public NotificationState updateConversationNotifications(UUID userId, UUID conversationId, Boolean muted) {
		if (muted == null) {
			throw ApiProblem.field("muted", "Provide a muted value.");
		}
		requireMembership(userId, conversationId);
		db.sql("UPDATE conversation_members SET muted = ? WHERE conversation_id = ? AND user_id = ?")
				.params(muted, conversationId, userId).update();
		events.publishEvent(new ConversationNotificationUpdatedEvent(userId, conversationId, muted));
		return new NotificationState(conversationId, muted);
	}

	public List<UUID> recipientsForTyping(UUID userId, UUID conversationId) {
		if (conversationId == null || !privacy.showsTypingIndicators(userId)) {
			return List.of();
		}
		record ConvInfo(String kind, UUID low, UUID high, OffsetDateTime dissolvedAt) {}
		Optional<ConvInfo> opt = db.sql("""
				SELECT c.kind, c.direct_user_low, c.direct_user_high, c.dissolved_at
				FROM conversations c
				JOIN conversation_members m
					ON m.conversation_id = c.id AND m.user_id = ?
				WHERE c.id = ?
				""").params(userId, conversationId)
				.query((rs, row) -> new ConvInfo(
						rs.getString(1),
						rs.getObject(2, UUID.class),
						rs.getObject(3, UUID.class),
						rs.getObject(4, OffsetDateTime.class)))
				.optional();
		if (opt.isEmpty()) {
			return List.of();
		}
		ConvInfo info = opt.get();
		if ("direct".equals(info.kind())) {
			UUID peerId = userId.equals(info.low()) ? info.high() : info.low();
			return social.canSendDirectMessage(userId, peerId) ? List.of(peerId) : List.of();
		}
		if (info.dissolvedAt() != null) {
			return List.of();
		}
		return otherMemberIds(conversationId, userId);
	}

	private ReceiptEvent updateReceipt(UUID userId, UUID conversationId, long seq, boolean markRead) {
		if (seq < 0) {
			throw ApiProblem.field("seq", "Sequence number must be non-negative.");
		}
		ReceiptEvent event = transaction.execute(status -> {
			long lastSeq = db.sql("SELECT last_seq FROM conversations WHERE id = ?")
					.param(conversationId).query(Long.class).optional().orElseThrow(ApiProblem::missing);
			requireMembership(userId, conversationId);
			long clamped = Math.min(seq, lastSeq);
			if (markRead) {
				db.sql("""
						UPDATE conversation_members
						SET last_delivered_seq = GREATEST(last_delivered_seq, ?),
							last_read_seq = GREATEST(last_read_seq, ?)
						WHERE conversation_id = ? AND user_id = ?
						""").params(clamped, clamped, conversationId, userId).update();
			}
			else {
				db.sql("""
						UPDATE conversation_members
						SET last_delivered_seq = GREATEST(last_delivered_seq, ?)
						WHERE conversation_id = ? AND user_id = ?
						""").params(clamped, conversationId, userId).update();
			}
			record Progress(long delivered, long read) {}
			Progress p = db.sql("""
					SELECT last_delivered_seq, last_read_seq
					FROM conversation_members WHERE conversation_id = ? AND user_id = ?
					""").params(conversationId, userId)
					.query((rs, row) -> new Progress(rs.getLong(1), rs.getLong(2))).single();

			boolean actorShowsReceipts = !markRead || privacy.get(userId).showReadReceipts();
			record MemberReceiptPref(UUID userId, boolean showReadReceipts) {}
			List<MemberReceiptPref> others = db.sql("""
					SELECT m.user_id, COALESCE(p.show_read_receipts, TRUE)
					FROM conversation_members m
					LEFT JOIN user_privacy_preferences p ON p.user_id = m.user_id
					WHERE m.conversation_id = ? AND m.user_id <> ?
					""").params(conversationId, userId)
					.query((rs, row) -> new MemberReceiptPref(rs.getObject(1, UUID.class), rs.getBoolean(2)))
					.list();

			List<RecipientReceipt> recipients = others.stream()
					.map(o -> new RecipientReceipt(
							o.userId(),
							p.delivered(),
							markRead && actorShowsReceipts && o.showReadReceipts() ? p.read() : null))
					.toList();
			return new ReceiptEvent(conversationId, userId, p.delivered(), p.read(), recipients);
		});
		if (event != null) {
			events.publishEvent(event);
		}
		return event;
	}

	private List<ConversationView> loadConversations(UUID userId, UUID onlyConversationId) {
		record BaseRow(UUID convId, String kind, String title, boolean allowMemberInvite,
				boolean inviteLinksEnabled, OffsetDateTime dissolvedAt, long lastSeq, OffsetDateTime updatedAt,
				String myRole, long myLastReadSeq, boolean muted, boolean e2eeEnabled, int memberCount,
				UUID low, UUID high,
				UUID msgId, Long msgSeq, UUID msgSenderId, String msgSenderUsername, String msgSenderDisplayName,
				UUID msgClientId, String msgBody, OffsetDateTime msgCreatedAt,
				OffsetDateTime msgEditedAt, OffsetDateTime msgDeletedAt, String msgKind, UUID msgCallId,
				int msgEncVersion, String msgCiphertext, String msgNonce,
				UUID msgSenderKeyId, UUID msgRecipientKeyId) {}

		String filterClause = onlyConversationId != null ? " AND c.id = ? " : "";
		List<Object> params = new ArrayList<>();
		params.add(userId);
		if (onlyConversationId != null) {
			params.add(onlyConversationId);
		}

		List<BaseRow> rows = db.sql("""
				SELECT c.id, c.kind, c.title, c.allow_member_invite, c.invite_links_enabled, c.dissolved_at,
					c.last_seq, c.updated_at, me.role, me.last_read_seq, me.muted, c.e2ee_enabled,
					(SELECT COUNT(*) FROM conversation_members cm WHERE cm.conversation_id = c.id)::int AS member_count,
					c.direct_user_low, c.direct_user_high,
					m.id, m.seq, m.sender_id, mu.username, mu.display_name, m.client_message_id,
					m.body, m.created_at, m.edited_at, m.deleted_at, m.kind, m.call_id,
					COALESCE(m.encryption_version, 0), m.ciphertext, m.nonce, m.sender_key_id, m.recipient_key_id
				FROM conversation_members me
				JOIN conversations c ON c.id = me.conversation_id
				LEFT JOIN messages m ON m.conversation_id = c.id AND m.seq = c.last_seq
				LEFT JOIN users mu ON mu.id = m.sender_id
				WHERE me.user_id = ?
				""" + filterClause + """
				ORDER BY c.updated_at DESC, c.id ASC
				""").params(params.toArray()).query((rs, row) -> new BaseRow(
				rs.getObject(1, UUID.class),
				rs.getString(2),
				rs.getString(3),
				rs.getBoolean(4),
				rs.getBoolean(5),
				rs.getObject(6, OffsetDateTime.class),
				rs.getLong(7),
				rs.getObject(8, OffsetDateTime.class),
				rs.getString(9),
				rs.getLong(10),
				rs.getBoolean(11),
				rs.getBoolean(12),
				rs.getInt(13),
				rs.getObject(14, UUID.class),
				rs.getObject(15, UUID.class),
				rs.getObject(16, UUID.class),
				rs.getObject(17, Long.class),
				rs.getObject(18, UUID.class),
				rs.getString(19),
				rs.getString(20),
				rs.getObject(21, UUID.class),
				rs.getString(22),
				rs.getObject(23, OffsetDateTime.class),
				rs.getObject(24, OffsetDateTime.class),
				rs.getObject(25, OffsetDateTime.class),
				rs.getString(26),
				rs.getObject(27, UUID.class),
				rs.getInt(28),
				rs.getString(29),
				rs.getString(30),
				rs.getObject(31, UUID.class),
				rs.getObject(32, UUID.class))).list();

		if (rows.isEmpty()) {
			return List.of();
		}

		List<UUID> directConvIds = new ArrayList<>();
		List<UUID> lastMsgIds = new ArrayList<>();
		Set<UUID> lastCallIds = new LinkedHashSet<>();
		for (BaseRow r : rows) {
			if ("direct".equals(r.kind())) {
				directConvIds.add(r.convId());
			}
			if (r.msgId() != null && r.msgDeletedAt() == null) {
				lastMsgIds.add(r.msgId());
				if (r.msgCallId() != null) {
					lastCallIds.add(r.msgCallId());
				}
			}
		}

		record DirectPeerInfo(UUID convId, UUID peerId, String username, String displayName, boolean hasAvatar,
				long peerDeliveredSeq, long peerReadSeq, boolean myShowReceipts, boolean peerShowReceipts) {}
		Map<UUID, DirectPeerInfo> directPeers = new HashMap<>();
		if (!directConvIds.isEmpty()) {
			String placeholders = String.join(", ", Collections.nCopies(directConvIds.size(), "?"));
			List<Object> peerParams = new ArrayList<>();
			peerParams.add(userId);
			peerParams.addAll(directConvIds);
			List<DirectPeerInfo> peerRows = db.sql("""
					SELECT peer.conversation_id, u.id, u.username, u.display_name, a.user_id IS NOT NULL,
						peer.last_delivered_seq, peer.last_read_seq,
						COALESCE(mp.show_read_receipts, TRUE), COALESCE(pp.show_read_receipts, TRUE)
					FROM conversation_members peer
					JOIN users u ON u.id = peer.user_id
					LEFT JOIN user_avatars a ON a.user_id = u.id
					LEFT JOIN user_privacy_preferences mp ON mp.user_id = ?
					LEFT JOIN user_privacy_preferences pp ON pp.user_id = peer.user_id
					WHERE peer.conversation_id IN (%s) AND peer.user_id <> ?
					""".formatted(placeholders))
					.params(appendParam(peerParams, userId))
					.query((rs, row) -> new DirectPeerInfo(
							rs.getObject(1, UUID.class),
							rs.getObject(2, UUID.class),
							rs.getString(3),
							rs.getString(4),
							rs.getBoolean(5),
							rs.getLong(6),
							rs.getLong(7),
							rs.getBoolean(8),
							rs.getBoolean(9)))
					.list();
			for (DirectPeerInfo info : peerRows) {
				directPeers.put(info.convId(), info);
			}
		}

		List<UUID> friendPeerIds = new ArrayList<>();
		Map<UUID, Boolean> directCanSend = new HashMap<>();
		for (DirectPeerInfo peer : directPeers.values()) {
			boolean canSend = social.canSendDirectMessage(userId, peer.peerId());
			directCanSend.put(peer.convId(), canSend);
			if (canSend) {
				friendPeerIds.add(peer.peerId());
			}
		}
		Map<UUID, String> statuses = friendPeerIds.isEmpty() ? Map.of() : presence.presenceStatuses(friendPeerIds);
		Map<UUID, List<AttachmentService.AttachmentView>> lastAttachments = attachments.loadByMessageIds(lastMsgIds);
		Map<UUID, CallSummaryView> lastCalls = loadCallSummaries(lastCallIds);

		return rows.stream().map(r -> {
			MessageView lastMsg = null;
			if (r.msgId() != null) {
				boolean deleted = r.msgDeletedAt() != null;
				String kind = r.msgKind() != null ? r.msgKind() : "text";
				CallSummaryView callSummary = !deleted && r.msgCallId() != null ? lastCalls.get(r.msgCallId()) : null;
				lastMsg = new MessageView(
						r.msgId(),
						r.convId(),
						r.msgSeq(),
						r.msgSenderId(),
						r.msgSenderUsername(),
						r.msgSenderDisplayName(),
						r.msgClientId(),
						deleted ? "" : r.msgBody(),
						r.msgCreatedAt(),
						r.msgEditedAt(),
						r.msgDeletedAt(),
						deleted ? List.of() : lastAttachments.getOrDefault(r.msgId(), List.of()),
						kind,
						callSummary,
						null,
						List.of(),
						deleted ? 0 : r.msgEncVersion(),
						deleted ? null : r.msgCiphertext(),
						deleted ? null : r.msgNonce(),
						deleted ? null : r.msgSenderKeyId(),
						deleted ? null : r.msgRecipientKeyId());
			}
			long unread = Math.max(0L, r.lastSeq() - r.myLastReadSeq());

			if ("direct".equals(r.kind())) {
				DirectPeerInfo peer = directPeers.get(r.convId());
				boolean canSend = peer != null && directCanSend.getOrDefault(r.convId(), false);
				String presenceStatus = (peer != null && canSend)
						? statuses.getOrDefault(peer.peerId(), PresenceService.STATUS_OFFLINE)
						: PresenceService.STATUS_OFFLINE;
				boolean online = !PresenceService.STATUS_OFFLINE.equals(presenceStatus);
				ConversationPeer peerView = peer == null ? null : new ConversationPeer(
						peer.peerId(), peer.username(), peer.displayName(),
						peer.hasAvatar(), online, presenceStatus);
				long peerDelivered = peer == null ? 0L : peer.peerDeliveredSeq();
				long visibleRead = (peer != null && peer.myShowReceipts() && peer.peerShowReceipts())
						? peer.peerReadSeq()
						: 0L;
				return new ConversationView(
						r.convId(),
						r.kind(),
						peerView,
						null,
						null,
						r.memberCount(),
						false,
						false,
						null,
						canSend,
						lastMsg,
						unread,
						r.lastSeq(),
						r.myLastReadSeq(),
						peerDelivered,
						visibleRead,
						r.muted(),
						r.e2eeEnabled(),
						r.updatedAt());
			}

			boolean canSend = r.dissolvedAt() == null;
			return new ConversationView(
					r.convId(),
					r.kind(),
					null,
					r.title(),
					r.myRole(),
					r.memberCount(),
					r.allowMemberInvite(),
					r.inviteLinksEnabled(),
					r.dissolvedAt(),
					canSend,
					lastMsg,
					unread,
					r.lastSeq(),
					r.myLastReadSeq(),
					0L,
					0L,
					r.muted(),
					false,
					r.updatedAt());
		}).toList();
	}

	private static Object[] appendParam(List<Object> params, Object extra) {
		List<Object> copy = new ArrayList<>(params.size() + 1);
		copy.addAll(params);
		copy.add(extra);
		return copy.toArray();
	}

	private record MessageRow(UUID id, UUID conversationId, long seq, UUID senderId,
			String senderUsername, String senderDisplayName, UUID clientMessageId, String body,
			OffsetDateTime createdAt, OffsetDateTime editedAt, OffsetDateTime deletedAt,
			String kind, UUID callId, UUID replyToMessageId,
			int encryptionVersion, String ciphertext, String nonce,
			UUID senderKeyId, UUID recipientKeyId) {}

	private static MessageRow readMessageRow(java.sql.ResultSet rs) throws java.sql.SQLException {
		return new MessageRow(
				rs.getObject(1, UUID.class),
				rs.getObject(2, UUID.class),
				rs.getLong(3),
				rs.getObject(4, UUID.class),
				rs.getString(5),
				rs.getString(6),
				rs.getObject(7, UUID.class),
				rs.getString(8),
				rs.getObject(9, OffsetDateTime.class),
				rs.getObject(10, OffsetDateTime.class),
				rs.getObject(11, OffsetDateTime.class),
				rs.getString(12),
				rs.getObject(13, UUID.class),
				rs.getObject(14, UUID.class),
				rs.getInt(15),
				rs.getString(16),
				rs.getString(17),
				rs.getObject(18, UUID.class),
				rs.getObject(19, UUID.class));
	}

	private List<MessageView> hydrateMessages(List<MessageRow> rows) {
		if (rows.isEmpty()) {
			return List.of();
		}
		List<UUID> activeIds = rows.stream()
				.filter(r -> r.deletedAt() == null)
				.map(MessageRow::id)
				.toList();
		Set<UUID> callIds = new LinkedHashSet<>();
		Set<UUID> replyIds = new LinkedHashSet<>();
		for (MessageRow r : rows) {
			if (r.deletedAt() == null && r.callId() != null) {
				callIds.add(r.callId());
			}
			if (r.replyToMessageId() != null) {
				replyIds.add(r.replyToMessageId());
			}
		}
		Map<UUID, List<AttachmentService.AttachmentView>> attachmentMap = attachments.loadByMessageIds(activeIds);
		Map<UUID, CallSummaryView> callMap = loadCallSummaries(callIds);
		Map<UUID, ReplyPreviewView> replyMap = loadReplyPreviews(replyIds);
		Map<UUID, List<ReactionSummaryView>> reactionMap = loadReactionsByMessageIds(activeIds);
		return rows.stream().map(r -> {
			boolean deleted = r.deletedAt() != null;
			String kind = r.kind() != null ? r.kind() : "text";
			CallSummaryView callSummary = !deleted && r.callId() != null ? callMap.get(r.callId()) : null;
			ReplyPreviewView replyTo = r.replyToMessageId() != null ? replyMap.get(r.replyToMessageId()) : null;
			List<ReactionSummaryView> reactions = deleted ? List.of() : reactionMap.getOrDefault(r.id(), List.of());
			return new MessageView(
					r.id(),
					r.conversationId(),
					r.seq(),
					r.senderId(),
					r.senderUsername(),
					r.senderDisplayName(),
					r.clientMessageId(),
					deleted ? "" : r.body(),
					r.createdAt(),
					r.editedAt(),
					r.deletedAt(),
					deleted ? List.of() : attachmentMap.getOrDefault(r.id(), List.of()),
					kind,
					callSummary,
					replyTo,
					reactions,
					deleted ? 0 : r.encryptionVersion(),
					deleted ? null : r.ciphertext(),
					deleted ? null : r.nonce(),
					deleted ? null : r.senderKeyId(),
					deleted ? null : r.recipientKeyId());
		}).toList();
	}

	private Map<UUID, ReplyPreviewView> loadReplyPreviews(Set<UUID> replyIds) {
		if (replyIds == null || replyIds.isEmpty()) {
			return Map.of();
		}
		String placeholders = String.join(", ", Collections.nCopies(replyIds.size(), "?"));
		List<ReplyPreviewView> list = db.sql("""
				SELECT m.id, m.sender_id, u.username, u.display_name, m.body, m.deleted_at, m.kind,
					EXISTS(
						SELECT 1 FROM attachments a
						WHERE a.message_id = m.id AND a.deleted_at IS NULL
					) AS has_attachments,
					m.encryption_version
				FROM messages m
				JOIN users u ON u.id = m.sender_id
				WHERE m.id IN (%s)
				""".formatted(placeholders))
				.params(replyIds.toArray())
				.query((rs, row) -> {
					OffsetDateTime deletedAt = rs.getObject(6, OffsetDateTime.class);
					boolean deleted = deletedAt != null;
					return new ReplyPreviewView(
							rs.getObject(1, UUID.class),
							rs.getObject(2, UUID.class),
							rs.getString(3),
							rs.getString(4),
							deleted ? "" : rs.getString(5),
							deletedAt,
							!deleted && rs.getBoolean(8),
							rs.getString(7) != null ? rs.getString(7) : "text",
							deleted ? 0 : rs.getInt(9));
				})
				.list();
		Map<UUID, ReplyPreviewView> map = new HashMap<>(list.size());
		for (ReplyPreviewView view : list) {
			map.put(view.id(), view);
		}
		return map;
	}

	private Map<UUID, List<ReactionSummaryView>> loadReactionsByMessageIds(List<UUID> messageIds) {
		if (messageIds == null || messageIds.isEmpty()) {
			return Map.of();
		}
		String placeholders = String.join(", ", Collections.nCopies(messageIds.size(), "?"));
		Map<UUID, Map<String, List<UUID>>> grouped = new HashMap<>();
		db.sql("""
				SELECT message_id, emoji, user_id
				FROM message_reactions
				WHERE message_id IN (%s)
				ORDER BY created_at ASC, emoji ASC, user_id ASC
				""".formatted(placeholders))
				.params(messageIds.toArray())
				.query((rs, row) -> {
					UUID msgId = rs.getObject(1, UUID.class);
					String emoji = rs.getString(2);
					UUID userId = rs.getObject(3, UUID.class);
					grouped.computeIfAbsent(msgId, k -> new LinkedHashMap<>())
							.computeIfAbsent(emoji, k -> new ArrayList<>())
							.add(userId);
					return null;
				})
				.list();
		Map<UUID, List<ReactionSummaryView>> result = new HashMap<>(grouped.size());
		for (var entry : grouped.entrySet()) {
			List<ReactionSummaryView> views = new ArrayList<>(entry.getValue().size());
			for (var reaction : entry.getValue().entrySet()) {
				views.add(new ReactionSummaryView(reaction.getKey(), reaction.getValue()));
			}
			result.put(entry.getKey(), views);
		}
		return result;
	}

	private Map<UUID, CallSummaryView> loadCallSummaries(Set<UUID> callIds) {
		if (callIds == null || callIds.isEmpty()) {
			return Map.of();
		}
		String placeholders = String.join(", ", Collections.nCopies(callIds.size(), "?"));
		List<CallSummaryView> list = db.sql("""
				SELECT id, media_type, status, end_reason, duration_seconds, caller_id, created_at, ended_at
				FROM calls
				WHERE id IN (%s)
				""".formatted(placeholders))
				.params(callIds.toArray())
				.query((rs, row) -> new CallSummaryView(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getString(3),
						rs.getString(4),
						rs.getObject(5, Integer.class),
						rs.getObject(6, UUID.class),
						rs.getObject(7, OffsetDateTime.class),
						rs.getObject(8, OffsetDateTime.class)))
				.list();
		Map<UUID, CallSummaryView> map = new HashMap<>(list.size());
		for (CallSummaryView summary : list) {
			map.put(summary.id(), summary);
		}
		return map;
	}

	private Optional<MessageRow> findMessage(UUID conversationId, UUID messageId) {
		return db.sql("""
				SELECT m.id, m.conversation_id, m.seq, m.sender_id, u.username, u.display_name,
					m.client_message_id, m.body, m.created_at, m.edited_at, m.deleted_at,
					m.kind, m.call_id, m.reply_to_message_id,
					m.encryption_version, m.ciphertext, m.nonce, m.sender_key_id, m.recipient_key_id
				FROM messages m
				JOIN users u ON u.id = m.sender_id
				WHERE m.conversation_id = ? AND m.id = ?
				""").params(conversationId, messageId)
				.query((rs, row) -> readMessageRow(rs))
				.optional();
	}

	private record ConvAccess(String kind, String actorRole, UUID peerId, boolean canSend) {}

	private ConvAccess requireConversationAccess(UUID userId, UUID conversationId) {
		record Row(String kind, String role, UUID low, UUID high, OffsetDateTime dissolvedAt) {}
		Row row = db.sql("""
				SELECT c.kind, m.role, c.direct_user_low, c.direct_user_high, c.dissolved_at
				FROM conversations c
				JOIN conversation_members m ON m.conversation_id = c.id AND m.user_id = ?
				WHERE c.id = ?
				""").params(userId, conversationId)
				.query((rs, r) -> new Row(
						rs.getString(1),
						rs.getString(2),
						rs.getObject(3, UUID.class),
						rs.getObject(4, UUID.class),
						rs.getObject(5, OffsetDateTime.class)))
				.optional()
				.orElseThrow(ApiProblem::missing);

		boolean canSend;
		UUID peerId = null;
		if ("direct".equals(row.kind())) {
			peerId = userId.equals(row.low()) ? row.high() : row.low();
			canSend = social.canSendDirectMessage(userId, peerId);
		}
		else {
			canSend = row.dissolvedAt() == null;
		}
		return new ConvAccess(row.kind(), row.role(), peerId, canSend);
	}

	private void validateEncryptedEnvelopeShape(EncryptedEnvelope envelope) {
		if (envelope.ciphertext() == null || envelope.ciphertext().isBlank()
				|| envelope.ciphertext().length() > MAX_CIPHERTEXT_LENGTH) {
			throw ApiProblem.field("ciphertext", "Encrypted message payload is invalid.");
		}
		if (envelope.nonce() == null || envelope.nonce().isBlank()) {
			throw ApiProblem.field("nonce", "Encryption nonce is required.");
		}
		byte[] nonceBytes;
		try {
			nonceBytes = Base64.getDecoder().decode(envelope.nonce().strip());
		}
		catch (IllegalArgumentException ex) {
			throw ApiProblem.field("nonce", "Encryption nonce must be valid Base64.");
		}
		if (nonceBytes.length != NONCE_BYTES) {
			throw ApiProblem.field("nonce", "Encryption nonce must be 12 bytes.");
		}
		if (envelope.senderKeyId() == null || envelope.recipientKeyId() == null) {
			throw ApiProblem.field("senderKeyId", "Encryption key identifiers are required.");
		}
	}

	private void validateEncryptedKeyOwnership(EncryptedEnvelope envelope, UUID senderId, UUID peerId) {
		if (!e2ee.keyBelongsToUser(envelope.senderKeyId(), senderId)) {
			throw new ApiProblem(HttpStatus.FORBIDDEN, "invalid_sender_key",
					"Sender encryption key does not belong to your account.");
		}
		if (!e2ee.keyBelongsToUser(envelope.recipientKeyId(), peerId)) {
			throw new ApiProblem(HttpStatus.FORBIDDEN, "invalid_recipient_key",
					"Recipient encryption key does not belong to the peer.");
		}
	}

	private void requireMembership(UUID userId, UUID conversationId) {
		boolean member = db.sql("""
				SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?
				""").params(conversationId, userId).query(Integer.class).optional().isPresent();
		if (!member) {
			throw ApiProblem.missing();
		}
	}

	private List<UUID> otherMemberIds(UUID conversationId, UUID excludedUserId) {
		return db.sql("""
				SELECT user_id FROM conversation_members
				WHERE conversation_id = ? AND user_id <> ?
				""").params(conversationId, excludedUserId).query(UUID.class).list();
	}

	private List<UUID> allMemberIds(UUID conversationId) {
		return db.sql("SELECT user_id FROM conversation_members WHERE conversation_id = ?")
				.param(conversationId).query(UUID.class).list();
	}

	private OffsetDateTime now() {
		return OffsetDateTime.now(clock);
	}
}
