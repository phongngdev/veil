package dev.phongng.veil.calls;

import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.annotation.JsonInclude;

@Service
public class RtcIceServerService {
	private static final String HMAC_ALGORITHM = "HmacSHA1";

	private final List<String> stunUrls;
	private final List<String> turnUrls;
	private final String turnSharedSecret;
	private final Duration credentialTtl;
	private final Clock clock;

	public RtcIceServerService(
			@Value("${veil.rtc.stun-urls:stun:localhost:3478}") String stunUrls,
			@Value("${veil.rtc.turn-urls:}") String turnUrls,
			@Value("${veil.rtc.turn-shared-secret:}") String turnSharedSecret,
			@Value("${veil.rtc.turn-credential-ttl:PT1H}") Duration credentialTtl,
			Clock clock) {
		this.stunUrls = parseUrls(stunUrls);
		this.turnUrls = parseUrls(turnUrls);
		this.turnSharedSecret = turnSharedSecret == null ? "" : turnSharedSecret.trim();
		this.credentialTtl = credentialTtl == null || credentialTtl.isNegative() || credentialTtl.isZero()
				? Duration.ofHours(1)
				: credentialTtl;
		this.clock = clock;
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	public record IceServerEntry(List<String> urls, String username, String credential) {}

	public record IceServersResponse(List<IceServerEntry> iceServers, long ttlSeconds) {}

	public IceServersResponse iceServersFor(UUID userId) {
		List<IceServerEntry> entries = new ArrayList<>();
		if (!stunUrls.isEmpty()) {
			entries.add(new IceServerEntry(stunUrls, null, null));
		}
		if (!turnUrls.isEmpty() && !turnSharedSecret.isEmpty()) {
			long expiryEpoch = clock.instant().plus(credentialTtl).getEpochSecond();
			String username = expiryEpoch + ":" + userId;
			String credential = signTurnCredential(turnSharedSecret, username);
			entries.add(new IceServerEntry(turnUrls, username, credential));
		}
		return new IceServersResponse(entries, credentialTtl.toSeconds());
	}

	static String signTurnCredential(String secret, String username) {
		try {
			Mac mac = Mac.getInstance(HMAC_ALGORITHM);
			mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), HMAC_ALGORITHM));
			byte[] digest = mac.doFinal(username.getBytes(StandardCharsets.UTF_8));
			return Base64.getEncoder().encodeToString(digest);
		}
		catch (NoSuchAlgorithmException | InvalidKeyException ex) {
			throw new IllegalStateException("Unable to sign TURN credential", ex);
		}
	}

	private static List<String> parseUrls(String raw) {
		if (raw == null || raw.isBlank()) {
			return List.of();
		}
		return Arrays.stream(raw.split(","))
				.map(String::trim)
				.filter(s -> !s.isEmpty())
				.toList();
	}
}
