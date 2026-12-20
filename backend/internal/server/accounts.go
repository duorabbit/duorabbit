package server

import (
	"context"
	"fmt"
	"net/http"

	"github.com/duorabbit/duorabbit/backend/internal/account"
	"github.com/duorabbit/duorabbit/backend/internal/server/contract"
)

func (a api) GetSetup(ctx context.Context, _ contract.GetSetupRequestObject) (contract.GetSetupResponseObject, error) {
	needed, err := a.accounts.NeedsSetup(ctx)
	if err != nil {
		return nil, fmt.Errorf("look at the setup: %w", err)
	}
	return contract.GetSetup200JSONResponse{Needed: needed}, nil
}

func (a api) SetUp(ctx context.Context, request contract.SetUpRequestObject) (contract.SetUpResponseObject, error) {
	user, token, err := a.accounts.SetUp(ctx, request.Body.Email, request.Body.Password, now())
	if err != nil {
		return nil, fmt.Errorf("set up: %w", err)
	}
	return contract.SetUp201JSONResponse{
		Body:    contract.User{Email: user.Email},
		Headers: contract.SetUp201ResponseHeaders{SetCookie: sessionCookie(token)},
	}, nil
}

func (a api) LogIn(ctx context.Context, request contract.LogInRequestObject) (contract.LogInResponseObject, error) {
	user, token, err := a.accounts.LogIn(ctx, request.Body.Email, request.Body.Password, now())
	if err != nil {
		return nil, fmt.Errorf("log in: %w", err)
	}
	return contract.LogIn200JSONResponse{
		Body:    contract.User{Email: user.Email},
		Headers: contract.LogIn200ResponseHeaders{SetCookie: sessionCookie(token)},
	}, nil
}

func (a api) LogOut(ctx context.Context, request contract.LogOutRequestObject) (contract.LogOutResponseObject, error) {
	if token := request.Params.Session; token != nil {
		if err := a.accounts.DeleteSession(ctx, *token); err != nil {
			return nil, fmt.Errorf("log out: %w", err)
		}
	}
	return contract.LogOut204Response{Headers: contract.LogOut204ResponseHeaders{SetCookie: sessionCookie("")}}, nil
}

func (a api) GetMe(ctx context.Context, _ contract.GetMeRequestObject) (contract.GetMeResponseObject, error) {
	return contract.GetMe200JSONResponse{Email: signedIn(ctx).Email}, nil
}

func (a api) ChangePassword(
	ctx context.Context, request contract.ChangePasswordRequestObject,
) (contract.ChangePasswordResponseObject, error) {
	token, err := a.accounts.ChangePassword(
		ctx, signedIn(ctx), request.Body.CurrentPassword, request.Body.NewPassword, now())
	if err != nil {
		return nil, fmt.Errorf("change the password: %w", err)
	}
	return contract.ChangePassword204Response{
		Headers: contract.ChangePassword204ResponseHeaders{SetCookie: sessionCookie(token)},
	}, nil
}

const sessionCookieName = "__Host-session"

// sessionCookie without a token removes the cookie. Chromium ignores that if the attributes are not the same.
func sessionCookie(token string) string {
	maxAge := int(account.SessionMaxAge.Seconds())
	if token == "" {
		maxAge = -1 // written as Max-Age=0
	}
	return (&http.Cookie{
		Name:     sessionCookieName,
		Value:    token,
		Path:     "/",
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
	}).String()
}

type signedInKey struct{}

// signedIn returns the user of the session. Only an operation that needsNoSession has none.
func signedIn(ctx context.Context) account.User {
	user, ok := ctx.Value(signedInKey{}).(account.User)
	if !ok {
		panic("an operation that works without a session asked whose it is")
	}
	return user
}

// needsNoSession lists the operations that anyone may call. The code generated from the contract knows
// nothing of its security, so whatever is missing here stays closed.
func needsNoSession(operation string) bool {
	switch operation {
	case "GetVersion", "GetSetup", "SetUp", "LogIn", "LogOut", "SendEvent":
		return true
	default:
		return false
	}
}

// requireSession runs after the body is decoded: broken JSON is reported before a missing session. Only a
// picture is not read yet.
func (a api) requireSession(next contract.StrictHandlerFunc, operation string) contract.StrictHandlerFunc {
	if needsNoSession(operation) {
		return next
	}
	return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
		cookie, err := r.Cookie(sessionCookieName)
		if err != nil {
			return nil, account.ErrNoSession
		}
		user, err := a.accounts.FindSession(ctx, cookie.Value, now())
		if err != nil {
			return nil, fmt.Errorf("check the session: %w", err)
		}
		return next(context.WithValue(ctx, signedInKey{}, user), w, r, request)
	}
}
