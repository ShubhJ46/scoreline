package match

import "testing"

func TestRank(t *testing.T) {
	cricket := func(league string, international bool, teams ...string) Match {
		m := Match{Sport: Cricket, League: league, International: international}
		for _, n := range teams {
			m.Teams = append(m.Teams, Team{Name: n})
		}
		return m
	}
	football := func(code string) Match { return Match{Sport: Football, LeagueCode: code} }

	cases := []struct {
		name string
		m    Match
		want int
	}{
		{"India senior", cricket("Sri Lanka tour of India", true, "India", "Sri Lanka"), 0},
		{"India A", cricket("India A tour of Nepal", false, "Nepal", "India A"), 0},
		{"IPL", cricket("Indian Premier League", false, "Mumbai Indians", "Chennai Super Kings"), 1},
		{"not the IPL", cricket("Indian Street Premier League", false, "Srinagar Ke Veer", "Tiigers Of Kolkata"), 3},
		{"other T20I", cricket("Mali tour of Gambia", true, "Gambia", "Mali"), 2},
		{"Indian, not India", cricket("Ranji Trophy", false, "Indian Railways", "Delhi"), 3},
		{"World Cup", football("fifa.world"), 0},
		{"friendly", football("fifa.friendly"), 0},
		{"UCL", football("uefa.champions"), 1},
		{"Premier League", football("eng.1"), 1},
		{"LaLiga", football("esp.1"), 1},
		{"Serie A", football("ita.1"), 2},
	}
	for _, c := range cases {
		if got := Rank(c.m); got != c.want {
			t.Errorf("%s: Rank = %d, want %d", c.name, got, c.want)
		}
	}
}
