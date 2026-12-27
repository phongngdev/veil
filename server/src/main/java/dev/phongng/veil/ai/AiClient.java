package dev.phongng.veil.ai;

import java.util.List;

public interface AiClient {
	record ChatMessage(String role, String content) {}

	record CompletionResult(String content, String model) {}

	CompletionResult complete(List<ChatMessage> messages, int maxTokens, double temperature);
}
