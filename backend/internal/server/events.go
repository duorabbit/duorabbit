package server

import (
	"context"
	"fmt"

	openapi "github.com/oapi-codegen/runtime/types"

	"github.com/duorabbit/duorabbit/backend/internal/server/contract"
)

func (a api) SendEvent(
	ctx context.Context, request contract.SendEventRequestObject,
) (contract.SendEventResponseObject, error) {
	sent := request.Body
	referrer := ""
	if sent.Referrer != nil {
		referrer = *sent.Referrer
	}
	if err := a.events.Accept(ctx, sent.Project, sent.Url, referrer, now()); err != nil {
		return nil, fmt.Errorf("take an event: %w", err)
	}
	return contract.SendEvent202Response{}, nil
}

func (a api) GetStats(ctx context.Context, request contract.GetStatsRequestObject) (contract.GetStatsResponseObject, error) {
	days, err := a.events.Stats(ctx, request.Id, request.Params.From.Time, request.Params.To.Time)
	if err != nil {
		return nil, fmt.Errorf("get the statistics: %w", err)
	}
	list := make(contract.GetStats200JSONResponse, len(days))
	for i, day := range days {
		list[i] = contract.Day{Date: openapi.Date{Time: day.Date}, Pageviews: day.Pageviews}
	}
	return list, nil
}
