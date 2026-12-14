package espn

import (
	"bytes"
	"encoding/json"
	"flag"
	"math"
	"os"
	"testing"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

// parseFixture parses a testdata file and indexes the matches by their first team's name.
// Fixtures are trimmed real responses (13 Dec 2026), each match an edge case seen live.
func parseFixture(t *testing.T, sport match.Sport, file string) map[string]match.Match {
	t.Helper()
	body, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	ms, err := Parse(sport, body)
	if err != nil {
		t.Fatal(err)
	}
	byTeam := map[string]match.Match{}
	for _, m := range ms {
		if m.Sport != sport || len(m.Teams) != 2 || m.League == "" || m.Start.IsZero() {
			t.Errorf("malformed match %+v", m)
		}
		byTeam[m.Teams[0].Name] = m
	}
	return byTeam
}

func TestParseCricket(t *testing.T) {
	ms := parseFixture(t, match.Cricket, "testdata/cricket.json")
	cases := []struct {
		team0, why string
		state      match.State
		status     string
		priority   int
	}{
		{"India", "toss-only summary, battingTeamId set",
			match.Live, "India batting · RR 6.98", 0},
		{"South Africa A", "battingTeamId 0: batting side inferred from overs",
			match.Live, "England Lions batting · RR 3.25", 3},
		{"Pakistan Under-19s", `"in" but no ball bowled`,
			match.Scheduled, "Starts at 09:30 local time", 2},
		{"Indonesia Women Under-19s", `"in" but finished`,
			match.Finished, "Match tied (INA-WMN U19 won the one-over eliminator)", 3},
	}
	for _, c := range cases {
		m, ok := ms[c.team0]
		if !ok {
			t.Errorf("no match with %s first", c.team0)
			continue
		}
		if m.State != c.state || m.Status != c.status || m.Priority != c.priority {
			t.Errorf("%s (%s): got %q %q p%d, want %q %q p%d",
				c.team0, c.why, m.State, m.Status, m.Priority, c.state, c.status, c.priority)
		}
	}
}

func TestParseFootball(t *testing.T) {
	ms := parseFixture(t, match.Football, "testdata/football.json")
	m, ok := ms["Granada"] // the home side, listed second by ESPN
	if !ok || m.State != match.Live || m.Teams[0].Score != "0" || m.Status == "" {
		t.Fatalf("unexpected football parse: %+v", ms)
	}
}

func TestParseRejectsNonScoreboards(t *testing.T) {
	for _, body := range []string{
		"<html>rate limited</html>",
		`{"code":2502,"detail":"http error: bad gateway"}`, // what ESPN sends, with HTTP 200, when it has trouble
	} {
		if _, err := Parse(match.Cricket, []byte(body)); err == nil {
			t.Errorf("want an error for %s", body)
		}
	}
}

func TestParsePostponedUsesEventSummary(t *testing.T) {
	// India A v Nepal, 13 Dec: finished state, empty detailed status, no scores.
	body := `{"sports":[{"leagues":[{"name":"India A tour of Nepal","events":[{"id":"1","status":"post",
		"summary":"Postponed","fullStatus":{"summary":""},
		"competitors":[{"displayName":"Nepal","score":""},{"displayName":"India A","score":""}]}]}]}]}`
	ms, err := Parse(match.Cricket, []byte(body))
	if err != nil {
		t.Fatal(err)
	}
	if ms[0].Status != "Postponed" {
		t.Fatalf("status %q, want Postponed", ms[0].Status)
	}
}

func TestRunRate(t *testing.T) {
	cases := map[string]float64{
		"284/3 (40.4/50 ov)":           284 / (40 + 4.0/6),
		"173 & 78/1 (24 ov)":           78.0 / 24, // current innings only
		"52/4 (9.4/20 ov, target 189)": 52 / (9 + 4.0/6),
	}
	for score, want := range cases {
		if got, ok := runRate(score); !ok || math.Abs(got-want) > 1e-9 {
			t.Errorf("runRate(%q) = %v, %v; want %v", score, got, ok, want)
		}
	}
	for _, score := range []string{"", "295", "0/0 (0 ov)"} {
		if _, ok := runRate(score); ok {
			t.Errorf("runRate(%q) should be unknown", score)
		}
	}
}

func TestSmallLogo(t *testing.T) {
	for in, want := range map[string]string{
		"https://a.espncdn.com/i/teamlogos/countries/500/usa.png": "https://a.espncdn.com/combiner/i?h=64&img=%2Fi%2Fteamlogos%2Fcountries%2F500%2Fusa.png&w=64",
		"https://example.com/logo.png":                            "https://example.com/logo.png",
		"https://a.espncdn.com/x.png?w=1":                         "https://a.espncdn.com/x.png?w=1",
	} {
		if got := smallLogo(in); got != want {
			t.Errorf("smallLogo(%q) = %q, want %q", in, got, want)
		}
	}
}

var update = flag.Bool("update", false, "rewrite testdata/*.want.json from the parser's output")

// TestParseGolden pins the parser's whole output. The app's own ESPN reader (app/src/lib/espn.ts) is tested
// against the same .want.json files, so the two can't drift apart. After a deliberate change to parsing or
// ranking: go test ./internal/espn -update, then make app's npm test pass too.
func TestParseGolden(t *testing.T) {
	for file, sport := range map[string]match.Sport{
		"cricket": match.Cricket, "football": match.Football, "football-yesterday": match.Football,
	} {
		body, err := os.ReadFile("testdata/" + file + ".json")
		if err != nil {
			t.Fatal(err)
		}
		ms, err := Parse(sport, body)
		if err != nil {
			t.Fatal(err)
		}
		got, _ := json.MarshalIndent(ms, "", "  ")
		want := "testdata/" + file + ".want.json"
		if *update {
			os.WriteFile(want, append(got, '\n'), 0o644)
			continue
		}
		if w, _ := os.ReadFile(want); !bytes.Equal(bytes.TrimSpace(w), got) {
			t.Errorf("%s: parser output changed; if that's intended, run with -update", file)
		}
	}
}
