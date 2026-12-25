package dev.phongng.veil.mail;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Component
@ConfigurationProperties(prefix = "veil.mail")
public class MailProperties {
	private boolean enabled = false;
	private String from = "";
	private Duration otpTtl = Duration.ofMinutes(10);
	private int maxOtpAttempts = 5;

	public boolean isEnabled() {
		return enabled;
	}

	public void setEnabled(boolean enabled) {
		this.enabled = enabled;
	}

	public String getFrom() {
		return stripQuotes(from);
	}

	public void setFrom(String from) {
		this.from = stripQuotes(from);
	}

	public Duration getOtpTtl() {
		return otpTtl;
	}

	public void setOtpTtl(Duration otpTtl) {
		this.otpTtl = otpTtl;
	}

	public int getMaxOtpAttempts() {
		return maxOtpAttempts;
	}

	public void setMaxOtpAttempts(int maxOtpAttempts) {
		this.maxOtpAttempts = maxOtpAttempts;
	}

	public static String stripQuotes(String value) {
		if (value == null) {
			return "";
		}
		String trimmed = value.strip();
		if (trimmed.length() >= 2) {
			char first = trimmed.charAt(0);
			char last = trimmed.charAt(trimmed.length() - 1);
			if ((first == '"' && last == '"') || (first == '\'' && last == '\'')) {
				return trimmed.substring(1, trimmed.length() - 1).strip();
			}
		}
		return trimmed;
	}
}
