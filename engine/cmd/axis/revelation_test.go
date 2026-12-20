package main

import (
	"encoding/json"
	"fmt"
	"reflect"
	"testing"
)

func TestRevelationReplay(t *testing.T) {
	for _, tc := range []struct {
		char, weapon, script string
		hit                  [2]string
		frame                [2]int
	}{
		{"cyno", "whitetassel", "skill; cyno attack, charge; cyno burst; cyno attack, charge; cyno skill;",
			[2]string{"Normal 0", "Pactsworn Pathclearer 0"}, [2]int{58, 56}},
		{"wriothesley", "magicguide", "skill; wriothesley attack:5, charge;",
			[2]string{"Normal 5 (Enhanced)", "Normal 5 (Enhanced)"}, [2]int{169, 169}},
		{"yumemizukimizuki", "magicguide", "skill[skip_ticks=2,travel=6]; yumemizukimizuki walk[travel=3]; yumemizukimizuki walk[skip_ticks=1]; yumemizukimizuki walk;",
			[2]string{"Dreamdrifter Continuous Attack", "Dreamdrifter Continuous Attack"}, [2]int{111, 111}},
	} {
		for unlock := range 2 {
			t.Run(fmt.Sprintf("%s-%d", tc.char, unlock), func(t *testing.T) {
				cfg := fmt.Sprintf(`options iteration=1 duration=10;
target lvl=100 resist=0.1;
%[1]s char lvl=90/90 cons=6 talent=9,9,9 +params=[revelation=%[2]d];
%[1]s add weapon="%[3]s" refine=1 lvl=90/90;
active %[1]s;
%[1]s %[4]s
wait(600);`, tc.char, unlock, tc.weapon, tc.script)
				plain, err := sample(cfg, 1, false)
				if err != nil {
					t.Fatal(err)
				}
				traced, err := sample(cfg, 1, true)
				if err != nil {
					t.Fatal(err)
				}
				if plain.TotalDamage != traced.TotalDamage || !reflect.DeepEqual(observedEvents(t, plain), observedEvents(t, traced)) {
					t.Fatal("replay changed combat events")
				}
				var logs []struct {
					Event string
					Msg   string
					Frame int
				}
				if err := json.Unmarshal(traced.Logs, &logs); err != nil {
					t.Fatal(err)
				}
				for _, e := range logs {
					if e.Event == "damage" && e.Msg == tc.hit[unlock] && e.Frame == tc.frame[unlock] {
						return
					}
				}
				t.Fatalf("missing %q at frame %d", tc.hit[unlock], tc.frame[unlock])
			})
		}
	}
}
