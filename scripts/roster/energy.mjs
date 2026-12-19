// Shared by the uninstrumented runner and the observer in both simulators.
export function patchEnergy(overlay){
  // Travel time is an approximation. Use the active character's configured
  // delay at generation. The engine checks the active slot and ER at pickup.
  // Start the shared 5 s cooldown before queuing, even for instant delivery.
  overlay('pkg/simulation/setup.go',[
    [`last := 0

			recoverParticle := func(_ ...any) {
				if s.F-last < 300 && last != 0 { // every 5 seconds
					return
				}
				s.Player.DistributeParticle(character.Particle{
					Source: "electro-res",
					Num:    1,
					Ele:    attributes.Electro,
				})
				last = s.F`,
    `nextParticle := 0

			recoverParticle := func(_ ...any) {
				if s.F < nextParticle {
					return
				}
				nextParticle = s.F + 5*60
				s.QueueParticle("electro-res", 1, attributes.Electro, s.Player.ActiveChar().ParticleDelay)`]
  ])
  // A projectile can hit after a swap. An off-field owner gets no flat
  // energy, nor a failed roll that would raise the chance of a later hit.
  overlay('pkg/core/energy.go',[
    ['if icd > c.F {','if icd > c.F || atk.Info.ActorIndex != c.Player.Active() {'],
    ['c.Tasks.Add(func() {',`c.TrackParticle(num, ele, delay)
	c.Tasks.Add(func() {`],
    ['func (c *Core) QueueParticle(',`type particleFlight struct {
	due int
	count float64
	element attributes.Element
}

// This index only observes actual spawns. The existing task queue owns
// delivery, including ordering for particles that land on the same frame.
func (c *Core) TrackParticle(num float64, ele attributes.Element, delay int) {
	if delay <= 0 || num <= 0 { return }
	live := c.flights[:0]
	for _, f := range c.flights {
		if f.due > c.F { live = append(live, f) }
	}
	c.flights = append(live, particleFlight{due:c.F+delay, count:num, element:ele})
}

func (c *Core) ParticleForecast(ch *character.CharWrapper, field string) float64 {
	var amount float64
	earliest := 0
	share := 1.0
	if field == "incomingoff" { share -= 0.1*float64(len(c.Player.Chars())) }
	er := 0.0
	for _, f := range c.flights {
		left := f.due-c.F
		if left <= 0 || left > 120 { continue }
		if field == "arrival" {
			if earliest == 0 || left < earliest { earliest = left }
			continue
		}
		if ch.EnergyMax <= 0 { return 0 }
		// Mirror ReceiveParticle's uncapped amount at the current ER.
		// Querying the forecast must never emit events or credit energy.
		if er == 0 { er = ch.Stat(attributes.ER) }
		base := 1.0
		switch f.element {
		case ch.Base.Element: base = 3
		case attributes.NoElement: base = 2
		}
		amount += base * share * er * f.count
	}
	if field == "arrival" { return float64(earliest) }
	return amount
}

func (c *Core) QueueParticle(`]
  ])
  overlay('pkg/core/core.go',[
    ['type Core struct {','type Core struct {\n\tflights []particleFlight']
  ])
  // Enemy threshold drops use their own 100-frame task rather than
  // QueueParticle. Scripted future spawns are intentionally not forecasts.
  const hpDrop='e.Core.Log.NewEvent("particle hp threshold triggered"'
  overlay('pkg/enemy/attack.go',[
    [hpDrop,'e.Core.TrackParticle(count, element, 100)\n\t\t'+hpDrop]
  ])
  overlay('pkg/conditional/character.go',[
    ['case "energy":',`case "incoming", "incomingoff", "arrival":
		return c.ParticleForecast(char, typ), nil
	case "energy":`]
  ])
}
