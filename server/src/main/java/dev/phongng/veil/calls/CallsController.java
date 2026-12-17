package dev.phongng.veil.calls;

import java.util.List;
import java.util.UUID;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1/conversations")
class CallsController {
	private final CallService calls;

	CallsController(CallService calls) {
		this.calls = calls;
	}

	@GetMapping("/{conversationId}/calls")
	List<CallSummaryView> list(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestParam(defaultValue = "20") int limit) {
		return calls.listConversationCalls(principal.userId(), conversationId, limit);
	}
}
