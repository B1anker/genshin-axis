package characters

import (
	"fmt"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/skirk"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func TestSkirkVoidRiftsAndAscensions(t *testing.T) {
	for _, tc := range []struct {
		asc, level int
	}{{0, 20}, {1, 40}, {3, 60}, {4, 70}} {
		for _, mode := range []string{"queued", "hold", "burst", "both"} {
			t.Run(fmt.Sprintf("A%d/%s", tc.asc, mode), func(t *testing.T) {
				c, targets := makeCore(1)
				c.Rand.Seed(1)
				target := targets[0]
				c.Combat.DefaultTarget = target.Key()
				p := testhelper.DefaultProfile(keys.Skirk, testhelper.TestWeaponKey)
				p.Base.Level, p.Base.MaxLevel = tc.level, tc.level
				p.Params["start_energy"] = 0
				p.Base.Cons = 1
				if _, err := c.AddChar(p); err != nil {
					t.Fatal(err)
				}
				if _, err := c.AddChar(testhelper.DefaultProfile(keys.Diona, testhelper.TestWeaponKey)); err != nil {
					t.Fatal(err)
				}
				if err := c.Init(); err != nil {
					t.Fatal(err)
				}
				w := c.Player.ActiveChar()
				if w.Base.Ascension != tc.asc {
					t.Fatalf("wrong ascension %d", w.Base.Ascension)
				}
				check := func(key string, want any) {
					t.Helper()
					got, err := w.Condition([]string{key})
					if err != nil || got != want {
						t.Fatalf("frame %d: %s=%v, want %v (%v)", c.F, key, got, want, err)
					}
				}
				allyHit := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: 1, Element: attributes.Cryo}}
				c.Events.Emit(event.OnEnemyHit, target, allyHit)
				c.Events.Emit(event.OnEnemyHit, target, allyHit)
				check("a4_stacks", map[bool]int{true: 1}[tc.asc >= 4])
				check("void_rifts", 0)
				hits := 0
				c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
					atk := args[1].(*info.AttackEvent)
					if atk.Info.Abil == "Far to Fall (C1)" {
						hits++
					}
				}, "count-skirk-c1")
				// The hold grants 45 at f18 and drains any queued rifts. Immediate
				// absorption must not leave a second copy for that drain.
				if mode == "queued" {
					c.Events.Emit(event.OnFrozen, target, allyHit)
				}
				if _, err := w.Skill(map[string]int{"hold": 60}); err != nil {
					t.Fatal(err)
				}
				if mode == "burst" || mode == "both" {
					if mode == "burst" {
						w.DeleteStatus("skirk-hold-e-anim")
					}
					w.AddStatus("skirk-burst-extinction-anim", 30, true)
				}
				c.Events.Emit(event.OnFrozen, target, allyHit)
				c.Events.Emit(event.OnSuperconduct, target, allyHit)
				n := 0
				if tc.asc >= 1 {
					n = 1
				}
				if mode == "queued" {
					check("void_rifts", n)
					check("serpents_subtlety", 0.0)
				} else {
					check("void_rifts", 0)
					check("serpents_subtlety", float64(n*8))
				}
				for range 22 {
					advanceCoreFrame(c)
				}
				check("void_rifts", 0)
				check("serpents_subtlety", float64(45+n*8))
				if hits != n || (c.Combat.TotalDamage > 0) != (n > 0) {
					t.Fatalf("C1 hits=%d damage=%g, want %d hits", hits, c.Combat.TotalDamage, n)
				}
			})
		}
	}
}
