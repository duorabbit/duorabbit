package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"testing/fstest"
	"time"
)

// asScript is what the tracker sends: a browser asks nothing before a request of this type.
func asScript() http.Header {
	return http.Header{"Content-Type": {"text/plain;charset=UTF-8"}}
}

func TestEventOfAProjectThatStaysIsAccepted(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	send := func() reply {
		t.Helper()
		return call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), asScript())
	}

	wantAccepted(t, send())
	wantEventReply(t, call(t, "POST", p.url+"/api/event", pageview("unknown", "https://example.com/"), asScript()),
		http.StatusNotFound, unknownProject)
	call(t, "DELETE", p.url+"/api/projects/"+id, "", session)
	wantEventReply(t, send(), http.StatusNotFound, unknownProject)
	call(t, "POST", p.url+"/api/projects/"+id+"/restore", "", session)
	wantAccepted(t, send())
}

func TestStatsCountTheViewsOfEachDay(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	for range 2 {
		wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), asScript()))
	}
	waitForPageviewsToday(t, p.url, session, id, 2)
}

func pageview(project, url string) string {
	return fmt.Sprintf(`{"project":%q,"url":%q}`, project, url)
}

// wantAccepted checks the answer to an event that the server took.
func wantAccepted(t *testing.T, got reply) {
	t.Helper()
	if got.status != http.StatusAccepted || got.body != "" || got.header.Get("Access-Control-Allow-Origin") != "*" {
		t.Errorf("%s = %d %q with Access-Control-Allow-Origin %q, want 202, no body and *",
			got.request, got.status, got.body, got.header.Get("Access-Control-Allow-Origin"))
	}
}

// wantEventReply is wantReply for an event: a site sees every answer, so that its owner learns why.
func wantEventReply(t *testing.T, got reply, status int, body string) {
	t.Helper()
	wantReply(t, got, status, body)
	if origin := got.header.Get("Access-Control-Allow-Origin"); origin != "*" {
		t.Errorf("%s has Access-Control-Allow-Origin %q, want *", got.request, origin)
	}
}

type statsDay struct {
	Date      string `json:"date"`
	Pageviews int    `json:"pageviews"`
}

// waitForPageviewsToday waits until the server has written the events. Today begins with yesterday, because in UTC
// the day can change during the test.
func waitForPageviewsToday(t *testing.T, url string, session http.Header, id string, want int) {
	t.Helper()
	today := time.Now().UTC() //nolint:forbidigo // the server takes the real time too
	from, to := today.AddDate(0, 0, -1).Format(time.DateOnly), today.Format(time.DateOnly)
	got := 0
	for range 100 {
		stats := call(t, "GET", url+"/api/projects/"+id+"/stats?from="+from+"&to="+to, "", session)
		var days []statsDay
		if err := json.Unmarshal([]byte(stats.body), &days); err != nil || stats.status != http.StatusOK ||
			len(days) != 2 || days[0].Date != from || days[1].Date != to {
			t.Fatalf("%s = %d %s, want 200 and the days %s and %s", stats.request, stats.status, stats.body, from, to)
		}
		if got = days[0].Pageviews + days[1].Pageviews; got == want {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Errorf("the project has %d views today, want %d", got, want)
}
