package dev.phongng.veil.auth;

import java.time.Clock;
import java.util.List;
import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.annotation.web.configurers.HeadersConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.DelegatingPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.crypto.password.Pbkdf2PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration
@EnableScheduling
class SecurityConfiguration {
	@Bean
	Clock clock() {
		return Clock.systemUTC();
	}

	@Bean
	PasswordEncoder passwordEncoder() {
		var encoder = new Pbkdf2PasswordEncoder("", 16, 600_000,
				Pbkdf2PasswordEncoder.SecretKeyFactoryAlgorithm.PBKDF2WithHmacSHA256);
		return new DelegatingPasswordEncoder("veil-pbkdf2-v1", Map.of("veil-pbkdf2-v1", encoder));
	}

	@Bean
	SecurityFilterChain apiSecurity(HttpSecurity http, Sessions sessions,
			@Value("${veil.auth.secure-cookies:true}") boolean secureCookies) throws Exception {
		var csrf = CookieCsrfTokenRepository.withHttpOnlyFalse();
		csrf.setCookieCustomizer(cookie -> cookie.secure(secureCookies).sameSite("Strict").path("/"));
		return http
				.headers(headers -> headers
						.contentTypeOptions(Customizer.withDefaults())
						.frameOptions(HeadersConfigurer.FrameOptionsConfig::deny)
						.referrerPolicy(referrer -> referrer
								.policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.NO_REFERRER))
						.permissionsPolicyHeader(permissions -> permissions
								.policy("camera=(), microphone=(), geolocation=()"))
						.cacheControl(Customizer.withDefaults()))
				.sessionManagement(config -> config.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
				.formLogin(AbstractHttpConfigurer::disable)
				.httpBasic(AbstractHttpConfigurer::disable)
				.logout(AbstractHttpConfigurer::disable)
				.requestCache(AbstractHttpConfigurer::disable)
				.csrf(config -> config.csrfTokenRepository(csrf)
						.csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())
						.requireCsrfProtectionMatcher(request -> "POST".equals(request.getMethod())
								&& request.getRequestURI().startsWith(request.getContextPath() + "/api/v1/auth/web/")))
				.authorizeHttpRequests(config -> config
						.requestMatchers(HttpMethod.GET, "/api/v1/health", "/api/v1/auth/web/csrf", "/api/v1/ws").permitAll()
						.requestMatchers(HttpMethod.POST, "/api/v1/auth/register",
								"/api/v1/auth/password/forgot", "/api/v1/auth/password/reset",
								"/api/v1/auth/web/login", "/api/v1/auth/web/refresh", "/api/v1/auth/web/logout",
								"/api/v1/auth/native/login", "/api/v1/auth/native/refresh", "/api/v1/auth/native/logout").permitAll()
						.anyRequest().authenticated())
				.exceptionHandling(config -> config.authenticationEntryPoint((req, res, ex) ->
						writeProblem(res, 401, "unauthorized", "Authentication is missing or invalid."))
						.accessDeniedHandler((req, res, ex) ->
								writeProblem(res, 403, "forbidden", "Request is forbidden.")))
				.addFilterBefore(new OncePerRequestFilter() {
					@Override
					protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
							jakarta.servlet.FilterChain chain) throws java.io.IOException, jakarta.servlet.ServletException {
						String authorization = request.getHeader("Authorization");
						if (authorization != null && authorization.regionMatches(true, 0, "Bearer ", 0, 7)) {
							sessions.authenticate(authorization.substring(7)).ifPresent(principal ->
									SecurityContextHolder.getContext().setAuthentication(
											new UsernamePasswordAuthenticationToken(principal, null, List.of())));
						}
						chain.doFilter(request, response);
					}
				}, AnonymousAuthenticationFilter.class)
				.build();
	}

	private static void writeProblem(HttpServletResponse response, int status, String code, String detail)
			throws java.io.IOException {
		response.setStatus(status);
		response.setContentType("application/problem+json");
		response.getWriter().write("""
				{"type":"about:blank","status":%d,"code":"%s","detail":"%s"}
				""".formatted(status, code, detail));
	}
}
