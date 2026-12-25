package dev.phongng.veil.users;

import java.util.UUID;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1/users")
class UserProfileController {
	private final UserProfileService profiles;

	UserProfileController(UserProfileService profiles) {
		this.profiles = profiles;
	}

	@GetMapping("/by-username/{username}")
	UserProfileService.PublicProfile byUsername(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable String username) {
		return profiles.getByUsername(principal.userId(), username);
	}

	@GetMapping("/{userId}/profile")
	UserProfileService.PublicProfile byId(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID userId) {
		return profiles.getById(principal.userId(), userId);
	}

	@GetMapping(path = "/{userId}/banner", produces = "image/png")
	byte[] banner(@AuthenticationPrincipal Sessions.Principal principal, @PathVariable UUID userId) {
		return profiles.getBanner(principal.userId(), userId);
	}
}
