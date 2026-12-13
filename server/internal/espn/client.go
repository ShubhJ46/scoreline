// Package espn is a match source backed by ESPN's public scoreboard.
//
// It uses the undocumented "header" scoreboard, which returns every current match of a sport in one keyless
// request. Being unofficial, it can change without notice; parse_test.go pins the shape we rely on.
package espn

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

const (
	defaultBaseURL = "https://site.api.espn.com/apis/personalized/v2/scoreboard/header"
	maxBodyBytes   = 8 << 20 // real responses are ~1 MB; anything far bigger is not a scoreboard
)

// ESPN names football "soccer".
var sportParam = map[match.Sport]string{match.Cricket: "cricket", match.Football: "soccer"}

type Client struct {
	http    *http.Client
	baseURL string
}

func NewClient() *Client {
	return &Client{http: &http.Client{Timeout: 10 * time.Second}, baseURL: defaultBaseURL}
}

// Fetch returns every match ESPN currently lists for sport, normalized.
func (c *Client) Fetch(ctx context.Context, sport match.Sport) ([]match.Match, error) {
	url := fmt.Sprintf("%s?sport=%s&lang=en&region=in", c.baseURL, sportParam[sport])
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("espn %s: HTTP %d", sport, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes))
	if err != nil {
		return nil, fmt.Errorf("espn %s: %w", sport, err)
	}
	return Parse(sport, body)
}
