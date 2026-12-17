package dev.phongng.veil.calls;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;

class RtcIceServersTests {
	private static final Clock FIXED_CLOCK = Clock.fixed(Instant.parse("2026-12-17T00:00:00Z"), ZoneOffset.UTC);

	@Test
	void generatesStunAndEphemeralHmacTurnCredentials() {
		var service = new RtcIceServerService(
				"stun:localhost:3478",
				"turn:localhost:3478?transport=udp,turn:localhost:3478?transport=tcp",
				"veil_dev_turn_secret",
				Duration.ofHours(1),
				FIXED_CLOCK);

		UUID userId = UUID.fromString("11111111-1111-1111-1111-111111111111");
		RtcIceServerService.IceServersResponse response = service.iceServersFor(userId);

		assertEquals(3600L, response.ttlSeconds());
		assertEquals(2, response.iceServers().size());

		RtcIceServerService.IceServerEntry stun = response.iceServers().get(0);
		assertEquals(List.of("stun:localhost:3478"), stun.urls());
		assertNull(stun.username());
		assertNull(stun.credential());

		RtcIceServerService.IceServerEntry turn = response.iceServers().get(1);
		assertEquals(List.of("turn:localhost:3478?transport=udp", "turn:localhost:3478?transport=tcp"),
				turn.urls());
		long expectedExpiry = Instant.parse("2026-12-17T01:00:00Z").getEpochSecond();
		String expectedUsername = expectedExpiry + ":" + userId;
		assertEquals(expectedUsername, turn.username());
		assertEquals(RtcIceServerService.signTurnCredential("veil_dev_turn_secret", expectedUsername),
				turn.credential());
	}

	@Test
	void omitsTurnWhenSecretOrUrlsAreBlank() {
		var service = new RtcIceServerService(
				"stun:localhost:3478",
				"turn:localhost:3478",
				"",
				Duration.ofMinutes(30),
				FIXED_CLOCK);

		RtcIceServerService.IceServersResponse response = service.iceServersFor(UUID.randomUUID());

		assertEquals(1800L, response.ttlSeconds());
		assertEquals(1, response.iceServers().size());
		assertEquals(List.of("stun:localhost:3478"), response.iceServers().getFirst().urls());
	}
}
