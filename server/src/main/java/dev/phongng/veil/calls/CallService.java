package dev.phongng.veil.calls;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import dev.phongng.veil.api.ApiProblem;
import dev.phongng.veil.messaging.MessagingService;
import dev.phongng.veil.social.SocialService;
import dev.phongng.veil.users.PrivacyService;

@Service
public class CallService {
	private static final int MAX_SDP_LENGTH = 65_536;
	private static final int MAX_ICE_CANDIDATE_LENGTH = 4_096;
	private static final int MAX_SDP_MID_LENGTH = 64;

	private enum Phase {
		RINGING, ACTIVE
	}

	private static final class ActiveCall {
		final UUID id;
		final UUID conversationId;
		final UUID callerId;
		final UUID calleeId;
		final SocialService.UserSummary callerSummary;
		final String mediaType;
		final OffsetDateTime createdAt;
		final Instant createdInstant;

		Phase phase;
		UUID callerConnectionId;
		UUID calleeConnectionId;
		OffsetDateTime answeredAt;
		Instant answeredInstant;
		Instant callerDisconnectDeadline;
		Instant calleeDisconnectDeadline;

		ActiveCall(UUID id, UUID conversationId, UUID callerId, UUID calleeId,
				SocialService.UserSummary callerSummary, String mediaType,
				OffsetDateTime createdAt, Instant createdInstant, UUID callerConnectionId) {
			this.id = id;
			this.conversationId = conversationId;
			this.callerId = callerId;
			this.calleeId = calleeId;
			this.callerSummary = callerSummary;
			this.mediaType = mediaType;
			this.createdAt = createdAt;
			this.createdInstant = createdInstant;
			this.phase = Phase.RINGING;
			this.callerConnectionId = callerConnectionId;
		}
	}

	private final JdbcClient db;
	private final TransactionTemplate transaction;
	private final SocialService social;
	private final PrivacyService privacy;
	private final MessagingService messaging;
	private final ApplicationEventPublisher events;
	private final Clock clock;
	private final Duration ringTimeout;
	private final Duration disconnectGrace;

	private final Object callLock = new Object();
	private final Map<UUID, ActiveCall> activeCalls = new ConcurrentHashMap<>();
	private final Map<UUID, UUID> userActiveCall = new ConcurrentHashMap<>();

	public CallService(
			JdbcClient db,
			TransactionTemplate transaction,
			SocialService social,
			PrivacyService privacy,
			MessagingService messaging,
			ApplicationEventPublisher events,
			Clock clock,
			@Value("${veil.rtc.ring-timeout:PT45S}") Duration ringTimeout,
			@Value("${veil.rtc.disconnect-grace:PT15S}") Duration disconnectGrace) {
		this.db = db;
		this.transaction = transaction;
		this.social = social;
		this.privacy = privacy;
		this.messaging = messaging;
		this.events = events;
		this.clock = clock;
		this.ringTimeout = ringTimeout == null || ringTimeout.isNegative() || ringTimeout.isZero()
				? Duration.ofSeconds(45)
				: ringTimeout;
		this.disconnectGrace = disconnectGrace == null || disconnectGrace.isNegative() || disconnectGrace.isZero()
				? Duration.ofSeconds(15)
				: disconnectGrace;
	}

