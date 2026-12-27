package dev.phongng.veil.security;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
public class SecurityAuditLogger {
	private static final Logger AUDIT = LoggerFactory.getLogger("dev.phongng.veil.audit");

	public void loginFailed(String normalizedUsername, String ipAddress) {
		AUDIT.warn("event=auth.login_failed user={} ip={}", safe(normalizedUsername), safe(ipAddress));
	}

	public void tokenReuse(UUID sessionId, UUID userId) {
		AUDIT.warn("event=auth.token_reuse sessionId={} userId={}", sessionId, userId);
	}

	public void passwordChanged(UUID userId, UUID sessionId, int revokedOthers) {
		AUDIT.info("event=auth.password_changed userId={} sessionId={} revokedOthers={}",
				userId, sessionId, revokedOthers);
	}

	public void emailUpdated(UUID userId) {
		AUDIT.info("event=account.email_updated userId={}", userId);
	}

	public void emailVerified(UUID userId) {
		AUDIT.info("event=account.email_verified userId={}", userId);
	}

	public void passwordResetRequested(UUID userId, String ipAddress) {
		AUDIT.info("event=auth.password_reset_requested userId={} ip={}", userId, safe(ipAddress));
	}

	public void passwordResetCompleted(UUID userId, int revokedSessions) {
		AUDIT.info("event=auth.password_reset_completed userId={} revokedSessions={}", userId, revokedSessions);
	}

	public void sessionsRevokedOthers(UUID userId, UUID sessionId, int revokedCount) {
		AUDIT.info("event=auth.sessions_revoked_others userId={} sessionId={} revokedCount={}",
				userId, sessionId, revokedCount);
	}

	public void originRejected(String path, String origin) {
		AUDIT.warn("event=security.origin_rejected path={} origin={}", safe(path), safe(origin));
	}

	public void rateLimited(String scope, String subject, long retryAfterSeconds) {
		AUDIT.warn("event=security.rate_limited scope={} subject={} retryAfterSeconds={}",
				safe(scope), safe(subject), retryAfterSeconds);
	}

	public void wsConnectionLimitExceeded(UUID userId, int activeCount) {
		AUDIT.warn("event=ws.connection_limit_exceeded userId={} activeCount={}", userId, activeCount);
	}

	public void aiConsentUpdated(UUID userId, boolean enabled, boolean translation,
			boolean summarization, boolean assistant) {
		AUDIT.info("event=ai.consent_updated userId={} enabled={} translation={} summarization={} assistant={}",
				userId, enabled, translation, summarization, assistant);
	}

	public void aiRequestCompleted(UUID userId, String feature, String model) {
		AUDIT.info("event=ai.request_completed userId={} feature={} model={}",
				userId, safe(feature), safe(model));
	}

	public void aiRequestBlocked(UUID userId, String feature, String reason) {
		AUDIT.warn("event=ai.request_blocked userId={} feature={} reason={}",
				userId, safe(feature), safe(reason));
	}

	private static String safe(String value) {
		if (value == null || value.isBlank()) {
			return "-";
		}
		return value.replaceAll("[\\r\\n\\t ]+", "_");
	}
}
