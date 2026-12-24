package dev.phongng.veil.social;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;
import dev.phongng.veil.security.RateLimitProperties;
import dev.phongng.veil.security.RateLimiter;

@RestController
@RequestMapping("/api/v1/friends")
class FriendsController {
	private final SocialService social;
	private final RateLimiter rateLimiter;
	private final RateLimitProperties rateLimitProperties;

	FriendsController(SocialService social, RateLimiter rateLimiter, RateLimitProperties rateLimitProperties) {
		this.social = social;
		this.rateLimiter = rateLimiter;
		this.rateLimitProperties = rateLimitProperties;
	}

	record SendRequest(UUID targetUserId) {}

	@GetMapping
	List<SocialService.FriendView> list(@AuthenticationPrincipal Sessions.Principal principal) {
		return social.listFriends(principal.userId());
	}

	@DeleteMapping("/{userId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void remove(@AuthenticationPrincipal Sessions.Principal principal, @PathVariable UUID userId) {
		social.removeFriend(principal.userId(), userId);
	}

	@GetMapping("/requests")
	SocialService.FriendRequestsView requests(@AuthenticationPrincipal Sessions.Principal principal) {
		return social.listRequests(principal.userId());
	}

	@PostMapping(path = "/requests", consumes = "application/json")
	ResponseEntity<SocialService.FriendRequestResult> send(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody SendRequest body) {
		rateLimiter.enforceHttp(
				"veil:rl:friend_req:user:" + principal.userId(),
				rateLimitProperties.getFriendRequest(),
				Duration.ofMinutes(1),
				false,
				"friend_request",
				principal.userId().toString());
		var result = social.sendRequest(principal.userId(), body.targetUserId());
		HttpStatus status = "accepted".equals(result.status()) ? HttpStatus.OK : HttpStatus.CREATED;
		return ResponseEntity.status(status).body(result);
	}

	@PostMapping("/requests/{requestId}/accept")
	SocialService.FriendView accept(@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID requestId) {
		return social.acceptRequest(principal.userId(), requestId);
	}

	@PostMapping("/requests/{requestId}/reject")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void reject(@AuthenticationPrincipal Sessions.Principal principal, @PathVariable UUID requestId) {
		social.rejectRequest(principal.userId(), requestId);
	}

	@DeleteMapping("/requests/{requestId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void cancel(@AuthenticationPrincipal Sessions.Principal principal, @PathVariable UUID requestId) {
		social.cancelRequest(principal.userId(), requestId);
	}
}
