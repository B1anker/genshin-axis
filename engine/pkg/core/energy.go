package core

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

type particleFlight struct {
	due     int
	count   float64
	element attributes.Element
}

// This index only observes actual spawns. The existing task queue owns
// delivery, including ordering for particles that land on the same frame.
func (c *Core) TrackParticle(num float64, ele attributes.Element, delay int) {
	if delay <= 0 || num <= 0 {
		return
	}
	live := c.flights[:0]
	for _, f := range c.flights {
		if f.due > c.F {
			live = append(live, f)
		}
	}
	c.flights = append(live, particleFlight{due: c.F + delay, count: num, element: ele})
}

func (c *Core) ParticleForecast(ch *character.CharWrapper, field string) float64 {
	var amount float64
	earliest := 0
	share := 1.0
	if field == "incomingoff" {
		share -= 0.1 * float64(len(c.Player.Chars()))
	}
	er := 0.0
	for _, f := range c.flights {
		left := f.due - c.F
		if left <= 0 || left > 120 {
			continue
		}
		if field == "arrival" {
			if earliest == 0 || left < earliest {
				earliest = left
			}
			continue
		}
		if ch.EnergyMax <= 0 {
			return 0
		}
		// Mirror ReceiveParticle's uncapped amount at the current ER.
		// Querying the forecast must never emit events or credit energy.
		if er == 0 {
			er = ch.Stat(attributes.ER)
		}
		base := 1.0
		switch f.element {
		case ch.Base.Element:
			base = 3
		case attributes.NoElement:
			base = 2
		}
		amount += base * share * er * f.count
	}
	if field == "arrival" {
		return float64(earliest)
	}
	return amount
}

func (c *Core) QueueParticle(src string, num float64, ele attributes.Element, delay int) {
	if c.Flags.LogDebug {
		c.Log.NewEvent("particle queued", glog.LogEnergyEvent, -1).Write("source", src).Write("count", num).Write("ele", ele).Write("delay", delay)
	}
	p := character.Particle{Produced: c.F, Queued: true,
		Source: src,
		Num:    num,
		Ele:    ele,
	}
	if delay == 0 {
		c.Player.DistributeParticle(p)
		return
	}
	if delay < 0 {
		panic("queue particle called with delay < 0")
	}
	c.TrackParticle(num, ele, delay)
	c.Tasks.Add(func() {
		c.Player.DistributeParticle(p)
	}, delay)
}

func (c *Core) SetupOnNormalHitEnergy() {
	var current [info.MaxChars][info.EndWeaponClass]float64

	// https://genshin-impact.fandom.com/wiki/Energy#Energy_Generated_by_Normal_Attacks
	// Base Probability
	for i := range current {
		current[i][info.WeaponClassSword] = 0.10 // WeaponClassSword
	}
	// Probability Increase Per Fail
	inc := []float64{
		0.05, // WeaponClassSword
		0.10, // WeaponClassClaymore
		0.04, // WeaponClassSpear
		0.05, // WeaponClassBow
		0.10, // WeaponClassCatalyst
	}

	// TODO: not sure if there's like a 0.2s icd on this. for now let's add it in to be safe
	icd := 0
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag != attacks.AttackTagNormal && atk.Info.AttackTag != attacks.AttackTagExtra {
			return
		}
		// check icd
		if probe := c.Probe(); icd > c.F || (probe == nil || !probe.OldEnergy) && atk.Info.ActorIndex != c.Player.Active() {
			return
		}
		// check chance
		char := c.Player.ByIndex(atk.Info.ActorIndex)

		if c.Rand.Float64() > current[atk.Info.ActorIndex][char.Weapon.Class] {
			// increment chance
			current[atk.Info.ActorIndex][char.Weapon.Class] += inc[char.Weapon.Class]
			return
		}

		// add energy
		char.AddEnergy("na-ca-on-hit", 1)
		// Add this log in sim if necessary to see as AddEnergy already generates a log
		c.Log.NewEvent("random energy on normal", glog.LogDebugEvent, char.Index()).
			Write("char", atk.Info.ActorIndex).
			Write("chance", current[atk.Info.ActorIndex][char.Weapon.Class])
		// set icd
		icd = c.F + 12
		current[atk.Info.ActorIndex][char.Weapon.Class] = 0
		if char.Weapon.Class == info.WeaponClassSword {
			current[atk.Info.ActorIndex][char.Weapon.Class] = 0.10
		}
	}, "random-energy-restore-on-hit")

	// TODO: assuming we clear the probability on swap
	c.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
		for i := range current {
			for j := range current[i] {
				current[i][j] = 0
			}
			current[i][info.WeaponClassSword] = 0.10
		}
	}, "random-energy-restore-on-hit-swap")
}
