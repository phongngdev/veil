package dev.phongng.veil.attachments;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.social.SocialService;

@Service
public class AttachmentService {
	public static final int MAX_ATTACHMENTS_PER_MESSAGE = 5;

	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final AttachmentStorage storage;
	private final AttachmentValidator validator;
	private final SocialService social;
	private final Clock clock;

	public AttachmentService(JdbcClient db, TransactionTemplate transaction, AttachmentStorage storage,
			AttachmentValidator validator, SocialService social, Clock clock) {
		this.db = db;
		this.transaction = transaction;
		this.storage = storage;
		this.validator = validator;
		this.social = social;
		this.clock = clock;
	}

	public record AttachmentView(UUID id, String filename, String contentType, long sizeBytes,
			boolean image, Integer width, Integer height) {}

	public record DownloadResult(AttachmentView view, Resource resource) {}

	public AttachmentView upload(UUID userId, UUID conversationId, MultipartFile file) {
		requireSendableConversation(userId, conversationId);
		AttachmentValidator.ValidatedAttachment validated = validator.validate(file);

		UUID attachmentId = UUID.randomUUID();
		String storageKey = storage.newStorageKey(attachmentId);
		storage.store(storageKey, validated.bytes());

		try {
			var now = now();
			db.sql("""
					INSERT INTO attachments (
						id, conversation_id, message_id, uploader_id,
						original_filename, content_type, size_bytes, storage_key,
						is_image, width, height, created_at
					) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
					""").params(
					attachmentId, conversationId, userId,
					validated.filename(), validated.contentType(), validated.sizeBytes(), storageKey,
					validated.image(), validated.width(), validated.height(), now).update();
			return new AttachmentView(
					attachmentId,
					validated.filename(),
					validated.contentType(),
					validated.sizeBytes(),
					validated.image(),
					validated.width(),
					validated.height());
		}
		catch (RuntimeException ex) {
			storage.deleteQuietly(storageKey);
			throw ex;
		}
	}

	public DownloadResult download(UUID userId, UUID attachmentId) {
		record Row(UUID id, String filename, String contentType, long sizeBytes,
				boolean image, Integer width, Integer height, String storageKey) {}

		Row row = db.sql("""
				SELECT a.id, a.original_filename, a.content_type, a.size_bytes,
					a.is_image, a.width, a.height, a.storage_key
				FROM attachments a
				JOIN conversation_members m
					ON m.conversation_id = a.conversation_id AND m.user_id = ?
				WHERE a.id = ? AND a.deleted_at IS NULL
				""").params(userId, attachmentId)
				.query((rs, r) -> new Row(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getString(3),
						rs.getLong(4),
						rs.getBoolean(5),
						rs.getObject(6, Integer.class),
						rs.getObject(7, Integer.class),
						rs.getString(8)))
				.optional()
				.orElseThrow(ApiProblem::missing);

		Resource resource = storage.loadAsResource(row.storageKey());
		if (!resource.exists()) {
			throw ApiProblem.missing();
		}
		return new DownloadResult(
				new AttachmentView(row.id(), row.filename(), row.contentType(), row.sizeBytes(),
						row.image(), row.width(), row.height()),
				resource);
	}

	public List<AttachmentView> attachToMessage(UUID uploaderId, UUID conversationId, UUID messageId,
			List<UUID> attachmentIds) {
		if (attachmentIds == null || attachmentIds.isEmpty()) {
			return List.of();
		}
		List<UUID> uniqueIds = new ArrayList<>(new LinkedHashSet<>(attachmentIds));
		if (uniqueIds.size() > MAX_ATTACHMENTS_PER_MESSAGE) {
			throw ApiProblem.field("attachmentIds", "Attach at most 5 files per message.");
		}

		String placeholders = String.join(", ", java.util.Collections.nCopies(uniqueIds.size(), "?"));
		List<Object> selectParams = new ArrayList<>();
		selectParams.add(uploaderId);
		selectParams.add(conversationId);
		selectParams.addAll(uniqueIds);

		List<AttachmentView> matched = db.sql("""
				SELECT id, original_filename, content_type, size_bytes, is_image, width, height
				FROM attachments
				WHERE uploader_id = ?
					AND conversation_id = ?
					AND message_id IS NULL
					AND deleted_at IS NULL
					AND id IN (%s)
				""".formatted(placeholders))
				.params(selectParams.toArray())
				.query((rs, row) -> new AttachmentView(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getString(3),
						rs.getLong(4),
						rs.getBoolean(5),
						rs.getObject(6, Integer.class),
						rs.getObject(7, Integer.class)))
				.list();

		if (matched.size() != uniqueIds.size()) {
			throw ApiProblem.field("attachmentIds", "One or more attachments are invalid or already used.");
		}

		List<Object> updateParams = new ArrayList<>();
		updateParams.add(messageId);
		updateParams.addAll(uniqueIds);
		db.sql("""
				UPDATE attachments
				SET message_id = ?
				WHERE id IN (%s) AND message_id IS NULL AND deleted_at IS NULL
				""".formatted(placeholders))
				.params(updateParams.toArray())
				.update();

		Map<UUID, AttachmentView> byId = new HashMap<>();
		for (AttachmentView view : matched) {
			byId.put(view.id(), view);
		}
		List<AttachmentView> ordered = new ArrayList<>(uniqueIds.size());
		for (UUID id : uniqueIds) {
			ordered.add(byId.get(id));
		}
		return ordered;
	}

