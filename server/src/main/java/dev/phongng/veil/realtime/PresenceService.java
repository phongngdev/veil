package dev.phongng.veil.realtime;

import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.data.redis.core.ReactiveHashOperations;
import org.springframework.data.redis.core.ReactiveStringRedisTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import reactor.core.publisher.Flux;

@Service
public class PresenceService {
	public static final String STATUS_ONLINE = "online";
	public static final String STATUS_AWAY = "away";
	public static final String STATUS_OFFLINE = "offline";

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

	public Optional<String> connect(UUID userId, UUID connectionId) {
		return setStatus(userId, connectionId, STATUS_ONLINE);
	}

	public Optional<String> setStatus(UUID userId, UUID connectionId, String requestedStatus) {
		String nextConnStatus = STATUS_AWAY.equals(requestedStatus) ? STATUS_AWAY : STATUS_ONLINE;
		String key = KEY_PREFIX + userId;
		String field = connectionId.toString();
		long now = clock.millis();
		long expireAt = now + ENTRY_TTL.toMillis();
		try {
			ReactiveHashOperations<String, String, String> hash = redis.opsForHash();
			Map<String, String> entries = hash.entries(key)
					.collectMap(Map.Entry::getKey, Map.Entry::getValue)
					.timeout(REDIS_TIMEOUT).block();
			String before = aggregateStatus(entries, now);
			List<String> stale = collectStaleFields(entries, field, now);
			if (!stale.isEmpty()) {
				hash.remove(key, stale.toArray()).timeout(REDIS_TIMEOUT).block();
			}
			Map<String, String> updated = new HashMap<>(entries == null ? Map.of() : entries);
			for (String s : stale) {
				updated.remove(s);
			}
			String encoded = encodeEntry(expireAt, nextConnStatus);
			updated.put(field, encoded);
			hash.put(key, field, encoded).timeout(REDIS_TIMEOUT).block();
			redis.expire(key, KEY_TTL).timeout(REDIS_TIMEOUT).block();
			String after = aggregateStatus(updated, now);
			return before.equals(after) ? Optional.empty() : Optional.of(after);
		}
		catch (RuntimeException ex) {
			return Optional.empty();
		}
	}

	public void heartbeat(UUID userId, UUID connectionId) {
		String key = KEY_PREFIX + userId;
		String field = connectionId.toString();
		long expireAt = clock.millis() + ENTRY_TTL.toMillis();
		try {
			ReactiveHashOperations<String, String, String> hash = redis.opsForHash();
			String existing = hash.get(key, field).timeout(REDIS_TIMEOUT).block();
			String status = parseStatus(existing);
			hash.put(key, field, encodeEntry(expireAt, status)).timeout(REDIS_TIMEOUT).block();
			redis.expire(key, KEY_TTL).timeout(REDIS_TIMEOUT).block();
		}
		catch (RuntimeException ignored) {
		}
	}

	public Optional<String> disconnect(UUID userId, UUID connectionId) {
		String key = KEY_PREFIX + userId;
		String field = connectionId.toString();
		long now = clock.millis();
		try {
			ReactiveHashOperations<String, String, String> hash = redis.opsForHash();
			Map<String, String> entries = hash.entries(key)
					.collectMap(Map.Entry::getKey, Map.Entry::getValue)
					.timeout(REDIS_TIMEOUT).block();
			String before = aggregateStatus(entries, now);
			hash.remove(key, field).timeout(REDIS_TIMEOUT).block();
			Map<String, String> remaining = new HashMap<>(entries == null ? Map.of() : entries);
			remaining.remove(field);
			List<String> stale = collectStaleFields(remaining, null, now);
			for (String s : stale) {
				remaining.remove(s);
			}
			String after = aggregateStatus(remaining, now);
			if (STATUS_OFFLINE.equals(after)) {
				redis.delete(key).timeout(REDIS_TIMEOUT).block();
			}
			else if (!stale.isEmpty()) {
				hash.remove(key, stale.toArray()).timeout(REDIS_TIMEOUT).block();
			}
			return before.equals(after) ? Optional.empty() : Optional.of(after);
		}
		catch (RuntimeException ex) {
			return Optional.empty();
		}
	}

	public boolean isOnline(UUID userId) {
		return !STATUS_OFFLINE.equals(presenceStatuses(List.of(userId)).getOrDefault(userId, STATUS_OFFLINE));
	}

	public String statusForUser(UUID userId) {
		return presenceStatuses(List.of(userId)).getOrDefault(userId, STATUS_OFFLINE);
	}

