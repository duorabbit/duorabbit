package project

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"

	"github.com/duorabbit/duorabbit/backend/internal/project/queries"
)

var (
	ErrInvalidPicture = errors.New("not a PNG, JPEG or WebP file")
	// ErrNoPicture means that the project is there and has no picture.
	ErrNoPicture = errors.New("the project has no picture")
)

// SetPicture gives the project this file as its picture. It fails with ErrInvalidPicture and, when the file is
// good, with ErrNotFound.
func (s *Service) SetPicture(ctx context.Context, id string, file []byte) error {
	switch http.DetectContentType(file) {
	case "image/png", "image/jpeg", "image/webp":
	default:
		return ErrInvalidPicture
	}
	saved, err := s.queries.SetPicture(ctx, queries.SetPictureParams{Content: file, ID: id})
	if err != nil {
		return fmt.Errorf("save the picture: %w", err)
	}
	if saved == 0 {
		return ErrNotFound
	}
	return nil
}

// Picture returns the file and its type, such as image/png. It fails with ErrNotFound or ErrNoPicture.
func (s *Service) Picture(ctx context.Context, id string) (file []byte, contentType string, err error) {
	file, err = s.queries.FindPicture(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", ErrNotFound
	}
	if err != nil {
		return nil, "", fmt.Errorf("find the picture: %w", err)
	}
	if file == nil {
		return nil, "", ErrNoPicture
	}
	return file, http.DetectContentType(file), nil
}

// DeletePicture succeeds too if the project has no picture. It fails with ErrNotFound.
func (s *Service) DeletePicture(ctx context.Context, id string) error {
	if err := s.queries.DeletePicture(ctx, id); err != nil {
		return fmt.Errorf("delete the picture: %w", err)
	}
	_, err := s.Find(ctx, id)
	return err
}
