package sandrone

import (
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

type radianceState int

const (
	radianceNone radianceState = iota
	radianceStellarConduct
	radianceStellarSwirl
)

const stellarBonusKey = "sandrone-stellar-bonus"

func (c *char) getRadiance() radianceState {
	if c.StatusIsActive(reactable.PolestarFieldKey) {
		return radianceStellarConduct
	}

	if c.StatusIsActive(reactable.RadianceSwirlKey) {
		return radianceStellarSwirl
	}

	return radianceNone
}

func (c *char) stellarInit() {
	c.Core.Flags.Custom[reactable.StellarConductEnableKey] = 1
	c.Core.Flags.Custom[reactable.StellarSwirlEnableKey] = 1

	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)

		if !atk.Info.AttackTag.IsStellarDirect() {
			return
		}

		c.addStellarBaseDamage(&atk.Info)
	}, stellarBonusKey)

	c.Core.Events.Subscribe(event.OnSpecialReactionContrib, func(args ...any) {
		atk := args[1].(*info.AttackEvent)

		if !atk.Info.AttackTag.IsStellarReact() {
			return
		}

		c.addStellarBaseDamage(&atk.Info)
	}, stellarBonusKey+"-reaction")
}

func (c *char) addStellarBaseDamage(ai *info.AttackInfo) {
	const rate, maxBonus = 0.007, 0.14
	atk := ai.TraceBaseStat(c.Tracing(), c.Index(), "atk", c.TotalAtk(), 100, rate, maxBonus)
	bonus := min(atk/100*rate, maxBonus)
	if c.Core.Flags.LogDebug {
		c.Core.Log.NewEvent("sandrone adding stellar base damage", glog.LogCharacterEvent, c.Index()).Write("bonus", bonus)
	}
	ai.BaseDmgBonus += bonus
	if c.Tracing() {
		ai.TraceBaseMods[c.Index()] += bonus
	}
}
