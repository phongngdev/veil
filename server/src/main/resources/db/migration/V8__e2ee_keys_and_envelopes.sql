CREATE TABLE user_e2ee_keys (
	id uuid PRIMARY KEY,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	session_id uuid REFERENCES auth_sessions(id) ON DELETE SET NULL,
	algorithm varchar(32) NOT NULL DEFAULT 'x25519-aes256gcm-v1',
	public_key text NOT NULL,
	fingerprint varchar(64) NOT NULL,
	created_at timestamptz NOT NULL,
	revoked_at timestamptz
);

CREATE UNIQUE INDEX user_e2ee_keys_active_user_idx
	ON user_e2ee_keys (user_id)
	WHERE revoked_at IS NULL;

CREATE INDEX user_e2ee_keys_user_created_idx
	ON user_e2ee_keys (user_id, created_at DESC);

ALTER TABLE conversations
	ADD COLUMN e2ee_enabled boolean NOT NULL DEFAULT FALSE,
	ADD CONSTRAINT conversations_e2ee_direct_only CHECK (NOT e2ee_enabled OR kind = 'direct');

ALTER TABLE messages
	ADD COLUMN encryption_version smallint NOT NULL DEFAULT 0
		CHECK (encryption_version IN (0, 1)),
	ADD COLUMN ciphertext text,
	ADD COLUMN nonce varchar(32),
	ADD COLUMN sender_key_id uuid REFERENCES user_e2ee_keys(id) ON DELETE SET NULL,
	ADD COLUMN recipient_key_id uuid REFERENCES user_e2ee_keys(id) ON DELETE SET NULL,
	ADD CONSTRAINT messages_e2ee_shape_check CHECK (
		(encryption_version = 0 AND ciphertext IS NULL AND nonce IS NULL)
		OR (encryption_version = 1 AND ciphertext IS NOT NULL AND nonce IS NOT NULL
			AND sender_key_id IS NOT NULL AND recipient_key_id IS NOT NULL)
	);
