package server

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/duorabbit/duorabbit/backend/internal/server/contract"
)

// api answers the operations of the contract.
type api struct {
	version string
}

func (a api) GetVersion(context.Context, contract.GetVersionRequestObject) (contract.GetVersionResponseObject, error) {
	return contract.GetVersion200JSONResponse{Version: a.version}, nil
}

func addAPI(router *http.ServeMux, version string) {
	strict := contract.NewStrictHandlerWithOptions(api{version: version}, nil, contract.StrictHTTPServerOptions{
		RequestErrorHandlerFunc:  internalError,
		ResponseErrorHandlerFunc: internalError,
	})
	contract.HandlerWithOptions(strict, contract.StdHTTPServerOptions{
		BaseURL:          "",
		BaseRouter:       router,
		Middlewares:      []contract.MiddlewareFunc{neverCached},
		ErrorHandlerFunc: internalError,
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

func routeNotFound(w http.ResponseWriter, _ *http.Request) {
	writeError(w, http.StatusNotFound, contract.RouteNotFound)
}

// internalError takes every error that the generated code reports: no operation has input yet, so none
// is the fault of the client. By default the client would get the text, which can quote the request.
// serveSafely catches the panic: it logs the error without its text and sends the answer.
func internalError(_ http.ResponseWriter, r *http.Request, err error) {
	if r.Context().Err() != nil {
		panic(http.ErrAbortHandler) // the client is gone
	}
	panic(err)
}

func writeError(w http.ResponseWriter, status int, code contract.ErrorCode) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(contract.Error{Code: code}); err != nil {
		panic(http.ErrAbortHandler) // the client is gone
	}
}
