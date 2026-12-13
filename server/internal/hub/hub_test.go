package hub

import (
	"encoding/json"
	"slices"
	"testing"

	"github.com/ShubhJ46/scoreline/server/internal/match"
)

func m(id, status string) match.Match {
	return match.Match{ID: id, Sport: match.Cricket, Status: status}
}

func next(t *testing.T, updates <-chan []byte) Update {
	t.Helper()
	select {
	case msg := <-updates:
		var u Update
		if err := json.Unmarshal(msg, &u); err != nil {
			t.Fatal(err)
		}
		return u
	default:
		t.Fatal("no update sent")
		return Update{}
	}
}

func ids(ms []match.Match) []string {
	var out []string
	for _, x := range ms {
		out = append(out, x.ID)
	}
	return out
}

func TestPublishSendsOnlyWhatChanged(t *testing.T) {
	h := New()
	updates, _, unsubscribe := h.Subscribe()
	defer unsubscribe()

	if !h.Publish(match.Cricket, []match.Match{m("1", "a"), m("2", "a"), m("3", "a")}) {
		t.Fatal("first publish should send")
	}
	if u := next(t, updates); !u.Full || !slices.Equal(ids(u.Matches), []string{"1", "2", "3"}) {
		t.Fatalf("first update = %+v, want the full list", u)
	}

	if h.Publish(match.Cricket, []match.Match{m("1", "a"), m("2", "a"), m("3", "a")}) {
		t.Fatal("identical publish should not send")
	}

	// 2 changes, 3 ends, 4 starts.
	if !h.Publish(match.Cricket, []match.Match{m("1", "a"), m("2", "b"), m("4", "a")}) {
		t.Fatal("changed publish should send")
	}
	u := next(t, updates)
	if !slices.Equal(ids(u.Matches), []string{"2", "4"}) || !slices.Equal(u.Removed, []string{"3"}) {
		t.Fatalf("update = %+v, want changed [2 4] and removed [3]", u)
	}

	// A new subscriber starts from the whole current list.
	_, snapshot, unsubscribe2 := h.Subscribe()
	defer unsubscribe2()
	var full Update
	if err := json.Unmarshal(snapshot[0], &full); err != nil {
		t.Fatal(err)
	}
	if !full.Full || !slices.Equal(ids(full.Matches), []string{"1", "2", "4"}) {
		t.Fatalf("snapshot = %+v", full)
	}
}

func TestSlowSubscriberIsDropped(t *testing.T) {
	h := New()
	updates, _, unsubscribe := h.Subscribe() // never reads
	defer unsubscribe()
	for i := range subscriberBuffer + 1 {
		h.Publish(match.Cricket, []match.Match{m("1", string(rune('a'+i)))}) // must not block
	}
	for range subscriberBuffer {
		<-updates
	}
	if _, ok := <-updates; ok {
		t.Fatal("a subscriber that fell behind should have its channel closed")
	}
}
