// The ice clip shows matching crit tiers for all 53 paired dance hits and
// all 12 first/final burst pairs. Apply after patchDanicaFrames' mechanics.
export function linkCrits(overlay) {
  // AttackInfo is copied when queued and once per target. Only components
  // of one strike share the map. Each enemy still gets its own first roll.
  overlay('pkg/core/info/combat.go', [
    ['type AttackInfo struct {', `type CritGroup map[TargetKey]bool

func (g CritGroup) Resolve(target TargetKey, rolled bool) bool {
	if g == nil {
		return rolled
	}
	if first, ok := g[target]; ok {
		return first
	}
	g[target] = rolled
	return rolled
}

type AttackInfo struct {
	CritGroup CritGroup \`json:"-"\``]
  ])

  // Keep both original random draws and the replay hook. Resolve the
  // actual crit before damage, logging, Favonius and other hit callbacks.
  const old = `		damage *= (1 + atk.Snapshot.Stats[attributes.CD])
		isCrit = true
	}`
  const linked = `		isCrit = true
	}
	isCrit = atk.Info.CritGroup.Resolve(e.Key(), isCrit)
	if isCrit {
		damage *= (1 + atk.Snapshot.Stats[attributes.CD])
	}`
  overlay('pkg/enemy/damage.go', [
    '\n\n\tpreampdmg := damage',
    '\n\n\tif e.Core.Flags.LogDebug {'
  ].map(next=>[old+next,linked+next]))

  // The Cryo hit itself can create the field. Keep the original radiance
  // check after that hit and only link the observed Stellar-Conduct pair.
  overlay('internal/characters/odette/skill.go', [
    ['c.Core.QueueAttack(ai, ap, 0, 0)\n\tnextAttack :=', `if c.StatusIsActive(danceDoubleUpgradeKey) {
		ai.CritGroup = make(info.CritGroup)
	}
	c.Core.QueueAttack(ai, ap, 0, 0)
	nextAttack :=`],
    ['aiStellar.AttackTag = attacks.AttackTagDirectStellarConduct', `aiStellar.CritGroup = ai.CritGroup
		aiStellar.AttackTag = attacks.AttackTagDirectStellarConduct`]
  ])

  // This branch only runs on Q1 and Q5. The stellar hit is queued first.
  overlay('internal/characters/danica/burst.go', [
    ['extra := ai', 'ai.CritGroup = make(info.CritGroup)\n\t\t\t\textra := ai']
  ])
}
