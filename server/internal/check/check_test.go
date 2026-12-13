package check

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/ShubhJ46/scoreline/server/internal/espn"
	"github.com/ShubhJ46/scoreline/server/internal/match"
)

// Every real ESPN capture in the repo must pass the invariants once parsed.
func TestFixturesAreHealthy(t *testing.T) {
	fixtures := map[string]match.Sport{
		"../espn/testdata/cricket.json":            match.Cricket,
		"../espn/testdata/football.json":           match.Football,
		"../espn/testdata/football-yesterday.json": match.Football,
	}
	for file, sport := range fixtures {
		body, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		ms, err := espn.Parse(sport, body)
		if err != nil {
			t.Fatal(err)
		}
		if problems := Matches(sport, ms); problems != nil {
			t.Errorf("%s:\n%s", file, strings.Join(problems, "\n"))
		}
	}
}

func TestCatchesBrokenData(t *testing.T) {
	good := func() match.Match {
		return match.Match{
			ID: "1", Sport: match.Cricket, State: match.Live, Status: "India batting", Start: time.Now(),
			Teams: []match.Team{{Name: "India", Score: "10/0 (2 ov)"}, {Name: "Sri Lanka"}},
		}
	}
	if p := Matches(match.Cricket, []match.Match{good()}); p != nil {
		t.Fatalf("good match flagged: %v", p)
	}

	cases := map[string]func(*match.Match){
		"empty id":          func(m *match.Match) { m.ID = "" },
		"wrong sport":       func(m *match.Match) { m.Sport = match.Football },
		"unknown state":     func(m *match.Match) { m.State = "abandoned" },
		"one team":          func(m *match.Match) { m.Teams = m.Teams[:1] },
		"empty status":      func(m *match.Match) { m.Status = "" },
		"no start":          func(m *match.Match) { m.Start = time.Time{} },
		"priority range":    func(m *match.Match) { m.Priority = 9 },
		"live but no score": func(m *match.Match) { m.Teams[0].Score = "" },
	}
	for name, breakIt := range cases {
		m := good()
		breakIt(&m)
		if p := Matches(match.Cricket, []match.Match{m}); p == nil {
			t.Errorf("%s: not caught", name)
		}
	}

	if p := Matches(match.Cricket, []match.Match{good(), good()}); p == nil {
		t.Error("duplicate id: not caught")
	}
	if p := Matches(match.Cricket, nil); p == nil {
		t.Error("empty list: not caught")
	}
	ft := match.Match{ID: "2", Sport: match.Football, State: match.Finished, Status: "FT", Start: time.Now(),
		Teams: []match.Team{{Name: "Arsenal", Score: "1"}, {Name: "Chelsea"}}}
	if p := Matches(match.Football, []match.Match{ft}); p == nil {
		t.Error("football match with one score: not caught")
	}
	ft.Status, ft.Teams[0].Score = "Postponed", "" // no scores at all is a match that wasn't played
	if p := Matches(match.Football, []match.Match{ft}); p != nil {
		t.Errorf("postponed football match flagged: %v", p)
	}
}
