package beidou

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

const c4Key = "beidou-c4"

func (c *char) c6EM(dur int) {
	m := make([]float64, attributes.EndStatType)
	m[attributes.EM] = 200
	for _, ch := range c.Core.Player.Chars() {
		ch.AddStatMod(character.StatMod{
			Base:         modifier.NewBase("beidou-c6-revelation-em", dur),
			AffectedStat: attributes.EM,
			Amount: func() []float64 {
				if c.Core.Player.Active() != ch.Index() || !c.StatusIsActive(reactable.PolestarFieldKey) {
					return nil
				}
				return m
			},
		})
	}
}

// Use the existing C6 radius and pulse, but never extend Cryo RES shred
// beyond either Stormbreaker or the owner's Polestar Field buff.
func (c *char) c6Cryo(e info.Enemy, end int) {
	expiry := c.StatusExpiry(reactable.PolestarFieldKey)
	if expiry < 0 || expiry > end {
		expiry = end
	}
	if expiry <= c.Core.F {
		return
	}
	e.AddResistMod(info.ResistMod{
		Base:  modifier.NewBase("beidou-c6-revelation-cryo", expiry-c.Core.F),
		Ele:   attributes.Cryo,
		Value: -.15,
	})
	if expiry < end {
		// The field refreshes one frame before expiry. Carry the remaining
		// portion of this pulse through a refresh between two C6 checks.
		c.Core.Tasks.Add(func() { c.c6Cryo(e, end) }, expiry-c.Core.F)
	}
}

// Upon being attacked, Beidou's Normal Attacks gain an additional instance of 20% Electro DMG for 10s.
func (c *char) c4Init() {
	c.Core.Events.Subscribe(event.OnPlayerHPDrain, func(args ...any) {
		di := args[0].(*info.DrainInfo)
		if !di.External {
			return
		}
		if c.Core.Player.Active() != c.Index() {
			return
		}
		c.AddStatus(c4Key, 10*60, true)
		c.Core.Log.NewEvent("c4 triggered on damage", glog.LogCharacterEvent, c.Index()).
			Write("expiry", c.StatusExpiry(c4Key))
	}, c4Key)
}

// TODO: this should also be added to her CA
// Beidou's Normal Attacks gain an additional instance of 20% Electro DMG for 10s.
func (c *char) makeC4Callback() info.AttackCBFunc {
	if c.Base.Cons < 4 {
		return nil
	}
	return func(a info.AttackCB) {
		trg := a.Target
		if trg.Type() != info.TargettableEnemy {
			return
		}
		if !c.StatusIsActive(c4Key) {
			return
		}

		c.Core.Log.NewEvent("c4 proc'd on attack", glog.LogCharacterEvent, c.Index()).
			Write("char", c.Index())
		ai := info.AttackInfo{
			ActorIndex: c.Index(),
			Abil:       "Stunning Revenge (C4)",
			AttackTag:  attacks.AttackTagNone,
			ICDTag:     attacks.ICDTagElementalBurst,
			ICDGroup:   attacks.ICDGroupDefault,
			StrikeType: attacks.StrikeTypeDefault,
			Element:    attributes.Electro,
			Durability: 25,
			Mult:       0.2,
		}
		c.Core.QueueAttack(ai, combat.NewSingleTargetHit(trg.Key()), 0, 1)
	}
}
