CREATE TABLE user_privacy_preferences (
	user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
	discoverable boolean NOT NULL DEFAULT TRUE,
	allow_friend_requests boolean NOT NULL DEFAULT TRUE,
	show_online_status boolean NOT NULL DEFAULT TRUE,
	show_read_receipts boolean NOT NULL DEFAULT TRUE,
	updated_at timestamptz NOT NULL DEFAULT NOW()
);

INSERT INTO user_privacy_preferences (user_id)
SELECT id FROM users
ON CONFLICT (user_id) DO NOTHING;

CREATE TABLE friend_requests (
	id uuid PRIMARY KEY,
	sender_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	recipient_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	created_at timestamptz NOT NULL,
	CHECK (sender_id <> recipient_id)
);

CREATE UNIQUE INDEX friend_requests_pair_uidx
	ON friend_requests (LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id));
CREATE INDEX friend_requests_recipient_idx ON friend_requests (recipient_id, created_at DESC);
CREATE INDEX friend_requests_sender_idx ON friend_requests (sender_id, created_at DESC);

CREATE TABLE friendships (
	user_low uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	user_high uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	created_at timestamptz NOT NULL,
	PRIMARY KEY (user_low, user_high),
	CHECK (user_low < user_high)
);

CREATE INDEX friendships_user_high_idx ON friendships (user_high);

CREATE TABLE user_blocks (
	blocker_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	blocked_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	created_at timestamptz NOT NULL,
	PRIMARY KEY (blocker_id, blocked_id),
	CHECK (blocker_id <> blocked_id)
);

CREATE INDEX user_blocks_blocked_idx ON user_blocks (blocked_id);

CREATE TABLE conversations (
	id uuid PRIMARY KEY,
	kind text NOT NULL CHECK (kind IN ('direct')),
	direct_user_low uuid REFERENCES users ON DELETE CASCADE,
	direct_user_high uuid REFERENCES users ON DELETE CASCADE,
	last_seq bigint NOT NULL DEFAULT 0,
	created_at timestamptz NOT NULL,
	updated_at timestamptz NOT NULL,
	CHECK (
		kind <> 'direct' OR (
			direct_user_low IS NOT NULL
			AND direct_user_high IS NOT NULL
			AND direct_user_low < direct_user_high
		)
	)
);

CREATE UNIQUE INDEX conversations_direct_pair_uidx
	ON conversations (direct_user_low, direct_user_high)
	WHERE kind = 'direct';

CREATE TABLE conversation_members (
	conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
	user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	joined_at timestamptz NOT NULL,
	last_delivered_seq bigint NOT NULL DEFAULT 0,
	last_read_seq bigint NOT NULL DEFAULT 0,
	PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX conversation_members_user_idx ON conversation_members (user_id);

CREATE TABLE messages (
	id uuid PRIMARY KEY,
	conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
	seq bigint NOT NULL,
	sender_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	client_message_id uuid NOT NULL,
	body text NOT NULL,
	created_at timestamptz NOT NULL,
	UNIQUE (conversation_id, seq),
	UNIQUE (conversation_id, sender_id, client_message_id)
);

CREATE INDEX messages_conversation_seq_idx ON messages (conversation_id, seq DESC);
