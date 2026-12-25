package dev.phongng.veil.mail;

public interface MailTransport {
	void send(String to, String subject, String body);
}