	public CallSummaryView invite(UUID callerId, UUID callerConnectionId, UUID conversationId, String mediaType) {
		if (conversationId == null) {
			throw ApiProblem.field("conversationId", "Conversation ID is required.");
		}
		if (!"audio".equals(mediaType) && !"video".equals(mediaType)) {
			throw ApiProblem.field("mediaType", "Media type must be 'audio' or 'video'.");
		}

		record DirectConv(String kind, UUID low, UUID high) {}
		DirectConv conv = db.sql("SELECT kind, direct_user_low, direct_user_high FROM conversations WHERE id = ?")
				.param(conversationId)
				.query((rs, row) -> new DirectConv(
						rs.getString(1),
						rs.getObject(2, UUID.class),
						rs.getObject(3, UUID.class)))
				.optional()
				.orElseThrow(ApiProblem::missing);

		if (!"direct".equals(conv.kind())) {
			throw new ApiProblem(HttpStatus.BAD_REQUEST, "unsupported_conversation_kind",
					"Voice and video calls are only supported in direct conversations.");
		}
		if (!callerId.equals(conv.low()) && !callerId.equals(conv.high())) {
			throw ApiProblem.missing();
		}
		UUID calleeId = callerId.equals(conv.low()) ? conv.high() : conv.low();
		if (!social.canSendDirectMessage(callerId, calleeId)) {
			throw new ApiProblem(HttpStatus.FORBIDDEN, "cannot_call_user",
					"You cannot call this user.");
		}
		if (!privacy.allowsCalls(calleeId)) {
			throw new ApiProblem(HttpStatus.FORBIDDEN, "call_not_allowed",
					"This user does not accept calls.");
		}

		SocialService.UserSummary callerSummary = social.findUserSummary(callerId)
				.orElseThrow(ApiProblem::missing);

		List<CallEvent> toPublish = new ArrayList<>(2);
		CallSummaryView summary;

		synchronized (callLock) {
			if (userActiveCall.containsKey(callerId)) {
				throw new ApiProblem(HttpStatus.CONFLICT, "already_in_call",
						"You are already in an active call.");
			}
			if (userActiveCall.containsKey(calleeId)) {
				throw new ApiProblem(HttpStatus.CONFLICT, "callee_busy",
						"User is currently in another call.");
			}

			UUID callId = UUID.randomUUID();
			Instant nowInstant = clock.instant();
			OffsetDateTime now = OffsetDateTime.now(clock);

			transaction.executeWithoutResult(status -> db.sql("""
					INSERT INTO calls (id, conversation_id, caller_id, callee_id, media_type, status, created_at)
					VALUES (?, ?, ?, ?, ?, 'ringing', ?)
					""").params(callId, conversationId, callerId, calleeId, mediaType, now).update());

			ActiveCall call = new ActiveCall(callId, conversationId, callerId, calleeId,
					callerSummary, mediaType, now, nowInstant, callerConnectionId);
			activeCalls.put(callId, call);
			userActiveCall.put(callerId, callId);
			userActiveCall.put(calleeId, callId);

			toPublish.add(new CallEvent.Ringing(callerConnectionId, callId, conversationId, calleeId, mediaType));
			toPublish.add(new CallEvent.Incoming(calleeId, null, callId, conversationId, callerSummary, mediaType, now));
			summary = new CallSummaryView(callId, mediaType, "ringing", null, null, callerId, now, null);
		}

		publishAll(toPublish);
		return summary;
	}

	public void accept(UUID calleeId, UUID calleeConnectionId, UUID callId) {
		if (callId == null) {
			throw ApiProblem.field("callId", "Call ID is required.");
		}
		List<CallEvent> toPublish = new ArrayList<>(2);

		synchronized (callLock) {
			ActiveCall call = requireCall(callId);
			if (!calleeId.equals(call.calleeId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "Only the callee can accept this call.");
			}
			if (call.phase != Phase.RINGING) {
				throw new ApiProblem(HttpStatus.CONFLICT, "invalid_call_state", "Call is no longer ringing.");
			}
			Instant nowInstant = clock.instant();
			OffsetDateTime now = OffsetDateTime.now(clock);

			transaction.executeWithoutResult(status -> db.sql("""
					UPDATE calls SET status = 'active', answered_at = ? WHERE id = ?
					""").params(now, callId).update());

			call.phase = Phase.ACTIVE;
			call.calleeConnectionId = calleeConnectionId;
			call.answeredAt = now;
			call.answeredInstant = nowInstant;
			call.calleeDisconnectDeadline = null;

			toPublish.add(new CallEvent.Accepted(call.callerConnectionId, callId, call.conversationId));
			toPublish.add(new CallEvent.AnsweredElsewhere(calleeId, calleeConnectionId, callId));
		}

		publishAll(toPublish);
	}

