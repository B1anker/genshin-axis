package reactable

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

const (
	RadianceSwirlKey         = "stellar-swirl"
	sswMaxStacks             = 6
	StellarSwirlBonusDurKey  = RadianceSwirlKey + "-bonus-dur"
	StellarSwirlBonusMultKey = RadianceSwirlKey + "-bonus-mult"
)

func (r *Reactable) queueStellarSwirl(charIndex int, mod info.ReactionModKey, attack int) {
	bonusDur := int(r.core.Flags.Custom[StellarSwirlBonusDurKey])
	for _, char := range r.core.Player.Chars() {
		if char.StatusDuration(RadianceSwirlKey) < 8*60+bonusDur {
			char.AddStatus(RadianceSwirlKey, 8*60+bonusDur, false)
		}
	}

	// stellar swirl triggers an aoe attack
	ai := info.AttackInfo{
		ActorIndex:       charIndex,
		DamageSrc:        r.self.Key(),
		Abil:             "Stellar Swirl",
		AttackTag:        attacks.AttackTagReactionStellarSwirl,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Anemo,
		IgnoreDefPercent: 1,
	}
	ap := combat.NewCircleHitOnTarget(r.self, nil, 5)

	var contribMap [info.MaxChars]bool

	contribMap[charIndex] = true
	for charInd, dur := range r.Durability[mod] {
		if dur <= info.ZeroDur {
			continue
		}
		contribMap[charInd] = true
	}

	ai.Mult = .75 * (1 + r.core.Flags.Custom[StellarSwirlBonusMultKey])
	for _, e := range r.core.Combat.Enemies() {
		if willHit, _ := e.AttackWillLand(ap); !willHit {
			continue
		}
		r.core.QueueSpecialReactionAttack(info.SpecialReaction{
			Target: e, Trigger: charIndex, Credit: charIndex, Contributors: contribMap,
		}, ai, 3, 3)
	}

	r.feedVortex(attack, charIndex, contribMap)
}

func (r *Reactable) TryStellarSwirlCryo(a *info.AttackEvent) bool {
	return r.tryStellarSwirl(a, info.ReactionModKeyCryo)
}

func (r *Reactable) TryStellarSwirlFrozen(a *info.AttackEvent) bool {
	return r.tryStellarSwirl(a, info.ReactionModKeyFrozen)
}

func (r *Reactable) tryStellarSwirl(a *info.AttackEvent, mod info.ReactionModKey) bool {
	if a.Info.Durability < info.ZeroDur {
		return false
	}
	if r.GetAuraDurability(mod) < info.ZeroDur {
		return false
	}

	a.Reacted = true

	r.core.Events.Emit(event.OnStellarSwirl, r.self, a)

	r.queueStellarSwirl(a.Info.ActorIndex, mod, a.AttackSequence)

	rd := r.reduce(mod.Element(), a.Info.Durability, 0.5)
	a.Info.Durability -= rd

	return true
}
