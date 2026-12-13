// Package hub fans match updates out to connected clients (publish/subscribe).
//
// It keeps the latest list per sport, so a new subscriber gets a full snapshot straight away, and after
// that sends only the matches that changed, so a poll that changed nothing sends nothing.
package hub

import (
	"bytes"
	"encoding/json"
	"maps"
	"slices"
	"sync"
	"time"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

// Update is what clients receive. A full update (sent on connect) is the sport's whole list. Otherwise
// Matches are the ones that are new or changed since the last update, to add or replace by ID, and
// Removed lists the IDs that are gone. A live poll usually changes a few matches, so this keeps each update
// to a few KB instead of the ~150 KB football list, whatever proxy sits between server and app.
type Update struct {
	Sport   match.Sport   `json:"sport"`
	Full    bool          `json:"full,omitempty"`
	Matches []match.Match `json:"matches"`
	Removed []string      `json:"removed,omitempty"`
}

// subscriberBuffer is how many updates a client may fall behind before it is disconnected.
const subscriberBuffer = 4

type Hub struct {
	mu     sync.RWMutex
	sports map[match.Sport]*sportState
	polls  map[match.Sport]Poll
	subs   map[chan []byte]struct{}
}

type sportState struct {
	full    []byte            // encoded full Update, for new subscribers and /matches
	encoded map[string][]byte // each match's JSON by ID, to spot what changed
}

// Poll describes the last successful poll of a sport, changed or not.
type Poll struct {
	Matches int
	At      time.Time
}

func New() *Hub {
	return &Hub{sports: map[match.Sport]*sportState{}, polls: map[match.Sport]Poll{}, subs: map[chan []byte]struct{}{}}
}

// Publish stores the list for sport and sends subscribers what changed since the last list, if anything.
// It never blocks. Updates only make sense in order, so a subscriber whose buffer is full is dropped
// (its channel closed) rather than skipped; it reconnects and starts again from a full update.
// It reports whether anything was sent.
func (h *Hub) Publish(sport match.Sport, matches []match.Match) bool {
	encoded := make(map[string][]byte, len(matches))
	for _, m := range matches {
		encoded[m.ID] = mustMarshal(m)
	}
	full := mustMarshal(Update{Sport: sport, Full: true, Matches: matches})

	h.mu.Lock()
	defer h.mu.Unlock()
	h.polls[sport] = Poll{Matches: len(matches), At: time.Now()}
	prev := h.sports[sport]
	h.sports[sport] = &sportState{full: full, encoded: encoded}

	// The first list since start is sent as full, so a client still holding a list from before a restart
	// replaces it rather than keeping matches that ended meanwhile.
	diff := Update{Sport: sport, Full: prev == nil, Matches: []match.Match{}}
	for _, m := range matches {
		if prev == nil || !bytes.Equal(prev.encoded[m.ID], encoded[m.ID]) {
			diff.Matches = append(diff.Matches, m)
		}
	}
	if prev != nil {
		for id := range prev.encoded {
			if _, ok := encoded[id]; !ok {
				diff.Removed = append(diff.Removed, id)
			}
		}
		slices.Sort(diff.Removed)
	}
	if len(diff.Matches) == 0 && len(diff.Removed) == 0 {
		return false
	}

	msg := mustMarshal(diff)
	for c := range h.subs {
		select {
		case c <- msg:
		default:
			delete(h.subs, c)
			close(c)
		}
	}
	return true
}

func mustMarshal(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err) // only plain structs: cannot fail
	}
	return b
}

// Subscribe registers a client. It returns its update channel, which the hub closes if the client falls
// too far behind; the current snapshot (one full Update per sport with data); and a function that
// unregisters it.
func (h *Hub) Subscribe() (updates <-chan []byte, snapshot [][]byte, unsubscribe func()) {
	c := make(chan []byte, subscriberBuffer)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.subs[c] = struct{}{}
	for _, sport := range match.Sports {
		if s, ok := h.sports[sport]; ok {
			snapshot = append(snapshot, s.full)
		}
	}
	return c, snapshot, func() {
		h.mu.Lock()
		delete(h.subs, c) // a no-op if Publish already dropped it
		h.mu.Unlock()
	}
}

// LastPolls returns the last successful poll of each sport that has had one.
func (h *Hub) LastPolls() map[match.Sport]Poll {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return maps.Clone(h.polls)
}

// Latest returns the full Update for sport's last published list.
func (h *Hub) Latest(sport match.Sport) ([]byte, bool) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	s, ok := h.sports[sport]
	if !ok {
		return nil, false
	}
	return s.full, true
}
