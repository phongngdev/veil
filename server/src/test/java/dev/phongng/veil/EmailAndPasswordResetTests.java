package dev.phongng.veil;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import dev.phongng.veil.mail.MailTransport;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(properties = {
		"veil.mail.enabled=false",
		"veil.mail.max-otp-attempts=3",
		"veil.rate-limit.email-send=20",
		"veil.rate-limit.email-verify=20",
		"veil.rate-limit.password-forgot-ip=20",
		"veil.rate-limit.password-forgot-email=20",
		"veil.rate-limit.password-reset=20"
})
@AutoConfigureMockMvc
class EmailAndPasswordResetTests {
	private static final String PASSWORD = "correct horse battery staple";
	private static final String NEW_PASSWORD = "a brand new very strong password";
	private static final Pattern OTP_PATTERN = Pattern.compile("\\b(\\d{6})\\b");

	record SentMail(String to, String subject, String body) {}

	@TestConfiguration
	static class RecordingMailConfig {
		@Bean
		@Primary
		RecordingMailTransport recordingMailTransport() {
			return new RecordingMailTransport();
		}
	}

	static class RecordingMailTransport implements MailTransport {
		final BlockingQueue<SentMail> messages = new LinkedBlockingQueue<>();

		@Override
		public void send(String to, String subject, String body) {
			messages.add(new SentMail(to, subject, body));
		}

		void clear() {
			messages.clear();
		}

		SentMail awaitFor(String to, String subjectContains) throws InterruptedException {
			long deadline = System.currentTimeMillis() + 5_000L;
			while (System.currentTimeMillis() < deadline) {
				long remaining = Math.max(1L, deadline - System.currentTimeMillis());
				SentMail mail = messages.poll(remaining, TimeUnit.MILLISECONDS);
				if (mail == null) {
					return null;
				}
				if (to.equalsIgnoreCase(mail.to()) && mail.subject().contains(subjectContains)) {
					return mail;
				}
			}
			return null;
		}
	}

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private ObjectMapper json;

	@Autowired
	private JdbcClient db;

	@Autowired
	private RecordingMailTransport mailTransport;

	private final List<UUID> createdUserIds = new ArrayList<>();

	@BeforeEach
	void resetMail() {
		mailTransport.clear();
	}

	@AfterEach
	void cleanUpUsers() {
		for (UUID userId : createdUserIds) {
			db.sql("DELETE FROM users WHERE id = ?").param(userId).update();
		}
		createdUserIds.clear();
	}

