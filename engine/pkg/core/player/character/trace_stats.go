// Mirrors CharWrapper.Stats without removing expired entries or creating
// snapshots / attacks. Copy the result of every effect before the next tick.
package character

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// Read the state at the actual script condition and immediately before Exec,
// before any OnBurst listener, deduction, delayed cooldown or same-frame hit.
func (c *CharWrapper) TraceBurst(cast, ready bool) {
	if c.Tracing() {
		c.ObserveBurst(cast, ready)
	}
}

func (c *CharWrapper) Tracing() bool { return c.ObserveBurst != nil }

// ReactBonus prunes expired modifiers and emits log events. Sample only the
// active amounts here. No ability, extra hit tags, amplification or ICD tag:
// consumable and skill-specific bonuses belong to an actual hit, not a panel.
func (c *CharWrapper) TraceReaction(tag attacks.AttackTag) float64 {
	ai := info.AttackInfo{ActorIndex: c.Index(), AttackTag: tag, TracePreview: true}
	var total float64
	for _, mod := range c.mods {
		m, ok := mod.(*ReactBonusMod)
		if !ok || (m.Expiry() != -1 && m.Expiry() <= *c.f) {
			continue
		}
		total += m.Amount(ai)
	}
	return total
}

func (c *CharWrapper) TraceStats(visit func(string, attributes.Stats)) attributes.Stats {
	s := attributes.Stats(c.BaseStats)
	for _, m := range c.mods {
		v, ok := m.(*StatMod)
		if !ok || (v.Expiry() != -1 && v.Expiry() <= *c.f) {
			continue
		}
		var values attributes.Stats
		read := v.Amount
		if v.Preview != nil {
			read = v.Preview
		}
		copy(values[:], read())
		if values == (attributes.Stats{}) {
			continue
		}
		for k, a := range values {
			s[k] += a
		}
		visit(v.Key(), values)
	}
	s[attributes.ATK], s[attributes.HP], s[attributes.DEF] = s.TotalATK(), s.MaxHP(), s.TotalDEF()
	s[attributes.ATKP], s[attributes.HPP], s[attributes.DEFP] = 0, 0, 0
	return s
}
