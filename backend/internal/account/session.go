package account

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/account/queries"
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
	db      *sql.DB // begins the transactions
	queries *queries.Queries
	hasher  *hasher
}

// New needs a database with the schema of the package migrations.
func New(db *sql.DB) *Service {
	return &Service{db: db, queries: queries.New(db), hasher: newHasher()}
}

type User struct {
	ID    int64
	Email string
}

// createSession signs the user in at now and returns the token for the cookie. It is a part of a larger
// change, such as the first setup, so the caller passes the queries of its transaction.
func createSession(ctx context.Context, inTx *queries.Queries, userID int64, now time.Time) (string, error) {
	token, hash := newToken()
	err := inTx.CreateSession(ctx, queries.CreateSessionParams{TokenHash: hash, UserID: userID, Now: now.UnixMilli()})
	if err != nil {
		return "", fmt.Errorf("create session: %w", err)
	}
	return token, nil
}

// FindSession returns the user whose live session has the token, or ErrNoSession. It counts as a use of the session.
func (s *Service) FindSession(ctx context.Context, token string, now time.Time) (User, error) {
	session, err := s.queries.FindSession(ctx, queries.FindSessionParams{
		TokenHash:    hashToken(token),
		SeenAfter:    now.Add(-sessionIdleTimeout).UnixMilli(),
		CreatedAfter: now.Add(-SessionMaxAge).UnixMilli(),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNoSession
	}
	if err != nil {
		return User{}, fmt.Errorf("find session: %w", err)
	}
	if touchDue := now.Add(-sessionTouchInterval).UnixMilli(); session.LastSeenAt <= touchDue {
		// The condition keeps requests at the same time from writing the same use twice.
		err = s.queries.TouchSession(ctx, queries.TouchSessionParams{
			Now: now.UnixMilli(), TokenHash: hashToken(token), TouchDue: touchDue,
		})
		if err != nil {
			return User{}, fmt.Errorf("touch session: %w", err)
		}
	}
	return User{ID: session.ID, Email: session.Email}, nil
}

// DeleteSession ends the session with the token. It is not an error if there is none.
func (s *Service) DeleteSession(ctx context.Context, token string) error {
	if err := s.queries.DeleteSession(ctx, hashToken(token)); err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}
