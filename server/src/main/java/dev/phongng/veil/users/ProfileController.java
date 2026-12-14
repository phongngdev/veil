package dev.phongng.veil.users;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1/users/me")
class ProfileController {
	private final Accounts accounts;
	private final Avatars avatars;

	ProfileController(Accounts accounts, Avatars avatars) {
		this.accounts = accounts;
		this.avatars = avatars;
	}

	record Update(String username, String displayName) {}

	@GetMapping
	Accounts.Profile profile(@AuthenticationPrincipal Sessions.Principal principal) {
		return accounts.profile(principal.userId());
	}

	@PatchMapping(consumes = "application/json")
	Accounts.Profile update(@AuthenticationPrincipal Sessions.Principal principal, @RequestBody Update body) {
		return accounts.update(principal.userId(), body.username(), body.displayName());
	}

	@GetMapping(path = "/avatar", produces = "image/png")
	byte[] avatar(@AuthenticationPrincipal Sessions.Principal principal) {
		return avatars.get(principal.userId());
	}

	@PutMapping(path = "/avatar", consumes = "multipart/form-data")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void upload(@AuthenticationPrincipal Sessions.Principal principal, @RequestParam MultipartFile file) {
		avatars.put(principal.userId(), file);
	}

	@DeleteMapping("/avatar")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void remove(@AuthenticationPrincipal Sessions.Principal principal) {
		avatars.delete(principal.userId());
	}
}
