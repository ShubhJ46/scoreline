package espn

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

// fixCricket corrects what the header feed gets wrong for cricket. ESPN marks a match "in" from the toss
// until the end of its last scheduled day, so a match that hasn't started, or has already ended, can still
// say "in". And while live, the status is often just the toss ("Sri Lanka won toss & fielded"), so we
// replace it with who's batting and their run rate.
func fixCricket(m *match.Match, eventSummary, longSummary, batting string) {
	if m.State != match.Live {
		return
	}
	switch {
	case eventSummary == "Result":
		m.State = match.Finished
	case !anyScore(m.Teams):
		m.State = match.Scheduled // toss may be done, but no ball bowled
	case strings.Contains(longSummary, "won the toss"):
		if s := battingStatus(m.Teams, batting); s != "" {
			m.Status = s
		}
	}
	// Otherwise ESPN's status is already useful: "PAK-WMN U19 require 137 runs".
}

func anyScore(teams []match.Team) bool {
	for _, t := range teams {
		if t.Score != "" {
			return true
		}
	}
	return false
}

// battingStatus returns "India batting · RR 7.05", or "" if the batting side is unknown.
// ESPN often sends battingTeamId 0 in multi-day games; the side whose score shows overs is then the one in.
func battingStatus(teams []match.Team, batting string) string {
	var bat *match.Team
	for i, t := range teams {
		if t.Name == batting || (batting == "" && strings.Contains(t.Score, " ov")) {
			bat = &teams[i]
		}
	}
	if bat == nil {
		return ""
	}
	if rr, ok := runRate(bat.Score); ok {
		return fmt.Sprintf("%s batting · RR %.2f", bat.Name, rr)
	}
	return bat.Name + " batting"
}

// inningsRe matches an innings with overs: "284/3 (40.4/50 ov)", "78/1 (24 ov)", "52/4 (9.4/20 ov, target 189)".
var inningsRe = regexp.MustCompile(`(\d+)(?:/\d+)?\s*\((\d+)(?:\.(\d))?(?:/\d+)?\s*ov`)

// runRate is the current (last) innings' runs per over. Overs are written overs.balls: 40.4 is 40 4/6 overs.
func runRate(score string) (float64, bool) {
	all := inningsRe.FindAllStringSubmatch(score, -1)
	if len(all) == 0 {
		return 0, false
	}
	g := all[len(all)-1]
	runs, _ := strconv.Atoi(g[1]) // the regexp guarantees digits
	overs, _ := strconv.Atoi(g[2])
	balls, _ := strconv.Atoi(g[3]) // optional group: "" -> 0
	n := float64(overs) + float64(balls)/6
	if n == 0 {
		return 0, false
	}
	return float64(runs) / n, true
}
