package dev.phongng.veil.social;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1/blocks")
class BlocksController {
	private final SocialService social;

	BlocksController(SocialService social) {
		this.social = social;
	}

	@GetMapping
	List<SocialService.BlockedUserView> list(@AuthenticationPrincipal Sessions.Principal principal) {
		return social.listBlocks(principal.userId());
	}

	@PutMapping("/{userId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void block(@AuthenticationPrincipal Sessions.Principal principal, @PathVariable UUID userId) {
		social.blockUser(principal.userId(), userId);
	}

	@DeleteMapping("/{userId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void unblock(@AuthenticationPrincipal Sessions.Principal principal, @PathVariable UUID userId) {
		social.unblockUser(principal.userId(), userId);
	}
}
