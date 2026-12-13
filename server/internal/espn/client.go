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
	"net/http"
	"net/url"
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
)

// ESPN names football "soccer".
var sportParam = map[match.Sport]string{match.Cricket: "cricket", match.Football: "soccer"}

// Client fetches a window of matches per sport: ESPN's current day (including anything live) on every call,
// plus yesterday and tomorrow from a cache. It is safe for concurrent use.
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
	matches []match.Match
	fetched time.Time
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

// Fetch returns yesterday's, today's and tomorrow's matches for sport, normalized. It fails only if today's
// request fails: a failed adjacent day falls back to its last cached copy, so results don't flicker away.
func (c *Client) Fetch(ctx context.Context, sport match.Sport) ([]match.Match, error) {
	current, err := c.fetchDay(ctx, sport, "") // no date: ESPN's current day, with live multi-day matches
	if err != nil {
		return nil, err
	}
	now := c.now().UTC()
	adjacent := []string{now.AddDate(0, 0, -1).Format("20060102"), now.AddDate(0, 0, 1).Format("20060102")}
	c.forgetOtherDays(sport, adjacent)

	out := current
	for _, date := range adjacent {
		out = appendUnseen(out, c.adjacentDay(ctx, sport, date))
	}
	return out, nil
}

func (c *Client) adjacentDay(ctx context.Context, sport match.Sport, date string) []match.Match {
	key := dayKey{sport, date}
	c.mu.Lock()
	cached, ok := c.cache[key]
	c.mu.Unlock()
	if ok && c.now().Sub(cached.fetched) < adjacentDayTTL {
		return cached.matches
	}
	ms, err := c.fetchDay(ctx, sport, date)
	if err != nil {
		c.log.Warn("espn: day fetch failed, using cached copy", "sport", sport, "date", date, "cached", ok, "err", err)
		return cached.matches
	}
	c.mu.Lock()
	c.cache[key] = cachedDay{ms, c.now()}
	c.mu.Unlock()
	return ms
}

// forgetOtherDays drops cached days that have left the window, so the cache stays at two days per sport.
func (c *Client) forgetOtherDays(sport match.Sport, keep []string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for key := range c.cache {
		if key.sport == sport && key.date != keep[0] && key.date != keep[1] {
			delete(c.cache, key)
		}
	}
}

// appendUnseen appends the matches in more whose IDs dst doesn't have. The first copy wins, so today's
// fresh data beats a cached adjacent day, and the result order is deterministic for the hub's change check.
func appendUnseen(dst, more []match.Match) []match.Match {
	seen := make(map[string]bool, len(dst))
	for _, m := range dst {
		seen[m.ID] = true
	}
	for _, m := range more {
		if !seen[m.ID] {
			seen[m.ID] = true
			dst = append(dst, m)
		}
	}
	return dst
}

// fetchDay gets one day's scoreboard; date is YYYYMMDD, or "" for ESPN's current day.
func (c *Client) fetchDay(ctx context.Context, sport match.Sport, date string) ([]match.Match, error) {
	q := url.Values{"sport": {sportParam[sport]}, "lang": {"en"}, "region": {"in"}, "limit": {eventLimit}}
	if date != "" {
		q.Set("dates", date)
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
		return nil, fmt.Errorf("espn %s %s: HTTP %d", sport, date, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes))
	if err != nil {
		return nil, fmt.Errorf("espn %s %s: %w", sport, date, err)
	}
	return Parse(sport, body)
}
