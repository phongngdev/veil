package dev.phongng.veil.realtime;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1/ws")
class WsTicketController {
	private final WsTicketService tickets;

	WsTicketController(WsTicketService tickets) {
		this.tickets = tickets;
	}

	@PostMapping("/ticket")
	WsTicketService.TicketView issue(@AuthenticationPrincipal Sessions.Principal principal) {
		return tickets.issue(principal);
	}
}
