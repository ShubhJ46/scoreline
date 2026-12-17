// Package espn is a match source backed by ESPN's public scoreboard.
//
// It uses the undocumented "header" scoreboard, which lists a whole sport's matches for a day in one keyless
// request. Being unofficial, it can change without notice; parse_test.go pins the shape we rely on.
package espn

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"sync"
	"time"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

const (
	defaultBaseURL = "https://site.api.espn.com/apis/personalized/v2/scoreboard/header"
	maxBodyBytes   = 8 << 20 // a busy football day is ~2 MB; anything far bigger is not a scoreboard
	// eventLimit lifts the feed's silent default cap of 75 events (a Saturday of football has ~140).
	eventLimit = "300"
	// Yesterday's results and tomorrow's fixtures rarely change, so they are refreshed far less often than today.
	adjacentDayTTL = 10 * time.Minute
	// After a failed adjacent-day fetch, wait this long before trying again rather than retrying every poll.
	adjacentDayRetry = time.Minute
)

// ESPN names football "soccer".
var sportParam = map[match.Sport]string{match.Cricket: "cricket", match.Football: "soccer"}

// Client fetches a window of matches per sport: ESPN's current day (including anything live) and today's UTC
// date on every call, plus yesterday and tomorrow from a cache. ESPN's current day runs on US time, hours behind
// UTC, so until it rolls over the UTC day's matches, live ones included, are only on the dated list. It is safe for concurrent use.
type Client struct {
	http    *http.Client
	baseURL string
	log     *slog.Logger
	now     func() time.Time

	mu    sync.Mutex
	cache map[dayKey]cachedDay
}

type dayKey struct {
	sport match.Sport
	date  string // YYYYMMDD
}

type cachedDay struct {
	matches []match.Match // last good copy; nil if never fetched
	expires time.Time
}

func NewClient(log *slog.Logger) *Client {
	return &Client{
		http:    &http.Client{Timeout: 10 * time.Second},
		baseURL: defaultBaseURL,
		log:     log,
		now:     time.Now,
		cache:   map[dayKey]cachedDay{},
	}
}

// Fetch returns yesterday's, today's and tomorrow's matches for sport, normalized. It fails only if the
// current-day request fails: a failed dated day falls back to its last good copy, so results don't flicker away.
func (c *Client) Fetch(ctx context.Context, sport match.Sport) ([]match.Match, error) {
	current, err := c.fetchDay(ctx, sport, "") // no date: ESPN's current day, with live multi-day matches
	if err != nil {
		return nil, err
	}
	now := c.now().UTC()
	today := now.Format("20060102")
	adjacent := []string{now.AddDate(0, 0, -1).Format("20060102"), now.AddDate(0, 0, 1).Format("20060102")}
	c.forgetOtherDays(sport, append(adjacent, today))
	lists := [][]match.Match{c.datedDay(ctx, sport, today, 0)} // no TTL: it can have live matches
	for _, date := range adjacent {
		lists = append(lists, c.datedDay(ctx, sport, date, adjacentDayTTL))
	}

	// A match can appear on several days' lists (multi-day cricket). The first copy wins, so the current
	// day's data beats a cached day, and the order is deterministic for the hub's change check.
	out := current
	seen := make(map[string]bool, len(out))
	for _, m := range out {
		seen[m.ID] = true
	}
	for _, list := range lists {
		for _, m := range list {
			if !seen[m.ID] {
				seen[m.ID] = true
				out = append(out, m)
			}
		}
	}
	return out, nil
}

// datedDay returns date's matches, fetched at most once per ttl. A failed fetch keeps the last good copy and
// waits adjacentDayRetry before trying again.
func (c *Client) datedDay(ctx context.Context, sport match.Sport, date string, ttl time.Duration) []match.Match {
	key := dayKey{sport, date}
	c.mu.Lock()
	cached := c.cache[key]
	c.mu.Unlock()
	now := c.now()
	if now.Before(cached.expires) {
		return cached.matches
	}
	if ms, err := c.fetchDay(ctx, sport, date); err != nil {
		c.log.Warn("espn: day fetch failed, keeping last good copy", "sport", sport, "date", date,
			"have_copy", cached.matches != nil, "err", err)
		cached.expires = now.Add(adjacentDayRetry)
	} else {
		cached = cachedDay{ms, now.Add(ttl)}
	}
	c.mu.Lock()
	c.cache[key] = cached
	c.mu.Unlock()
	return cached.matches
}

// forgetOtherDays drops cached days that have left the window, so the cache stays small.
func (c *Client) forgetOtherDays(sport match.Sport, keep []string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	maps.DeleteFunc(c.cache, func(k dayKey, _ cachedDay) bool {
		return k.sport == sport && !slices.Contains(keep, k.date)
	})
}

// fetchDay gets one day's scoreboard; date is YYYYMMDD, or "" for ESPN's current day.
func (c *Client) fetchDay(ctx context.Context, sport match.Sport, date string) ([]match.Match, error) {
	q := url.Values{"sport": {sportParam[sport]}, "lang": {"en"}, "region": {"in"}, "limit": {eventLimit}}
	day := "current"
	if date != "" {
		q.Set("dates", date)
		day = date
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("espn %s %s: HTTP %d", sport, day, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes))
	if err != nil {
		return nil, fmt.Errorf("espn %s %s: %w", sport, day, err)
	}
	return Parse(sport, body)
}
