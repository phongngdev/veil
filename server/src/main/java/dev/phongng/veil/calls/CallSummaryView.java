package dev.phongng.veil.calls;

import java.time.OffsetDateTime;
import java.util.UUID;

public record CallSummaryView(
		UUID id,
		String mediaType,
		String status,
		String endReason,
		Integer durationSeconds,
		UUID callerId,
		OffsetDateTime createdAt,
		OffsetDateTime endedAt) {}