	public Map<UUID, List<AttachmentView>> loadByMessageIds(Collection<UUID> messageIds) {
		if (messageIds == null || messageIds.isEmpty()) {
			return Map.of();
		}
		List<UUID> ids = new ArrayList<>(new LinkedHashSet<>(messageIds));
		String placeholders = String.join(", ", java.util.Collections.nCopies(ids.size(), "?"));
		record Row(UUID messageId, AttachmentView view) {}
		List<Row> rows = db.sql("""
				SELECT message_id, id, original_filename, content_type, size_bytes, is_image, width, height
				FROM attachments
				WHERE message_id IN (%s) AND deleted_at IS NULL
				ORDER BY created_at ASC, id ASC
				""".formatted(placeholders))
				.params(ids.toArray())
				.query((rs, row) -> new Row(
						rs.getObject(1, UUID.class),
						new AttachmentView(
								rs.getObject(2, UUID.class),
								rs.getString(3),
								rs.getString(4),
								rs.getLong(5),
								rs.getBoolean(6),
								rs.getObject(7, Integer.class),
								rs.getObject(8, Integer.class))))
				.list();

		Map<UUID, List<AttachmentView>> result = new HashMap<>();
		for (Row row : rows) {
			result.computeIfAbsent(row.messageId(), ignored -> new ArrayList<>()).add(row.view());
		}
		return result;
	}

	public void markDeletedForMessage(UUID messageId) {
		db.sql("""
				UPDATE attachments
				SET deleted_at = ?
				WHERE message_id = ? AND deleted_at IS NULL
				""").params(now(), messageId).update();
	}

	@Scheduled(fixedDelayString = "PT1H")
	public void cleanup() {
		OffsetDateTime cutoff = now().minusHours(1);
		record Expired(UUID id, String storageKey) {}
		List<Expired> expired = transaction.execute(status -> {
			List<Expired> rows = db.sql("""
					SELECT id, storage_key
					FROM attachments
					WHERE (message_id IS NULL AND created_at < ?)
						OR (deleted_at IS NOT NULL AND deleted_at < ?)
					LIMIT 500
					""").params(cutoff, cutoff)
					.query((rs, row) -> new Expired(rs.getObject(1, UUID.class), rs.getString(2)))
					.list();
			if (!rows.isEmpty()) {
				String placeholders = String.join(", ", java.util.Collections.nCopies(rows.size(), "?"));
				Object[] ids = rows.stream().map(Expired::id).toArray();
				db.sql("DELETE FROM attachments WHERE id IN (" + placeholders + ")")
						.params(ids).update();
			}
			return rows;
		});
		if (expired != null) {
			for (Expired item : expired) {
				storage.deleteQuietly(item.storageKey());
			}
		}
	}

	private void requireSendableConversation(UUID userId, UUID conversationId) {
		record ConvInfo(String kind, UUID low, UUID high, OffsetDateTime dissolvedAt) {}
		ConvInfo conv = db.sql("""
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
				.optional()
				.orElseThrow(ApiProblem::missing);

		if ("direct".equals(conv.kind())) {
			UUID peerId = userId.equals(conv.low()) ? conv.high() : conv.low();
			if (!social.canSendDirectMessage(userId, peerId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_send_message",
						"You cannot send attachments in this conversation.");
			}
		}
		else if (conv.dissolvedAt() != null) {
			throw new ApiProblem(HttpStatus.FORBIDDEN, "group_dissolved",
					"This group has been dissolved.");
		}
	}

	private OffsetDateTime now() {
		return OffsetDateTime.now(clock);
	}
}
