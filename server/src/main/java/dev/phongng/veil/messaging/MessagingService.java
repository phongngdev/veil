package dev.phongng.veil.messaging;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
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
import dev.phongng.veil.realtime.PresenceService;
import dev.phongng.veil.social.SocialService;
import dev.phongng.veil.users.PrivacyService;

@Service
public class MessagingService {
	private static final int MAX_BODY_CODE_POINTS = 4000;

	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final SocialService social;
	private final PrivacyService privacy;
	private final PresenceService presence;
	private final ApplicationEventPublisher events;
	private final Clock clock;

	public MessagingService(JdbcClient db, TransactionTemplate transaction, SocialService social,
			PrivacyService privacy, PresenceService presence, ApplicationEventPublisher events, Clock clock) {
		this.db = db;
		this.transaction = transaction;
		this.social = social;
		this.privacy = privacy;
		this.presence = presence;
		this.events = events;
		this.clock = clock;
	}

	public record ConversationPeer(UUID id, String username, String displayName, boolean hasAvatar,
			boolean online, String presenceStatus) {}

	public record MessageView(UUID id, UUID conversationId, long seq, UUID senderId,
			UUID clientMessageId, String body, OffsetDateTime createdAt) {}

	public record ConversationView(UUID id, String kind, ConversationPeer peer, boolean canSend,
			MessageView lastMessage, long unreadCount, long lastSeq, long myLastReadSeq,
			long peerLastDeliveredSeq, long peerLastReadSeq, OffsetDateTime updatedAt) {}

	public record MessagePage(List<MessageView> messages, boolean hasMore) {}

	public record SendResult(MessageView message, UUID peerUserId, boolean duplicate) {}

	public record ReceiptEvent(UUID conversationId, UUID actorId, UUID peerUserId,
			long deliveredSeq, Long peerVisibleReadSeq, long ownReadSeq) {}

	public List<ConversationView> listConversations(UUID userId) {
		record Row(UUID convId, String kind, long lastSeq, OffsetDateTime updatedAt,
				UUID peerId, String peerUsername, String peerDisplayName, boolean peerHasAvatar,
				long myLastReadSeq, long peerDeliveredSeq, long peerReadSeq,
				boolean myShowReceipts, boolean peerShowReceipts,
				UUID msgId, Long msgSeq, UUID msgSenderId, UUID msgClientId, String msgBody, OffsetDateTime msgCreatedAt) {}

		List<Row> rows = db.sql("""
				SELECT c.id, c.kind, c.last_seq, c.updated_at,
					u.id, u.username, u.display_name, a.user_id IS NOT NULL,
					me.last_read_seq, peer.last_delivered_seq, peer.last_read_seq,
					COALESCE(mp.show_read_receipts, TRUE), COALESCE(pp.show_read_receipts, TRUE),
					m.id, m.seq, m.sender_id, m.client_message_id, m.body, m.created_at
				FROM conversation_members me
				JOIN conversations c ON c.id = me.conversation_id
				JOIN conversation_members peer ON peer.conversation_id = c.id AND peer.user_id <> me.user_id
				JOIN users u ON u.id = peer.user_id
				LEFT JOIN user_avatars a ON a.user_id = u.id
				LEFT JOIN user_privacy_preferences mp ON mp.user_id = me.user_id
				LEFT JOIN user_privacy_preferences pp ON pp.user_id = peer.user_id
				LEFT JOIN messages m ON m.conversation_id = c.id AND m.seq = c.last_seq
				WHERE me.user_id = ?
				ORDER BY c.updated_at DESC, c.id ASC
				""").param(userId).query((rs, row) -> new Row(
				rs.getObject(1, UUID.class),
				rs.getString(2),
				rs.getLong(3),
				rs.getObject(4, OffsetDateTime.class),
				rs.getObject(5, UUID.class),
				rs.getString(6),
				rs.getString(7),
				rs.getBoolean(8),
				rs.getLong(9),
				rs.getLong(10),
				rs.getLong(11),
				rs.getBoolean(12),
				rs.getBoolean(13),
				rs.getObject(14, UUID.class),
				rs.getObject(15, Long.class),
				rs.getObject(16, UUID.class),
				rs.getObject(17, UUID.class),
				rs.getString(18),
				rs.getObject(19, OffsetDateTime.class))).list();

		List<UUID> friendPeerIds = new ArrayList<>();
		Map<UUID, Boolean> canSendMap = new HashMap<>();
		for (Row r : rows) {
			boolean canSend = social.canSendDirectMessage(userId, r.peerId());
			canSendMap.put(r.peerId(), canSend);
			if (canSend) {
				friendPeerIds.add(r.peerId());
			}
		}
		Map<UUID, String> statuses = presence.presenceStatuses(friendPeerIds);

		return rows.stream().map(r -> {
			boolean canSend = canSendMap.getOrDefault(r.peerId(), false);
			String presenceStatus = canSend
					? statuses.getOrDefault(r.peerId(), PresenceService.STATUS_OFFLINE)
					: PresenceService.STATUS_OFFLINE;
			boolean online = !PresenceService.STATUS_OFFLINE.equals(presenceStatus);
			MessageView lastMsg = r.msgId() == null ? null : new MessageView(
					r.msgId(), r.convId(), r.msgSeq(), r.msgSenderId(), r.msgClientId(), r.msgBody(), r.msgCreatedAt());
			long unread = Math.max(0L, r.lastSeq() - r.myLastReadSeq());
			long visibleRead = (r.myShowReceipts() && r.peerShowReceipts()) ? r.peerReadSeq() : 0L;
			return new ConversationView(
					r.convId(),
					r.kind(),
					new ConversationPeer(r.peerId(), r.peerUsername(), r.peerDisplayName(),
							r.peerHasAvatar(), online, presenceStatus),
					canSend,
					lastMsg,
					unread,
					r.lastSeq(),
					r.myLastReadSeq(),
					r.peerDeliveredSeq(),
					visibleRead,
					r.updatedAt());
		}).toList();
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

		UUID conversationId = transaction.execute(status -> {
			Optional<UUID> existing = db.sql("""
					SELECT id FROM conversations
					WHERE kind = 'direct' AND direct_user_low = ? AND direct_user_high = ?
					""").params(low, high).query(UUID.class).optional();
			if (existing.isPresent()) {
				return existing.get();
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
				return db.sql("""
						SELECT id FROM conversations
						WHERE kind = 'direct' AND direct_user_low = ? AND direct_user_high = ?
						""").params(low, high).query(UUID.class).single();
			}
			db.sql("INSERT INTO conversation_members (conversation_id, user_id, joined_at) VALUES (?, ?, ?)")
					.params(newId, userId, now).update();
			db.sql("INSERT INTO conversation_members (conversation_id, user_id, joined_at) VALUES (?, ?, ?)")
					.params(newId, peerUserId, now).update();
			return newId;
		});

		return getConversationForUser(userId, conversationId);
	}