	@Test
	void registerWithOptionalEmailVerifyAndRejectDuplicates() throws Exception {
		String email = uniqueEmail();
		String username = uniqueUsername();

		MvcResult reg = mockMvc.perform(post("/api/v1/auth/register")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", username,
						"password", PASSWORD,
						"displayName", "Alice",
						"email", email.toUpperCase()))))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.email").value(email))
				.andExpect(jsonPath("$.emailVerified").value(false))
				.andExpect(jsonPath("$.securityAlertsEnabled").value(true))
				.andReturn();
		createdUserIds.add(UUID.fromString(json.readTree(reg.getResponse().getContentAsString()).get("id").asString()));

		SentMail otpMail = mailTransport.awaitFor(email, "Verify");
		assertThat(otpMail).isNotNull();
		String otp = extractOtp(otpMail.body());

		// Duplicate email rejected with 409
		mockMvc.perform(post("/api/v1/auth/register")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", uniqueUsername(),
						"password", PASSWORD,
						"displayName", "Bob",
						"email", email))))
				.andExpect(status().isConflict())
				.andExpect(jsonPath("$.code").value("email_taken"));

		String token = login(username, PASSWORD, "Laptop", "web").get("accessToken").asString();

		// Wrong OTP rejected
		mockMvc.perform(post("/api/v1/users/me/email/verify")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("code", otp.equals("000000") ? "111111" : "000000"))))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("invalid_verification_code"));

		// Valid OTP marks verified
		mockMvc.perform(post("/api/v1/users/me/email/verify")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("code", otp))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.emailVerified").value(true));
	}

	@Test
	void setEmailLockoutAfterMaxAttemptsResendAndRemove() throws Exception {
		String username = uniqueUsername();
		registerUser(username, "Alice", null);
		String token = login(username, PASSWORD, "Laptop", "web").get("accessToken").asString();
		String email = uniqueEmail();

		mockMvc.perform(put("/api/v1/users/me/email")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("email", email))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.email").value(email))
				.andExpect(jsonPath("$.emailVerified").value(false));

		SentMail first = mailTransport.awaitFor(email, "Verify");
		assertThat(first).isNotNull();
		String firstOtp = extractOtp(first.body());
		String wrongOtp = firstOtp.equals("000000") ? "111111" : "000000";

		// Exhaust max-otp-attempts=3
		for (int i = 0; i < 3; i++) {
			mockMvc.perform(post("/api/v1/users/me/email/verify")
					.header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
					.contentType(MediaType.APPLICATION_JSON)
					.content(json.writeValueAsString(Map.of("code", wrongOtp))))
					.andExpect(status().isBadRequest());
		}

		// Even the right OTP is now rejected because it was locked out
		mockMvc.perform(post("/api/v1/users/me/email/verify")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("code", firstOtp))))
				.andExpect(status().isBadRequest());

		// Resend issues a fresh code that works
		mockMvc.perform(post("/api/v1/users/me/email/resend")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
				.andExpect(status().isNoContent());
		SentMail resent = mailTransport.awaitFor(email, "Verify");
		assertThat(resent).isNotNull();
		String resentOtp = extractOtp(resent.body());

		mockMvc.perform(post("/api/v1/users/me/email/verify")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("code", resentOtp))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.emailVerified").value(true));

		// Remove email clears both email and verified status
		mockMvc.perform(delete("/api/v1/users/me/email")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.email").doesNotExist())
				.andExpect(jsonPath("$.emailVerified").value(false));
	}

	@Test
	void forgotAndResetPasswordAntiEnumerationAndSessionRevocation() throws Exception {
		String unknownEmail = uniqueEmail();
		mockMvc.perform(post("/api/v1/auth/password/forgot")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("email", unknownEmail))))
				.andExpect(status().isNoContent());
		assertThat(mailTransport.messages.poll(300, TimeUnit.MILLISECONDS)).isNull();

		// Unverified email also gets 204 and no mail
		String username = uniqueUsername();
		String email = uniqueEmail();
		registerUser(username, "Alice", email);
		mailTransport.clear();

		mockMvc.perform(post("/api/v1/auth/password/forgot")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("email", email))))
				.andExpect(status().isNoContent());
		assertThat(mailTransport.messages.poll(300, TimeUnit.MILLISECONDS)).isNull();

		// Verify email and create active session
		String token = login(username, PASSWORD, "Work Laptop", "desktop").get("accessToken").asString();
		mockMvc.perform(post("/api/v1/users/me/email/resend")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
				.andExpect(status().isNoContent());
		String verifyOtp = extractOtp(mailTransport.awaitFor(email, "Verify").body());
		mockMvc.perform(post("/api/v1/users/me/email/verify")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("code", verifyOtp))))
				.andExpect(status().isOk());
		mailTransport.clear();

		// Forgot password sends OTP
		mockMvc.perform(post("/api/v1/auth/password/forgot")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("email", email))))
				.andExpect(status().isNoContent());
		SentMail resetMail = mailTransport.awaitFor(email, "Password reset");
		assertThat(resetMail).isNotNull();
		String resetOtp = extractOtp(resetMail.body());

		// Short password fails validation without consuming OTP
		mockMvc.perform(post("/api/v1/auth/password/reset")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"email", email,
						"code", resetOtp,
						"newPassword", "short"))))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("validation_failed"));

		// Valid reset succeeds and revokes all sessions
		mockMvc.perform(post("/api/v1/auth/password/reset")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"email", email,
						"code", resetOtp,
						"newPassword", NEW_PASSWORD))))
				.andExpect(status().isNoContent());

		mockMvc.perform(get("/api/v1/users/me")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
				.andExpect(status().isUnauthorized());

		mockMvc.perform(post("/api/v1/auth/native/login")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("username", username, "password", PASSWORD))))
				.andExpect(status().isUnauthorized());

		assertThat(mailTransport.awaitFor(email, "reset")).isNotNull();

		mockMvc.perform(post("/api/v1/auth/native/login")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("username", username, "password", NEW_PASSWORD))))
				.andExpect(status().isOk());
	}

	@Test
	void securityAlertsOnNewDeviceAndPasswordChangeRespectPreference() throws Exception {
		String username = uniqueUsername();
		String email = uniqueEmail();
		registerUser(username, "Alice", email);
		String otp = extractOtp(mailTransport.awaitFor(email, "Verify").body());

		String token1 = login(username, PASSWORD, "Work Laptop", "desktop").get("accessToken").asString();
		mockMvc.perform(post("/api/v1/users/me/email/verify")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token1)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("code", otp))))
				.andExpect(status().isOk());
		mailTransport.clear();

		// New platform/device triggers alert
		login(username, PASSWORD, "Pixel 9", "android");
		assertThat(mailTransport.awaitFor(email, "New sign-in")).isNotNull();

		// Password change triggers alert
		mockMvc.perform(post("/api/v1/auth/password")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token1)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"currentPassword", PASSWORD,
						"newPassword", NEW_PASSWORD))))
				.andExpect(status().isNoContent());
		assertThat(mailTransport.awaitFor(email, "password was changed")).isNotNull();

		// Disable security alerts -> new device sends no alert
		mockMvc.perform(patch("/api/v1/users/me/email/alerts")
				.header(HttpHeaders.AUTHORIZATION, "Bearer " + token1)
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("enabled", false))))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.securityAlertsEnabled").value(false));
		mailTransport.clear();

		login(username, NEW_PASSWORD, "iPad Air", "ios");
		assertThat(mailTransport.messages.poll(300, TimeUnit.MILLISECONDS)).isNull();
	}

	private void registerUser(String username, String displayName, String email) throws Exception {
		var payload = email == null
				? Map.of("username", username, "password", PASSWORD, "displayName", displayName)
				: Map.of("username", username, "password", PASSWORD, "displayName", displayName, "email", email);
		MvcResult reg = mockMvc.perform(post("/api/v1/auth/register")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(payload)))
				.andExpect(status().isCreated())
				.andReturn();
		createdUserIds.add(UUID.fromString(json.readTree(reg.getResponse().getContentAsString()).get("id").asString()));
	}

	private JsonNode login(String username, String password, String deviceName, String platform) throws Exception {
		MvcResult res = mockMvc.perform(post("/api/v1/auth/native/login")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of(
						"username", username,
						"password", password,
						"deviceName", deviceName,
						"platform", platform))))
				.andExpect(status().isOk())
				.andReturn();
		return json.readTree(res.getResponse().getContentAsString());
	}

	private static String extractOtp(String body) {
		Matcher matcher = OTP_PATTERN.matcher(body);
		assertThat(matcher.find()).as("Expected 6-digit OTP in email body: %s", body).isTrue();
		return matcher.group(1);
	}

	private static String uniqueUsername() {
		return "e_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
	}

	private static String uniqueEmail() {
		return "veil+" + UUID.randomUUID().toString().replace("-", "").substring(0, 12) + "@example.test";
	}
}
