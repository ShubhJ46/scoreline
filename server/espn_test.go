package main

import (
	"os"
	"testing"
)

// Fixtures are trimmed real responses from the ESPN header endpoint (13 Dec 2026).
func TestParseESPN(t *testing.T) {
	cases := []struct {
		sport, file, wantState, wantTeam0, wantScore0 string
	}{
		{"cricket", "testdata/cricket.json", "in", "India", "265/2 (35.6/50 ov)"},
		{"football", "testdata/football.json", "in", "Granada", "0"}, // home team moved first
	}
	for _, c := range cases {
		body, err := os.ReadFile(c.file)
		if err != nil {
			t.Fatal(err)
		}
		ms, err := parseESPN(c.sport, body)
		if err != nil {
			t.Fatal(err)
		}
		if len(ms) != 1 {
			t.Fatalf("%s: got %d matches, want 1", c.sport, len(ms))
		}
		m := ms[0]
		if m.Sport != c.sport || m.State != c.wantState || len(m.Teams) != 2 ||
			m.Teams[0].Name != c.wantTeam0 || m.Teams[0].Score != c.wantScore0 || m.Status == "" || m.League == "" {
			t.Errorf("%s: unexpected match %+v", c.sport, m)
		}
	}
}

func TestPublishSkipsSlowClient(t *testing.T) {
	s := &server{latest: map[string][]byte{}, clients: map[chan []byte]struct{}{}}
	c, _ := s.subscribe()
	for range cap(c) + 5 { // more pushes than the buffer holds must not block
		s.publish("cricket", nil)
	}
	if _, snap := s.subscribe(); len(snap) != 1 {
		t.Fatalf("new subscriber should get the latest cricket list, got %d", len(snap))
	}
}
