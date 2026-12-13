// Package poller keeps the hub current by polling a match source on an adaptive schedule.
package poller

import (
	"context"
	"log/slog"
	"time"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

// Source lists a sport's matches around today: yesterday's results, today's (live) matches and tomorrow's
// fixtures. ESPN today; a keyed API as a fallback later.
type Source interface {
	Fetch(ctx context.Context, sport match.Sport) ([]match.Match, error)
}

// Publisher receives each successful poll. *hub.Hub implements it.
type Publisher interface {
	Publish(sport match.Sport, matches []match.Match) bool
}

const (
	LiveInterval  = 15 * time.Second // something is live: refresh often
	IdleInterval  = 5 * time.Minute  // nothing live: only schedule changes to pick up
	ErrorInterval = 30 * time.Second // source failing: keep serving the last good data, retry soon
)

// Run polls src for sport until ctx is cancelled.
func Run(ctx context.Context, src Source, pub Publisher, sport match.Sport, log *slog.Logger) {
	for {
		matches, err := src.Fetch(ctx, sport)
		if err != nil {
			log.Warn("poll failed, keeping last good data", "sport", sport, "err", err)
		} else if pub.Publish(sport, matches) {
			log.Debug("published", "sport", sport, "matches", len(matches))
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(nextDelay(matches, err)):
		}
	}
}

func nextDelay(matches []match.Match, err error) time.Duration {
	switch {
	case err != nil:
		return ErrorInterval
	case match.AnyLive(matches):
		return LiveInterval
	default:
		return IdleInterval
	}
}
