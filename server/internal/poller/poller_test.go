package poller

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

func TestNextDelay(t *testing.T) {
	live := []match.Match{{State: match.Scheduled}, {State: match.Live}}
	idle := []match.Match{{State: match.Scheduled}, {State: match.Finished}}
	if d := nextDelay(live, nil); d != LiveInterval {
		t.Errorf("live: %v", d)
	}
	if d := nextDelay(idle, nil); d != IdleInterval {
		t.Errorf("idle: %v", d)
	}
	if d := nextDelay(nil, errors.New("down")); d != ErrorInterval {
		t.Errorf("error: %v", d)
	}
}

type fakeSource struct{ matches []match.Match }

func (f fakeSource) Fetch(context.Context, match.Sport) ([]match.Match, error) { return f.matches, nil }

type stopAfterPublish struct {
	got  []match.Match
	stop context.CancelFunc
}

func (p *stopAfterPublish) Publish(_ match.Sport, ms []match.Match) bool {
	p.got = ms
	p.stop()
	return true
}

func TestRunPublishesFetchedMatches(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	want := []match.Match{{ID: "42", State: match.Live}}
	pub := &stopAfterPublish{stop: cancel}

	Run(ctx, fakeSource{want}, pub, match.Cricket, slog.New(slog.NewTextHandler(io.Discard, nil)))

	if len(pub.got) != 1 || pub.got[0].ID != "42" {
		t.Fatalf("published %+v, want %+v", pub.got, want)
	}
}
