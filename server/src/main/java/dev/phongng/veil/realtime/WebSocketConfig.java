package dev.phongng.veil.realtime;

import jakarta.websocket.server.ServerContainer;

import org.springframework.boot.web.servlet.ServletContextInitializer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

@Configuration
@EnableWebSocket
class WebSocketConfig implements WebSocketConfigurer {
	private final VeilWebSocketHandler handler;
	private final WsHandshakeInterceptor handshakeInterceptor;

	WebSocketConfig(VeilWebSocketHandler handler, WsHandshakeInterceptor handshakeInterceptor) {
		this.handler = handler;
		this.handshakeInterceptor = handshakeInterceptor;
	}

	@Override
	public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
		registry.addHandler(handler, "/api/v1/ws")
				.addInterceptors(handshakeInterceptor)
				.setAllowedOriginPatterns("*");
	}

	@Bean
	ServletContextInitializer webSocketContainerInitializer() {
		return servletContext -> {
			if (servletContext.getAttribute(ServerContainer.class.getName()) instanceof ServerContainer container) {
				container.setDefaultMaxTextMessageBufferSize(131_072);
				container.setDefaultMaxSessionIdleTimeout(90_000L);
			}
		};
	}
}
