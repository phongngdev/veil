package dev.phongng.veil.mail;

import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

@Service
public class MailService {
	private static final Logger LOG = LoggerFactory.getLogger(MailService.class);
	private static final DateTimeFormatter TIME_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss 'UTC'X");

	private final MailTransport transport;
	private final MailProperties properties;
	private final Executor executor;

	@Autowired
	public MailService(MailTransport transport, MailProperties properties) {
		this(transport, properties, Executors.newVirtualThreadPerTaskExecutor());
	}

	public MailService(MailTransport transport, MailProperties properties, Executor executor) {
		this.transport = transport;
		this.properties = properties;
		this.executor = executor;
	}

	public void sendVerificationOtp(String email, String displayName, String code) {
		long minutes = Math.max(1L, properties.getOtpTtl().toMinutes());
		String name = safeName(displayName);
		String subject = "Veil — Verify your email address";
		String body = """
				Hi %s,

				Your Veil email verification code is: %s

				This code expires in %d minutes. If you did not add this email to a Veil account, you can ignore this message.
				""".formatted(name, code, minutes);
		dispatch(email, subject, body);
	}

	public void sendPasswordResetOtp(String email, String displayName, String code) {
		long minutes = Math.max(1L, properties.getOtpTtl().toMinutes());
		String name = safeName(displayName);
		String subject = "Veil — Password reset code";
		String body = """
				Hi %s,

				Your Veil password reset code is: %s

				This code expires in %d minutes. If you did not request a password reset, you can safely ignore this message and your password will remain unchanged.
				""".formatted(name, code, minutes);
		dispatch(email, subject, body);
	}

	public void sendNewDeviceAlert(String email, String displayName, String deviceName, String platform,
			String ipAddress, OffsetDateTime timestamp) {
		String name = safeName(displayName);
		String subject = "Veil — New sign-in detected";
		String when = timestamp != null ? TIME_FORMAT.format(timestamp) : "just now";
		String body = """
				Hi %s,

				A new sign-in to your Veil account was detected:

				- Device: %s
				- Platform: %s
				- IP address: %s
				- Time: %s

				If this was you, no action is needed. If not, open Veil Settings -> Sessions to revoke this device and change your password immediately.
				""".formatted(name, fallback(deviceName, "Unknown device"),
				fallback(platform, "unknown"), fallback(ipAddress, "unknown"), when);
		dispatch(email, subject, body);
	}

	public void sendPasswordChangedAlert(String email, String displayName, OffsetDateTime timestamp, boolean wasReset) {
		String name = safeName(displayName);
		String subject = wasReset ? "Veil — Your password was reset" : "Veil — Your password was changed";
		String when = timestamp != null ? TIME_FORMAT.format(timestamp) : "just now";
		String detail = wasReset
				? "Your Veil password was reset using a verified email code and all active sessions were signed out."
				: "Your Veil password was changed and all other active sessions were signed out.";
		String body = """
				Hi %s,

				%s

				Time: %s

				If you did not make this change, please secure your account and email immediately.
				""".formatted(name, detail, when);
		dispatch(email, subject, body);
	}

	private void dispatch(String to, String subject, String body) {
		if (to == null || to.isBlank()) {
			return;
		}
		executor.execute(() -> {
			try {
				transport.send(to, subject, body);
			}
			catch (RuntimeException ex) {
				LOG.warn("Failed to send email to={} subject={}: {}", to, subject, ex.getMessage());
			}
		});
	}

	private static String safeName(String displayName) {
		return displayName == null || displayName.isBlank() ? "there" : displayName.strip();
	}

	private static String fallback(String value, String defaultValue) {
		return value == null || value.isBlank() ? defaultValue : value.strip();
	}
}