	public MessagePage getMessages(UUID userId, UUID conversationId, Long beforeSeq, Long afterSeq, int requestedLimit) {
		requireMembership(userId, conversationId);
		int limit = Math.clamp(requestedLimit, 1, 100);
		if (afterSeq != null) {
			List<MessageView> rows = db.sql("""
					SELECT id, conversation_id, seq, sender_id, client_message_id, body, created_at
					FROM messages
					WHERE conversation_id = ? AND seq > ?
					ORDER BY seq ASC
					LIMIT ?
					""").params(conversationId, afterSeq, limit + 1)
					.query((rs, row) -> mapMessage(rs)).list();
			boolean hasMore = rows.size() > limit;
			List<MessageView> trimmed = hasMore ? rows.subList(0, limit) : rows;
			return new MessagePage(trimmed, hasMore);
		}
		List<MessageView> desc;
		if (beforeSeq != null) {
			desc = db.sql("""
					SELECT id, conversation_id, seq, sender_id, client_message_id, body, created_at
					FROM messages
					WHERE conversation_id = ? AND seq < ?
					ORDER BY seq DESC
					LIMIT ?
					""").params(conversationId, beforeSeq, limit + 1)
					.query((rs, row) -> mapMessage(rs)).list();
		}
		else {
			desc = db.sql("""
					SELECT id, conversation_id, seq, sender_id, client_message_id, body, created_at
					FROM messages
					WHERE conversation_id = ?
					ORDER BY seq DESC
					LIMIT ?
					""").params(conversationId, limit + 1)
					.query((rs, row) -> mapMessage(rs)).list();
		}
		boolean hasMore = desc.size() > limit;
		List<MessageView> page = new ArrayList<>(hasMore ? desc.subList(0, limit) : desc);
		Collections.reverse(page);
		return new MessagePage(page, hasMore);
	}

