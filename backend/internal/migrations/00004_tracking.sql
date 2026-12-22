-- +goose Up
-- Once retention erases a view, the project remembers only that it had one.
CREATE TABLE tracking_history (
	project_id TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE
) STRICT;