	public void reject(UUID userId, UUID callId) {
		if (callId == null) {
			throw ApiProblem.field("callId", "Call ID is required.");
		}
		List<CallEvent> toPublish = new ArrayList<>(2);

		synchronized (callLock) {
			ActiveCall call = requireCall(callId);
			if (!userId.equals(call.calleeId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "Only the callee can reject this call.");
			}
			if (call.phase != Phase.RINGING) {
				throw new ApiProblem(HttpStatus.CONFLICT, "invalid_call_state", "Call is no longer ringing.");
			}
			finalizeCall(call, "rejected", "rejected", toPublish);
		}

		publishAll(toPublish);
	}

	public void cancel(UUID userId, UUID callId) {
		if (callId == null) {
			throw ApiProblem.field("callId", "Call ID is required.");
		}
		List<CallEvent> toPublish = new ArrayList<>(2);

		synchronized (callLock) {
			ActiveCall call = requireCall(callId);
			if (!userId.equals(call.callerId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "Only the caller can cancel this call.");
			}
			if (call.phase != Phase.RINGING) {
				throw new ApiProblem(HttpStatus.CONFLICT, "invalid_call_state", "Call is no longer ringing.");
			}
			finalizeCall(call, "cancelled", "cancelled", toPublish);
		}

		publishAll(toPublish);
	}

	public void hangup(UUID userId, UUID callId) {
		if (callId == null) {
			throw ApiProblem.field("callId", "Call ID is required.");
		}
		List<CallEvent> toPublish = new ArrayList<>(2);

		synchronized (callLock) {
			ActiveCall call = activeCalls.get(callId);
			if (call == null) {
				return;
			}
			if (!isParticipant(call, userId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "You are not a participant in this call.");
			}
			if (call.phase == Phase.RINGING) {
				if (userId.equals(call.callerId)) {
					finalizeCall(call, "cancelled", "cancelled", toPublish);
				}
				else {
					finalizeCall(call, "rejected", "rejected", toPublish);
				}
			}
			else {
				finalizeCall(call, "ended", "hangup", toPublish);
			}
		}

		publishAll(toPublish);
	}

	public void relayOffer(UUID userId, UUID connectionId, UUID callId, String sdp, boolean iceRestart) {
		validateSdp(sdp);
		CallEvent event;
		synchronized (callLock) {
			ActiveCall call = requireActiveParticipant(callId, userId, connectionId);
			UUID peerConnectionId = peerConnectionId(call, userId);
			if (peerConnectionId == null) {
				return;
			}
			event = new CallEvent.Offer(peerConnectionId, callId, sdp, iceRestart);
		}
		events.publishEvent(event);
	}

	public void relayAnswer(UUID userId, UUID connectionId, UUID callId, String sdp) {
		validateSdp(sdp);
		CallEvent event;
		synchronized (callLock) {
			ActiveCall call = requireActiveParticipant(callId, userId, connectionId);
			UUID peerConnectionId = peerConnectionId(call, userId);
			if (peerConnectionId == null) {
				return;
			}
			event = new CallEvent.Answer(peerConnectionId, callId, sdp);
		}
		events.publishEvent(event);
	}

	public void relayIce(UUID userId, UUID connectionId, UUID callId, String candidate,
			String sdpMid, Integer sdpMLineIndex) {
		if (candidate == null || candidate.length() > MAX_ICE_CANDIDATE_LENGTH) {
			throw ApiProblem.field("candidate", "Invalid ICE candidate.");
		}
		if (sdpMid != null && sdpMid.length() > MAX_SDP_MID_LENGTH) {
			throw ApiProblem.field("sdpMid", "Invalid SDP mid value.");
		}
		CallEvent event;
		synchronized (callLock) {
			ActiveCall call = requireActiveParticipant(callId, userId, connectionId);
			UUID peerConnectionId = peerConnectionId(call, userId);
			if (peerConnectionId == null) {
				return;
			}
			event = new CallEvent.IceCandidate(peerConnectionId, callId, candidate, sdpMid, sdpMLineIndex);
		}
		events.publishEvent(event);
	}

