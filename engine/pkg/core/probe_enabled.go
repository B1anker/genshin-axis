//go:build axis_audit

package core

import "github.com/genshinsim/gcsim/pkg/core/player/character"

type probeState struct{ options *Probe }

func (c *Core) SetProbe(p *Probe) { c.options = p }
func (c *Core) Probe() *Probe     { return c.options }
func (c *Core) configureCharacter(ch *character.CharWrapper) {
	if p := c.Probe(); p != nil && (p.OldVideo || p.OldTiming) {
		ch.UseInclusiveExpiry()
	}
}
