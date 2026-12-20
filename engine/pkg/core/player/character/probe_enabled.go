//go:build axis_audit

package character

// Historical footage studies allowed effects on their final frame.
// Only the expiration query changes. The actual combat clock never moves.
type probeState struct{ inclusiveExpiry bool }

func (c *CharWrapper) UseInclusiveExpiry() { c.inclusiveExpiry = true }
func (c *CharWrapper) expiryFrame() int {
	if c.inclusiveExpiry {
		return *c.f - 1
	}
	return *c.f
}
