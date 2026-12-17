CREATE TABLE calls (
	id uuid PRIMARY KEY,
	conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
	caller_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	callee_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	media_type text NOT NULL CHECK (media_type IN ('audio', 'video')),
	status text NOT NULL CHECK (status IN ('ringing', 'active', 'ended', 'rejected', 'missed', 'cancelled', 'failed')),
	created_at timestamptz NOT NULL,
	answered_at timestamptz,
	ended_at timestamptz,
	end_reason text,
	duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
	CHECK (caller_id <> callee_id)
);

CREATE INDEX calls_conversation_created_idx ON calls (conversation_id, created_at DESC);
CREATE INDEX calls_participants_idx ON calls (caller_id, callee_id, created_at DESC);

ALTER TABLE messages
	ADD COLUMN kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'call')),
	ADD COLUMN call_id uuid REFERENCES calls ON DELETE SET NULL;

CREATE INDEX messages_call_id_idx ON messages (call_id) WHERE call_id IS NOT NULL;
