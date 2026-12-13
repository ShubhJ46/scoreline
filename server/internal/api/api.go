// Package api serves the hub's data to clients: a WebSocket stream for the app, plain JSON for debugging.
package api

import (
	"context"
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/ShubhJ46/scoreline/server/internal/hub"
	"github.com/ShubhJ46/scoreline/server/internal/match"
)

const writeTimeout = 10 * time.Second

// NewHandler routes:
//
//	GET /ws                     snapshot of every sport, then each update as it happens
//	GET /matches?sport=cricket  latest list for one sport (curl-friendly)
func NewHandler(h *hub.Hub) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ws", streamUpdates(h))
	mux.HandleFunc("GET /matches", latestMatches(h))
	return mux
}

func streamUpdates(h *hub.Hub) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
			// Scores are public and read-only, and the app is not a browser page, so any origin may connect.
			InsecureSkipVerify: true,
			// Updates are full lists (~150 KB of football); deflate makes them ~7x smaller. Each message exceeds
			// deflate's 32 KB window, so context takeover would add memory without compressing better.
			// The app's WebSocket client (OkHttp) always offers permessage-deflate.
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
		for {
			select {
			case <-ctx.Done():
				return
			case msg := <-updates:
				if !send(msg) {
					return
				}
			}
		}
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
