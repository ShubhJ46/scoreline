package espn

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"time"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

// feed is the subset of the header scoreboard response that we read.
// On upstream trouble ESPN answers HTTP 200 with {"code":2502,"detail":"http error: bad gateway"} instead.
type feed struct {
	Code   int    `json:"code"`
	Detail string `json:"detail"`
	Sports []struct {
		Leagues []struct {
			Name   string  `json:"name"`
			Slug   string  `json:"slug"`
			Events []event `json:"events"`
		} `json:"leagues"`
	} `json:"sports"`
}

type event struct {
	ID          string    `json:"id"`
	Date        time.Time `json:"date"`
	Status      string    `json:"status"`  // "pre" | "in" | "post"
	Summary     string    `json:"summary"` // cricket: "Live", "Result", "Scheduled"
	Description string    `json:"description"`
	AltGameNote string    `json:"altGameNote"`
	Link        string    `json:"link"`
	Class       struct {
		InternationalClassID string `json:"internationalClassId"` // cricket: "0" for domestic/franchise
	} `json:"class"`
	FullStatus struct {
		Summary       string `json:"summary"`
		LongSummary   string `json:"longSummary"`
		BattingTeamID int    `json:"battingTeamId"`
		Type          struct {
			ShortDetail string `json:"shortDetail"` // football: "16'", "HT", "FT"
		} `json:"type"`
	} `json:"fullStatus"`
	Competitors []competitor `json:"competitors"`
}

type competitor struct {
	ID           string `json:"id"`
	DisplayName  string `json:"displayName"`
	Abbreviation string `json:"abbreviation"`
	HomeAway     string `json:"homeAway"`
	Logo         string `json:"logo"`
	Score        string `json:"score"`
	Winner       bool   `json:"winner"`
}

// Parse turns a header scoreboard response into normalized, ranked matches.
func Parse(sport match.Sport, body []byte) ([]match.Match, error) {
	var f feed
	if err := json.Unmarshal(body, &f); err != nil {
		return nil, fmt.Errorf("espn %s: %w", sport, err)
	}
	// An error body would otherwise parse as "no matches" and wipe every client's screen.
	if len(f.Sports) == 0 {
		return nil, fmt.Errorf("espn %s: no scoreboard in response (code %d: %s)", sport, f.Code, f.Detail)
	}
	out := []match.Match{}
	for _, s := range f.Sports {
		for _, l := range s.Leagues {
			for _, e := range l.Events {
				m := normalize(sport, l.Name, l.Slug, e)
				m.Priority = match.Rank(m)
				out = append(out, m)
			}
		}
	}
	return out, nil
}

func normalize(sport match.Sport, league, leagueCode string, e event) match.Match {
	m := match.Match{
		ID:         e.ID,
		Sport:      sport,
		League:     league,
		LeagueCode: leagueCode,
		State:      match.State(e.Status),
		Start:      e.Date,
		Link:       e.Link,
		Teams:      teams(sport, e.Competitors),
	}
	switch sport {
	case match.Cricket:
		m.Title, m.Status = e.Description, e.FullStatus.Summary
		m.International = e.Class.InternationalClassID != "" && e.Class.InternationalClassID != "0"
		fixCricket(&m, e.Summary, e.FullStatus.LongSummary, battingTeam(e))
	case match.Football:
		m.Title, m.Status = e.AltGameNote, e.FullStatus.Type.ShortDetail
	}
	if m.Status == "" {
		m.Status = e.Summary // e.g. "Postponed", where the detailed status is empty
	}
	return m
}

// teams keeps ESPN's order for cricket and puts the home side first for football, as scorelines read.
func teams(sport match.Sport, cs []competitor) []match.Team {
	out := make([]match.Team, 0, len(cs))
	for _, c := range cs {
		t := match.Team{Name: c.DisplayName, Abbr: c.Abbreviation, Logo: smallLogo(c.Logo), Score: c.Score, Winner: c.Winner}
		if sport == match.Football && c.HomeAway == "home" {
			out = append([]match.Team{t}, out...)
		} else {
			out = append(out, t)
		}
	}
	return out
}

func battingTeam(e event) string {
	id := strconv.Itoa(e.FullStatus.BattingTeamID)
	for _, c := range e.Competitors {
		if c.ID == id {
			return c.DisplayName
		}
	}
	return ""
}

// logoSize is the logo edge in pixels: the app draws logos at 20 dp, about 60 px on a phone.
const logoSize = "64"

// smallLogo points an ESPN logo at ESPN's image resizer. The originals are 500x500 (about 1 MB each once
// decoded), and a long list of them costs the app hundreds of MB; at 64x64 each is ~1.7 KB to download.
// Logos from anywhere else are returned unchanged.
func smallLogo(logo string) string {
	u, err := url.Parse(logo)
	if err != nil || u.Host != "a.espncdn.com" || u.RawQuery != "" {
		return logo
	}
	return "https://a.espncdn.com/combiner/i?" + url.Values{"img": {u.Path}, "w": {logoSize}, "h": {logoSize}}.Encode()
}
