package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"math"
	"net/http"
	"net/netip"
	"strconv"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/account"
	"github.com/duorabbit/duorabbit/backend/internal/event"
	"github.com/duorabbit/duorabbit/backend/internal/project"
	"github.com/duorabbit/duorabbit/backend/internal/server/contract"
)

type api struct {
	version  string
	accounts *account.Service
	projects *project.Service
	events   *event.Service
}

// now is the only clock of the API: everything below it takes the time as a parameter.
func now() time.Time {
	return time.Now() //nolint:forbidigo // this is where the parameter comes from
}

func (a api) GetVersion(context.Context, contract.GetVersionRequestObject) (contract.GetVersionResponseObject, error) {
	return contract.GetVersion200JSONResponse{Version: a.version}, nil
}

func addAPI(router *http.ServeMux, operations api, trustedProxies []netip.Prefix, logger *slog.Logger) {
	closedByDefault := []contract.StrictMiddlewareFunc{operations.requireSession}
	strict := contract.NewStrictHandlerWithOptions(operations, closedByDefault, contract.StrictHTTPServerOptions{
		RequestErrorHandlerFunc:  requestError,
		ResponseErrorHandlerFunc: operationError,
	})
	ownPages := http.NewCrossOriginProtection()
	ownPages.SetDenyHandler(http.HandlerFunc(crossOrigin))
	ownPages.AddInsecureBypassPattern(eventRoute) // sites send it, and it has no session that they could borrow
	contract.HandlerWithOptions(strict, contract.StdHTTPServerOptions{
		BaseURL:    "",
		BaseRouter: router,
		// The last runs first.
		Middlewares: []contract.MiddlewareFunc{
			readBody, ownPages.Handler, neverCached, openToSites, identifyClients(trustedProxies, logger),
		},
		ErrorHandlerFunc: requestError,
	})
	// Without a method it also takes a known address with another one.
	router.HandleFunc("/api/", routeNotFound)
}

// eventRoute is the pattern of the operation that pages of other sites call.
const eventRoute = "POST /api/event"

// openToSites lets the script on a site read every answer to an event, also those of readBody, so that the owner of
// the site sees why one is refused.
func openToSites(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Pattern == eventRoute {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		}
		next.ServeHTTP(w, r)
	})
}

func neverCached(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

// readBody reads the whole body, up to 64 KiB, before the operation. The generated code stops at the end of
// the JSON, and as long as something is left, net/http does not notice that the client is gone: the operation
// would go on for nobody.
//
// The upload of a picture only gets its limit here, 1 MiB, and reads the body itself, after the session is
// checked: otherwise anyone could make the server hold a megabyte for each request.
func readBody(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// MaxBytesReader makes net/http wait a little before it closes the connection: a client that still
		// sends would lose the answer. It recognizes only the writer that net/http itself has made.
		original := w
		if sent, ok := w.(*answer); ok {
			original = sent.ResponseWriter
		}
		if r.Pattern == "PUT /api/projects/{id}/picture" {
			r.Body = http.MaxBytesReader(original, r.Body, 1<<20)
			next.ServeHTTP(w, r)
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(original, r.Body, 64<<10))
		if err != nil {
			requestError(w, r, err)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		next.ServeHTTP(w, r)
	})
}

func crossOrigin(w http.ResponseWriter, _ *http.Request) {
	writeError(w, http.StatusForbidden, contract.CrossOrigin)
}

func routeNotFound(w http.ResponseWriter, _ *http.Request) {
	writeError(w, http.StatusNotFound, contract.RouteNotFound)
}

// requestError answers when the request cannot be read. The text of err can quote the body,
// so nobody gets it.
func requestError(w http.ResponseWriter, _ *http.Request, err error) {
	if _, tooLarge := errors.AsType[*http.MaxBytesError](err); tooLarge {
		writeError(w, http.StatusRequestEntityTooLarge, contract.RequestTooLarge)
		return
	}
	writeError(w, http.StatusBadRequest, contract.InvalidRequest)
}

