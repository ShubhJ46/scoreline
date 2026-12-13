// Package match defines the sport-neutral match model that every data source normalizes into
// and every client receives. The app mirrors these types in app/src/types.ts: change both together.
package match

import "time"

type Sport string

const (
	Cricket  Sport = "cricket"
	Football Sport = "football"
)

// Sports lists every sport the server tracks, in display order.
var Sports = []Sport{Cricket, Football}

type State string

const (
	Scheduled State = "pre"
	Live      State = "in"
	Finished  State = "post"
)

type Match struct {
	ID     string `json:"id"`
	Sport  Sport  `json:"sport"`
	League string `json:"league"`
	Title  string `json:"title"` // e.g. "1st ODI, Sri Lanka tour of India at Visakhapatnam"
	State  State  `json:"state"`
	Status string `json:"status"` // human text: "16'", "India batting · RR 7.05", "India won by 5 wkts"
	// Start is the scheduled start. ID breaks ties, so the order clients derive from it is stable.
	Start time.Time `json:"start"`
	// Priority orders matches within a state: 0 shows first. Set by Rank.
	Priority int    `json:"priority"`
	Teams    []Team `json:"teams"`
	Link     string `json:"link,omitempty"` // full scorecard on the source's site

	// Inputs to Rank that clients don't need.
	LeagueCode    string `json:"-"` // source league id; for football, ESPN slugs like "eng.1"
	International bool   `json:"-"` // official international fixture (cricket: Test, ODI, T20I, youth)
}

type Team struct {
	Name   string `json:"name"`
	Abbr   string `json:"abbr"`
	Logo   string `json:"logo,omitempty"`
	Score  string `json:"score"` // as the source formats it: "2", "284/3 (40.4/50 ov)"
	Winner bool   `json:"winner"`
}

// AnyScore reports whether any team has a score, i.e. play has started.
func AnyScore(teams []Team) bool {
	for _, t := range teams {
		if t.Score != "" {
			return true
		}
	}
	return false
}

// AnyLive reports whether any match is in progress.
func AnyLive(ms []Match) bool {
	for _, m := range ms {
		if m.State == Live {
			return true
		}
	}
	return false
}
