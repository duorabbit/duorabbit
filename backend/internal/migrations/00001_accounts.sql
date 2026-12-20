-- +goose Up
-- Every time is in Unix milliseconds.
CREATE TABLE users (
	id            INTEGER PRIMARY KEY,
	email         TEXT    NOT NULL UNIQUE,
	password_hash TEXT,                    -- NULL: signs in without a password
	created_at    INTEGER NOT NULL
) STRICT;

CREATE TABLE auth_sessions (
	token_hash   BLOB    PRIMARY KEY,
	user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	created_at   INTEGER NOT NULL,
	last_seen_at INTEGER NOT NULL
) STRICT;
CREATE INDEX auth_sessions_by_user ON auth_sessions (user_id);

CREATE TABLE login_attempts (
	email             TEXT    PRIMARY KEY,
	failed_attempts   INTEGER NOT NULL,
	window_started_at INTEGER NOT NULL
) STRICT;
CREATE INDEX login_attempts_by_window ON login_attempts (window_started_at);
