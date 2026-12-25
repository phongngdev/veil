package dev.phongng.veil.mail;

import jakarta.annotation.PostConstruct;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Component;

@Component
public class SmtpMailTransport implements MailTransport {
	private static final Logger LOG = LoggerFactory.getLogger(SmtpMailTransport.class);

	private final MailProperties properties;
	private final JavaMailSender mailSender;

	public SmtpMailTransport(MailProperties properties, ObjectProvider<JavaMailSender> mailSenderProvider) {
		this.properties = properties;
		this.mailSender = mailSenderProvider.getIfAvailable();
	}

	@PostConstruct
	void sanitizeCredentials() {
		if (mailSender instanceof JavaMailSenderImpl impl) {
			if (impl.getUsername() != null) {
				impl.setUsername(MailProperties.stripQuotes(impl.getUsername()));
			}
			if (impl.getPassword() != null) {
				impl.setPassword(MailProperties.stripQuotes(impl.getPassword()));
			}
		}
	}

	@Override
	public void send(String to, String subject, String body) {
		if (properties.isEnabled() && mailSender instanceof JavaMailSenderImpl impl
				&& hasText(impl.getUsername()) && hasText(impl.getPassword())) {
			SimpleMailMessage message = new SimpleMailMessage();
			String from = MailProperties.stripQuotes(properties.getFrom());
			message.setFrom(hasText(from) ? from : impl.getUsername());
			message.setTo(to);
			message.setSubject(subject);
			message.setText(body);
			mailSender.send(message);
			LOG.info("Sent email via SMTP to={} subject={}", to, subject);
			return;
		}
		if (properties.isEnabled()) {
			LOG.warn("veil.mail.enabled=true but SMTP credentials are missing; falling back to console log.");
		}
		LOG.info("[DEV MAIL FALLBACK] to={} subject={} body=\n{}", to, subject, body);
	}

	private static boolean hasText(String value) {
		return value != null && !value.isBlank();
	}
}