	public Set<UUID> onlineUserIds(Collection<UUID> userIds) {
		Map<UUID, String> statuses = presenceStatuses(userIds);
		Set<UUID> result = new HashSet<>();
		for (var entry : statuses.entrySet()) {
			if (!STATUS_OFFLINE.equals(entry.getValue())) {
				result.add(entry.getKey());
			}
		}
		return result;
	}

	public Map<UUID, String> presenceStatuses(Collection<UUID> userIds) {
		if (userIds == null || userIds.isEmpty()) {
			return Map.of();
		}
		List<UUID> distinct = userIds.stream().distinct().toList();
		Set<UUID> hidden = new HashSet<>(db.sql("""
				SELECT user_id FROM user_privacy_preferences
				WHERE user_id = ANY(?) AND show_online_status = FALSE
				""").param(distinct.toArray(UUID[]::new)).query(UUID.class).list());
		Map<UUID, String> result = new HashMap<>();
		List<UUID> eligible = new ArrayList<>();
		for (UUID id : distinct) {
			result.put(id, STATUS_OFFLINE);
			if (!hidden.contains(id)) {
				eligible.add(id);
			}
		}
		if (eligible.isEmpty()) {
			return result;
		}
		long now = clock.millis();
		try {
			ReactiveHashOperations<String, String, String> hash = redis.opsForHash();
			List<Map.Entry<UUID, String>> resolved = Flux.fromIterable(eligible)
					.flatMap(id -> hash.values(KEY_PREFIX + id)
							.collectList()
							.map(values -> Map.entry(id, aggregateValues(values, now))))
					.collectList()
					.timeout(REDIS_TIMEOUT)
					.block();
			if (resolved != null) {
				for (var entry : resolved) {
					result.put(entry.getKey(), entry.getValue());
				}
			}
			return result;
		}
		catch (RuntimeException ex) {
			return result;
		}
	}

	public String currentEffectiveStatus(UUID userId) {
		long now = clock.millis();
		try {
			ReactiveHashOperations<String, String, String> hash = redis.opsForHash();
			List<String> values = hash.values(KEY_PREFIX + userId).collectList().timeout(REDIS_TIMEOUT).block();
			return aggregateValues(values, now);
		}
		catch (RuntimeException ex) {
			return STATUS_OFFLINE;
		}
	}

	public boolean hasActiveConnections(UUID userId) {
		return !STATUS_OFFLINE.equals(currentEffectiveStatus(userId));
	}

	private static String encodeEntry(long expireAt, String status) {
		return expireAt + ":" + status;
	}

	private static List<String> collectStaleFields(Map<String, String> entries, String skipField, long now) {
		if (entries == null || entries.isEmpty()) {
			return List.of();
		}
		List<String> stale = new ArrayList<>();
		for (var entry : entries.entrySet()) {
			if (skipField != null && entry.getKey().equals(skipField)) {
				continue;
			}
			if (!isAlive(entry.getValue(), now)) {
				stale.add(entry.getKey());
			}
		}
		return stale;
	}

	private static String aggregateStatus(Map<String, String> entries, long now) {
		if (entries == null || entries.isEmpty()) {
			return STATUS_OFFLINE;
		}
		return aggregateValues(entries.values(), now);
	}

	private static String aggregateValues(Collection<String> values, long now) {
		if (values == null || values.isEmpty()) {
			return STATUS_OFFLINE;
		}
		boolean anyAway = false;
		for (String value : values) {
			if (!isAlive(value, now)) {
				continue;
			}
			if (STATUS_ONLINE.equals(parseStatus(value))) {
				return STATUS_ONLINE;
			}
			anyAway = true;
		}
		return anyAway ? STATUS_AWAY : STATUS_OFFLINE;
	}

	private static boolean isAlive(String value, long now) {
		if (value == null) {
			return false;
		}
		int sep = value.indexOf(':');
		String ts = sep > 0 ? value.substring(0, sep) : value;
		try {
			return Long.parseLong(ts) > now;
		}
		catch (NumberFormatException ex) {
			return false;
		}
	}

	private static String parseStatus(String value) {
		if (value == null) {
			return STATUS_ONLINE;
		}
		int sep = value.indexOf(':');
		if (sep > 0 && sep < value.length() - 1) {
			String status = value.substring(sep + 1);
			if (STATUS_AWAY.equals(status)) {
				return STATUS_AWAY;
			}
		}
		return STATUS_ONLINE;
	}
}