// operationError is the one place that gives an error of an operation its status and code. An error that is
// not here is a failure of the server: serveSafely catches the panic, logs the error without its text, which
// can quote the request, and sends the answer.
func operationError(w http.ResponseWriter, r *http.Request, err error) {
	// This one goes first: net/http ends the context of a request when its body cannot be read.
	if errors.Is(err, errUnreadBody) {
		requestError(w, r, err)
		return
	}
	if r.Context().Err() != nil {
		panic(http.ErrAbortHandler) // the client is gone
	}
	if locked, ok := errors.AsType[account.TooManyAttemptsError](err); ok {
		w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(locked.RetryAfter.Seconds()))))
		writeError(w, http.StatusTooManyRequests, contract.TooManyAttempts)
		return
	}
	switch {
	case errors.Is(err, errInvalidSince):
		writeError(w, http.StatusBadRequest, contract.InvalidRequest)
	case errors.Is(err, account.ErrNoSession):
		writeError(w, http.StatusUnauthorized, contract.Unauthenticated)
	case errors.Is(err, account.ErrInvalidCredentials):
		writeError(w, http.StatusUnauthorized, contract.InvalidCredentials)
	case errors.Is(err, account.ErrWrongPassword):
		writeError(w, http.StatusForbidden, contract.WrongPassword)
	case errors.Is(err, account.ErrAlreadySetUp):
		writeError(w, http.StatusConflict, contract.AlreadySetUp)
	case errors.Is(err, account.ErrInvalidEmail):
		writeError(w, http.StatusBadRequest, contract.InvalidEmail)
	case errors.Is(err, account.ErrInvalidPassword):
		writeError(w, http.StatusBadRequest, contract.InvalidPassword)
	case errors.Is(err, account.ErrSamePassword):
		writeError(w, http.StatusBadRequest, contract.SamePassword)
	case errors.Is(err, account.ErrWeakPassword):
		writeError(w, http.StatusBadRequest, contract.WeakPassword)
	case errors.Is(err, project.ErrNotFound):
		writeError(w, http.StatusNotFound, contract.ProjectNotFound)
	case errors.Is(err, project.ErrNoPicture):
		writeError(w, http.StatusNotFound, contract.PictureNotFound)
	case errors.Is(err, project.ErrInvalidName):
		writeError(w, http.StatusBadRequest, contract.InvalidName)
	case errors.Is(err, project.ErrInvalidDescription):
		writeError(w, http.StatusBadRequest, contract.InvalidDescription)
	case errors.Is(err, project.ErrInvalidTimeZone):
		writeError(w, http.StatusBadRequest, contract.InvalidTimeZone)
	case errors.Is(err, project.ErrInvalidDomain):
		writeError(w, http.StatusBadRequest, contract.InvalidDomain)
	case errors.Is(err, project.ErrTooManyDomains):
		writeError(w, http.StatusBadRequest, contract.TooManyDomains)
	case errors.Is(err, project.ErrInvalidPicture):
		writeError(w, http.StatusBadRequest, contract.InvalidPicture)
	case errors.Is(err, event.ErrInvalidEvent):
		writeError(w, http.StatusBadRequest, contract.InvalidEvent)
	case errors.Is(err, event.ErrDomainNotAllowed):
		writeError(w, http.StatusForbidden, contract.DomainNotAllowed)
	case errors.Is(err, event.ErrOverloaded):
		writeError(w, http.StatusServiceUnavailable, contract.EventsOverloaded)
	case errors.Is(err, event.ErrInvalidPeriod):
		writeError(w, http.StatusBadRequest, contract.InvalidPeriod)
	default:
		panic(err)
	}
}

func writeError(w http.ResponseWriter, status int, code contract.ErrorCode) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(contract.Error{Code: code}); err != nil {
		panic(http.ErrAbortHandler) // the client is gone
	}
}
