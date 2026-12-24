package dev.phongng.veil.api;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

@RestControllerAdvice
class RequestProblems {
	@ExceptionHandler(MaxUploadSizeExceededException.class)
	@ResponseStatus(HttpStatus.CONTENT_TOO_LARGE)
	ProblemDetail tooLarge(HttpServletRequest request) {
		String uri = request.getRequestURI();
		if (uri != null && uri.endsWith("/avatar")) {
			return new ApiProblem(HttpStatus.CONTENT_TOO_LARGE, "avatar_too_large",
					"Choose an image up to 2 MiB.").getBody();
		}
		return new ApiProblem(HttpStatus.CONTENT_TOO_LARGE, "payload_too_large",
				"Uploaded file exceeds the maximum allowed size.").getBody();
	}
}
