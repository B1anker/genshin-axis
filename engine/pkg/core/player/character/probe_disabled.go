//go:build !axis_audit

package character

type probeState struct{}

func (c *CharWrapper) expiryFrame() int { return *c.f }
