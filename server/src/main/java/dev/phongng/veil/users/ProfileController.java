package dev.phongng.veil.users;

import java.time.Duration;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.auth.Sessions;
import dev.phongng.veil.mail.EmailVerificationService;
import dev.phongng.veil.mail.MailService;
import dev.phongng.veil.security.RateLimitProperties;
import dev.phongng.veil.security.RateLimiter;
import dev.phongng.veil.security.SecurityAuditLogger;

@RestController
@RequestMapping("/api/v1/users/me")
class ProfileController {
	private final Accounts accounts;
	private final Avatars avatars;
	private final Banners banners;
	private final EmailVerificationService verification;
	private final MailService mailService;
	private final RateLimiter rateLimiter;
	private final RateLimitProperties rateLimitProperties;
	private final SecurityAuditLogger audit;

	ProfileController(Accounts accounts, Avatars avatars, Banners banners,
			EmailVerificationService verification, MailService mailService,
			RateLimiter rateLimiter, RateLimitProperties rateLimitProperties,
			SecurityAuditLogger audit) {
		this.accounts = accounts;
		this.avatars = avatars;
		this.banners = banners;
		this.verification = verification;
		this.mailService = mailService;
		this.rateLimiter = rateLimiter;
		this.rateLimitProperties = rateLimitProperties;
		this.audit = audit;
	}

	record Update(String username, String displayName, String bio, String statusText) {}
	record EmailUpdate(String email) {}
	record EmailVerify(String code) {}
	record EmailAlertsUpdate(Boolean enabled) {}

	@GetMapping
	Accounts.Profile profile(@AuthenticationPrincipal Sessions.Principal principal) {
		return accounts.profile(principal.userId());
	}

	@PatchMapping(consumes = "application/json")
	Accounts.Profile update(@AuthenticationPrincipal Sessions.Principal principal, @RequestBody Update body) {
		return accounts.update(principal.userId(), body.username(), body.displayName(),
				body.bio(), body.statusText());
	}

	@PutMapping(path = "/email", consumes = "application/json")
	Accounts.Profile setEmail(@AuthenticationPrincipal Sessions.Principal principal, @RequestBody EmailUpdate body) {
		enforceEmailSend(principal.userId());
		Accounts.Profile updated = accounts.setEmail(principal.userId(), body.email());
		String code = verification.issueCode(principal.userId(), updated.email(),
				EmailVerificationService.PURPOSE_VERIFY_EMAIL);
		mailService.sendVerificationOtp(updated.email(), updated.displayName(), code);
		audit.emailUpdated(principal.userId());
		return updated;
	}

	@DeleteMapping("/email")
	Accounts.Profile removeEmail(@AuthenticationPrincipal Sessions.Principal principal) {
		Accounts.Profile updated = accounts.removeEmail(principal.userId());
		audit.emailUpdated(principal.userId());
		return updated;
	}

	@PostMapping("/email/resend")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void resendEmailCode(@AuthenticationPrincipal Sessions.Principal principal) {
		enforceEmailSend(principal.userId());
		Accounts.Profile current = accounts.profile(principal.userId());
		if (current.email() == null || current.email().isBlank()) {
			throw ApiProblem.field("email", "Add an email address first.");
		}
		if (current.emailVerified()) {
			return;
		}
		String code = verification.issueCode(principal.userId(), current.email(),
				EmailVerificationService.PURPOSE_VERIFY_EMAIL);
		mailService.sendVerificationOtp(current.email(), current.displayName(), code);
	}

	@PostMapping(path = "/email/verify", consumes = "application/json")
	Accounts.Profile verifyEmail(@AuthenticationPrincipal Sessions.Principal principal, @RequestBody EmailVerify body) {
		rateLimiter.enforceHttp(
				"veil:email:verify:user:" + principal.userId(),
				rateLimitProperties.getEmailVerify(),
				Duration.ofMinutes(1),
				true,
				"email_verify",
				principal.userId().toString());
		Accounts.Profile current = accounts.profile(principal.userId());
		if (current.email() == null || current.email().isBlank()) {
			throw ApiProblem.field("email", "Add an email address first.");
		}
		if (current.emailVerified()) {
			return current;
		}
		verification.verifyCode(principal.userId(), current.email(),
				EmailVerificationService.PURPOSE_VERIFY_EMAIL, body.code());
		Accounts.Profile updated = accounts.markEmailVerified(principal.userId(), current.email());
		audit.emailVerified(principal.userId());
		return updated;
	}

	@PatchMapping(path = "/email/alerts", consumes = "application/json")
	Accounts.Profile setSecurityAlerts(@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody EmailAlertsUpdate body) {
		if (body.enabled() == null) {
			throw ApiProblem.field("enabled", "Specify whether security alerts are enabled.");
		}
		return accounts.setSecurityAlertsEnabled(principal.userId(), body.enabled());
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

	@GetMapping(path = "/banner", produces = "image/png")
	byte[] banner(@AuthenticationPrincipal Sessions.Principal principal) {
		return banners.get(principal.userId());
	}

	@PutMapping(path = "/banner", consumes = "multipart/form-data")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void uploadBanner(@AuthenticationPrincipal Sessions.Principal principal, @RequestParam MultipartFile file) {
		banners.put(principal.userId(), file);
	}

	@DeleteMapping("/banner")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void removeBanner(@AuthenticationPrincipal Sessions.Principal principal) {
		banners.delete(principal.userId());
	}

	private void enforceEmailSend(java.util.UUID userId) {
		rateLimiter.enforceHttp(
				"veil:email:send:user:" + userId,
				rateLimitProperties.getEmailSend(),
				Duration.ofMinutes(1),
				true,
				"email_send",
				userId.toString());
	}
}
