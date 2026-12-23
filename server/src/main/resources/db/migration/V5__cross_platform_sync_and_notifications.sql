-- Track message mutation timestamp for offline edit/delete delta sync
ALTER TABLE messages
    ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE messages
SET updated_at = GREATEST(
    created_at,
    COALESCE(edited_at, created_at),
    COALESCE(deleted_at, created_at)
);

CREATE INDEX idx_messages_conversation_updated_at
    ON messages (conversation_id, updated_at, seq);

-- Account-wide notification preferences (FR-11)
CREATE TABLE user_notification_preferences (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    messages_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    friend_requests_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    calls_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    sound_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    show_preview BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Per-conversation mute flag
ALTER TABLE conversation_members
    ADD COLUMN muted BOOLEAN NOT NULL DEFAULT FALSE;
