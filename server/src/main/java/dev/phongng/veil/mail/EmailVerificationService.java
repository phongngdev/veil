package dev.phongng.veil.mail;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import dev.phongng.veil.api.ApiProblem;

@Service
public class EmailVerificationService {
	public static final String PURPOSE_VERIFY_EMAIL = "verify_email";
	public static final String PURPOSE_PASSWORD_RESET = "password_reset";

	private static final SecureRandom RANDOM = new SecureRandom();

	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final MailProperties properties;
	private final Clock clock;

	public EmailVerificationService(JdbcClient db, TransactionTemplate transaction,
			MailProperties properties, Clock clock) {
		this.db = db;
		this.transaction = transaction;
		this.properties = properties;
		this.clock = clock;
	}

	private record CodeRow(UUID id, byte[] codeHash, short attempts, OffsetDateTime expiresAt) {}

	public String issueCode(UUID userId, String email, String purpose) {
		String code = "%06d".formatted(RANDOM.nextInt(1_000_000));
		byte[] hash = digest(code);
		OffsetDateTime now = OffsetDateTime.now(clock);
		OffsetDateTime expiresAt = now.plus(properties.getOtpTtl());
		transaction.executeWithoutResult(status -> {
			db.sql("""
					UPDATE email_verification_codes
					SET consumed_at = ?
					WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL
					""").params(now, userId, purpose).update();
			db.sql("""
					INSERT INTO email_verification_codes
					(id, user_id, email, purpose, code_hash, attempts, expires_at, created_at)
					VALUES (?, ?, ?, ?, ?, 0, ?, ?)
					""").params(UUID.randomUUID(), userId, email, purpose, hash, expiresAt, now).update();
		});
		return code;
	}

	public void verifyCode(UUID userId, String email, String purpose, String rawCode) {
		String cleaned = rawCode == null ? "" : rawCode.strip();
		if (!cleaned.matches("\\d{6}")) {
			throw invalidCode();
		}
		byte[] candidateHash = digest(cleaned);
		OffsetDateTime now = OffsetDateTime.now(clock);
		boolean verified = Boolean.TRUE.equals(transaction.execute(status -> {
			var latest = db.sql("""
					SELECT id, code_hash, attempts, expires_at
					FROM email_verification_codes
					WHERE user_id = ? AND email = ? AND purpose = ? AND consumed_at IS NULL
					ORDER BY created_at DESC
					LIMIT 1
					FOR UPDATE
					""").params(userId, email, purpose)
					.query((rs, row) -> new CodeRow(
							rs.getObject(1, UUID.class),
							rs.getBytes(2),
							rs.getShort(3),
							rs.getObject(4, OffsetDateTime.class)))
					.optional();
			if (latest.isEmpty()) {
				return false;
			}
			CodeRow row = latest.get();
			if (!now.isBefore(row.expiresAt())) {
				db.sql("UPDATE email_verification_codes SET consumed_at = ? WHERE id = ?")
						.params(now, row.id()).update();
				return false;
			}
			if (MessageDigest.isEqual(row.codeHash(), candidateHash)) {
				db.sql("UPDATE email_verification_codes SET consumed_at = ? WHERE id = ?")
						.params(now, row.id()).update();
				return true;
			}
			int nextAttempts = row.attempts() + 1;
			if (nextAttempts >= properties.getMaxOtpAttempts()) {
				db.sql("UPDATE email_verification_codes SET attempts = ?, consumed_at = ? WHERE id = ?")
						.params(nextAttempts, now, row.id()).update();
			}
			else {
				db.sql("UPDATE email_verification_codes SET attempts = ? WHERE id = ?")
						.params(nextAttempts, row.id()).update();
			}
			return false;
		}));
		if (!verified) {
			throw invalidCode();
		}
	}

	@Scheduled(fixedDelayString = "${veil.mail.cleanup-delay:PT10M}")
	void cleanup() {
		OffsetDateTime cutoff = OffsetDateTime.now(clock).minusHours(24);
		db.sql("""
				DELETE FROM email_verification_codes
				WHERE expires_at <= ? OR (consumed_at IS NOT NULL AND consumed_at <= ?)
				""").params(cutoff, cutoff).update();
	}

	private static ApiProblem invalidCode() {
		return new ApiProblem(HttpStatus.BAD_REQUEST, "invalid_verification_code",
				"The verification code is invalid or has expired.");
	}

	private static byte[] digest(String code) {
		try {
			return MessageDigest.getInstance("SHA-256").digest(code.getBytes(StandardCharsets.US_ASCII));
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex);
		}
	}
}
