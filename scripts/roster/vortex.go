// Based on KQMSim 9ce7ab8 pkg/reactable/stellarswirl_gadget.go (AGPL-3.0).
// https://keqingmains.com/misc/stellar/ — one creating AoE, then count
// individual reactions, level 2 from three, force detonation at six.
// https://www.miyoushe.com/ys/article/79083651 — approximate 6 m grouping
// around the reacting enemy. Use KQM's duration and blast sizes, not the
// older duration in that article. Tie-break overlapping fields by age.
package reactable

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player"
	"github.com/genshinsim/gcsim/pkg/gadget"
)

const (
	sswGroupRadius  = 6.0
	sswGroupOpening = true
	sswUpgrade      = true
	sswUpgradeCD    = "anastasya-a4-vortex-cd"
)

type StellarVortex struct {
	*gadget.Gadget
	r            *Reactable
	opening      int
	owner        int
	stacks       int
	contributors [info.MaxChars]bool
	upgraded     bool
	exploded     bool
}

func (r *Reactable) nearbySSwVortex() *StellarVortex {
	var nearest *StellarVortex
	distance := float64(sswGroupRadius)
	for _, g := range r.core.Combat.Gadgets() {
		p, ok := g.(*StellarVortex)
		if !ok || p.exploded {
			continue
		}
		d := r.self.Pos().Distance(p.Pos())
		if d < distance || d == distance && nearest == nil {
			distance, nearest = d, p
		}
	}
	return nearest
}

func (r *Reactable) feedVortex(attack, owner int, contributors [info.MaxChars]bool) {
	p := r.nearbySSwVortex()
	created := p == nil
	if created {
		p = &StellarVortex{r: r, opening: attack, stacks: 1}
		p.Gadget = gadget.New(r.core, r.self.Pos(), 1, info.GadgetTypStellarVortex)
		p.ThinkInterval, p.Duration = 181, 181
		p.OnKill, p.OnExpiry = p.explode, p.explode
		// Anastasya A4 upgrades the damage and radius, not the trigger
		// count. The existing +10% coefficient has the same unlock.
		if sswUpgrade && r.core.Flags.Custom[StellarSwirlBonusMultKey] > 0 && r.core.Status.Duration(sswUpgradeCD) == 0 {
			p.upgraded = true
			r.core.Status.Add(sswUpgradeCD, 60)
		}
		r.core.Combat.AddGadget(p)
		r.core.Events.Emit(event.OnStellarVortex, p.Gadget)
	} else if !sswGroupOpening || p.opening != attack {
		p.stacks++
	}

	// Even targets hit by the opening AoE can have different applicators.
	p.owner = owner
	for i, yes := range contributors {
		p.contributors[i] = p.contributors[i] || yes
	}
	if created {
		p.logVortex("create")
	} else {
		p.logVortex("feed")
	}
	if p.stacks >= sswMaxStacks {
		p.Kill()
	}
}

// Vodyanitsa's skill converts existing gadgets in place. Time remaining,
// contributors, reaction count and Anastasya's upgrade all survive.
func (p *StellarVortex) SetGadgetTyp(typ info.GadgetTyp) {
	p.Gadget.SetGadgetTyp(typ)
	p.logVortex("convert")
}

func (p *StellarVortex) level() int {
	if p.upgraded || p.stacks >= 3 {
		return 2
	}
	return 1
}

func (p *StellarVortex) logVortex(phase string) {
	if !p.Core.Flags.LogDebug {
		return
	}
	p.Core.Log.NewEvent("stellar vortex", glog.LogCharacterEvent, p.owner).
		Write("phase", phase).
		Write("vortex", p.Key()).
		Write("origin", p.r.self.Key()).
		Write("level", p.level()).
		Write("stacks", p.stacks).
		Write("wandering", p.GadgetTyp() == info.GadgetTypWanderingVortex).
		Write("upgraded", p.upgraded)
}

func (p *StellarVortex) explode() {
	if p.exploded {
		return
	}
	p.exploded = true
	p.logVortex("detonate")
	ai := info.AttackInfo{
		ActorIndex:       p.owner,
		DamageSrc:        p.Key(),
		Abil:             "Stellar Swirl Detonation",
		AttackTag:        attacks.AttackTagReactionStellarSwirl,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Cryo,
		Durability:       25,
		IgnoreDefPercent: 1,
	}
	radius, mult := 6.0, 2.0
	if p.level() == 2 {
		radius, mult = 8, 3
	}
	ap := combat.NewCircleHitOnTarget(p, nil, radius)
	mult *= 1 + p.Core.Flags.Custom[StellarSwirlBonusMultKey]
	for _, e := range p.Core.Combat.Enemies() {
		if willHit, _ := e.AttackWillLand(ap); !willHit {
			continue
		}
		hit, snap := p.r.calcStellarSwirlDmg(e, ai, ap, p.contributors, mult, p.owner)
		hit.ActorIndex = p.owner
		p.Core.QueueAttackWithSnap(hit, snap, combat.NewSingleTargetHit(e.Key()), 0)
	}

	p.Core.Status.Add(player.StellarSwirlAirborneBuff, 5*60)
	p.Core.Events.Emit(event.OnStellarVortexDetonate, p.owner, &p.contributors, &ap, p.Gadget)
}

func (p *StellarVortex) HandleAttack(atk *info.AttackEvent) float64 { return 0 }
