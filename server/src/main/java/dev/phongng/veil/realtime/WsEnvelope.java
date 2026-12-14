package dev.phongng.veil.realtime;

import java.time.OffsetDateTime;

public record WsEnvelope(String type, String requestId, OffsetDateTime ts, Object payload) {}
