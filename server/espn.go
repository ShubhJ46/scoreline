package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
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
	// Priority orders matches within Live/Upcoming/Results: 0 shows first. See priority().
	Priority int    `json:"priority"`
	Teams    []Team `json:"teams"`
	Link     string `json:"link,omitempty"`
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
			Slug   string `json:"slug"`
			Events []struct {
				ID      string    `json:"id"`
				Date    time.Time `json:"date"`
				Status  string    `json:"status"`
				Summary string    `json:"summary"`
				Class   struct {
					InternationalClassID string `json:"internationalClassId"`
				} `json:"class"`
				Description string `json:"description"`
				AltGameNote string `json:"altGameNote"`
				Link        string `json:"link"`
				FullStatus  struct {
					Summary       string `json:"summary"`
					LongSummary   string `json:"longSummary"`
					BattingTeamID int    `json:"battingTeamId"`
					Type          struct {
						ShortDetail string `json:"shortDetail"`
					} `json:"type"`
				} `json:"fullStatus"`
				Competitors []struct {
					ID           string `json:"id"`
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
				batting := ""
				for _, c := range e.Competitors {
					if c.ID == strconv.Itoa(e.FullStatus.BattingTeamID) {
						batting = c.DisplayName
					}
					t := Team{Name: c.DisplayName, Abbr: c.Abbreviation, Logo: c.Logo, Score: c.Score, Winner: c.Winner}
					// Football convention is home team first; cricket keeps ESPN's (batting) order.
					if sport == "football" && c.HomeAway == "home" {
						m.Teams = append([]Team{t}, m.Teams...)
					} else {
						m.Teams = append(m.Teams, t)
					}
				}
				if sport == "cricket" {
					fixCricketState(&m, e.Summary, e.FullStatus.LongSummary, batting)
				}
				m.Priority = priority(m, l.Slug, e.Class.InternationalClassID)
				out = append(out, m)
			}
		}
	}
	return out, nil
}

// fixCricketState corrects what ESPN's header feed gets wrong for cricket. ESPN marks a match "in" from the
// toss until stumps on the last day, so a match that hasn't started, or has ended, can still say "in".
// While live, its summary is often just the toss ("Sri Lanka won toss & fielded"), so show who's batting instead.
func fixCricketState(m *Match, eventSummary, longSummary, batting string) {
	if m.State != "in" {
		return
	}
	if eventSummary == "Result" {
		m.State = "post"
		return
	}
	started := false
	for _, t := range m.Teams {
		if t.Score != "" {
			started = true
		}
	}
	if !started {
		m.State = "pre"
		return
	}
	if !strings.Contains(longSummary, "won the toss") {
		return // already useful: "PAK-WMN U19 require 137 runs", "PR Blues trail by 235 runs"
	}
	if batting == "" { // ESPN often sends battingTeamId 0 in multi-day games: the side with overs in its score is in
		for _, t := range m.Teams {
			if strings.Contains(t.Score, " ov") {
				batting = t.Name
			}
		}
	}
	if batting == "" {
		return
	}
	m.Status = batting + " batting"
	for _, t := range m.Teams {
		if t.Name == batting {
			if rr, ok := runRate(t.Score); ok {
				m.Status += fmt.Sprintf(" · RR %.2f", rr)
			}
		}
	}
}

// Current innings at the end of a score: "284/3 (40.4/50 ov)", "173 & 78/1 (24 ov)".
var inningsRe = regexp.MustCompile(`(\d+)(?:/\d+)?\s*\((\d+)(?:\.(\d))?(?:/\d+)?\s*ov`)

func runRate(score string) (float64, bool) {
	all := inningsRe.FindAllStringSubmatch(score, -1)
	if len(all) == 0 {
		return 0, false
	}
	g := all[len(all)-1]
	runs, _ := strconv.Atoi(g[1])
	overs, _ := strconv.Atoi(g[2])
	balls, _ := strconv.Atoi(g[3]) // "" -> 0
	n := float64(overs) + float64(balls)/6
	if n == 0 {
		return 0, false
	}
	return float64(runs) / n, true
}

// priority: 0 shows first within a section.
// Cricket: India (any India side) > IPL > other internationals > rest.
// Football: FIFA competitions (incl. international friendlies) > UCL, Premier League, LaLiga > rest.
func priority(m Match, leagueSlug, intlClass string) int {
	if m.Sport == "football" {
		switch {
		case strings.HasPrefix(leagueSlug, "fifa."):
			return 0
		case leagueSlug == "uefa.champions" || leagueSlug == "eng.1" || leagueSlug == "esp.1":
			return 1
		}
		return 2
	}
	for _, t := range m.Teams {
		if t.Name == "India" || strings.HasPrefix(t.Name, "India ") { // India A, India Women, India Under-19s
			return 0
		}
	}
	switch {
	case strings.Contains(m.League, "Indian Premier League"):
		return 1
	case intlClass != "" && intlClass != "0": // Test, ODI, T20I, youth internationals
		return 2
	}
	return 3
}
