package reactable_test

import (
	"encoding/json"
	"fmt"
	"math"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

func TestSpecialReactionWeights(t *testing.T) {
	for _, tc := range []struct {
		tag                           attacks.AttackTag
		element                       attributes.Element
		mult, coefficient, multiplier float64
	}{
		{attacks.AttackTagReactionLunarCharge, attributes.Electro, 1, 3, 1},
		{attacks.AttackTagReactionLunarCrystallize, attributes.Geo, 1, 1.6, 1},
		{attacks.AttackTagReactionStellarSwirl, attributes.Anemo, .75, .75, 1},
		{attacks.AttackTagReactionStellarSwirl, attributes.Cryo, 3.3, 3.3, 1},
	} {
		for n := 1; n <= info.MaxChars; n++ {
			t.Run(fmt.Sprintf("%v/%v/%d", tc.tag, tc.element, n), func(t *testing.T) {
				c, _ := makeCore(0)
				c.Rand.Seed(1)
				c.Combat.DamageMode, c.Flags.DamageMode = true, true
				target := enemy.New(c, info.EnemyProfile{
					Level: 100, HP: 1e6, Pos: info.Coord{R: 1}, Resist: attributes.ElementMap{tc.element: .1},
				})
				c.Combat.AddEnemy(target)
				ai := info.AttackInfo{Abil: "test", AttackTag: tc.tag, Element: tc.element, Mult: tc.mult, IgnoreDefPercent: 1}
				r := info.SpecialReaction{Target: target, Trigger: 2, Credit: 3}
				var snaps [info.MaxChars]info.Snapshot
				reads, events, hits := 0, 0, 0
				for i := range n {
					r.Contributors[i] = true
					// All tie. Ranking must preserve team order, not credit or trigger.
					snaps[i].Stats[attributes.CR] = 1
					snaps[i].Stats[attributes.CD] = .5
					snaps[i].Stats[attributes.EM] = 100
					c.Player.ByIndex(i).AddReactBonusMod(character.ReactBonusMod{
						Base: modifier.NewBase("once", -1), Amount: func(info.AttackInfo) float64 { reads++; return .25 },
					})
				}
				c.Events.Subscribe(event.OnSpecialReactionContrib, func(args ...any) {
					atk := args[1].(*info.AttackEvent)
					if len(args) != 2 || args[0] != target || *atk.SpecialReaction != r || atk.Info.ActorIndex != events || atk.AttackSequence != 1 {
						t.Fatalf("bad contribution %d: %+v", events, atk)
					}
					atk.Info.FlatDmg += 20
					events++
				}, "test")
				c.QueueSpecialReactionAttackWithSnap(r, ai, snaps, 0, func(cb info.AttackCB) {
					if cb.Target != target || cb.AttackEvent.Info.ActorIndex != 3 || cb.AttackEvent.AttackSequence != 1 || !cb.IsCrit {
						t.Fatal("wrong target, credit, sequence, or crit")
					}
					hits++
				})
				c.Tasks.Run()
				if reads != n || events != n || hits != 1 {
					t.Fatalf("%d reads, %d contributions, %d hits", reads, events, hits)
				}

				want := (tc.coefficient*combat.CalcReactionBaseDmg(90)*(1+600./2100+.25) + 20) * tc.multiplier * 1.5
				weight := [...]float64{.6, .3, .05, .05}
				raw, err := c.Log.Dump()
				if err != nil {
					t.Fatal(err)
				}
				var logs glog.EventArr
				if err = json.Unmarshal(raw, &logs); err != nil {
					t.Fatal(err)
				}
				rank := 0
				var total float64
				for _, log := range logs {
					if log.Event != glog.LogElementEvent || log.Logs["contrib_map"] == nil {
						continue
					}
					val := log.Logs["damage"].(float64)
					if log.CharIndex != rank || log.Msg != fmt.Sprint("test contributor ", rank+1) || math.Abs(val-want) > 1e-7 ||
						log.Logs["mult"] != weight[rank] || log.Logs["crit"] != true || log.Logs["react_bonus"] != .25 ||
						log.Logs["reaction_coefficient"] != tc.coefficient || log.Logs["special_multiplier"] != tc.multiplier {
						t.Fatalf("wrong contributor %d: %+v", rank, log)
					}
					total += val * weight[rank]
					rank++
				}
				// Resistance applies to the aggregate, once. Missing weights stay missing.
				if rank != n || math.Abs((target.MaxHP()-target.HP())-.9*total) > 1e-7 || math.Abs(c.Combat.TotalDamage-.9*total) > 1e-7 {
					t.Fatalf("rank=%d, HP loss=%g, combat total=%g, weighted=%g", rank, target.MaxHP()-target.HP(), c.Combat.TotalDamage, total)
				}
			})
		}
	}
}

func TestSpecialReactionDelayedHit(t *testing.T) {
	c, targets := makeCore(2)
	c.Rand.Seed(1)
	ai := info.AttackInfo{AttackTag: attacks.AttackTagReactionLunarCrystallize, Element: attributes.Geo, Mult: 1, IgnoreDefPercent: 1}
	var snaps [info.MaxChars]info.Snapshot
	snaps[0].Stats[attributes.EM] = 200
	snaps[1].Stats[attributes.CR] = 1
	snaps[1].Stats[attributes.CD] = 1
	var hits []int
	counts := map[int]int{}
	c.Events.Subscribe(event.OnSpecialReactionContrib, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if c.F != 10 || atk.SourceFrame != 0 || atk.SpecialReaction.Target != args[0] {
			t.Fatal("bad reaction timing or target")
		}
		counts[atk.AttackSequence]++
		if atk.Info.ActorIndex == 0 && atk.Snapshot.Stats[attributes.EM] != 200 {
			t.Fatal("snapshot changed in flight")
		}
	}, "test")
	c.Player.ByIndex(0).AddReactBonusMod(character.ReactBonusMod{
		Base: modifier.NewBase("expires-before-hit", 10), Amount: func(info.AttackInfo) float64 { t.Fatal("used expired effect"); return 0 },
	})
	for _, target := range []*enemy.Enemy{targets[0], targets[1], targets[0]} {
		r := info.SpecialReaction{Target: target, Trigger: 0, Credit: 1, Contributors: [info.MaxChars]bool{true, true}}
		c.QueueSpecialReactionAttackWithSnap(r, ai, snaps, 10, func(cb info.AttackCB) {
			if cb.Target != target || !cb.IsCrit {
				t.Fatal("bad highest contributor or target")
			}
			hits = append(hits, cb.AttackEvent.AttackSequence)
		})
	}
	snaps[0].Stats[attributes.EM] = 0
	c.Player.SetActive(1)
	for range 10 {
		advanceCoreFrame(c)
	}
	if len(hits) != 3 || len(counts) != 3 {
		t.Fatalf("hits %v contributions %v", hits, counts)
	}
	for i, id := range hits {
		if counts[id] != 2 || i > 0 && hits[i-1] >= id {
			t.Fatalf("hits %v contributions %v", hits, counts)
		}
	}
}

func TestSpecialReactionNoContributors(t *testing.T) {
	c, targets := makeCore(1)
	ai := info.AttackInfo{Mult: 1, AttackTag: attacks.AttackTagReactionLunarCharge}
	c.Events.Subscribe(event.OnApplyAttack, func(...any) { t.Fatal("empty or dead target produced an attack") }, "test")
	r := info.SpecialReaction{Target: targets[0]}
	c.QueueSpecialReactionAttack(r, ai, 0, 0)
	r.Contributors[0] = true
	c.QueueSpecialReactionAttack(r, ai, 0, 1)
	targets[0].Kill()
	advanceCoreFrame(c)
}
