package server

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"sync/atomic"
	"time"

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
	id := ""
	if sent.Id != nil {
		id = *sent.Id
	}
	seen := visitOf(ctx)
	err := a.events.Accept(ctx, sent.Project, id, sent.Url, referrer, seen.client, seen.isProxy, seen.userAgent, now())
	if err != nil {
		return nil, fmt.Errorf("take an event: %w", err)
	}
	return contract.SendEvent202Response{}, nil
}

func (a api) GetStats(ctx context.Context, request contract.GetStatsRequestObject) (contract.GetStatsResponseObject, error) {
	days, err := a.events.Stats(ctx, request.Id, request.Params.From.Time, request.Params.To.Time, now())
	if err != nil {
		return nil, fmt.Errorf("get the statistics: %w", err)
	}
	list := make(contract.GetStats200JSONResponse, len(days))
	for i, day := range days {
		list[i] = contract.Day{Date: openapi.Date{Time: day.Date}, Pageviews: day.Pageviews, Visitors: day.Visitors}
	}
	return list, nil
}

var errInvalidSince = errors.New("invalid tracking time")

const trackingTime = "2006-01-02T15:04:05.000000Z"

func (a api) GetTrackingStatus(
	ctx context.Context, request contract.GetTrackingStatusRequestObject,
) (contract.GetTrackingStatusResponseObject, error) {
	start := now().UTC()
	var since *time.Time
	if raw := request.Params.Since; raw != nil {
		parsed, err := time.Parse(trackingTime, *raw)
		if err != nil || parsed.Format(trackingTime) != *raw {
			return nil, errInvalidSince
		}
		since = &parsed
	}
	latest, recorded, err := a.events.TrackingStatus(ctx, request.Id, start, since)
	if err != nil {
		return nil, fmt.Errorf("get the tracking status: %w", err)
	}
	response := contract.GetTrackingStatus200JSONResponse{
		ServerTime: start.Format(trackingTime), HasPageviews: nil, LastPageview: nil,
	}
	if since == nil {
		response.HasPageviews = &recorded
	}
	if latest != nil {
		response.LastPageview = &contract.RecordedPageview{Host: latest.Host, Time: latest.Time.UTC().Format(trackingTime)}
	}
	return response, nil
}

type visitKey struct{}

// visit is what a request tells about its visitor.
type visit struct {
	client    netip.Addr
	isProxy   bool // client is a trusted proxy, with any number of people behind it
	userAgent string
}

func visitOf(ctx context.Context) visit {
	seen, ok := ctx.Value(visitKey{}).(visit)
	if !ok {
		panic("a request came past identifyClients")
	}
	return seen
}

// noForwardedFor tells the owner of a proxy that the visitors behind it count as one, which no answer shows.
const noForwardedFor = "an event came from a trusted proxy without X-Forwarded-For, and all visitors behind it count " +
	"as one: make the proxy add the header"

// identifyClients gives the context of a request its visit. It warns once of an event from a trusted proxy that did
// not name the client.
func identifyClients(trustedProxies []netip.Prefix, logger *slog.Logger) contract.MiddlewareFunc {
	var warned atomic.Bool
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			client := clientAddress(r, trustedProxies)
			seen := visit{client: client, isProxy: trusts(trustedProxies, client), userAgent: r.UserAgent()}
			if r.Pattern == eventRoute && r.Header.Get("X-Forwarded-For") == "" && seen.isProxy &&
				warned.CompareAndSwap(false, true) {
				logger.WarnContext(r.Context(), noForwardedFor)
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), visitKey{}, seen)))
		})
	}
}

// clientAddress is the address of the connection, unless a trusted proxy made it. Each proxy adds on the right of
// X-Forwarded-For the address that it got the request from, and the client can write anything on the left. So the
// client is the first address from the right that is not trusted.
func clientAddress(r *http.Request, trustedProxies []netip.Prefix) netip.Addr {
	connection, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return netip.Addr{} // net/http takes it from a connection of TCP
	}
	client := connection.Addr().Unmap()
	if !trusts(trustedProxies, client) {
		return client
	}
	var hops []string
	for _, header := range r.Header.Values("X-Forwarded-For") {
		hops = append(hops, strings.Split(header, ",")...)
	}
	for _, hop := range slices.Backward(hops) {
		addr, ok := hopAddress(strings.TrimSpace(hop))
		if !ok { // no proxy writes this, so the client did
			return client
		}
		if client = addr.Unmap(); !trusts(trustedProxies, client) {
			return client
		}
	}
	return client
}

func trusts(trustedProxies []netip.Prefix, addr netip.Addr) bool {
	return slices.ContainsFunc(trustedProxies, func(network netip.Prefix) bool { return network.Contains(addr) })
}

// hopAddress is the address in an entry of X-Forwarded-For. Some proxies, such as Azure Application Gateway, add its
// port.
func hopAddress(hop string) (netip.Addr, bool) {
	if withPort, err := netip.ParseAddrPort(hop); err == nil {
		return withPort.Addr(), true
	}
	addr, err := netip.ParseAddr(hop)
	return addr, err == nil
}
