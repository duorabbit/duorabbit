package main

import (
	"errors"
	"fmt"
	"io"
	"maps"
	"net"
	"net/http"
	"strings"
	"testing"
	"testing/fstest"
)

// The beginnings of real files. What follows them is never looked at, so it is whatever a test needs.
const (
	png  = "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
	jpeg = "\xff\xd8\xff\xe0\x00\x10JFIF\x00"
	webp = "RIFF\x24\x00\x00\x00WEBPVP8 "

	maxPicture = 1_048_576
)

func TestPictureComesBackAsItWasSent(t *testing.T) {
	t.Parallel()
	url, picture, session := startWithProject(t)
	for _, test := range []struct{ file, sentType, wantType string }{
		{png, "image/png", "image/png"},
		{jpeg, "image/svg+xml", "image/jpeg"},
		{webp, "text/html", "image/webp"},
		{sized(png, maxPicture), "", "image/png"},
		{sized(jpeg, maxPicture), "application/json", "image/jpeg"},
		{sized(webp, maxPicture), "image/webp", "image/webp"},
	} {
		session.Set("Content-Type", test.sentType)
		wantNoContent(t, call(t, "PUT", url+picture, test.file, session))
		wantPicture(t, call(t, "GET", url+picture, "", session), test.file, test.wantType)
	}
}

func TestRefusedPictureLeavesTheOldOne(t *testing.T) {
	t.Parallel()
	url, picture, session := startWithProject(t)
	session.Set("Content-Type", "image/png")
	wantNoContent(t, call(t, "PUT", url+picture, png, session))
	for _, test := range []struct {
		file   string
		status int
		code   string
	}{
		{sized(jpeg, maxPicture+1), http.StatusRequestEntityTooLarge, "request_too_large"},
		{sized(jpeg, 10*maxPicture), http.StatusRequestEntityTooLarge, "request_too_large"},
		{`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`, http.StatusBadRequest, "invalid_picture"},
		{`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>`, http.StatusBadRequest, "invalid_picture"},
		{"", http.StatusBadRequest, "invalid_picture"},
		{"GIF89a\x01\x00\x01\x00", http.StatusBadRequest, "invalid_picture"},
		{" " + png, http.StatusBadRequest, "invalid_picture"},
	} {
		refused := call(t, "PUT", url+picture, test.file, session)
		wantReply(t, refused, test.status, fmt.Sprintf(`{"code":%q}`, test.code))
		wantPicture(t, call(t, "GET", url+picture, "", session), png, "image/png")
	}
}

func TestUnfinishedUploadLeavesTheOldPicture(t *testing.T) {
	t.Parallel()
	url, picture, session := startWithProject(t)
	wantNoContent(t, call(t, "PUT", url+picture, png, session))
	head := "PUT " + picture + " HTTP/1.1\r\nHost: example.com\r\nCookie: " + session.Get("Cookie") + "\r\n"
	for _, unfinished := range []string{
		head + "Content-Length: 99\r\n\r\n" + jpeg,
		head + fmt.Sprintf("Transfer-Encoding: chunked\r\n\r\n%x\r\n%s\r\n", len(jpeg), jpeg),
	} {
		answer, err := send(t, url, unfinished)
		if err != nil {
			t.Error(err)
		}
		wantAll(t, answer, "HTTP/1.1 400 Bad Request\r\n", `{"code":"invalid_request"}`)
		wantPicture(t, call(t, "GET", url+picture, "", session), png, "image/png")
	}
}

