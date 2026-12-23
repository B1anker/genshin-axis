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

func TestDahliaBurstBeforeAndAfterAscensionFour(t *testing.T) {
	const cfg = `target lvl=100 resist=0.1;
dahlia char lvl=%s cons=0 talent=1,1,1;
dahlia add weapon="dullblade" refine=1 lvl=1/20;
kaeya char lvl=90/90 cons=0 talent=9,9,9;
kaeya add weapon="dullblade" refine=1 lvl=1/20;
active dahlia;
dahlia burst; kaeya attack:2; wait(120);`
	for _, level := range []string{"60/60", "60/70"} {
		t.Run(level, func(t *testing.T) {
			var shield, attacked, speed bool
			for _, e := range combatLog(t, fmt.Sprintf(cfg, level), 1) {
				if e.Event == "shield" && e.Logs["name"] == "Radiant Psalter (Shield)" {
					shield = true
				}
				if e.Event == "snapshot" && e.Actor == 1 {
					attacked = true
					speed = speed || e.Logs["dahlia-a4-atk-speed"] != nil
				}
			}
			if !shield || !attacked || speed != (level == "60/70") {
				t.Errorf("shield=%t attacked=%t speed=%t", shield, attacked, speed)
			}
		})
	}
}

func TestZeroHPActionAndImplicitSwap(t *testing.T) {
	const cfg = `options iteration=1 duration=5 workers=1;
target lvl=100 resist=0.1;
hurt once interval=3 amount=999999,999999 element=physical;
kaeya char lvl=90/90 cons=0 talent=9,9,9;
kaeya add weapon="dullblade" refine=1 lvl=1/20;
bennett char lvl=90/90 cons=0 talent=9,9,9;
bennett add weapon="dullblade" refine=1 lvl=1/20;
active kaeya;
wait(10);
if .kaeya.skill.ready || .kaeya.burst.ready || .kaeya.swap.ready {wait(100);}
delay(60); kaeya charge;
bennett attack;
delay(60); kaeya skill;
bennett skill;`
	r, err := sample(cfg, 5, true)
	if err != nil {
		t.Fatal(err)
	}
	if b := r.Bursts[0]; len(b) != 2 || !b[0].Data.Ready || b[1].Data.Ready {
		t.Fatalf("unexpected burst readiness: %v", b)
	}
	var events []combatEvent
	if err := json.Unmarshal(r.Logs, &events); err != nil {
		t.Fatal(err)
	}
	var actions []string
	for _, e := range events {
		if e.Msg == "skipped action at zero HP" || e.Event == "action" && e.Logs["action"] != nil {
			actions = append(actions, fmt.Sprintf("%d %s %v", e.Actor, e.Event, e.Logs["action"]))
			if e.Frame >= 60 {
				t.Errorf("unexpected delay at frame %d: %s", e.Frame, e.Msg)
			}
		}
	}
	const want = "0 warning charge,1 action swap,1 action attack,0 warning swap,1 action skill"
	if got := strings.Join(actions, ","); got != want {
		t.Errorf("got %q, want %q", got, want)
	}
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
