package main

import (
	"cmp"
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"os/signal"
	"reflect"
	"sync"
	"time"

	"github.com/coder/websocket"
)

var sports = []string{"cricket", "football"}

const (
	liveInterval  = 15 * time.Second // something is live: refresh often
	idleInterval  = 5 * time.Minute  // nothing live: just pick up schedule changes
	errorInterval = 30 * time.Second
)

// update is the one message type pushed to clients: the full current list for a sport.
// ponytail: whole-list pushes (~30KB), send per-match diffs if payload size ever matters.
type update struct {
	Sport   string  `json:"sport"`
	Matches []Match `json:"matches"`
}

type server struct {
	mu      sync.RWMutex
	latest  map[string][]byte // sport -> encoded update, ready to send
	clients map[chan []byte]struct{}
}

func (s *server) publish(sport string, matches []Match) {
	msg, _ := json.Marshal(update{sport, matches}) // plain structs, cannot fail
	s.mu.Lock()
	defer s.mu.Unlock()
	s.latest[sport] = msg
	for c := range s.clients {
		select {
		case c <- msg:
		default: // slow client: skip, the next full-list push catches it up
		}
	}
}

func (s *server) subscribe() (chan []byte, [][]byte) {
	c := make(chan []byte, 4)
	s.mu.Lock()
	defer s.mu.Unlock()
	s.clients[c] = struct{}{}
	snap := [][]byte{}
	for _, sp := range sports {
		if msg, ok := s.latest[sp]; ok {
			snap = append(snap, msg)
		}
	}
	return c, snap
}

func (s *server) unsubscribe(c chan []byte) {
	s.mu.Lock()
	delete(s.clients, c)
	s.mu.Unlock()
}

// poll refreshes one sport forever, publishing only when something actually changed.
func (s *server) poll(ctx context.Context, sport string) {
	client := &http.Client{Timeout: 10 * time.Second}
	var prev []Match
	for {
		wait := idleInterval
		matches, err := fetchESPN(ctx, client, sport)
		switch {
		case err != nil:
			log.Printf("poll %s: %v (keeping last good data)", sport, err)
			wait = errorInterval
		default:
			if !reflect.DeepEqual(prev, matches) {
				s.publish(sport, matches)
				prev = matches
			}
			if anyLive(matches) {
				wait = liveInterval
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

func anyLive(ms []Match) bool {
	for _, m := range ms {
		if m.State == "in" {
			return true
		}
	}
	return false
}

func (s *server) handleWS(w http.ResponseWriter, r *http.Request) {
	// Read-only public scores, so any origin may connect (the app is not a browser page anyway).
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return
	}
	defer conn.CloseNow()
	ctx := conn.CloseRead(r.Context()) // we never read; this notices when the client goes away

	c, snap := s.subscribe()
	defer s.unsubscribe(c)
	send := func(msg []byte) bool {
		wctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		return conn.Write(wctx, websocket.MessageText, msg) == nil
	}
	for _, msg := range snap {
		if !send(msg) {
			return
		}
	}
	for {
		select {
		case <-ctx.Done():
			return
		case msg := <-c:
			if !send(msg) {
				return
			}
		}
	}
}

// handleMatches serves the latest list for ?sport=cricket|football: handy for curl and debugging.
func (s *server) handleMatches(w http.ResponseWriter, r *http.Request) {
	s.mu.RLock()
	msg, ok := s.latest[r.URL.Query().Get("sport")]
	s.mu.RUnlock()
	if !ok {
		http.Error(w, "unknown sport or no data yet", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(msg)
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	s := &server{latest: map[string][]byte{}, clients: map[chan []byte]struct{}{}}
	for _, sp := range sports {
		go s.poll(ctx, sp)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /ws", s.handleWS)
	mux.HandleFunc("GET /matches", s.handleMatches)

	addr := ":" + cmp.Or(os.Getenv("PORT"), "8080")
	srv := &http.Server{Addr: addr, Handler: mux}
	go func() { <-ctx.Done(); srv.Shutdown(context.Background()) }()
	log.Printf("listening on %s", addr)
	if err := srv.ListenAndServe(); err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
