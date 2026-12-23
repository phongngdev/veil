package dev.phongng.veil.users;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1/users/me/notifications")
class NotificationPreferencesController {
	private final NotificationPreferencesService notifications;

	NotificationPreferencesController(NotificationPreferencesService notifications) {
		this.notifications = notifications;
	}

	record Update(Boolean messagesEnabled, Boolean friendRequestsEnabled,
			Boolean callsEnabled, Boolean soundEnabled, Boolean showPreview) {}

	@GetMapping
	NotificationPreferencesService.NotificationPreferences get(
			@AuthenticationPrincipal Sessions.Principal principal) {
		return notifications.get(principal.userId());
	}

	@PatchMapping(consumes = "application/json")
	NotificationPreferencesService.NotificationPreferences update(
			@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody Update body) {
		return notifications.update(principal.userId(), body.messagesEnabled(), body.friendRequestsEnabled(),
				body.callsEnabled(), body.soundEnabled(), body.showPreview());
	}
}
