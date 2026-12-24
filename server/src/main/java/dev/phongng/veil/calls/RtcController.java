package dev.phongng.veil.calls;

import java.time.Duration;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;
import dev.phongng.veil.security.RateLimitProperties;
import dev.phongng.veil.security.RateLimiter;

@RestController
@RequestMapping("/api/v1/rtc")
class RtcController {
	private final RtcIceServerService iceServers;
	private final RateLimiter rateLimiter;
	private final RateLimitProperties rateLimitProperties;

	RtcController(RtcIceServerService iceServers, RateLimiter rateLimiter,
			RateLimitProperties rateLimitProperties) {
		this.iceServers = iceServers;
		this.rateLimiter = rateLimiter;
		this.rateLimitProperties = rateLimitProperties;
	}

	@GetMapping("/ice-servers")
	RtcIceServerService.IceServersResponse iceServers(@AuthenticationPrincipal Sessions.Principal principal) {
		rateLimiter.enforceHttp(
				"veil:rl:ice:user:" + principal.userId(),
				rateLimitProperties.getIceServers(),
				Duration.ofMinutes(1),
				false,
				"ice_servers",
				principal.userId().toString());
		return iceServers.iceServersFor(principal.userId());
	}
}
