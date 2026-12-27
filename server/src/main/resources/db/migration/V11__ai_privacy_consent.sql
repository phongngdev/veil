ALTER TABLE user_privacy_preferences
	ADD COLUMN ai_enabled boolean NOT NULL DEFAULT FALSE,
	ADD COLUMN ai_translation_enabled boolean NOT NULL DEFAULT FALSE,
	ADD COLUMN ai_summarization_enabled boolean NOT NULL DEFAULT FALSE,
	ADD COLUMN ai_assistant_enabled boolean NOT NULL DEFAULT FALSE,
	ADD COLUMN ai_consent_updated_at timestamptz;