// It takes 10 seconds, the time that a client has for a whole request.
func TestSlowUploadLeavesTheOldPicture(t *testing.T) {
	t.Parallel()
	url, picture, session := startWithProject(t)
	wantNoContent(t, call(t, "PUT", url+picture, png, session))
	conn, err := new(net.Dialer).DialContext(t.Context(), "tcp", strings.TrimPrefix(url, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	_, writeErr := fmt.Fprintf(conn, "PUT %s HTTP/1.1\r\nHost: example.com\r\nCookie: %s\r\nContent-Length: 99\r\n\r\n%s",
		picture, session.Get("Cookie"), jpeg)
	answer, readErr := io.ReadAll(conn) // the rest of the file never comes, and the connection stays open
	if err = errors.Join(writeErr, readErr, conn.Close()); err != nil {
		t.Error(err)
	}
	wantAll(t, string(answer), "HTTP/1.1 400 Bad Request\r\n", `{"code":"invalid_request"}`)
	wantPicture(t, call(t, "GET", url+picture, "", session), png, "image/png")
}

// Nobody can make the server keep a large file without a session: it refuses before it reads.
func TestUploadNeedsASessionBeforeItsBody(t *testing.T) {
	t.Parallel()
	url, picture, session := startWithProject(t)
	wantNoContent(t, call(t, "PUT", url+picture, png, session))
	// A client that asks to close the connection often loses the answer while it still sends.
	client := &http.Client{Transport: &http.Transport{}}
	for _, header := range []http.Header{nil, {"Cookie": {"__Host-session=" + strings.Repeat("a", 43)}}} {
		for _, size := range []int{len(jpeg), maxPicture, 50 * maxPicture} {
			refused := callWith(t, client, "PUT", url+picture, sized(jpeg, size), header)
			wantReply(t, refused, http.StatusUnauthorized, unauthenticated)
		}
	}
	wantPicture(t, call(t, "GET", url+picture, "", session), png, "image/png")
}

func TestProjectTellsWhetherItHasAPicture(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	other := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	wantNoContent(t, call(t, "PUT", p.url+"/api/projects/"+other+"/picture", jpeg, session))
	id := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	picture := "/api/projects/" + id + "/picture"

	want := func(project string) {
		t.Helper()
		address := p.url + "/api/projects/" + id
		list := "[" + withPicture(aShop().json(other)) + "," + project + "]"
		wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, list)
		wantReply(t, call(t, "GET", address, "", session), http.StatusOK, project)
		wantReply(t, call(t, "PUT", address, aShop().json(""), session), http.StatusOK, project)
	}
	want(aShop().json(id))
	wantNoContent(t, call(t, "PUT", p.url+picture, sized(png, maxPicture), session))
	want(withPicture(aShop().json(id)))

	p.stop()
	p = startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	want(withPicture(aShop().json(id)))
	wantPicture(t, call(t, "GET", p.url+picture, "", session), sized(png, maxPicture), "image/png")

	wantNoContent(t, call(t, "DELETE", p.url+picture, "", session))
	want(aShop().json(id))
	wantPicture(t, call(t, "GET", p.url+"/api/projects/"+other+"/picture", "", session), jpeg, "image/jpeg")
}

func TestRemovedPictureIsNotFound(t *testing.T) {
	t.Parallel()
	url, picture, session := startWithProject(t)
	const none = `{"code":"picture_not_found"}`
	wantReply(t, call(t, "GET", url+picture, "", session), http.StatusNotFound, none)
	wantNoContent(t, call(t, "DELETE", url+picture, "", session))
	wantNoContent(t, call(t, "PUT", url+picture, png, session))
	for range 2 {
		wantNoContent(t, call(t, "DELETE", url+picture, "", session))
		wantReply(t, call(t, "GET", url+picture, "", session), http.StatusNotFound, none)
	}
}

func TestPageOfAnotherOriginCannotChangeAPicture(t *testing.T) {
	t.Parallel()
	url, picture, session := startWithProject(t)
	wantNoContent(t, call(t, "PUT", url+picture, png, session))
	for _, header := range []http.Header{{"Sec-Fetch-Site": {"cross-site"}}, {"Origin": {"https://other.example.com"}}} {
		maps.Copy(header, session)
		for _, method := range []string{"PUT", "DELETE"} {
			wantReply(t, call(t, method, url+picture, jpeg, header), http.StatusForbidden, `{"code":"cross_origin"}`)
		}
	}
	wantPicture(t, call(t, "GET", url+picture, "", session), png, "image/png")
}

func TestOnlyAnUploadMayBeLargeAndWaitsForTheSession(t *testing.T) {
	t.Parallel()
	url, picture, session := startWithProject(t)
	project := strings.TrimSuffix(picture, "/picture")
	large := aShop().json("") + strings.Repeat(" ", 64<<10)
	for _, header := range []http.Header{nil, session} {
		for _, operation := range []struct{ method, path string }{
			{"POST", "/api/projects"}, {"PUT", project}, {"DELETE", picture},
		} {
			refused := call(t, operation.method, url+operation.path, large, header)
			wantReply(t, refused, http.StatusRequestEntityTooLarge, `{"code":"request_too_large"}`)
		}
	}
}

// withPicture turns the JSON of a project without a picture into that of one with a picture.
func withPicture(project string) string {
	return strings.Replace(project, `"has_picture":false`, `"has_picture":true`, 1)
}

// sized is a picture of that many bytes.
func sized(beginning string, size int) string {
	return beginning + strings.Repeat("\x00", size-len(beginning))
}

// startWithProject runs the program with one project and returns the path of its picture too.
func startWithProject(t *testing.T) (url, picture string, session http.Header) {
	t.Helper()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session = sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	return p.url, "/api/projects/" + id + "/picture", session
}

func wantPicture(t *testing.T, got reply, file, contentType string) {
	t.Helper()
	if got.status != http.StatusOK || got.body != file {
		t.Errorf("%s = %d %.60q, %d bytes, want 200 %.60q, %d bytes",
			got.request, got.status, got.body, len(got.body), file, len(file))
	}
	for name, want := range map[string]string{
		"Content-Type": contentType, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
	} {
		if value := got.header.Get(name); value != want {
			t.Errorf("%s has %s %q, want %q", got.request, name, value, want)
		}
	}
}

func wantNoContent(t *testing.T, got reply) {
	t.Helper()
	if got.status != http.StatusNoContent || got.body != "" || got.header.Get("Cache-Control") != "no-store" {
		t.Errorf("%s = %d %q with Cache-Control %q, want 204, no body and no-store",
			got.request, got.status, got.body, got.header.Get("Cache-Control"))
	}
}
