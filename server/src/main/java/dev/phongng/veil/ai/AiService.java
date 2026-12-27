package dev.phongng.veil.ai;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.security.RateLimitProperties;
import dev.phongng.veil.security.RateLimiter;
import dev.phongng.veil.security.SecurityAuditLogger;
import dev.phongng.veil.users.PrivacyService;

@Service
public class AiService {
	private static final Duration RATE_WINDOW = Duration.ofMinutes(1);
	private static final int DEFAULT_SUMMARY_LIMIT = 30;
	private static final int MIN_SUMMARY_LIMIT = 5;
	private static final int MAX_SUMMARY_LIMIT = 50;
	private static final int MAX_TRANSCRIPT_CHARS = 12_000;
	private static final int MAX_ASSISTANT_TURNS = 20;
	private static final int MAX_TURN_CHARS = 4_000;
	private static final int MAX_LANGUAGE_CHARS = 32;

	private final JdbcClient db;
	private final AiProperties properties;
	private final AiClient aiClient;
	private final PrivacyService privacy;
	private final RateLimiter rateLimiter;
	private final RateLimitProperties rateLimits;
	private final SecurityAuditLogger audit;

	public AiService(JdbcClient db, AiProperties properties, AiClient aiClient,
			PrivacyService privacy, RateLimiter rateLimiter, RateLimitProperties rateLimits,
			SecurityAuditLogger audit) {
		this.db = db;
		this.properties = properties;
		this.aiClient = aiClient;
		this.privacy = privacy;
		this.rateLimiter = rateLimiter;
		this.rateLimits = rateLimits;
		this.audit = audit;
	}

	public record AiStatusView(
			boolean available,
			String providerMode,
			String model,
			boolean consentEnabled,
			boolean translationEnabled,
			boolean summarizationEnabled,
			boolean assistantEnabled) {}

	public record TranslationView(
			UUID messageId,
			String targetLanguage,
			String translatedText,
			String model) {}

	public record SummaryView(
			UUID conversationId,
			int messageCount,
			String summary,
			String model) {}

	public record AssistantTurn(String role, String content) {}

	public record AssistantReplyView(String reply, String model) {}

	public AiStatusView status(UUID userId) {
		var prefs = privacy.get(userId);
		return new AiStatusView(
				properties.isEnabled(),
				properties.getProviderMode(),
				properties.getModel(),
				prefs.aiEnabled(),
				prefs.aiTranslationEnabled(),
				prefs.aiSummarizationEnabled(),
				prefs.aiAssistantEnabled());
	}

	public TranslationView translateMessage(UUID userId, UUID conversationId, UUID messageId,
			String targetLanguage) {
		ensureAvailable(userId, "translate");
		enforceRateLimit(userId, "translate");
		var prefs = privacy.get(userId);
		if (!prefs.aiEnabled() || !prefs.aiTranslationEnabled()) {
			audit.aiRequestBlocked(userId, "translate", "consent_required");
			throw new ApiProblem(HttpStatus.FORBIDDEN, "ai_consent_required",
					"Enable AI and message translation in Privacy settings first.");
		}
		if (conversationId == null || messageId == null) {
			throw ApiProblem.field("messageId", "Conversation and message IDs are required.");
		}
		String language = normalizeLanguage(targetLanguage);
		if (language == null) {
			throw ApiProblem.field("targetLanguage", "Provide a target language (1-32 characters).");
		}

		record MessageRow(boolean e2eeEnabled, String kind, int encryptionVersion,
				OffsetDateTime deletedAt, String body) {}
		MessageRow row = db.sql("""
				SELECT c.e2ee_enabled, m.kind, m.encryption_version, m.deleted_at, m.body
				FROM messages m
				JOIN conversations c ON c.id = m.conversation_id
				JOIN conversation_members cm ON cm.conversation_id = c.id
				WHERE cm.user_id = ? AND c.id = ? AND m.id = ?
				""").params(userId, conversationId, messageId)
				.query((rs, i) -> new MessageRow(
						rs.getBoolean(1),
						rs.getString(2),
						rs.getInt(3),
						rs.getObject(4, OffsetDateTime.class),
						rs.getString(5)))
				.optional()
				.orElseThrow(ApiProblem::missing);

		if (row.e2eeEnabled() || row.encryptionVersion() > 0) {
			audit.aiRequestBlocked(userId, "translate", "e2ee_not_supported");
			throw new ApiProblem(HttpStatus.FORBIDDEN, "ai_e2ee_not_supported",
					"AI translation is disabled for end-to-end encrypted conversations.");
		}
		if (row.deletedAt() != null || !"text".equals(row.kind())
				|| row.body() == null || row.body().isBlank()) {
			throw ApiProblem.field("messageId", "Only non-empty text messages can be translated.");
		}

		var messages = List.of(
				new AiClient.ChatMessage("system",
						"You are a concise translator inside a messaging app. "
								+ "Translate the user's message accurately into " + language + ". "
								+ "Return only the translated text with no quotes, notes, or explanations."),
				new AiClient.ChatMessage("user", row.body()));
		var result = aiClient.complete(messages, properties.getMaxTokens(), Math.min(properties.getTemperature(), 0.3));
		audit.aiRequestCompleted(userId, "translate", result.model());
		return new TranslationView(messageId, language, result.content(), result.model());
	}

