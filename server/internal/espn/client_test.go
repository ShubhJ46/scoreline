package espn

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

// fakeESPN serves football.json as the current day, football-yesterday.json for 12 Dec, and an empty
// scoreboard for any other date. failDates answer with ESPN's error body.
type fakeESPN struct {
	requests  atomic.Int32
	failDates map[string]bool
}

func (f *fakeESPN) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.requests.Add(1)
	if r.URL.Query().Get("limit") != eventLimit {
		http.Error(w, "missing limit", http.StatusBadRequest)
		return
	}
	date := r.URL.Query().Get("dates")
	switch {
	case f.failDates[date]:
		io.WriteString(w, `{"code":2502,"detail":"http error: bad gateway"}`)
	case date == "":
		serveFile(w, "testdata/football.json")
	case date == "20261212":
		serveFile(w, "testdata/football-yesterday.json")
	default:
		io.WriteString(w, `{"sports":[{"leagues":[]}]}`)
	}
}

func serveFile(w http.ResponseWriter, name string) {
	body, _ := os.ReadFile(name)
	w.Write(body)
}

func newTestClient(t *testing.T, fake *fakeESPN, now *time.Time) *Client {
	srv := httptest.NewServer(fake)
	t.Cleanup(srv.Close)
	c := NewClient(slog.New(slog.NewTextHandler(io.Discard, nil)))
	c.baseURL = srv.URL
	c.now = func() time.Time { return *now }
	return c
}

func ids(ms []match.Match) map[string]bool {
	out := map[string]bool{}
	for _, m := range ms {
		out[m.ID] = true
	}
	return out
}

const chelseaCity = "401878742" // Manchester City 3-3 Chelsea, 12 Dec

func TestFetchIncludesYesterday(t *testing.T) {
	now := time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC)
	c := newTestClient(t, &fakeESPN{}, &now)

	ms, err := c.Fetch(context.Background(), match.Football)
	if err != nil {
		t.Fatal(err)
	}
	got := ids(ms)
	if !got[chelseaCity] || !got["401882432"] || len(ms) != 5 {
		t.Fatalf("want today's match and yesterday's 4, got %d: %v", len(ms), got)
	}
}

func TestFetchCachesAdjacentDays(t *testing.T) {
	now := time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC)
	fake := &fakeESPN{}
	c := newTestClient(t, fake, &now)
	ctx := context.Background()

	c.Fetch(ctx, match.Football) // today, yesterday, tomorrow
	c.Fetch(ctx, match.Football) // today only
	if n := fake.requests.Load(); n != 4 {
		t.Fatalf("within the TTL: %d requests, want 4", n)
	}
	now = now.Add(adjacentDayTTL)
	c.Fetch(ctx, match.Football) // TTL passed: all three again
	if n := fake.requests.Load(); n != 7 {
		t.Fatalf("after the TTL: %d requests, want 7", n)
	}
}

func TestFetchKeepsCachedDayWhenItsRefreshFails(t *testing.T) {
	now := time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC)
	fake := &fakeESPN{}
	c := newTestClient(t, fake, &now)
	ctx := context.Background()

	c.Fetch(ctx, match.Football)
	fake.failDates = map[string]bool{"20261212": true}
	now = now.Add(adjacentDayTTL)
	ms, err := c.Fetch(ctx, match.Football)
	if err != nil || !ids(ms)[chelseaCity] {
		t.Fatalf("yesterday should survive a failed refresh: err=%v ids=%v", err, ids(ms))
	}
}

func TestFetchFailsWhenTodayFails(t *testing.T) {
	now := time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC)
	c := newTestClient(t, &fakeESPN{failDates: map[string]bool{"": true}}, &now)
	if _, err := c.Fetch(context.Background(), match.Football); err == nil {
		t.Fatal("want an error, so the poller keeps the last good data instead of publishing nothing")
	}
}
