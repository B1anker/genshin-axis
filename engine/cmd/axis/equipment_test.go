package main

import (
	"fmt"
	"math"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

func equipped(t *testing.T, units ...[2]string) *core.Core {
	t.Helper()
	cfg := "options iteration=1 duration=30;\ntarget lvl=100 resist=0.1;\n"
	for _, u := range units {
		cfg += fmt.Sprintf("%s char lvl=90/90 cons=0 talent=9,9,9;\n%s add weapon=\"%s\" refine=1 lvl=90/90;\n", u[0], u[0], u[1])
	}
	cfg += "active " + units[0][0] + "; wait(1);"
	input, _, err := simulator.Parse(ast.NewFile(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	c, err := simulation.NewCore(1, true, input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = simulation.New(input, nil, c); err != nil {
		t.Fatal(err)
	}
	c.F = 1
	return c
}

func TestBreezeborneAllSlots(t *testing.T) {
	for _, slot := range []int{0, 3} {
		team := [][2]string{{"venti", "breezebornerefrain"}, {"bennett", "dullblade"}, {"kaeya", "dullblade"}, {"xingqiu", "dullblade"}}
		team[0], team[slot] = team[slot], team[0]
		c := equipped(t, team...)
		for i := 0; i < 3; i++ {
			c.F = 1 + i*3
			c.Events.Emit(event.OnEnemyHit, c.Combat.PrimaryTarget(), &info.AttackEvent{Info: info.AttackInfo{ActorIndex: slot, AttackTag: attacks.AttackTagElementalArt}})
		}
		for _, ch := range c.Player.Chars() {
			if x := ch.TraceReaction(attacks.AttackTagDirectStellarConduct); math.Abs(x-.24) > 1e-9 {
				t.Errorf("holder %d, %s bonus %v", slot, ch.Base.Key, x)
			}
		}
		c.F += 720
		for _, ch := range c.Player.Chars() {
			if x := ch.TraceReaction(attacks.AttackTagDirectStellarConduct); x != 0 {
				t.Errorf("bonus after expiry %v", x)
			}
		}
	}
}

func TestCashflowStacks(t *testing.T) {
	c := equipped(t, [2]string{"lisa", "cashflowsupervision"})
	ch := c.Player.ActiveChar()
	for i := 1; i <= 3; i++ {
		c.F = 20 * i
		for range 2 {
			c.Events.Emit(event.OnPlayerHPDrain, &info.DrainInfo{ActorIndex: 0, Amount: 5})
		}
		if x := ch.TraceReaction(attacks.AttackTagDirectStellarConduct); math.Abs(x-.14*float64(i)) > 1e-9 {
			t.Errorf("%d stacks: %v", i, x)
		}
		if ch.TraceReaction(attacks.AttackTagReactionStellarSwirl) != 0 {
			t.Error("unexpected shared bonus")
		}
	}
	c.F += 240
	if ch.TraceReaction(attacks.AttackTagDirectStellarConduct) != 0 {
		t.Error("expired bonus")
	}
}

func TestKeysIndependent(t *testing.T) {
	c := equipped(t, [2]string{"bennett", "keyofkhajnisut"}, [2]string{"kaeya", "keyofkhajnisut"})
	for i, ch := range c.Player.Chars() {
		c.Player.SetActive(i)
		c.Events.Emit(event.OnEnemyDamage, c.Combat.PrimaryTarget(), &info.AttackEvent{Info: info.AttackInfo{ActorIndex: i, AttackTag: attacks.AttackTagElementalArt}}, 1., false)
		if !ch.StatModIsActive("khaj-nisut-buff") {
			t.Errorf("no buff for slot %d", i)
		}
	}
}
