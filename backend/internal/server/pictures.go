package server

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"

	"github.com/duorabbit/duorabbit/backend/internal/server/contract"
)

// errUnreadBody is for the operation that reads the body itself.
var errUnreadBody = errors.New("the body did not arrive whole or is too large")

func (a api) GetPicture(
	ctx context.Context, request contract.GetPictureRequestObject,
) (contract.GetPictureResponseObject, error) {
	file, contentType, err := a.projects.Picture(ctx, request.Id)
	if err != nil {
		return nil, fmt.Errorf("get a picture: %w", err)
	}
	return contract.GetPicture200ImageResponse{
		Body:          bytes.NewReader(file),
		Headers:       contract.GetPicture200ResponseHeaders{XContentTypeOptions: "nosniff"},
		ContentType:   contentType,
		ContentLength: int64(len(file)),
	}, nil
}

func (a api) SetPicture(
	ctx context.Context, request contract.SetPictureRequestObject,
) (contract.SetPictureResponseObject, error) {
	file, err := io.ReadAll(request.Body)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", errUnreadBody, err)
	}
	if err = a.projects.SetPicture(ctx, request.Id, file); err != nil {
		return nil, fmt.Errorf("set a picture: %w", err)
	}
	return contract.SetPicture204Response{}, nil
}

func (a api) DeletePicture(
	ctx context.Context, request contract.DeletePictureRequestObject,
) (contract.DeletePictureResponseObject, error) {
	if err := a.projects.DeletePicture(ctx, request.Id); err != nil {
		return nil, fmt.Errorf("delete a picture: %w", err)
	}
	return contract.DeletePicture204Response{}, nil
}
