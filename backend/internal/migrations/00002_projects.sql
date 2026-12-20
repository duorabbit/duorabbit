-- +goose Up
CREATE TABLE projects (
	number          INTEGER PRIMARY KEY,     -- the order of creation
	id              TEXT    NOT NULL UNIQUE, -- random: goes into the script of a site
	name            TEXT    NOT NULL,
	description     TEXT    NOT NULL,
	time_zone       TEXT    NOT NULL,
	allowed_domains TEXT    NOT NULL,        -- separated by spaces; empty: every domain
	delete_at       INTEGER                  -- NULL: the project stays
) STRICT;

CREATE TABLE project_pictures (
	project_id TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
	content    BLOB NOT NULL
) STRICT;
