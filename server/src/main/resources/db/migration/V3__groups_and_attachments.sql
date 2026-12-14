ALTER TABLE conversations DROP CONSTRAINT conversations_kind_check;
ALTER TABLE conversations ADD CONSTRAINT conversations_kind_check CHECK (kind IN ('direct', 'group'));

ALTER TABLE conversations
	ADD COLUMN title varchar(100),
	ADD COLUMN created_by uuid REFERENCES users ON DELETE SET NULL,
	ADD COLUMN allow_member_invite boolean NOT NULL DEFAULT TRUE,
	ADD COLUMN invite_links_enabled boolean NOT NULL DEFAULT TRUE,
	ADD COLUMN dissolved_at timestamptz;

ALTER TABLE conversations ADD CONSTRAINT conversations_group_shape_check CHECK (
	kind <> 'group' OR (
		title IS NOT NULL
		AND direct_user_low IS NULL
		AND direct_user_high IS NULL
	)
);

ALTER TABLE conversation_members
	ADD COLUMN role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member'));

CREATE TABLE group_invites (
	id uuid PRIMARY KEY,
	conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
	code text NOT NULL UNIQUE,
	created_by uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	expires_at timestamptz NOT NULL,
	max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
	use_count integer NOT NULL DEFAULT 0,
	revoked_at timestamptz,
	created_at timestamptz NOT NULL
);

CREATE INDEX group_invites_conv_idx ON group_invites (conversation_id, created_at DESC);

ALTER TABLE messages
	ADD COLUMN edited_at timestamptz,
	ADD COLUMN deleted_at timestamptz,
	ADD COLUMN deleted_by uuid REFERENCES users ON DELETE SET NULL;

CREATE TABLE attachments (
	id uuid PRIMARY KEY,
	conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
	message_id uuid REFERENCES messages ON DELETE SET NULL,
	uploader_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
	original_filename varchar(255) NOT NULL,
	content_type varchar(127) NOT NULL,
	size_bytes bigint NOT NULL CHECK (size_bytes > 0),
	storage_key varchar(255) NOT NULL UNIQUE,
	is_image boolean NOT NULL DEFAULT FALSE,
	width integer,
	height integer,
	created_at timestamptz NOT NULL,
	deleted_at timestamptz
);

CREATE INDEX attachments_message_idx ON attachments (message_id);
CREATE INDEX attachments_conversation_idx ON attachments (conversation_id);
CREATE INDEX attachments_orphan_idx ON attachments (created_at) WHERE message_id IS NULL;
