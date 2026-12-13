package hub

import (
	"testing"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

func list(status string) []match.Match {
	return []match.Match{{ID: "1", Sport: match.Cricket, Status: status}}
}

func TestPublishSendsOnlyChanges(t *testing.T) {
	h := New()
	updates, _, unsubscribe := h.Subscribe()
	defer unsubscribe()

	if !h.Publish(match.Cricket, list("a")) {
		t.Fatal("first publish should send")
	}
	if h.Publish(match.Cricket, list("a")) {
		t.Fatal("identical publish should not send")
	}
	if !h.Publish(match.Cricket, list("b")) {
		t.Fatal("changed publish should send")
	}
	if n := len(updates); n != 2 {
		t.Fatalf("subscriber got %d updates, want 2", n)
	}
}

func TestSlowSubscriberDoesNotBlock(t *testing.T) {
	h := New()
	_, _, unsubscribe := h.Subscribe() // never reads
	defer unsubscribe()
	for i := range subscriberBuffer + 5 {
		h.Publish(match.Cricket, list(string(rune('a'+i))))
	}
	_, snapshot, unsubscribe2 := h.Subscribe()
	defer unsubscribe2()
	if len(snapshot) != 1 {
		t.Fatalf("new subscriber snapshot has %d sports, want 1", len(snapshot))
	}
}
