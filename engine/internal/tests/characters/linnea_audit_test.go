//go:build axis_audit

package characters

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/core"
)

// Only the probe applies G119's unverified 16 m estimate.
func TestLinneaC2DistanceProbe(t *testing.T) {
	checkLinneaC2SharedMembership(t, func(c *core.Core) {
		c.SetProbe(&core.Probe{LinneaNearby: true})
	})
}
