-- name: NeedsSetup :one
SELECT NOT EXISTS (SELECT 1 FROM users) AS needed;

-- name: CreateFirstUser :one
INSERT INTO users (email, password_hash, created_at)
SELECT @email, @password_hash, @created_at WHERE NOT EXISTS (SELECT 1 FROM users)
RETURNING id;

-- name: FindUser :one
SELECT id, password_hash FROM users WHERE email = ?;

-- name: HasPassword :one
SELECT EXISTS (SELECT 1 FROM users WHERE id = ? AND password_hash = ?);

-- name: ReplacePassword :execrows
UPDATE users SET password_hash = @new_hash WHERE id = @id AND password_hash = @current_hash;

-- name: CreateSession :exec
INSERT INTO auth_sessions (token_hash, user_id, created_at, last_seen_at) VALUES (@token_hash, @user_id, @now, @now);

-- name: FindSession :one
SELECT users.id, users.email, auth_sessions.last_seen_at
FROM auth_sessions
JOIN users ON users.id = auth_sessions.user_id
WHERE auth_sessions.token_hash = @token_hash
	AND auth_sessions.last_seen_at > @seen_after
	AND auth_sessions.created_at > @created_after;

-- name: TouchSession :exec
UPDATE auth_sessions SET last_seen_at = @now WHERE token_hash = @token_hash AND last_seen_at <= @touch_due;

-- name: DeleteSession :exec
DELETE FROM auth_sessions WHERE token_hash = ?;

-- name: DeleteSessionsOfUser :exec
DELETE FROM auth_sessions WHERE user_id = ?;

-- name: DeleteEndedSessions :exec
DELETE FROM auth_sessions
WHERE user_id = @user_id AND (last_seen_at <= @seen_until OR created_at <= @created_until);

-- name: CountAttempt :one
INSERT INTO login_attempts (email, failed_attempts, window_started_at) VALUES (@email, 1, @now)
ON CONFLICT (email) DO UPDATE SET failed_attempts = failed_attempts + 1
RETURNING failed_attempts, window_started_at;

-- name: DeleteEndedCounters :exec
DELETE FROM login_attempts WHERE window_started_at <= ?;

-- name: DeleteCounter :exec
DELETE FROM login_attempts WHERE email = ?;
