-- name: FindSalt :one
SELECT salt FROM salts WHERE project_id = @project_id AND ends_at > @now ORDER BY ends_at LIMIT 1;

-- name: CreateSalt :exec
INSERT INTO salts (project_id, ends_at, salt) VALUES (?, ?, ?) ON CONFLICT DO NOTHING;

-- name: DeleteEndedSalts :exec
DELETE FROM salts WHERE ends_at <= ?;