	public SummaryView summarizeConversation(UUID userId, UUID conversationId,
			Integer messageLimit, String language) {
		ensureAvailable(userId, "summarize");
		enforceRateLimit(userId, "summarize");
		var prefs = privacy.get(userId);
		if (!prefs.aiEnabled() || !prefs.aiSummarizationEnabled()) {
			audit.aiRequestBlocked(userId, "summarize", "consent_required");
			throw new ApiProblem(HttpStatus.FORBIDDEN, "ai_consent_required",
					"Enable AI and conversation summarization in Privacy settings first.");
		}
		if (conversationId == null) {
			throw ApiProblem.field("conversationId", "Conversation ID is required.");
		}

		Boolean e2eeEnabled = db.sql("""
				SELECT c.e2ee_enabled
				FROM conversations c
				JOIN conversation_members cm ON cm.conversation_id = c.id
				WHERE cm.user_id = ? AND c.id = ?
				""").params(userId, conversationId)
				.query(Boolean.class)
				.optional()
				.orElseThrow(ApiProblem::missing);

		if (e2eeEnabled) {
			audit.aiRequestBlocked(userId, "summarize", "e2ee_not_supported");
			throw new ApiProblem(HttpStatus.FORBIDDEN, "ai_e2ee_not_supported",
					"AI summarization is disabled for end-to-end encrypted conversations.");
		}

		int limit = messageLimit == null ? DEFAULT_SUMMARY_LIMIT
				: Math.max(MIN_SUMMARY_LIMIT, Math.min(MAX_SUMMARY_LIMIT, messageLimit));
		String targetLang = normalizeLanguage(language);
		if (targetLang == null) {
			targetLang = "the same language as the conversation";
		}

		record TranscriptLine(String sender, String body) {}
		List<TranscriptLine> recent = new ArrayList<>(db.sql("""
				SELECT COALESCE(NULLIF(BTRIM(u.display_name), ''), u.username), m.body
				FROM messages m
				JOIN users u ON u.id = m.sender_id
				WHERE m.conversation_id = ?
				  AND m.kind = 'text'
				  AND m.encryption_version = 0
				  AND m.deleted_at IS NULL
				  AND BTRIM(m.body) <> ''
				ORDER BY m.seq DESC
				LIMIT ?
				""").params(conversationId, limit)
				.query((rs, i) -> new TranscriptLine(rs.getString(1), rs.getString(2)))
				.list());

		if (recent.isEmpty()) {
			throw ApiProblem.field("conversationId", "There are no text messages to summarize.");
		}
		Collections.reverse(recent);

		StringBuilder transcript = new StringBuilder();
		int includedCount = 0;
		for (TranscriptLine line : recent) {
			String entry = line.sender() + ": " + line.body().strip() + "\n";
			if (transcript.length() + entry.length() > MAX_TRANSCRIPT_CHARS && includedCount > 0) {
				break;
			}
			if (entry.length() > MAX_TRANSCRIPT_CHARS) {
				transcript.append(entry, 0, MAX_TRANSCRIPT_CHARS);
				includedCount++;
				break;
			}
			transcript.append(entry);
			includedCount++;
		}

		var messages = List.of(
				new AiClient.ChatMessage("system",
						"You summarize chat conversations concisely for a user catching up. "
								+ "Write 3 to 6 short bullet points covering key topics, decisions, and action items "
								+ "in " + targetLang + ". Do not invent details not present in the messages."),
				new AiClient.ChatMessage("user", transcript.toString()));
		var result = aiClient.complete(messages, properties.getMaxTokens(), properties.getTemperature());
		audit.aiRequestCompleted(userId, "summarize", result.model());
		return new SummaryView(conversationId, includedCount, result.content(), result.model());
	}

