package dev.phongng.veil.api;

import java.util.Map;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.ErrorResponseException;

public class ApiProblem extends ErrorResponseException {
	private final HttpHeaders headers = new HttpHeaders();

	@Override
	public HttpHeaders getHeaders() {
		return headers;
	}
	public ApiProblem(HttpStatus status, String code, String detail) {
		super(status, ProblemDetail.forStatusAndDetail(status, detail), null);
		getBody().setProperty("code", code);
	}

	public static ApiProblem field(String field, String detail) {
		var problem = new ApiProblem(HttpStatus.BAD_REQUEST, "validation_failed", detail);
		problem.getBody().setProperty("errors", Map.of(field, detail));
		return problem;
	}

	public static ApiProblem unauthorized() {
		return new ApiProblem(HttpStatus.UNAUTHORIZED, "unauthorized", "Authentication is missing or invalid.");
	}

	public static ApiProblem usernameTaken() {
		return new ApiProblem(HttpStatus.CONFLICT, "username_taken", "This username is already in use.");
	}

	public static ApiProblem missing() {
		return new ApiProblem(HttpStatus.NOT_FOUND, "not_found", "Resource not found.");
	}
}
