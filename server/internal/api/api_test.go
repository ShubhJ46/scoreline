package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/ShubhJ46/scoreline/server/internal/hub"
	"github.com/ShubhJ46/scoreline/server/internal/match"
)

func TestStreamSendsSnapshotThenUpdates(t *testing.T) {
	h := hub.New()
	h.Publish(match.Cricket, []match.Match{{ID: "1", Status: "before"}})
	srv := httptest.NewServer(NewHandler(h))
	defer srv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, resp, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http")+"/ws",
		&websocket.DialOptions{CompressionMode: websocket.CompressionNoContextTakeover}) // as OkHttp offers
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	if ext := resp.Header.Get("Sec-WebSocket-Extensions"); !strings.Contains(ext, "permessage-deflate") {
		t.Fatalf("compression not negotiated: Sec-WebSocket-Extensions = %q", ext)
	}

	read := func() hub.Update {
		t.Helper()
		_, data, err := conn.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		var u hub.Update
		if err := json.Unmarshal(data, &u); err != nil {
			t.Fatal(err)
		}
		return u
	}

	if u := read(); u.Sport != match.Cricket || u.Matches[0].Status != "before" {
		t.Fatalf("snapshot = %+v", u)
	}
	h.Publish(match.Cricket, []match.Match{{ID: "1", Status: "after"}})
	if u := read(); u.Matches[0].Status != "after" {
		t.Fatalf("update = %+v", u)
	}
}

func TestLatestMatches(t *testing.T) {
	h := hub.New()
	h.Publish(match.Football, []match.Match{{ID: "7"}})
	srv := httptest.NewServer(NewHandler(h))
	defer srv.Close()

	for query, want := range map[string]int{"football": http.StatusOK, "cricket": http.StatusNotFound, "chess": http.StatusNotFound} {
		resp, err := http.Get(srv.URL + "/matches?sport=" + query)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != want {
			t.Errorf("sport=%s: HTTP %d, want %d", query, resp.StatusCode, want)
		}
	}
}
