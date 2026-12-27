package dev.phongng.veil.ai;

import java.util.List;
import java.util.UUID;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1/ai")
class AiController {
	private final AiService ai;

	AiController(AiService ai) {
		this.ai = ai;
	}

	record TranslateRequest(UUID conversationId, UUID messageId, String targetLanguage) {}

	record SummarizeRequest(UUID conversationId, Integer messageLimit, String language) {}

	record AssistantRequest(List<AiService.AssistantTurn> messages) {}

	@GetMapping("/status")
	AiService.AiStatusView status(@AuthenticationPrincipal Sessions.Principal principal) {
		return ai.status(principal.userId());
	}

	@PostMapping(path = "/translate", consumes = "application/json")
	AiService.TranslationView translate(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody TranslateRequest body) {
		return ai.translateMessage(principal.userId(), body.conversationId(),
				body.messageId(), body.targetLanguage());
	}

	@PostMapping(path = "/summarize", consumes = "application/json")
	AiService.SummaryView summarize(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody SummarizeRequest body) {
		return ai.summarizeConversation(principal.userId(), body.conversationId(),
				body.messageLimit(), body.language());
	}

	@PostMapping(path = "/assistant", consumes = "application/json")
	AiService.AssistantReplyView assistant(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody AssistantRequest body) {
		return ai.assist(principal.userId(), body.messages());
	}
}
