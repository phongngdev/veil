ALTER TABLE auth_sessions
	ADD COLUMN device_name varchar(120),
	ADD COLUMN platform varchar(16) NOT NULL DEFAULT 'unknown'
		CHECK (platform IN ('web', 'desktop', 'android', 'ios', 'unknown')),
	ADD COLUMN user_agent varchar(255),
	ADD COLUMN ip_address varchar(64),
	ADD COLUMN last_seen_at timestamptz;

UPDATE auth_sessions
SET platform = CASE WHEN client_type = 'web' THEN 'web' ELSE 'unknown' END,
	last_seen_at = last_refreshed_at
WHERE last_seen_at IS NULL;

CREATE INDEX auth_sessions_user_active_idx
	ON auth_sessions (user_id, revoked_at, expires_at);

ALTER TABLE user_privacy_preferences
	ADD COLUMN show_typing_indicators boolean NOT NULL DEFAULT TRUE,
	ADD COLUMN avatar_visibility varchar(16) NOT NULL DEFAULT 'friends'
		CHECK (avatar_visibility IN ('everyone', 'friends', 'nobody')),
	ADD COLUMN call_permission varchar(16) NOT NULL DEFAULT 'friends'
		CHECK (call_permission IN ('friends', 'nobody')),
	ADD COLUMN group_invite_permission varchar(16) NOT NULL DEFAULT 'friends'
		CHECK (group_invite_permission IN ('friends', 'nobody'));