	public AssistantReplyView assist(UUID userId, List<AssistantTurn> turns) {
		ensureAvailable(userId, "assistant");
		enforceRateLimit(userId, "assistant");
		var prefs = privacy.get(userId);
		if (!prefs.aiEnabled() || !prefs.aiAssistantEnabled()) {
			audit.aiRequestBlocked(userId, "assistant", "consent_required");
			throw new ApiProblem(HttpStatus.FORBIDDEN, "ai_consent_required",
					"Enable AI and the AI assistant in Privacy settings first.");
		}
		if (turns == null || turns.isEmpty()) {
			throw ApiProblem.field("messages", "Provide at least one message.");
		}
		if (turns.size() > MAX_ASSISTANT_TURNS) {
			throw ApiProblem.field("messages", "Keep assistant context to at most 20 messages.");
		}

		List<AiClient.ChatMessage> chatMessages = new ArrayList<>(turns.size() + 1);
		chatMessages.add(new AiClient.ChatMessage("system",
				"You are Veil Assistant, a helpful and concise assistant inside the Veil privacy-first messaging app. "
						+ "Do not ask for passwords, private keys, or sensitive credentials."));

		String lastRole = null;
		for (AssistantTurn turn : turns) {
			if (turn == null || turn.role() == null || turn.content() == null) {
				throw ApiProblem.field("messages", "Each message must include a role and content.");
			}
			String role = turn.role().strip().toLowerCase(Locale.ROOT);
			if (!"user".equals(role) && !"assistant".equals(role)) {
				throw ApiProblem.field("messages", "Message role must be 'user' or 'assistant'.");
			}
			String content = turn.content().strip();
			if (content.isEmpty() || content.length() > MAX_TURN_CHARS) {
				throw ApiProblem.field("messages", "Each message must be 1 to 4000 characters.");
			}
			chatMessages.add(new AiClient.ChatMessage(role, content));
			lastRole = role;
		}
		if (!"user".equals(lastRole)) {
			throw ApiProblem.field("messages", "The final message must come from the user.");
		}

		var result = aiClient.complete(chatMessages, properties.getMaxTokens(), properties.getTemperature());
		audit.aiRequestCompleted(userId, "assistant", result.model());
		return new AssistantReplyView(result.content(), result.model());
	}

	private void ensureAvailable(UUID userId, String feature) {
		if (!properties.isEnabled()) {
			audit.aiRequestBlocked(userId, feature, "ai_unavailable");
			throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "ai_unavailable",
					"AI features are currently disabled on this server.");
		}
	}

	private void enforceRateLimit(UUID userId, String feature) {
		rateLimiter.enforceHttp("ai:req:" + userId, rateLimits.getAiRequest(), RATE_WINDOW,
				rateLimits.isFailClosed(), "ai." + feature, userId.toString());
	}

	private static String normalizeLanguage(String raw) {
		if (raw == null) {
			return null;
		}
		String cleaned = raw.strip().replaceAll("[\\r\\n]+", " ");
		if (cleaned.isEmpty() || cleaned.length() > MAX_LANGUAGE_CHARS) {
			return null;
		}
		return cleaned;
	}
}