	public SendResult sendMessage(UUID senderId, UUID conversationId, UUID clientMessageId, String rawBody) {
		if (conversationId == null) {
			throw ApiProblem.field("conversationId", "Conversation ID is required.");
		}
		if (clientMessageId == null) {
			throw ApiProblem.field("clientMessageId", "Client message ID is required.");
		}
		String body = rawBody == null ? "" : rawBody.strip();
		int len = body.codePointCount(0, body.length());
		if (len < 1 || len > MAX_BODY_CODE_POINTS || body.indexOf(0) >= 0) {
			throw ApiProblem.field("body", "Message must be between 1 and 4000 characters.");
		}

		return transaction.execute(status -> {
			record ConvLock(long lastSeq, UUID low, UUID high) {}
			ConvLock conv = db.sql("""
					SELECT last_seq, direct_user_low, direct_user_high
					FROM conversations WHERE id = ? FOR UPDATE
					""").param(conversationId).query((rs, row) -> new ConvLock(
					rs.getLong(1), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class)))
					.optional().orElseThrow(ApiProblem::missing);

			if (!senderId.equals(conv.low()) && !senderId.equals(conv.high())) {
				throw ApiProblem.missing();
			}
			UUID peerId = senderId.equals(conv.low()) ? conv.high() : conv.low();
			if (!social.canSendDirectMessage(senderId, peerId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_send_message",
						"You cannot send messages in this conversation.");
			}

			Optional<MessageView> existing = db.sql("""
					SELECT id, conversation_id, seq, sender_id, client_message_id, body, created_at
					FROM messages
					WHERE conversation_id = ? AND sender_id = ? AND client_message_id = ?
					""").params(conversationId, senderId, clientMessageId)
					.query((rs, row) -> mapMessage(rs)).optional();
			if (existing.isPresent()) {
				return new SendResult(existing.get(), peerId, true);
			}

			long nextSeq = conv.lastSeq() + 1;
			var now = now();
			UUID messageId = UUID.randomUUID();
			db.sql("UPDATE conversations SET last_seq = ?, updated_at = ? WHERE id = ?")
					.params(nextSeq, now, conversationId).update();
			db.sql("""
					INSERT INTO messages (id, conversation_id, seq, sender_id, client_message_id, body, created_at)
					VALUES (?, ?, ?, ?, ?, ?, ?)
					""").params(messageId, conversationId, nextSeq, senderId, clientMessageId, body, now).update();
			db.sql("""
					UPDATE conversation_members
					SET last_delivered_seq = GREATEST(last_delivered_seq, ?),
						last_read_seq = GREATEST(last_read_seq, ?)
					WHERE conversation_id = ? AND user_id = ?
					""").params(nextSeq, nextSeq, conversationId, senderId).update();

			var view = new MessageView(messageId, conversationId, nextSeq, senderId, clientMessageId, body, now);
			return new SendResult(view, peerId, false);
		});
	}

	public ReceiptEvent markDelivered(UUID userId, UUID conversationId, long seq) {
		return updateReceipt(userId, conversationId, seq, false);
	}

	public ReceiptEvent markRead(UUID userId, UUID conversationId, long seq) {
		return updateReceipt(userId, conversationId, seq, true);
	}

	public Optional<UUID> directPeerForTyping(UUID userId, UUID conversationId) {
		if (conversationId == null) {
			return Optional.empty();
		}
		Optional<UUID> peer = findPeer(userId, conversationId);
		if (peer.isEmpty() || !social.canSendDirectMessage(userId, peer.get())) {
			return Optional.empty();
		}
		return peer;
	}

	private ReceiptEvent updateReceipt(UUID userId, UUID conversationId, long seq, boolean markRead) {
		if (seq < 0) {
			throw ApiProblem.field("seq", "Sequence number must be non-negative.");
		}
		ReceiptEvent event = transaction.execute(status -> {
			long lastSeq = db.sql("SELECT last_seq FROM conversations WHERE id = ?")
					.param(conversationId).query(Long.class).optional().orElseThrow(ApiProblem::missing);
			UUID peerId = findPeer(userId, conversationId).orElseThrow(ApiProblem::missing);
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
			Long peerVisibleRead = markRead && privacy.canExchangeReadReceipts(userId, peerId) ? p.read() : null;
			return new ReceiptEvent(conversationId, userId, peerId, p.delivered(), peerVisibleRead, p.read());
		});
		if (event != null) {
			events.publishEvent(event);
		}
		return event;
	}

	private ConversationView getConversationForUser(UUID userId, UUID conversationId) {
		return listConversations(userId).stream()
				.filter(c -> c.id().equals(conversationId))
				.findFirst()
				.orElseThrow(ApiProblem::missing);
	}

	private void requireMembership(UUID userId, UUID conversationId) {
		boolean member = db.sql("""
				SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?
				""").params(conversationId, userId).query(Integer.class).optional().isPresent();
		if (!member) {
			throw ApiProblem.missing();
		}
	}

	private Optional<UUID> findPeer(UUID userId, UUID conversationId) {
		return db.sql("""
				SELECT peer.user_id
				FROM conversation_members me
				JOIN conversation_members peer
					ON peer.conversation_id = me.conversation_id AND peer.user_id <> me.user_id
				WHERE me.conversation_id = ? AND me.user_id = ?
				""").params(conversationId, userId).query(UUID.class).optional();
	}

	private static MessageView mapMessage(java.sql.ResultSet rs) throws java.sql.SQLException {
		return new MessageView(
				rs.getObject(1, UUID.class),
				rs.getObject(2, UUID.class),
				rs.getLong(3),
				rs.getObject(4, UUID.class),
				rs.getObject(5, UUID.class),
				rs.getString(6),
				rs.getObject(7, OffsetDateTime.class));
	}

	private OffsetDateTime now() {
		return OffsetDateTime.now(clock);
	}
}
