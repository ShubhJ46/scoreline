// Package api serves the hub's data to clients: a WebSocket stream for the app, plain JSON for debugging.
package api

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/ShubhJ46/scoreline/server/internal/hub"
	"github.com/ShubhJ46/scoreline/server/internal/match"
)

const writeTimeout = 10 * time.Second

// heartbeat is how often an idle stream sends heartbeatMsg. A sleeping Mac leaves the app's connection open
// but silent, and the app can't see WebSocket pings, so it treats a long silence as the server being gone.
const heartbeat = 20 * time.Second

var heartbeatMsg = []byte(`{"heartbeat":true}`)

// NewHandler routes:
//
//	GET /ws                     a full snapshot of every sport, then the changed matches as they change,
//	                            and a heartbeat when nothing has been sent for a while
//	GET /matches?sport=cricket  latest list for one sport (curl-friendly)
//	GET /status                 data freshness per sport; 503 when a sport has none or it is older than staleAfter
func NewHandler(h *hub.Hub, staleAfter time.Duration) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ws", streamUpdates(h))
	mux.HandleFunc("GET /matches", latestMatches(h))
	mux.HandleFunc("GET /status", status(h, staleAfter))
	return mux
}

func streamUpdates(h *hub.Hub) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
			// Scores are public and read-only, and the app is not a browser page, so any origin may connect.
			InsecureSkipVerify: true,
			// The snapshot is a full list (~150 KB of football); deflate shrinks it ~7x. It exceeds deflate's 32 KB
			// window, so context takeover would add memory for little gain. The app (OkHttp) always offers it.
			CompressionMode: websocket.CompressionNoContextTakeover,
		})
		if err != nil {
			return // Accept has already written the HTTP error
		}
		defer conn.CloseNow()
		// Clients never send; CloseRead handles control frames and cancels ctx when the client goes away.
		ctx := conn.CloseRead(r.Context())

		updates, snapshot, unsubscribe := h.Subscribe()
		defer unsubscribe()

		send := func(msg []byte) bool {
			wctx, cancel := context.WithTimeout(ctx, writeTimeout)
			defer cancel()
			return conn.Write(wctx, websocket.MessageText, msg) == nil
		}
		for _, msg := range snapshot {
			if !send(msg) {
				return
			}
		}
		idle := time.NewTimer(heartbeat)
		defer idle.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case msg, ok := <-updates:
				if !ok || !send(msg) {
					return // !ok: we fell behind; the app reconnects and starts again from a full snapshot
				}
			case <-idle.C:
				if !send(heartbeatMsg) {
					return
				}
			}
			idle.Reset(heartbeat)
		}
	}
}

// Status is the /status response body.
type Status struct {
	OK     bool                       `json:"ok"`
	Sports map[match.Sport]SportState `json:"sports"`
}

type SportState struct {
	Matches    int  `json:"matches"`
	AgeSeconds int  `json:"age_seconds"` // since the last successful poll
	Fresh      bool `json:"fresh"`
}

// status reports whether every sport has recent data. It is for monitoring and cmd/smoke, not for the host's
// liveness check: when ESPN is down the server is healthy but stale, and restarting it would not help.
func status(h *hub.Hub, staleAfter time.Duration) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		polls := h.LastPolls()
		s := Status{OK: true, Sports: map[match.Sport]SportState{}}
		for _, sport := range match.Sports {
			p, ok := polls[sport]
			if !ok {
				s.OK = false
				continue
			}
			age := time.Since(p.At)
			fresh := age < staleAfter
			s.OK = s.OK && fresh
			s.Sports[sport] = SportState{Matches: p.Matches, AgeSeconds: int(age.Seconds()), Fresh: fresh}
		}
		w.Header().Set("Content-Type", "application/json")
		if !s.OK {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
		json.NewEncoder(w).Encode(s)
	}
}

func latestMatches(h *hub.Hub) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		msg, ok := h.Latest(match.Sport(r.URL.Query().Get("sport")))
		if !ok {
			http.Error(w, "unknown sport or no data yet", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(msg)
	}
}
