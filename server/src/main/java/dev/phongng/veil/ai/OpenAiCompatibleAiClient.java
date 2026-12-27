package dev.phongng.veil.ai;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;

import dev.phongng.veil.api.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
public class OpenAiCompatibleAiClient implements AiClient {
	private static final Logger LOG = LoggerFactory.getLogger(OpenAiCompatibleAiClient.class);
	private static final Pattern THOUGHT_BLOCK = Pattern.compile("(?s)<thought>.*?</thought>\\s*");

	private final AiProperties properties;
	private final ObjectMapper json;
	private final HttpClient http;

	public OpenAiCompatibleAiClient(AiProperties properties, ObjectMapper json) {
		this.properties = properties;
		this.json = json;
		this.http = HttpClient.newBuilder()
				.version(HttpClient.Version.HTTP_1_1)
				.connectTimeout(properties.getConnectTimeout())
				.build();
	}

	@Override
	public CompletionResult complete(List<ChatMessage> messages, int maxTokens, double temperature) {
		String baseUrl = stripTrailingSlashes(stripSurroundingQuotes(properties.getBaseUrl()));
		String model = stripSurroundingQuotes(properties.getModel());
		String apiKey = stripSurroundingQuotes(properties.getApiKey());
		String endpoint = baseUrl + "/chat/completions";

		Map<String, Object> payload = new LinkedHashMap<>();
		payload.put("model", model);
		payload.put("messages", messages.stream()
				.map(m -> Map.of("role", m.role(), "content", m.content()))
				.toList());
		payload.put("max_tokens", maxTokens);
		payload.put("temperature", temperature);
		payload.put("stream", false);

		byte[] bodyBytes = json.writeValueAsBytes(payload);
		HttpRequest.Builder requestBuilder = HttpRequest.newBuilder()
				.uri(URI.create(endpoint))
				.timeout(properties.getReadTimeout())
				.header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
				.header(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
				.POST(HttpRequest.BodyPublishers.ofByteArray(bodyBytes));
		if (!apiKey.isEmpty()) {
			requestBuilder.header(HttpHeaders.AUTHORIZATION, "Bearer " + apiKey);
		}

		String rawBody;
		try {
			HttpResponse<String> response = http.send(
					requestBuilder.build(),
					HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
			if (response.statusCode() < 200 || response.statusCode() >= 300) {
				LOG.warn("AI provider request failed (mode={}, model={}, status={})",
						properties.getProviderMode(), model, response.statusCode());
				throw new ApiProblem(HttpStatus.BAD_GATEWAY, "ai_provider_error",
						"AI provider failed to respond.");
			}
			rawBody = response.body();
		}
		catch (ApiProblem ex) {
			throw ex;
		}
		catch (InterruptedException ex) {
			Thread.currentThread().interrupt();
			LOG.warn("AI provider request interrupted (mode={}, model={})",
					properties.getProviderMode(), model);
			throw new ApiProblem(HttpStatus.BAD_GATEWAY, "ai_provider_error",
					"AI provider failed to respond.");
		}
		catch (IOException | RuntimeException ex) {
			LOG.warn("AI provider request failed (mode={}, model={}): {}",
					properties.getProviderMode(), model, ex.getClass().getSimpleName());
			throw new ApiProblem(HttpStatus.BAD_GATEWAY, "ai_provider_error",
					"AI provider failed to respond.");
		}

		if (rawBody == null || rawBody.isBlank()) {
			throw new ApiProblem(HttpStatus.BAD_GATEWAY, "ai_provider_error",
					"AI provider returned an empty response.");
		}

		try {
			JsonNode root = json.readTree(rawBody);
			JsonNode choices = root.path("choices");
			if (!choices.isArray() || choices.isEmpty()) {
				throw new ApiProblem(HttpStatus.BAD_GATEWAY, "ai_provider_error",
						"AI provider returned no completion choices.");
			}
			String content = choices.get(0).path("message").path("content").asString("");
			String cleaned = cleanOutput(content);
			if (cleaned.isEmpty()) {
				throw new ApiProblem(HttpStatus.BAD_GATEWAY, "ai_provider_error",
						"AI provider returned empty content.");
			}
			String responseModel = root.path("model").asString(model);
			if (responseModel.isBlank()) {
				responseModel = model;
			}
			return new CompletionResult(cleaned, responseModel);
		}
		catch (ApiProblem ex) {
			throw ex;
		}
		catch (RuntimeException ex) {
			LOG.warn("Failed to parse AI provider response (mode={}, model={}): {}",
					properties.getProviderMode(), model, ex.getClass().getSimpleName());
			throw new ApiProblem(HttpStatus.BAD_GATEWAY, "ai_provider_error",
					"AI provider returned an unreadable response.");
		}
	}

	static String cleanOutput(String content) {
		if (content == null) {
			return "";
		}
		return THOUGHT_BLOCK.matcher(content).replaceAll("").strip();
	}

	private static String stripTrailingSlashes(String value) {
		String result = value;
		while (result.endsWith("/")) {
			result = result.substring(0, result.length() - 1);
		}
		return result;
	}

	private static String stripSurroundingQuotes(String value) {
		if (value == null) {
			return "";
		}
		String trimmed = value.strip();
		if (trimmed.length() >= 2
				&& ((trimmed.startsWith("\"") && trimmed.endsWith("\""))
						|| (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
			return trimmed.substring(1, trimmed.length() - 1).strip();
		}
		return trimmed;
	}
}
