package dev.phongng.veil.realtime;

import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.util.UriComponentsBuilder;

import dev.phongng.veil.auth.Sessions;

@Component
class WsHandshakeInterceptor implements HandshakeInterceptor {
	static final String ATTR_PRINCIPAL = "veil.principal";
	static final String ATTR_CONNECTION_ID = "veil.connectionId";

	private final WsTicketService tickets;
	private final String webOrigin;

	WsHandshakeInterceptor(WsTicketService tickets,
			@Value("${veil.auth.web-origin:http://localhost:4200}") String webOrigin) {
		this.tickets = tickets;
		this.webOrigin = webOrigin;
	}

	@Override
	public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
			WebSocketHandler wsHandler, Map<String, Object> attributes) {
		String origin = request.getHeaders().getOrigin();
		if (origin != null && !webOrigin.equals(origin)) {
			response.setStatusCode(HttpStatus.FORBIDDEN);
			return false;
		}
		String ticket = UriComponentsBuilder.fromUri(request.getURI())
				.build()
				.getQueryParams()
				.getFirst("ticket");
		var principal = tickets.consume(ticket);
		if (principal.isEmpty()) {
			response.setStatusCode(HttpStatus.UNAUTHORIZED);
			return false;
		}
		Sessions.Principal p = principal.get();
		attributes.put(ATTR_PRINCIPAL, p);
		attributes.put(ATTR_CONNECTION_ID, UUID.randomUUID());
		return true;
	}

	@Override
	public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
			WebSocketHandler wsHandler, Exception exception) {
	}
}
