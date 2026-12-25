ALTER TABLE users
	ADD COLUMN bio varchar(240),
	ADD COLUMN status_text varchar(80),
	ADD COLUMN created_at timestamptz NOT NULL DEFAULT NOW();

CREATE TABLE user_banners (
	user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
	image bytea NOT NULL
);
