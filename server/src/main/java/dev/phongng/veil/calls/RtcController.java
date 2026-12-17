package dev.phongng.veil.calls;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1/rtc")
class RtcController {
	private final RtcIceServerService iceServers;

	RtcController(RtcIceServerService iceServers) {
		this.iceServers = iceServers;
	}

	@GetMapping("/ice-servers")
	RtcIceServerService.IceServersResponse iceServers(@AuthenticationPrincipal Sessions.Principal principal) {
		return iceServers.iceServersFor(principal.userId());
	}
}
