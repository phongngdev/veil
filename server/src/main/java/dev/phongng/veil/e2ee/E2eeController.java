package dev.phongng.veil.e2ee;

import java.time.Duration;
import java.util.UUID;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;
import dev.phongng.veil.security.RateLimiter;

@RestController
@RequestMapping("/api/v1")
class E2eeController {
	private final E2eeService e2ee;
	private final RateLimiter rateLimiter;

	E2eeController(E2eeService e2ee, RateLimiter rateLimiter) {
		this.e2ee = e2ee;
		this.rateLimiter = rateLimiter;
	}

	record RegisterKeyRequest(String publicKey) {}
	record ToggleE2eeRequest(boolean enabled) {}
	record ToggleE2eeResponse(UUID conversationId, boolean e2eeEnabled) {}

	@PutMapping(path = "/e2ee/keys", consumes = "application/json")
	E2eeService.PublicKeyView registerKey(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody RegisterKeyRequest body) {
		rateLimiter.enforceHttp(
				"veil:rl:e2ee_key:user:" + principal.userId(),
				10,
				Duration.ofMinutes(1),
				true,
				"e2ee_register_key",
				principal.userId().toString());
		return e2ee.registerKey(principal.userId(), principal.sessionId(), body.publicKey());
	}

	@GetMapping("/e2ee/keys/me")
	E2eeService.PublicKeyView myKey(@AuthenticationPrincipal Sessions.Principal principal) {
		return e2ee.getActiveKey(principal.userId());
	}

	@GetMapping("/e2ee/users/{userId}/key")
	E2eeService.PublicKeyView peerKey(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID userId) {
		return e2ee.getPeerActiveKey(principal.userId(), userId);
	}

	@PatchMapping(path = "/conversations/{conversationId}/e2ee", consumes = "application/json")
	ToggleE2eeResponse toggleConversation(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestBody ToggleE2eeRequest body) {
		boolean enabled = e2ee.setConversationE2ee(principal.userId(), conversationId, body.enabled());
		return new ToggleE2eeResponse(conversationId, enabled);
	}
}
