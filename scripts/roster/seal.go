// Methods spliced into KQMSim 9ce7ab8's internal/characters/anastasya/burst.go.
// 7.3 dictionary entries N11490002–4 and Q's duration parameters 16–17.
// Meter observations: https://www.taptap.cn/moment/882234918409603758
package anastasya

const (
	sealedKey       = "anastasya-sealed"
	doomReadyKey    = "anastasya-doom-ready"
	c6HonorReadyKey = "anastasya-c6-honor-ready"
	c6HonorKey      = "anastasya-c6-honor"
	c6LoveKey       = "anastasya-c6-love"
	loveDuration    = 20 * 60
	honorDuration   = 14 * 60
)

// The seal restricts switching only. Do not suspend particle receipts,
// cooldowns, off-field attacks or the effects of any teammate.
func (c *char) startSeal(mode blessingState) {
	c.clearDoom()
	c.sealMode = mode
	duration := honorDuration
	c.unsealPoints = 120
	if mode == love {
		duration = loveDuration
		c.unsealPoints = 100
	}
	for _, ch := range c.Core.Player.Chars() {
		if (ch.Index() == c.Index()) != (mode == love) {
			continue
		}
		ch.Sealed = true
		ch.AddStatus(sealedKey, duration, false)
	}
	serial := c.burstSrc
	c.Core.Tasks.Add(func() { c.burstUnsealTicker(serial) }, 12)
	// 120 progress at five per second would otherwise lock the team for
	// 24 seconds when idle. The independent 14 s lifetime is a hard cap.
	c.Core.Tasks.Add(func() {
		if serial == c.burstSrc && c.unsealPoints > 0 {
			c.burstUnsealPoints(c.unsealPoints)
		}
	}, duration)
}

func (c *char) burstUnsealTicker(serial int) {
	if c.burstSrc != serial || c.unsealPoints <= 0 {
		return
	}
	c.burstUnsealPoints(1)
	if c.unsealPoints > 0 {
		c.Core.Tasks.Add(func() { c.burstUnsealTicker(serial) }, 12)
	}
}

func (c *char) burstUnsealPoints(amt float64) {
	if c.unsealPoints <= 0 {
		return
	}
	c.unsealPoints = max(0, c.unsealPoints-amt)
	c.Core.Log.NewEvent(fmt.Sprintf("unseal points (%v)", c.unsealPoints), glog.LogCharacterEvent, c.Index()).Write("amt", amt)
	if c.unsealPoints > 0 {
		return
	}
	// The shared meter ends the actual lock for all three characters.
	// Keep their one-shot keys separate from the lock and the 8 s A1 tail.
	for _, ch := range c.Core.Player.Chars() {
		if !ch.Sealed {
			continue
		}
		ch.Sealed = false
		ch.DeleteStatus(sealedKey)
		c.Core.Log.NewEvent("swap unsealed", glog.LogCooldownEvent, ch.Index())
		c.a1OnUnseal(ch)
		if c.sealMode == love {
			c.AddStatus(burstTriumphKey, loveDuration, false)
		} else if left := c.StatusDuration(skillHoldKey); left > 0 {
			c.unsealReady[ch.Index()] = true
			ch.AddStatus(doomReadyKey, left, false)
		}
	}
	if c.sealMode == honor {
		c.c6OnUnseal()
	}
}

func (c *char) doomReady(i int) bool {
	return c.unsealReady[i] && c.StatusDuration(skillHoldKey) > 0
}

func (c *char) nextDoom() int {
	for _, ch := range c.Core.Player.Chars() {
		if c.doomReady(ch.Index()) {
			return ch.Index() + 1
		}
	}
	return 0
}

func (c *char) clearDoom() {
	for _, ch := range c.Core.Player.Chars() {
		if c.unsealReady[ch.Index()] {
			c.unsealReady[ch.Index()] = false
			ch.DeleteStatus(doomReadyKey)
		}
	}
}

// Keep a single paused interval for an effect. Recasting Q before its
// previous end must not count the overlapping frames twice.
func (c *char) pauseBlessing(skillKey, burstKey string, duration int) {
	left := c.StatusDuration(burstKey)
	c.AddStatus(burstKey, duration, true)
	if c.StatusDuration(skillKey) > 0 {
		c.ExtendStatus(skillKey, duration-left)
	}
}

// N11490004 ends the pause when the third shot is released. Its animation
// can straddle the natural end of Q. Return only the unused pause frames.
func (c *char) resumeHonor() {
	if left := c.StatusDuration(burstHonorKey); left > 0 {
		c.ExtendStatus(skillHoldKey, -left)
		c.DeleteStatus(burstHonorKey)
	}
}
