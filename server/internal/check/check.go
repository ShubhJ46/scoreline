// Package check holds the invariants Scoreline's data must satisfy, whatever the source. Unit tests run them
// on fixtures; cmd/smoke runs them on live ESPN data and on a running server, so a source format change or a
// regression shows up as a named failure rather than a blank screen.
package check

import (
	"fmt"
	"slices"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

var states = []match.State{match.Scheduled, match.Live, match.Finished}

// Matches returns every invariant ms violates as one line each; nil means the list is healthy.
func Matches(sport match.Sport, ms []match.Match) []string {
	var problems []string
	fail := func(m match.Match, format string, args ...any) {
		problems = append(problems, fmt.Sprintf("%s %s (%s): %s", sport, m.ID, teams(m), fmt.Sprintf(format, args...)))
	}
	if len(ms) == 0 {
		return []string{fmt.Sprintf("%s: no matches at all (source down or its format changed?)", sport)}
	}
	seen := map[string]bool{}
	for _, m := range ms {
		switch {
		case m.ID == "":
			fail(m, "empty id")
		case seen[m.ID]:
			fail(m, "duplicate id")
		}
		seen[m.ID] = true
		if m.Sport != sport {
			fail(m, "sport %q in the %s list", m.Sport, sport)
		}
		if !slices.Contains(states, m.State) {
			fail(m, "unknown state %q", m.State)
		}
		if len(m.Teams) != 2 || m.Teams[0].Name == "" || m.Teams[1].Name == "" {
			fail(m, "want two named teams, got %d", len(m.Teams))
		}
		if m.Status == "" {
			fail(m, "empty status")
		}
		if m.Start.IsZero() {
			fail(m, "no start time")
		}
		if m.Priority < 0 || m.Priority > 3 {
			fail(m, "priority %d out of range", m.Priority)
		}
		if m.State == match.Live && !anyScore(m) {
			fail(m, "live but no score") // cricket: ESPN says "in" from the toss; espn.fixCricket must catch it
		}
		if sport == match.Football && m.State != match.Scheduled && m.Status != "Postponed" && !allScores(m) {
			fail(m, "%s football match without both scores", m.State)
		}
	}
	return problems
}

func anyScore(m match.Match) bool {
	return slices.ContainsFunc(m.Teams, func(t match.Team) bool { return t.Score != "" })
}

func allScores(m match.Match) bool {
	return !slices.ContainsFunc(m.Teams, func(t match.Team) bool { return t.Score == "" })
}

func teams(m match.Match) string {
	names := make([]string, len(m.Teams))
	for i, t := range m.Teams {
		names[i] = t.Name
	}
	return fmt.Sprint(names)
}
