package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// Match is the one shape both sports are normalized into. The app mirrors it in app/types.ts.
type Match struct {
	ID     string    `json:"id"`
	Sport  string    `json:"sport"` // "cricket" | "football"
	League string    `json:"league"`
	Title  string    `json:"title"`  // e.g. "1st ODI, Sri Lanka tour of India at Visakhapatnam"
	State  string    `json:"state"`  // "pre" | "in" | "post"
	Status string    `json:"status"` // human text: "16'", "FT", "India won by 5 wkts"
	Start  time.Time `json:"start"`
	Teams  []Team    `json:"teams"`
	Link   string    `json:"link,omitempty"`
}

type Team struct {
	Name   string `json:"name"`
	Abbr   string `json:"abbr"`
	Logo   string `json:"logo,omitempty"`
	Score  string `json:"score"`
	Winner bool   `json:"winner"`
}

// ESPN's undocumented header scoreboard: one keyless request returns every current match for a sport.
// ponytail: unofficial endpoint, can change without notice; add a keyed fallback source when it breaks.
const espnURL = "https://site.api.espn.com/apis/personalized/v2/scoreboard/header?sport=%s&lang=en&region=in"

var espnSport = map[string]string{"cricket": "cricket", "football": "soccer"}

type espnFeed struct {
	Sports []struct {
		Leagues []struct {
			Name   string `json:"name"`
			Events []struct {
				ID          string    `json:"id"`
				Date        time.Time `json:"date"`
				Status      string    `json:"status"`
				Description string    `json:"description"`
				AltGameNote string    `json:"altGameNote"`
				Link        string    `json:"link"`
				FullStatus  struct {
					Summary string `json:"summary"`
					Type    struct {
						ShortDetail string `json:"shortDetail"`
					} `json:"type"`
				} `json:"fullStatus"`
				Competitors []struct {
					DisplayName  string `json:"displayName"`
					Abbreviation string `json:"abbreviation"`
					HomeAway     string `json:"homeAway"`
					Logo         string `json:"logo"`
					Score        string `json:"score"`
					Winner       bool   `json:"winner"`
				} `json:"competitors"`
			} `json:"events"`
		} `json:"leagues"`
	} `json:"sports"`
}

func fetchESPN(ctx context.Context, client *http.Client, sport string) ([]Match, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf(espnURL, espnSport[sport]), nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("espn %s: HTTP %d", sport, resp.StatusCode)
	}
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	return parseESPN(sport, body)
}

func parseESPN(sport string, body []byte) ([]Match, error) {
	var feed espnFeed
	if err := json.Unmarshal(body, &feed); err != nil {
		return nil, fmt.Errorf("espn %s: %w", sport, err)
	}
	out := []Match{}
	for _, s := range feed.Sports {
		for _, l := range s.Leagues {
			for _, e := range l.Events {
				m := Match{ID: e.ID, Sport: sport, League: l.Name, State: e.Status, Start: e.Date, Link: e.Link}
				if sport == "cricket" {
					m.Title, m.Status = e.Description, e.FullStatus.Summary
				} else {
					m.Title, m.Status = e.AltGameNote, e.FullStatus.Type.ShortDetail
				}
				for _, c := range e.Competitors {
					t := Team{Name: c.DisplayName, Abbr: c.Abbreviation, Logo: c.Logo, Score: c.Score, Winner: c.Winner}
					// Football convention is home team first; cricket keeps ESPN's (batting) order.
					if sport == "football" && c.HomeAway == "home" {
						m.Teams = append([]Team{t}, m.Teams...)
					} else {
						m.Teams = append(m.Teams, t)
					}
				}
				out = append(out, m)
			}
		}
	}
	return out, nil
}
