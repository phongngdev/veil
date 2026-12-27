package dev.phongng.veil.users;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1/users/me/privacy")
class PrivacyController {
	private final PrivacyService privacy;

	PrivacyController(PrivacyService privacy) {
		this.privacy = privacy;
	}

	record Update(Boolean discoverable, Boolean allowFriendRequests,
			Boolean showOnlineStatus, Boolean showReadReceipts,
			Boolean showTypingIndicators, String avatarVisibility,
			String callPermission, String groupInvitePermission,
			Boolean aiEnabled, Boolean aiTranslationEnabled,
			Boolean aiSummarizationEnabled, Boolean aiAssistantEnabled) {}

	@GetMapping
	PrivacyService.PrivacyPreferences get(@AuthenticationPrincipal Sessions.Principal principal) {
		return privacy.get(principal.userId());
	}

	@PatchMapping(consumes = "application/json")
	PrivacyService.PrivacyPreferences update(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody Update body) {
		return privacy.update(principal.userId(), body.discoverable(), body.allowFriendRequests(),
				body.showOnlineStatus(), body.showReadReceipts(),
				body.showTypingIndicators(), body.avatarVisibility(),
				body.callPermission(), body.groupInvitePermission(),
				body.aiEnabled(), body.aiTranslationEnabled(),
				body.aiSummarizationEnabled(), body.aiAssistantEnabled());
	}
}
