package dev.phongng.veil.social;

import java.util.List;
import java.util.UUID;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.auth.Sessions;
import dev.phongng.veil.users.Avatars;

@RestController
@RequestMapping("/api/v1/users")
class UsersDirectoryController {
	private final SocialService social;
	private final Avatars avatars;

	UsersDirectoryController(SocialService social, Avatars avatars) {
		this.social = social;
		this.avatars = avatars;
	}

	@GetMapping("/search")
	List<SocialService.UserSearchResult> search(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestParam(name = "q", defaultValue = "") String query,
			@RequestParam(name = "limit", defaultValue = "20") int limit) {
		return social.searchUsers(principal.userId(), query, limit);
	}

	@GetMapping(path = "/{userId}/avatar", produces = "image/png")
	byte[] avatar(@AuthenticationPrincipal Sessions.Principal principal, @PathVariable UUID userId) {
		if (social.isBlockedEitherWay(principal.userId(), userId)) {
			throw ApiProblem.missing();
		}
		return avatars.get(userId);
	}
}
