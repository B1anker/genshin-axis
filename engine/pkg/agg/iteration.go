package agg

import (
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/stats"
)

// Iteration reduces one simulation to the same Summary as Summarize. The only
// per-event values retained here are energy and healing amounts: team totals
// must be added in character order, then event order, even for interleaved hits.
type Iteration struct {
	summary Summary
	perChar []characterBuffer
}

type characterBuffer struct {
	instances    []float64 // indexed by DamageBySource, including zero-only sources
	energy, heal []float64
}

func NewIteration(n int) *Iteration {
	it := &Iteration{}
	it.summary.Characters = make([]CharacterSummary, n)
	it.perChar = make([]characterBuffer, n)
	for i := range it.summary.Characters {
		elements := attributes.ElementStrings()
		it.summary.Characters[i].DamageByElement = Sums{Keys: elements, Values: make([]float64, len(elements))}
	}
	return it
}

func (it *Iteration) AddDamage(actor, target int, source, element string, modifier stats.ReactionModifier, damage float64) {
	c := &it.summary.Characters[actor]
	c.DamageByTarget = addTargetDamage(c.DamageByTarget, target, damage)
	c.DamageByElement.add(element, damage)
	c.Damage += damage
	j := c.DamageBySource.sourceIndex(source, modifier)
	c.DamageBySource.Values[j] += damage
	b := &it.perChar[actor]
	if j == len(b.instances) {
		b.instances = append(b.instances, 0)
	}
	if damage > 0 {
		b.instances[j]++
	}
}

func (it *Iteration) AddReaction(actor int, reaction string) {
	it.summary.Reactions++
	it.summary.Characters[actor].Reactions.add(reaction, 1)
}

func (it *Iteration) AddAction(actor int, action string) {
	it.summary.Characters[actor].Actions.add(action, 1)
}

func (it *Iteration) AddEnergy(actor int, source string, amount float64) {
	it.summary.Characters[actor].Energy.add(source, amount)
	it.perChar[actor].energy = append(it.perChar[actor].energy, amount)
}

func (it *Iteration) AddHeal(actor int, amount float64) {
	it.perChar[actor].heal = append(it.perChar[actor].heal, amount)
}
