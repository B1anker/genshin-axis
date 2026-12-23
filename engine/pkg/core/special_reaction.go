package core

import (
	"cmp"
	"fmt"
	"slices"

	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// QueueSpecialReactionAttack freezes membership at trigger time. Snapshot
// stats belong to each character, while target-dependent effects, charges
// and crits are resolved when this hit lands (after projectile travel).
func (c *Core) QueueSpecialReactionAttack(r info.SpecialReaction, ai info.AttackInfo, snapshotDelay, dmgDelay int, callbacks ...info.AttackCBFunc) {
	if snapshotDelay < 0 || snapshotDelay > dmgDelay {
		panic("special reaction needs 0 <= snapshotDelay <= dmgDelay")
	}
	snapshot := func() {
		var snaps [info.MaxChars]info.Snapshot
		for i, char := range c.Player.Chars() {
			if r.Contributors[i] {
				part := ai
				part.ActorIndex = i
				snaps[i] = char.Snapshot(&part)
			}
		}
		c.QueueSpecialReactionAttackWithSnap(r, ai, snaps, dmgDelay-snapshotDelay, callbacks...)
	}
	if snapshotDelay > 0 {
		c.Tasks.Add(snapshot, snapshotDelay)
	} else {
		snapshot()
	}
}

// QueueSpecialReactionAttackWithSnap takes snapshots by value so a caller
// can reuse the same inputs for another enemy, even on the same frame.
func (c *Core) QueueSpecialReactionAttackWithSnap(r info.SpecialReaction, ai info.AttackInfo, snaps [info.MaxChars]info.Snapshot, dmgDelay int, callbacks ...info.AttackCBFunc) {
	if dmgDelay < 0 {
		panic("negative special reaction delay")
	}
	if dmgDelay > 0 {
		c.Tasks.Add(func() { c.applySpecialReactionAttackWithSnap(r, ai, snaps, callbacks) }, dmgDelay)
	} else {
		c.applySpecialReactionAttackWithSnap(r, ai, snaps, callbacks)
	}
}

type specialReactionContrib struct {
	attack *info.AttackEvent
	damage float64
	crit   bool
	terms  *info.TraceContribution
}

func (c *Core) applySpecialReactionAttackWithSnap(r info.SpecialReaction, ai info.AttackInfo, snaps [info.MaxChars]info.Snapshot, callbacks []info.AttackCBFunc) {
	if !r.Target.IsAlive() {
		return
	}
	pattern := combat.NewSingleTargetHit(r.Target.Key())
	parts := make([]specialReactionContrib, 0, info.MaxChars)
	seq := c.Combat.NextAttackSequence()
	for i, char := range c.Player.Chars() {
		if !r.Contributors[i] {
			continue
		}
		atk := &info.AttackEvent{
			AttackSequence: seq, SpecialReaction: &r, Info: ai, Pattern: pattern,
			SourceFrame: snaps[i].SourceFrame, Snapshot: snaps[i],
		}
		atk.Info.ActorIndex = i
		c.Events.Emit(event.OnSpecialReactionContrib, r.Target, atk)
		// Reading a modifier can have side effects. Preserve the exact value
		// used for calculation in the log instead of calling ReactBonus again.
		stats := &atk.Snapshot.Stats
		var terms *info.TraceContribution
		var sources map[string]float64
		if c.Flags.LogDebug {
			if char.Tracing() {
				sources = make(map[string]float64)
			}
			terms = &info.TraceContribution{Sources: sources}
		}
		bonus := char.TraceReactBonus(atk.Info, sources)
		// The archived video observer applied the Swirl coefficient after
		// flat bonuses. Preserve that experiment, including its trace terms.
		post := 1.0
		if p := c.Probe(); p != nil && p.OldVideo && atk.Info.AttackTag == attacks.AttackTagReactionStellarSwirl {
			post, atk.Info.Mult = atk.Info.Mult, 1
		}
		damage := combat.CalcSpecialReactionDmg(terms, char.Base.Level, bonus, atk.Info, stats[attributes.EM]) * post
		if terms != nil {
			terms.Multiplier *= post
		}
		crit := c.Rand.Float64() <= stats[attributes.CR]
		if crit {
			damage *= 1 + stats[attributes.CD]
		}
		parts = append(parts, specialReactionContrib{atk, damage, crit, terms})
	}
	if len(parts) == 0 {
		return
	}
	slices.SortStableFunc(parts, func(a, b specialReactionContrib) int { return cmp.Compare(b.damage, a.damage) })

	// A missing contributor is not redistributed. Preserve the top roll
	// for reporting; the aggregate has zero CD and no character scaling.
	weights := [...]float64{.6, .3, .05, .05}
	aggregate := info.AttackEvent{
		AttackSequence: seq, SpecialReaction: &r, Info: ai, Pattern: pattern, SourceFrame: c.F,
	}
	aggregate.Snapshot.SourceFrame = parts[0].attack.SourceFrame
	aggregate.Info.ActorIndex = r.Credit
	aggregate.Info.Mult = 0
	aggregate.Info.FlatDmg = 0
	aggregate.Info.Elevation = 0
	if parts[0].crit {
		aggregate.Snapshot.Stats[attributes.CR] = 1
	}
	for i, part := range parts {
		aggregate.Info.FlatDmg += part.damage * weights[i]
		if c.Flags.LogDebug {
			c.logContribution(part, i+1, weights[i])
		}
	}
	for _, f := range callbacks {
		if f != nil {
			aggregate.Callbacks = append(aggregate.Callbacks, f)
		}
	}
	c.Combat.ApplyAttack(&aggregate)
}

func (c *Core) logContribution(part specialReactionContrib, rank int, weight float64) {
	atk := part.attack
	r := atk.SpecialReaction
	stats := &atk.Snapshot.Stats
	terms := part.terms
	entry := c.Log.NewEvent(fmt.Sprint(atk.Info.Abil, " contributor ", rank), glog.LogElementEvent, atk.Info.ActorIndex).
		Write("attack_sequence", atk.AttackSequence).
		Write("trigger", r.Trigger).
		Write("credit", r.Credit).
		Write("target", r.Target.Key()).
		Write("snapshot_frame", atk.SourceFrame).
		Write("contrib_map", r.Contributors).
		Write("damage", part.damage).
		Write("crit", part.crit).
		Write("mult", weight).
		Write("special_multiplier", terms.Multiplier).
		Write("cr", stats[attributes.CR]).
		Write("cd", stats[attributes.CD]).
		Write("em", stats[attributes.EM]).
		Write("reaction_mods", terms.Sources).
		Write("char_lvl", terms.Level).
		Write("reaction_base", terms.Base).
		Write("reaction_coefficient", terms.Coefficient).
		Write("em_bonus", terms.EMBonus).
		Write("base_damage_bonus", terms.BaseBonus).
		Write("react_bonus", terms.ReactBonus).
		Write("flat_dmg", terms.Flat).
		Write("elevation", terms.Elevation)
	// A sample contains the actual bonus total but no per-slot attribution.
	if c.Combat.Tracing {
		entry.Write("base_damage_mods", terms.BaseMods).Write("base_damage_inputs", terms.BaseInputs)
		atk.TraceLogCritAndElevation(entry)
	}
}
