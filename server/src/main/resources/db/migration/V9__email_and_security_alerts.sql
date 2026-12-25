ALTER TABLE users
	ADD COLUMN email varchar(254),
	ADD COLUMN email_verified_at timestamptz,
	ADD COLUMN security_alerts_enabled boolean NOT NULL DEFAULT TRUE;

CREATE UNIQUE INDEX users_email_unique_idx
	ON users (email)
	WHERE email IS NOT NULL;

CREATE TABLE email_verification_codes (
	id uuid PRIMARY KEY,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	email varchar(254) NOT NULL,
	purpose varchar(32) NOT NULL CHECK (purpose IN ('verify_email', 'password_reset')),
	code_hash bytea NOT NULL,
	attempts smallint NOT NULL DEFAULT 0,
	expires_at timestamptz NOT NULL,
	consumed_at timestamptz,
	created_at timestamptz NOT NULL
);

CREATE INDEX email_verification_codes_user_purpose_idx
	ON email_verification_codes (user_id, purpose, created_at DESC);

CREATE INDEX email_verification_codes_expires_idx
	ON email_verification_codes (expires_at);
