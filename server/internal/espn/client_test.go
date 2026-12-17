package espn

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

// testNow is "today" in these tests; football-yesterday.json holds the matches of the day before.
var testNow = time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC)

// fakeESPN serves football.json as the current day, football-yesterday.json for the day before testNow, and
// an empty scoreboard for any other date. failDates answer with ESPN's error body.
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
		http.ServeFile(w, r, "testdata/football.json")
	case date == testNow.AddDate(0, 0, -1).Format("20060102"):
		http.ServeFile(w, r, "testdata/football-yesterday.json")
	default:
		io.WriteString(w, `{"sports":[{"leagues":[]}]}`)
	}
}

// newTestClient returns a client against fake whose clock starts at testNow; move it through the pointer.
func newTestClient(t *testing.T, fake *fakeESPN) (*Client, *time.Time) {
	srv := httptest.NewServer(fake)
	t.Cleanup(srv.Close)
	now := testNow
	c := NewClient(slog.New(slog.DiscardHandler))
	c.baseURL = srv.URL
	c.now = func() time.Time { return now }
	return c, &now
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
	c, _ := newTestClient(t, &fakeESPN{})

	ms, err := c.Fetch(context.Background(), match.Football)
	if err != nil {
		t.Fatal(err)
	}
	got := ids(ms)
	if !got[chelseaCity] || !got["401882432"] || len(ms) != 5 {
		t.Fatalf("want today's match and yesterday's 4, got %d: %v", len(ms), got)
	}
}

// ESPN's current day runs on US time: just after midnight UTC it still lists the day before, so the UTC
// day's matches must come from a dated request.
func TestFetchIncludesTodayByUTC(t *testing.T) {
	c, now := newTestClient(t, &fakeESPN{})
	*now = testNow.AddDate(0, 0, -1) // UTC today is the day football-yesterday.json holds

	ms, err := c.Fetch(context.Background(), match.Football)
	if err != nil || !ids(ms)[chelseaCity] {
		t.Fatalf("want UTC today's matches: err=%v ids=%v", err, ids(ms))
	}
}

func TestFetchCachesAdjacentDays(t *testing.T) {
	fake := &fakeESPN{}
	c, now := newTestClient(t, fake)
	ctx := context.Background()

	c.Fetch(ctx, match.Football) // ESPN's current day, then today, yesterday and tomorrow by UTC
	c.Fetch(ctx, match.Football) // current day and UTC today only
	if n := fake.requests.Load(); n != 6 {
		t.Fatalf("within the TTL: %d requests, want 6", n)
	}
	*now = now.Add(adjacentDayTTL)
	c.Fetch(ctx, match.Football) // TTL passed: all four again
	if n := fake.requests.Load(); n != 10 {
		t.Fatalf("after the TTL: %d requests, want 10", n)
	}
}

func TestFetchKeepsCachedDayWhenItsRefreshFails(t *testing.T) {
	fake := &fakeESPN{}
	c, now := newTestClient(t, fake)
	ctx := context.Background()

	c.Fetch(ctx, match.Football)
	fake.failDates = map[string]bool{testNow.AddDate(0, 0, -1).Format("20060102"): true}
	*now = now.Add(adjacentDayTTL)
	ms, err := c.Fetch(ctx, match.Football)
	if err != nil || !ids(ms)[chelseaCity] {
		t.Fatalf("yesterday should survive a failed refresh: err=%v ids=%v", err, ids(ms))
	}
}

func TestFailedDayWaitsBeforeRetrying(t *testing.T) {
	tomorrow := testNow.AddDate(0, 0, 1).Format("20060102")
	fake := &fakeESPN{failDates: map[string]bool{tomorrow: true}}
	c, now := newTestClient(t, fake)
	ctx := context.Background()

	c.Fetch(ctx, match.Football) // current day, UTC today, yesterday, tomorrow (fails)
	c.Fetch(ctx, match.Football) // current day and UTC today: tomorrow is not retried on the next poll
	if n := fake.requests.Load(); n != 6 {
		t.Fatalf("right after a failure: %d requests, want 6", n)
	}
	*now = now.Add(adjacentDayRetry)
	c.Fetch(ctx, match.Football) // current day, UTC today and tomorrow again
	if n := fake.requests.Load(); n != 9 {
		t.Fatalf("after the retry delay: %d requests, want 9", n)
	}
}

func TestFetchFailsWhenTodayFails(t *testing.T) {
	c, _ := newTestClient(t, &fakeESPN{failDates: map[string]bool{"": true}})
	if _, err := c.Fetch(context.Background(), match.Football); err == nil {
		t.Fatal("want an error, so the poller keeps the last good data instead of publishing nothing")
	}
}
