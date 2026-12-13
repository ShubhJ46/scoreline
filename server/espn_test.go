package main

import (
	"math"
	"os"
	"testing"
)

func parseFixture(t *testing.T, sport, file string) map[string]Match {
	t.Helper()
	body, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	ms, err := parseESPN(sport, body)
	if err != nil {
		t.Fatal(err)
	}
	byTeam := map[string]Match{}
	for _, m := range ms {
		if m.Sport != sport || len(m.Teams) != 2 || m.League == "" {
			t.Errorf("malformed match %+v", m)
		}
		byTeam[m.Teams[0].Name] = m
	}
	return byTeam
}

// Fixtures are trimmed real responses from the ESPN header endpoint (13 Dec 2026), each one an edge case seen live.
func TestParseCricket(t *testing.T) {
	ms := parseFixture(t, "cricket", "testdata/cricket.json")
	cases := []struct{ team0, state, status string }{
		{"India", "in", "India batting · RR 6.98"},                                                    // toss-only summary, battingTeamId set
		{"South Africa A", "in", "England Lions batting · RR 3.25"},                                   // battingTeamId 0: inferred from overs
		{"Pakistan Under-19s", "pre", "Starts at 09:30 local time"},                                   // "in" but no ball bowled yet
		{"Indonesia Women Under-19s", "post", "Match tied (INA-WMN U19 won the one-over eliminator)"}, // "in" but finished
	}
	for _, c := range cases {
		m, ok := ms[c.team0]
		if !ok {
			t.Errorf("no match with %s first", c.team0)
			continue
		}
		if m.State != c.state || m.Status != c.status {
			t.Errorf("%s: got state %q status %q, want %q %q", c.team0, m.State, m.Status, c.state, c.status)
		}
	}
	if p := ms["India"].Priority; p != 0 {
		t.Errorf("India ODI priority %d, want 0", p)
	}
	if p := ms["South Africa A"].Priority; p != 3 {
		t.Errorf("Lions tour (not an official international) priority %d, want 3", p)
	}
}

func TestParseFootball(t *testing.T) {
	ms := parseFixture(t, "football", "testdata/football.json")
	m, ok := ms["Granada"] // home team moved first
	if !ok || m.State != "in" || m.Teams[0].Score != "0" || m.Status == "" {
		t.Fatalf("unexpected football parse: %+v", ms)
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

func TestPriority(t *testing.T) {
	cricket := func(league, intl string, teams ...string) int {
		m := Match{Sport: "cricket", League: league}
		for _, n := range teams {
			m.Teams = append(m.Teams, Team{Name: n})
		}
		return priority(m, "", intl)
	}
	football := func(slug string) int { return priority(Match{Sport: "football"}, slug, "") }
	cases := []struct {
		name      string
		got, want int
	}{
		{"India senior", cricket("Sri Lanka tour of India", "2", "India", "Sri Lanka"), 0},
		{"India A", cricket("India A tour of Nepal", "0", "Nepal", "India A"), 0},
		{"IPL", cricket("Indian Premier League", "0", "Mumbai Indians", "Chennai Super Kings"), 1},
		{"not IPL", cricket("Indian Street Premier League", "0", "Srinagar Ke Veer", "Tiigers Of Kolkata"), 3},
		{"other T20I", cricket("Mali tour of Gambia", "3", "Gambia", "Mali"), 2},
		{"Indian, not India", cricket("Ranji Trophy", "0", "Indian Railways", "Delhi"), 3},
		{"World Cup", football("fifa.world"), 0},
		{"friendly", football("fifa.friendly"), 0},
		{"UCL", football("uefa.champions"), 1},
		{"EPL", football("eng.1"), 1},
		{"LaLiga", football("esp.1"), 1},
		{"Serie A", football("ita.1"), 2},
	}
	for _, c := range cases {
		if c.got != c.want {
			t.Errorf("%s: priority %d, want %d", c.name, c.got, c.want)
		}
	}
}

func TestPublishSkipsSlowClient(t *testing.T) {
	s := &server{latest: map[string][]byte{}, clients: map[chan []byte]struct{}{}}
	c, _ := s.subscribe()
	for range cap(c) + 5 { // more pushes than the buffer holds must not block
		s.publish("cricket", nil)
	}
	if _, snap := s.subscribe(); len(snap) != 1 {
		t.Fatalf("new subscriber should get the latest cricket list, got %d", len(snap))
	}
}
