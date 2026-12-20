package main

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"strings"
	"testing"
)

type combatEvent struct {
	Event string
	Frame int
	Actor int `json:"char_index"`
	Msg   string
	Logs  map[string]any
}

// These two sequences land just above and below half HP on the original
// arm64 build. A change in rounding can flip Furina's next drain on wasm.
func TestFurinaDrainThreshold(t *testing.T) {
	cfg, err := os.ReadFile(fixtures + "/inputs/10.txt")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		seed           uint64
		hpFrame, drain int
		wantDrain      bool
	}{
		{17, 2915, 2925, true},
		{18, 2389, 2448, false},
	} {
		r, err := sample(string(cfg), tc.seed, false)
		if err != nil {
			t.Fatal(err)
		}
		var events []combatEvent
		if err := json.Unmarshal(r.Logs, &events); err != nil {
			t.Fatal(err)
		}
		var ratio float64
		drained := false
		for _, e := range events {
			if e.Actor != 0 || e.Event != "hurt" {
				continue
			}
			if e.Frame == tc.hpFrame {
				ratio = e.Logs["current_hp_ratio"].(float64)
			}
			if e.Frame == tc.drain && e.Msg == "Salon Solitaire" {
				drained = true
			}
		}
		if math.Abs(ratio-0.5) > 1e-14 || drained != tc.wantDrain {
			t.Errorf("seed %d: HP ratio %v, drained %t", tc.seed, ratio, drained)
		}
	}
}

func combatLog(t *testing.T, cfg string, seed uint64) []combatEvent {
	t.Helper()
	r, err := sample("options iteration=1 duration=18 workers=1;\n"+cfg, seed, true)
	if err != nil {
		t.Fatal(err)
	}
	var events []combatEvent
	if err = json.Unmarshal(r.Logs, &events); err != nil {
		t.Fatal(err)
	}
	return events
}

func TestVentiPressDoesNotForceCrit(t *testing.T) {
	const cfg = `target lvl=100 resist=0.1;
venti char lvl=90/90 cons=0 talent=9,9,9;
venti add weapon="favoniuswarbow" refine=1 lvl=90/90;
active venti;
venti skill; wait(240);`
	for seed := uint64(1); seed <= 8; seed++ {
		for _, e := range combatLog(t, cfg, seed) {
			if e.Event == "damage" && e.Logs["crit"] == false {
				return
			}
		}
	}
	t.Error("no non-critical hit for a 5% CR Venti")
}

func TestSteleDuration(t *testing.T) {
	const cfg = `target lvl=100 resist=0.1 pos=0,2;
zhongli char lvl=90/90 cons=0 talent=9,9,9;
zhongli add weapon="favoniuslance" refine=1 lvl=90/90;
active zhongli;
zhongli skill[%s]; wait(360);`
	for _, args := range []string{"duration=1", "duration=119", "duration=120", "duration=1860", "hold_nostele=1"} {
		t.Run(args, func(t *testing.T) {
			added, check, tick := false, false, false
			for _, e := range combatLog(t, fmt.Sprintf(cfg, args), 1) {
				added = added || e.Msg == "Stele added"
				check = check || e.Msg == "Stele checking for tick"
				tick = tick || e.Msg == "Stele ticked"
			}
			if !added || check != (args == "duration=120" || args == "duration=1860") || (args == "duration=1860" && !tick) {
				t.Errorf("added=%t check=%t tick=%t", added, check, tick)
			}
		})
	}
}

func TestBikeWithoutReachableTarget(t *testing.T) {
	const cfg = `target lvl=100 resist=0.1 pos=0,60;
mavuika char lvl=90/90 cons=0 talent=9,9,9;
mavuika add weapon="favoniusgreatsword" refine=1 lvl=90/90;
active mavuika;
mavuika skill[hold=1]; mavuika charge; wait(400);`
	for _, e := range combatLog(t, cfg, 1) {
		if strings.Contains(e.Msg, "no valid targets") {
			return
		}
	}
	t.Error("missing finite fallback for out-of-range target")
}
