package server

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/account"
	"github.com/duorabbit/duorabbit/backend/internal/server/contract"
)

type api struct {
	version  string
	accounts *account.Service
}

// now is the only clock of the API: everything below it takes the time as a parameter.
func now() time.Time {
	return time.Now() //nolint:forbidigo // this is where the parameter comes from
}

func (a api) GetVersion(context.Context, contract.GetVersionRequestObject) (contract.GetVersionResponseObject, error) {
	return contract.GetVersion200JSONResponse{Version: a.version}, nil
}

func addAPI(router *http.ServeMux, operations api) {
	closedByDefault := []contract.StrictMiddlewareFunc{operations.requireSession}
	strict := contract.NewStrictHandlerWithOptions(operations, closedByDefault, contract.StrictHTTPServerOptions{
		RequestErrorHandlerFunc:  requestError,
		ResponseErrorHandlerFunc: operationError,
	})
	ownPages := http.NewCrossOriginProtection()
	ownPages.SetDenyHandler(http.HandlerFunc(crossOrigin))
	contract.HandlerWithOptions(strict, contract.StdHTTPServerOptions{
		BaseURL:          "",
		BaseRouter:       router,
		Middlewares:      []contract.MiddlewareFunc{limitBody, ownPages.Handler, neverCached}, // the last runs first
		ErrorHandlerFunc: requestError,
	})
	// Without a method it also takes a known address with another one.
	router.HandleFunc("/api/", routeNotFound)
}

func neverCached(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

// limitBody stops the reading after 64 KiB.
func limitBody(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// MaxBytesReader makes net/http wait a little before it closes the connection: a client that still
		// sends would lose the answer. It recognizes only the writer that net/http itself has made.
		original := w
		if sent, ok := w.(*answer); ok {
			original = sent.ResponseWriter
		}
		r.Body = http.MaxBytesReader(original, r.Body, 64<<10)
		next.ServeHTTP(w, r)
	})
}

func crossOrigin(w http.ResponseWriter, _ *http.Request) {
	writeError(w, http.StatusForbidden, contract.CrossOrigin)
}

func routeNotFound(w http.ResponseWriter, _ *http.Request) {
	writeError(w, http.StatusNotFound, contract.RouteNotFound)
}

// requestError answers when the generated code cannot read the request. The text of err can quote the body,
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
	if r.Context().Err() != nil {
		panic(http.ErrAbortHandler) // the client is gone
	}
	if locked, ok := errors.AsType[account.TooManyAttemptsError](err); ok {
		w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(locked.RetryAfter.Seconds()))))
		writeError(w, http.StatusTooManyRequests, contract.TooManyAttempts)
		return
	}
	switch {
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
