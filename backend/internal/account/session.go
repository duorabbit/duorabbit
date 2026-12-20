package account

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

const (
	SessionMaxAge = 90 * 24 * time.Hour // a session ends this long after sign-in, however active

	sessionIdleTimeout   = 30 * 24 * time.Hour // and this long after its last use
	sessionTouchInterval = 24 * time.Hour      // a use is written at most this often
)

// ErrNoSession means that the token belongs to no session, or to one that has ended.
var ErrNoSession = errors.New("no live session")

// Service keeps the accounts in SQLite.
type Service struct {
	db     *sql.DB
	hasher *hasher
}

// New needs a database with the schema of the package migrations.
func New(db *sql.DB) *Service { return &Service{db: db, hasher: newHasher()} }

type User struct {
	ID    int64
	Email string
}

// createSession signs the user in at now and returns the token for the cookie. It is a part of a larger
// change, such as the first setup, so the caller owns the transaction.
func createSession(ctx context.Context, tx *sql.Tx, userID int64, now time.Time) (string, error) {
	token, hash := newToken()
	_, err := tx.ExecContext(ctx,
		"INSERT INTO auth_sessions (token_hash, user_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)",
		hash, userID, now.UnixMilli(), now.UnixMilli())
	if err != nil {
		return "", fmt.Errorf("create session: %w", err)
	}
	return token, nil
}

// FindSession returns the user whose live session has the token, or ErrNoSession. It counts as a use of the session.
func (s *Service) FindSession(ctx context.Context, token string, now time.Time) (User, error) {
	var user User
	var lastSeen int64
	err := s.db.QueryRowContext(ctx, `
		SELECT users.id, users.email, auth_sessions.last_seen_at
		FROM auth_sessions
		JOIN users ON users.id = auth_sessions.user_id
		WHERE auth_sessions.token_hash = ?
			AND auth_sessions.last_seen_at > ?
			AND auth_sessions.created_at > ?`,
		hashToken(token), now.Add(-sessionIdleTimeout).UnixMilli(), now.Add(-SessionMaxAge).UnixMilli(),
	).Scan(&user.ID, &user.Email, &lastSeen)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNoSession
	}
	if err != nil {
		return User{}, fmt.Errorf("find session: %w", err)
	}
	if touchDue := now.Add(-sessionTouchInterval).UnixMilli(); lastSeen <= touchDue {
		// The condition keeps requests at the same time from writing the same use twice.
		_, err = s.db.ExecContext(ctx,
			"UPDATE auth_sessions SET last_seen_at = ? WHERE token_hash = ? AND last_seen_at <= ?",
			now.UnixMilli(), hashToken(token), touchDue)
		if err != nil {
			return User{}, fmt.Errorf("touch session: %w", err)
		}
	}
	return user, nil
}

// DeleteSession ends the session with the token. It is not an error if there is none.
func (s *Service) DeleteSession(ctx context.Context, token string) error {
	if _, err := s.db.ExecContext(ctx, "DELETE FROM auth_sessions WHERE token_hash = ?", hashToken(token)); err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}
