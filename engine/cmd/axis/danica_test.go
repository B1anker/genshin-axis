package main

import (
	"strings"
	"testing"
)

func TestDanicaOrder(t *testing.T) {
	const cfg = `options iteration=1 duration=10 workers=1;
target lvl=100 resist=0.1;
danica char lvl=90/90 cons=2 talent=9,9,9;
danica add weapon="torrentsofspring" refine=1 lvl=90/90;
active danica;
`
	if _, err := sample(cfg+"danica attack,charge;", 1, false); err == nil || !strings.Contains(err.Error(), "unsupported") {
		t.Fatalf("ordinary charge must fail without waiting: %v", err)
	}
	r, err := sample(cfg+"danica skill; if .danica.charge.ready { danica charge; } wait(300);", 1, true)
	if err != nil || !strings.Contains(string(r.Logs), "Will to Purge") {
		t.Fatalf("C2 order not executed: %v", err)
	}
}
