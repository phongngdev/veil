package dev.phongng.veil.e2ee;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.social.SocialService;

@Service
public class E2eeService {
	public static final String ALGORITHM_V1 = "x25519-aes256gcm-v1";
	private static final int X25519_PUBLIC_KEY_BYTES = 32;

	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final SocialService social;
	private final ApplicationEventPublisher events;
	private final Clock clock;

	public E2eeService(JdbcClient db, TransactionTemplate transaction, SocialService social,
			ApplicationEventPublisher events, Clock clock) {
		this.db = db;
		this.transaction = transaction;
		this.social = social;
		this.events = events;
		this.clock = clock;
	}

	public record PublicKeyView(UUID id, UUID userId, String algorithm, String publicKey,
			String fingerprint, OffsetDateTime createdAt) {}

	public record ConversationE2eeUpdatedEvent(UUID conversationId, boolean e2eeEnabled,
			List<UUID> recipientUserIds) {}

	public PublicKeyView registerKey(UUID userId, UUID sessionId, String rawPublicKey) {
		byte[] decoded = decodePublicKey(rawPublicKey);
		String canonical = Base64.getEncoder().encodeToString(decoded);
		String fingerprint = sha256Hex(decoded);
		var now = OffsetDateTime.now(clock);

		return transaction.execute(status -> {
			Optional<PublicKeyView> existing = findActiveKey(userId);
			if (existing.isPresent() && canonical.equals(existing.get().publicKey())) {
				return existing.get();
			}
			db.sql("UPDATE user_e2ee_keys SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
					.params(now, userId).update();
			UUID id = UUID.randomUUID();
			db.sql("""
					INSERT INTO user_e2ee_keys
					(id, user_id, session_id, algorithm, public_key, fingerprint, created_at)
					VALUES (?, ?, ?, ?, ?, ?, ?)
					""").params(id, userId, sessionId, ALGORITHM_V1, canonical, fingerprint, now).update();
			return new PublicKeyView(id, userId, ALGORITHM_V1, canonical, fingerprint, now);
		});
	}

	public Optional<PublicKeyView> findActiveKey(UUID userId) {
		return db.sql("""
				SELECT id, user_id, algorithm, public_key, fingerprint, created_at
				FROM user_e2ee_keys
				WHERE user_id = ? AND revoked_at IS NULL
				""").param(userId)
				.query((rs, row) -> new PublicKeyView(
						rs.getObject(1, UUID.class),
						rs.getObject(2, UUID.class),
						rs.getString(3),
						rs.getString(4),
						rs.getString(5),
						rs.getObject(6, OffsetDateTime.class)))
				.optional();
	}

	public PublicKeyView getActiveKey(UUID userId) {
		return findActiveKey(userId).orElseThrow(ApiProblem::missing);
	}

	public PublicKeyView getPeerActiveKey(UUID requesterId, UUID targetUserId) {
		if (!requesterId.equals(targetUserId) && social.isBlockedEitherWay(requesterId, targetUserId)) {
			throw ApiProblem.missing();
		}
		return getActiveKey(targetUserId);
	}

	public boolean keyBelongsToUser(UUID keyId, UUID userId) {
		if (keyId == null || userId == null) {
			return false;
		}
		return db.sql("SELECT 1 FROM user_e2ee_keys WHERE id = ? AND user_id = ?")
				.params(keyId, userId).query(Integer.class).optional().isPresent();
	}

	public boolean setConversationE2ee(UUID actorId, UUID conversationId, boolean enabled) {
		record DirectConv(String kind, UUID low, UUID high) {}
		DirectConv conv = db.sql("SELECT kind, direct_user_low, direct_user_high FROM conversations WHERE id = ?")
				.param(conversationId)
				.query((rs, row) -> new DirectConv(
						rs.getString(1),
						rs.getObject(2, UUID.class),
						rs.getObject(3, UUID.class)))
				.optional()
				.orElseThrow(ApiProblem::missing);

		if (!"direct".equals(conv.kind())) {
			throw new ApiProblem(HttpStatus.BAD_REQUEST, "e2ee_unsupported",
					"End-to-end encryption is only supported for direct conversations.");
		}
		if (!actorId.equals(conv.low()) && !actorId.equals(conv.high())) {
			throw ApiProblem.missing();
		}
		UUID peerId = actorId.equals(conv.low()) ? conv.high() : conv.low();
		if (!social.canSendDirectMessage(actorId, peerId)) {
			throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_modify_conversation",
					"You cannot change encryption settings for this conversation.");
		}
		if (enabled && (findActiveKey(actorId).isEmpty() || findActiveKey(peerId).isEmpty())) {
			throw new ApiProblem(HttpStatus.CONFLICT, "e2ee_keys_required",
					"Both participants must have an active encryption key.");
		}
		var now = OffsetDateTime.now(clock);
		db.sql("UPDATE conversations SET e2ee_enabled = ?, updated_at = ? WHERE id = ?")
				.params(enabled, now, conversationId).update();
		events.publishEvent(new ConversationE2eeUpdatedEvent(conversationId, enabled, List.of(actorId, peerId)));
		return enabled;
	}

	private static byte[] decodePublicKey(String raw) {
		if (raw == null || raw.isBlank()) {
			throw ApiProblem.field("publicKey", "Public key is required.");
		}
		byte[] decoded;
		try {
			decoded = Base64.getDecoder().decode(raw.strip());
		}
		catch (IllegalArgumentException ex) {
			throw ApiProblem.field("publicKey", "Public key must be valid Base64.");
		}
		if (decoded.length != X25519_PUBLIC_KEY_BYTES) {
			throw ApiProblem.field("publicKey", "X25519 public key must be 32 bytes.");
		}
		return decoded;
	}

	private static String sha256Hex(byte[] input) {
		try {
			byte[] digest = MessageDigest.getInstance("SHA-256").digest(input);
			return HexFormat.of().formatHex(digest);
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex);
		}
	}
}
