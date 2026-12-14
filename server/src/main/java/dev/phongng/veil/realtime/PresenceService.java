package dev.phongng.veil.realtime;

import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.data.redis.core.ReactiveHashOperations;
import org.springframework.data.redis.core.ReactiveStringRedisTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import reactor.core.publisher.Flux;

@Service
public class PresenceService {
	private static final Duration REDIS_TIMEOUT = Duration.ofSeconds(2);
	private static final Duration ENTRY_TTL = Duration.ofSeconds(65);
	private static final Duration KEY_TTL = Duration.ofSeconds(90);
	private static final String KEY_PREFIX = "veil:presence:user:";

	private final ReactiveStringRedisTemplate redis;
	private final JdbcClient db;
	private final Clock clock;

	public PresenceService(ReactiveStringRedisTemplate redis, JdbcClient db, Clock clock) {
		this.redis = redis;
		this.db = db;
		this.clock = clock;
	}

	public boolean connect(UUID userId, UUID connectionId) {
		String key = KEY_PREFIX + userId;
		String field = connectionId.toString();
		long now = clock.millis();
		long expireAt = now + ENTRY_TTL.toMillis();
		try {
			ReactiveHashOperations<String, String, String> hash = redis.opsForHash();
			Map<String, String> entries = hash.entries(key)
					.collectMap(Map.Entry::getKey, Map.Entry::getValue)
					.timeout(REDIS_TIMEOUT).block();
			boolean hadActive = false;
			List<String> stale = new ArrayList<>();
			if (entries != null) {
				for (var entry : entries.entrySet()) {
					if (entry.getKey().equals(field)) {
						continue;
					}
					if (isAlive(entry.getValue(), now)) {
						hadActive = true;
					}
					else {
						stale.add(entry.getKey());
					}
				}
			}
			if (!stale.isEmpty()) {
				hash.remove(key, stale.toArray()).timeout(REDIS_TIMEOUT).block();
			}
			hash.put(key, field, Long.toString(expireAt)).timeout(REDIS_TIMEOUT).block();
			redis.expire(key, KEY_TTL).timeout(REDIS_TIMEOUT).block();
			return !hadActive;
		}
		catch (RuntimeException ex) {
			return false;
		}
	}

	public void heartbeat(UUID userId, UUID connectionId) {
		String key = KEY_PREFIX + userId;
		String field = connectionId.toString();
		long expireAt = clock.millis() + ENTRY_TTL.toMillis();
		try {
			ReactiveHashOperations<String, String, String> hash = redis.opsForHash();
			hash.put(key, field, Long.toString(expireAt)).timeout(REDIS_TIMEOUT).block();
			redis.expire(key, KEY_TTL).timeout(REDIS_TIMEOUT).block();
		}
		catch (RuntimeException ignored) {
		}
	}

	public boolean disconnect(UUID userId, UUID connectionId) {
		String key = KEY_PREFIX + userId;
		String field = connectionId.toString();
		long now = clock.millis();
		try {
			ReactiveHashOperations<String, String, String> hash = redis.opsForHash();
			hash.remove(key, field).timeout(REDIS_TIMEOUT).block();
			Map<String, String> entries = hash.entries(key)
					.collectMap(Map.Entry::getKey, Map.Entry::getValue)
					.timeout(REDIS_TIMEOUT).block();
			boolean hasActive = false;
			List<String> stale = new ArrayList<>();
			if (entries != null) {
				for (var entry : entries.entrySet()) {
					if (isAlive(entry.getValue(), now)) {
						hasActive = true;
					}
					else {
						stale.add(entry.getKey());
					}
				}
			}
			if (!hasActive) {
				redis.delete(key).timeout(REDIS_TIMEOUT).block();
				return true;
			}
			if (!stale.isEmpty()) {
				hash.remove(key, stale.toArray()).timeout(REDIS_TIMEOUT).block();
			}
			return false;
		}
		catch (RuntimeException ex) {
			return false;
		}
	}

	public boolean isOnline(UUID userId) {
		return onlineUserIds(List.of(userId)).contains(userId);
	}

	public Set<UUID> onlineUserIds(Collection<UUID> userIds) {
		if (userIds == null || userIds.isEmpty()) {
			return Set.of();
		}
		List<UUID> distinct = userIds.stream().distinct().toList();
		Set<UUID> hidden = new HashSet<>(db.sql("""
				SELECT user_id FROM user_privacy_preferences
				WHERE user_id = ANY(?) AND show_online_status = FALSE
				""").param(distinct.toArray(UUID[]::new)).query(UUID.class).list());
		List<UUID> eligible = distinct.stream().filter(id -> !hidden.contains(id)).toList();
		if (eligible.isEmpty()) {
			return Set.of();
		}
		long now = clock.millis();
		try {
			ReactiveHashOperations<String, String, String> hash = redis.opsForHash();
			List<UUID> online = Flux.fromIterable(eligible)
					.flatMap(id -> hash.values(KEY_PREFIX + id)
							.any(val -> isAlive(val, now))
							.filter(Boolean::booleanValue)
							.map(ignored -> id))
					.collectList()
					.timeout(REDIS_TIMEOUT)
					.block();
			return online == null ? Set.of() : Set.copyOf(online);
		}
		catch (RuntimeException ex) {
			return Set.of();
		}
	}

	public boolean hasActiveConnections(UUID userId) {
		long now = clock.millis();
		try {
			ReactiveHashOperations<String, String, String> hash = redis.opsForHash();
			Boolean alive = hash.values(KEY_PREFIX + userId)
					.any(val -> isAlive(val, now))
					.timeout(REDIS_TIMEOUT)
					.block();
			return Boolean.TRUE.equals(alive);
		}
		catch (RuntimeException ex) {
			return false;
		}
	}

	private static boolean isAlive(String value, long now) {
		try {
			return Long.parseLong(value) > now;
		}
		catch (NumberFormatException ex) {
			return false;
		}
	}
}
