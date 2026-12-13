// Package hub fans match updates out to connected clients (publish/subscribe).
//
// It keeps the latest encoded update per sport, so a new subscriber gets a snapshot straight away,
// and so a poll that changed nothing sends nothing.
package hub

import (
	"bytes"
	"encoding/json"
	"maps"
	"sync"
	"time"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

// Update is the one message clients receive: the full current list for a sport.
// ponytail: whole-list pushes (~150 KB of football, ~20 KB on the wire with the API's compression);
// send per-match diffs if that is still too much.
type Update struct {
	Sport   match.Sport   `json:"sport"`
	Matches []match.Match `json:"matches"`
}

// subscriberBuffer is how many updates a slow client may fall behind before it starts skipping.
const subscriberBuffer = 4

type Hub struct {
	mu     sync.RWMutex
	latest map[match.Sport][]byte
	polls  map[match.Sport]Poll
	subs   map[chan []byte]struct{}
}

// Poll describes the last successful poll of a sport, changed or not. It is what /status reports.
type Poll struct {
	Matches int       `json:"matches"`
	At      time.Time `json:"at"`
}

func New() *Hub {
	return &Hub{latest: map[match.Sport][]byte{}, polls: map[match.Sport]Poll{}, subs: map[chan []byte]struct{}{}}
}

// Publish stores the list for sport and sends it to every subscriber, unless it equals the last one.
// It never blocks: a subscriber whose buffer is full skips this update and catches up on the next,
// since every update is a full list. It reports whether anything was sent.
func (h *Hub) Publish(sport match.Sport, matches []match.Match) bool {
	msg, err := json.Marshal(Update{sport, matches})
	if err != nil {
		panic(err) // only plain structs: cannot fail
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.polls[sport] = Poll{Matches: len(matches), At: time.Now()}
	if bytes.Equal(h.latest[sport], msg) {
		return false
	}
	h.latest[sport] = msg
	for c := range h.subs {
		select {
		case c <- msg:
		default:
		}
	}
	return true
}

// Subscribe registers a client. It returns its update channel, the current snapshot (one message per
// sport with data) and a function that unregisters it.
func (h *Hub) Subscribe() (updates <-chan []byte, snapshot [][]byte, unsubscribe func()) {
	c := make(chan []byte, subscriberBuffer)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.subs[c] = struct{}{}
	for _, sport := range match.Sports {
		if msg, ok := h.latest[sport]; ok {
			snapshot = append(snapshot, msg)
		}
	}
	return c, snapshot, func() {
		h.mu.Lock()
		delete(h.subs, c)
		h.mu.Unlock()
	}
}

// LastPolls returns the last successful poll of each sport that has had one.
func (h *Hub) LastPolls() map[match.Sport]Poll {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return maps.Clone(h.polls)
}

// Latest returns the last published update for sport.
func (h *Hub) Latest(sport match.Sport) ([]byte, bool) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	msg, ok := h.latest[sport]
	return msg, ok
}
