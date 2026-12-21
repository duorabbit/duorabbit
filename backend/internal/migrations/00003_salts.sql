-- +goose Up
CREATE TABLE salts (
	project_id TEXT    NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
	ends_at    INTEGER NOT NULL, -- Unix ms: the start of the next day in the time zone of the project
	salt       BLOB    NOT NULL,
	PRIMARY KEY (project_id, ends_at) -- two events at once cannot create two salts
) STRICT;
