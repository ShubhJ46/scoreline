package match

import "strings"

// MaxPriority is the lowest-importance value Rank returns.
const MaxPriority = 3

// Rank returns m's priority, 0 being most important. It encodes which matches the app shows first:
//
//	cricket:  India (any India side) > IPL > other internationals > rest
//	football: FIFA competitions (World Cup, qualifiers, youth cups, friendlies) > UCL, Premier League, LaLiga > rest
func Rank(m Match) int { // result is in [0, MaxPriority]
	if m.Sport == Football {
		return rankFootball(m.LeagueCode)
	}
	return rankCricket(m)
}

var topFootballLeagues = map[string]bool{
	"uefa.champions": true,
	"eng.1":          true, // Premier League
	"esp.1":          true, // LaLiga
}

func rankFootball(leagueCode string) int {
	switch {
	case strings.HasPrefix(leagueCode, "fifa."):
		return 0
	case topFootballLeagues[leagueCode]:
		return 1
	default:
		return 2
	}
}

func rankCricket(m Match) int {
	switch {
	case hasIndiaSide(m.Teams):
		return 0
	case strings.Contains(m.League, "Indian Premier League"):
		return 1
	case m.International:
		return 2
	default:
		return MaxPriority
	}
}

// hasIndiaSide matches "India", "India A", "India Women", "India Under-19s", but not "Indian Railways".
func hasIndiaSide(teams []Team) bool {
	for _, t := range teams {
		if t.Name == "India" || strings.HasPrefix(t.Name, "India ") {
			return true
		}
	}
	return false
}
