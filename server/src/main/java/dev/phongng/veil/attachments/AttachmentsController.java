package dev.phongng.veil.attachments;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.UUID;

import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import dev.phongng.veil.auth.Sessions;
import dev.phongng.veil.security.RateLimitProperties;
import dev.phongng.veil.security.RateLimiter;

@RestController
@RequestMapping("/api/v1")
class AttachmentsController {
	private final AttachmentService attachments;
	private final RateLimiter rateLimiter;
	private final RateLimitProperties rateLimitProperties;

	AttachmentsController(AttachmentService attachments, RateLimiter rateLimiter,
			RateLimitProperties rateLimitProperties) {
		this.attachments = attachments;
		this.rateLimiter = rateLimiter;
		this.rateLimitProperties = rateLimitProperties;
	}

	@PostMapping(path = "/conversations/{conversationId}/attachments", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	@ResponseStatus(HttpStatus.CREATED)
	AttachmentService.AttachmentView upload(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestParam("file") MultipartFile file) {
		rateLimiter.enforceHttp(
				"veil:rl:attachment:user:" + principal.userId(),
				rateLimitProperties.getAttachmentUpload(),
				Duration.ofMinutes(1),
				false,
				"attachment_upload",
				principal.userId().toString());
		return attachments.upload(principal.userId(), conversationId, file);
	}

	@GetMapping("/attachments/{attachmentId}")
	ResponseEntity<Resource> download(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID attachmentId,
			@RequestParam(defaultValue = "false") boolean download) {
		AttachmentService.DownloadResult result = attachments.download(principal.userId(), attachmentId);
		AttachmentService.AttachmentView view = result.view();
		boolean inline = view.image() && !download;
		ContentDisposition disposition = (inline ? ContentDisposition.inline() : ContentDisposition.attachment())
				.filename(view.filename(), StandardCharsets.UTF_8)
				.build();

		return ResponseEntity.ok()
				.contentType(MediaType.parseMediaType(view.contentType()))
				.contentLength(view.sizeBytes())
				.header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
				.header("X-Content-Type-Options", "nosniff")
				.header("Content-Security-Policy", "default-src 'none'")
				.body(result.resource());
	}
}
