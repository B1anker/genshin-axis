package core

import (
	"fmt"

	"github.com/genshinsim/gcsim/pkg/core/info"
)

// Probe describes a single offline run. No field is reachable from simulator
// settings or action parameters. In a release build Probe() always returns nil.
type Probe struct {
	Opening, ActiveOnly bool
	Marks               map[string]bool
	Isolated            string

	// Ablations. False is the production behavior for each field.
	OldGuard, OldContacts, OldAnchor, OldDance, OldLink, OldSnapshot bool
	OldHonor, OldICD, OldHandoff, OldEnergy, OldVideo, OldTiming     bool
	OldHonorSwap, OldHorn, OldDanceReset, OldPlume, OldAnchorContact bool
	OldHonorHits                                                     bool

	// Single-factor timing experiments.
	DelayOdetteTransfer                                                         bool
	Dance                                                                       [2]int
	FirstHorn, C6Delay, Advance, Handoff, FrameScale                            int
	NoGap, FinishHorn, LongField, Fourth, Fifth, Dual, ShortGate, Contact, Swap bool
	HornSource                                                                  int `json:"-"`

	// Disputed timings. Separate switches avoid conflating the animation,
	// summon lifetime and actual contact windows.
	LinneaCancel, LinneaResummon, LinneaWindow, LinneaFourthFeed bool
	LinneaFirst, LinneaCycle, LinneaNearby                       bool
	MavuikaWheel, MavuikaDash                                    bool
}

func (c *Core) ProbeKey(a *info.AttackEvent, target info.TargetKey) string {
	return fmt.Sprintf("%d/%d/%d/%s", c.F, target, a.Info.ActorIndex, a.Info.Abil)
}

func (c *Core) ProbeCrit(a *info.AttackEvent, target info.TargetKey, rolled bool) bool {
	p := c.Probe()
	if p == nil || len(p.Marks) == 0 || a.Info.HitWeakPoint || (p.ActiveOnly && a.Info.ActorIndex != c.Player.Active()) {
		return rolled
	}
	key := c.ProbeKey(a, target)
	if value, ok := p.Marks[key]; ok {
		delete(p.Marks, key)
		return value
	}
	return rolled
}
