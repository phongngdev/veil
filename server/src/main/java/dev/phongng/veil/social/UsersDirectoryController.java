package dev.phongng.veil.social;

import java.time.Duration;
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
import dev.phongng.veil.security.RateLimitProperties;
import dev.phongng.veil.security.RateLimiter;
import dev.phongng.veil.users.Avatars;
import dev.phongng.veil.users.PrivacyService;

@RestController
@RequestMapping("/api/v1/users")
class UsersDirectoryController {
	private final SocialService social;
	private final Avatars avatars;
	private final PrivacyService privacy;
	private final RateLimiter rateLimiter;
	private final RateLimitProperties rateLimitProperties;

	UsersDirectoryController(SocialService social, Avatars avatars, PrivacyService privacy,
			RateLimiter rateLimiter, RateLimitProperties rateLimitProperties) {
		this.social = social;
		this.avatars = avatars;
		this.privacy = privacy;
		this.rateLimiter = rateLimiter;
		this.rateLimitProperties = rateLimitProperties;
	}

	@GetMapping("/search")
	List<SocialService.UserSearchResult> search(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestParam(name = "q", defaultValue = "") String query,
			@RequestParam(name = "limit", defaultValue = "20") int limit) {
		rateLimiter.enforceHttp(
				"veil:rl:search:user:" + principal.userId(),
				rateLimitProperties.getUserSearch(),
				Duration.ofMinutes(1),
				false,
				"user_search",
				principal.userId().toString());
		return social.searchUsers(principal.userId(), query, limit);
	}

	@GetMapping(path = "/{userId}/avatar", produces = "image/png")
	byte[] avatar(@AuthenticationPrincipal Sessions.Principal principal, @PathVariable UUID userId) {
		if (social.isBlockedEitherWay(principal.userId(), userId)) {
			throw ApiProblem.missing();
		}
		boolean areFriends = !principal.userId().equals(userId) && social.areFriends(principal.userId(), userId);
		if (!privacy.canViewAvatar(principal.userId(), userId, areFriends)) {
			throw ApiProblem.missing();
		}
		return avatars.get(userId);
	}
}