	public void relayMediaState(UUID userId, UUID connectionId, UUID callId,
			boolean audioMuted, boolean videoEnabled, boolean screenSharing) {
		CallEvent event;
		synchronized (callLock) {
			ActiveCall call = requireActiveParticipant(callId, userId, connectionId);
			UUID peerConnectionId = peerConnectionId(call, userId);
			if (peerConnectionId == null) {
				return;
			}
			event = new CallEvent.MediaState(peerConnectionId, callId, audioMuted, videoEnabled, screenSharing);
		}
		events.publishEvent(event);
	}

	public void resume(UUID userId, UUID newConnectionId, UUID callId) {
		if (callId == null) {
			throw ApiProblem.field("callId", "Call ID is required.");
		}
		synchronized (callLock) {
			ActiveCall call = requireCall(callId);
			if (!isParticipant(call, userId)) {
				throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "You are not a participant in this call.");
			}
			if (userId.equals(call.callerId)) {
				call.callerConnectionId = newConnectionId;
				call.callerDisconnectDeadline = null;
			}
			else if (call.phase == Phase.ACTIVE) {
				call.calleeConnectionId = newConnectionId;
				call.calleeDisconnectDeadline = null;
			}
		}
	}

	public void onConnectionEstablished(UUID userId, UUID connectionId) {
		CallEvent replay = null;
		synchronized (callLock) {
			UUID callId = userActiveCall.get(userId);
			if (callId != null) {
				ActiveCall call = activeCalls.get(callId);
				if (call != null && call.phase == Phase.RINGING && userId.equals(call.calleeId)) {
					replay = new CallEvent.Incoming(userId, connectionId, call.id, call.conversationId,
							call.callerSummary, call.mediaType, call.createdAt);
				}
			}
		}
		if (replay != null) {
			events.publishEvent(replay);
		}
	}

	public void onConnectionClosed(UUID userId, UUID connectionId) {
		List<CallEvent> toPublish = new ArrayList<>(2);
		synchronized (callLock) {
			UUID callId = userActiveCall.get(userId);
			if (callId == null) {
				return;
			}
			ActiveCall call = activeCalls.get(callId);
			if (call == null) {
				return;
			}
			if (call.phase == Phase.RINGING) {
				if (userId.equals(call.callerId) && connectionId.equals(call.callerConnectionId)) {
					finalizeCall(call, "cancelled", "connection_lost", toPublish);
				}
			}
			else {
				Instant deadline = clock.instant().plus(disconnectGrace);
				if (userId.equals(call.callerId) && connectionId.equals(call.callerConnectionId)) {
					call.callerDisconnectDeadline = deadline;
				}
				else if (userId.equals(call.calleeId) && connectionId.equals(call.calleeConnectionId)) {
					call.calleeDisconnectDeadline = deadline;
				}
			}
		}
		publishAll(toPublish);
	}

	@Scheduled(fixedDelay = 2_000)
	public void sweepCalls() {
		if (activeCalls.isEmpty()) {
			return;
		}
		List<CallEvent> toPublish = new ArrayList<>();
		Instant nowInstant = clock.instant();

		synchronized (callLock) {
			for (ActiveCall call : List.copyOf(activeCalls.values())) {
				if (call.phase == Phase.RINGING) {
					if (nowInstant.isAfter(call.createdInstant.plus(ringTimeout))) {
						finalizeCall(call, "missed", "timeout", toPublish);
					}
				}
				else {
					boolean callerExpired = call.callerDisconnectDeadline != null
							&& nowInstant.isAfter(call.callerDisconnectDeadline);
					boolean calleeExpired = call.calleeDisconnectDeadline != null
							&& nowInstant.isAfter(call.calleeDisconnectDeadline);
					if (callerExpired || calleeExpired) {
						finalizeCall(call, "failed", "connection_lost", toPublish);
					}
				}
			}
		}

		publishAll(toPublish);
	}

	public List<CallSummaryView> listConversationCalls(UUID userId, UUID conversationId, int requestedLimit) {
		boolean member = db.sql("""
				SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?
				""").params(conversationId, userId).query(Integer.class).optional().isPresent();
		if (!member) {
			throw ApiProblem.missing();
		}
		int limit = Math.clamp(requestedLimit, 1, 50);
		return db.sql("""
				SELECT id, media_type, status, end_reason, duration_seconds, caller_id, created_at, ended_at
				FROM calls
				WHERE conversation_id = ?
				ORDER BY created_at DESC
				LIMIT ?
				""").params(conversationId, limit)
				.query((rs, row) -> new CallSummaryView(
						rs.getObject(1, UUID.class),
						rs.getString(2),
						rs.getString(3),
						rs.getString(4),
						rs.getObject(5, Integer.class),
						rs.getObject(6, UUID.class),
						rs.getObject(7, OffsetDateTime.class),
						rs.getObject(8, OffsetDateTime.class)))
				.list();
	}

	private void finalizeCall(ActiveCall call, String status, String endReason, List<CallEvent> toPublish) {
		activeCalls.remove(call.id);
		userActiveCall.remove(call.callerId, call.id);
		userActiveCall.remove(call.calleeId, call.id);

		Instant nowInstant = clock.instant();
		OffsetDateTime now = OffsetDateTime.now(clock);
		Integer durationSeconds = null;
		if ("ended".equals(status) || "failed".equals(status)) {
			if (call.answeredInstant != null) {
				durationSeconds = (int) Math.max(0L, Duration.between(call.answeredInstant, nowInstant).getSeconds());
			}
		}
		final Integer finalDuration = durationSeconds;

		var summary = new CallSummaryView(
				call.id, call.mediaType, status, endReason, finalDuration,
				call.callerId, call.createdAt, now);

		MessagingService.SendResult messageResult = transaction.execute(txStatus -> {
			db.sql("""
					UPDATE calls
					SET status = ?, ended_at = ?, end_reason = ?, duration_seconds = ?
					WHERE id = ?
					""").params(status, now, endReason, finalDuration, call.id).update();
			return messaging.recordCallMessage(call.conversationId, call.callerId, summary);
		});

		toPublish.add(new CallEvent.Ended(
				call.callerId, call.callerConnectionId,
				call.calleeId, call.calleeConnectionId,
				call.id, call.conversationId, endReason, finalDuration));

		if (messageResult != null && !messageResult.duplicate()) {
			toPublish.add(new CallEvent.CallMessageCreated(
					List.of(call.callerId, call.calleeId), messageResult.message()));
		}
	}

	private ActiveCall requireCall(UUID callId) {
		ActiveCall call = activeCalls.get(callId);
		if (call == null) {
			throw new ApiProblem(HttpStatus.NOT_FOUND, "call_not_found",
					"Call was not found or has already ended.");
		}
		return call;
	}

	private ActiveCall requireActiveParticipant(UUID callId, UUID userId, UUID connectionId) {
		if (callId == null) {
			throw ApiProblem.field("callId", "Call ID is required.");
		}
		ActiveCall call = requireCall(callId);
		if (!isParticipant(call, userId)) {
			throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "You are not a participant in this call.");
		}
		if (call.phase != Phase.ACTIVE) {
			throw new ApiProblem(HttpStatus.CONFLICT, "invalid_call_state", "Call is not active.");
		}
		UUID bound = userId.equals(call.callerId) ? call.callerConnectionId : call.calleeConnectionId;
		if (bound != null && !bound.equals(connectionId)) {
			throw new ApiProblem(HttpStatus.CONFLICT, "wrong_call_device",
					"Call is bound to a different connection.");
		}
		return call;
	}

	private static boolean isParticipant(ActiveCall call, UUID userId) {
		return userId.equals(call.callerId) || userId.equals(call.calleeId);
	}

	private static UUID peerConnectionId(ActiveCall call, UUID userId) {
		return userId.equals(call.callerId) ? call.calleeConnectionId : call.callerConnectionId;
	}

	private static void validateSdp(String sdp) {
		if (sdp == null || sdp.isEmpty() || sdp.length() > MAX_SDP_LENGTH) {
			throw ApiProblem.field("sdp", "SDP payload must be between 1 and 65536 characters.");
		}
	}

	private void publishAll(List<CallEvent> batch) {
		for (CallEvent event : batch) {
			events.publishEvent(event);
		}
	}
}
