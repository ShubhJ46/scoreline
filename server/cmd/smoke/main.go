// Command smoke checks that Scoreline works end to end, and exits non-zero if it doesn't.
//
//	go run ./cmd/smoke -espn                                 ESPN's live feed still parses into healthy data
//	go run ./cmd/smoke -server https://scoreline.example.app  a running server: /status, WebSocket, compression,
//	                                                          and healthy data for every sport
//
// CI runs it on a schedule; run it by hand after a deploy.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/coder/websocket"

	"github.com/ShubhJ46/scoreline/server/internal/api"
	"github.com/ShubhJ46/scoreline/server/internal/check"
	"github.com/ShubhJ46/scoreline/server/internal/espn"
	"github.com/ShubhJ46/scoreline/server/internal/hub"
	"github.com/ShubhJ46/scoreline/server/internal/match"
)

func main() {
	fromESPN := flag.Bool("espn", false, "check ESPN's live feed directly")
	server := flag.String("server", "", "base URL of a running server to check, e.g. http://localhost:8080")
	timeout := flag.Duration("timeout", 90*time.Second, "overall time limit (a sleeping host needs time to wake)")
	flag.Parse()

	ctx, cancel := context.WithTimeout(context.Background(), *timeout)
	defer cancel()

	r := &report{}
	switch {
	case *fromESPN:
		checkESPN(ctx, r)
	case *server != "":
		checkServer(ctx, r, strings.TrimRight(*server, "/"))
	default:
		flag.Usage()
		os.Exit(2)
	}
	if r.failed {
		fmt.Println("\nFAILED")
		os.Exit(1)
	}
	fmt.Println("\nall checks passed")
}

type report struct{ failed bool }

func (r *report) pass(format string, args ...any) { fmt.Printf("PASS  "+format+"\n", args...) }

func (r *report) fail(format string, args ...any) {
	r.failed = true
	fmt.Printf("FAIL  "+format+"\n", args...)
}

// data runs the shared invariants on one sport's list.
func (r *report) data(sport match.Sport, ms []match.Match) {
	problems := check.Matches(sport, ms)
	if problems == nil {
		r.pass("%s: %d matches, all healthy", sport, len(ms))
		return
	}
	r.fail("%s: %d of %d matches have problems:", sport, len(problems), len(ms))
	for i, p := range problems {
		if i == 10 {
			fmt.Printf("        ... and %d more\n", len(problems)-10)
			break
		}
		fmt.Println("        " + p)
	}
}

func checkESPN(ctx context.Context, r *report) {
	src := espn.NewClient(slog.New(slog.DiscardHandler))
	for _, sport := range match.Sports {
		ms, err := src.Fetch(ctx, sport)
		if err != nil {
			r.fail("%s: fetch: %v", sport, err)
			continue
		}
		r.data(sport, ms)
	}
}

func checkServer(ctx context.Context, r *report, base string) {
	if err := waitForStatus(ctx, base); err != nil {
		r.fail("/status: %v", err)
		return // nothing else can pass without data
	}
	r.pass("/status: every sport has fresh data")

	wsURL := "ws" + strings.TrimPrefix(base, "http") + "/ws" // http->ws, https->wss
	conn, resp, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{
		CompressionMode: websocket.CompressionNoContextTakeover, // what the app's client offers
	})
	if err != nil {
		r.fail("/ws: connect: %v", err)
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(16 << 20) // updates are full lists, far above the 32 KB default
	r.pass("/ws: connected")
	if strings.Contains(resp.Header.Get("Sec-WebSocket-Extensions"), "permessage-deflate") {
		r.pass("/ws: compression negotiated")
	} else {
		r.fail("/ws: compression not negotiated; updates cost ~7x more data")
	}

	got := map[match.Sport]bool{}
	for len(got) < len(match.Sports) {
		_, data, err := conn.Read(ctx)
		if err != nil {
			r.fail("/ws: got %d of %d sports before: %v", len(got), len(match.Sports), err)
			return
		}
		var u hub.Update
		if err := json.Unmarshal(data, &u); err != nil {
			r.fail("/ws: undecodable message: %v", err)
			return
		}
		if !got[u.Sport] {
			got[u.Sport] = true
			r.data(u.Sport, u.Matches)
		}
	}
}

// waitForStatus polls /status until every sport is fresh or ctx ends.
func waitForStatus(ctx context.Context, base string) error {
	var last error
	for {
		last = statusOnce(ctx, base)
		if last == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("gave up: %w", last)
		case <-time.After(3 * time.Second):
		}
	}
}

func statusOnce(ctx context.Context, base string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/status", nil)
	if err != nil {
		return err
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	var s api.Status
	if err := json.NewDecoder(resp.Body).Decode(&s); err != nil {
		return fmt.Errorf("HTTP %d, unreadable body: %w", resp.StatusCode, err)
	}
	if !s.OK {
		return errors.New("not every sport has fresh data yet")
	}
	return nil
}
