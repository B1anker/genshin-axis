// Local overlay for KQM-git/kqmsim 9ce7ab8. See data/characters/mitya.json
// and https://meropide.cn/chs/characters/米提亚/theorycraft/ (ICD and delays).
export function patchMitya(overlay) {
  const patch = (file, edits) => overlay('internal/characters/mitya/'+file+'.go', edits)

  patch('mitya', [
    ['func (c *char) Init() error {', `func (c *char) Condition(fields []string) (any, error) {
	switch fields[0] {
	case "core":
		return int(c.getSkillState()), nil
	case "prisms":
		return c.prisms, nil
	}
	return c.Character.Condition(fields)
}

func (c *char) canDetonate() bool {
	return c.getSkillState() == skillStateHold && c.prisms > 0
}

func (c *char) ActionStam(a action.Action, p map[string]int) float64 {
	if a == action.ActionCharge && c.canDetonate() {
		return 0
	}
	return c.Character.ActionStam(a, p)
}

func (c *char) Init() error {`]
  ])
  patch('charge', [
    ['if c.getSkillState() == skillStateHold {', 'if c.canDetonate() {'],
    ['"Special Charge",\n\t\t\tAttackTag:  attacks.AttackTagExtra,\n\t\t\tICDTag:     attacks.ICDTagNone,',
     '"Special Charge",\n\t\t\tAttackTag:  attacks.AttackTagExtra,\n\t\t\tICDTag:     attacks.ICDTagExtraAttack,'],
    // Expiry between the previous tick and the shot is not consumption.
    ['c.consumePrism(1)', 'if c.prisms <= 0 { return }\n\tc.consumePrism(1)']
  ])
  patch('burst', [['Durability: 25,', 'Durability: 50,']])
  // Switching modes is an input, but not another skill cast (e.g. Kagura).
  // Keep OnActionExec for the timeline; do not send a second OnSkill.
  overlay('pkg/core/player/exec.go', [
    [`state, ok := actionToEvent[t]
	if ok {`, `state, ok := actionToEvent[t]
	switchingCore := t == action.ActionSkill && param["recast"] != 0 && h.ActiveChar().Base.Key == keys.Mitya
	if ok && !switchingCore {`]
  ])
  patch('skill', [
    // C1 already grants its extra beacon inside addSkillState.
    ['c.addSkillState(skillStateHold)\n\t\tc.addPrism()', 'c.addSkillState(skillStateHold)'],
    ['func (c *char) skillDetonate() {', 'func (c *char) skillDetonate() {\n\tif c.prisms == 0 { return }'],
    ['c.prisms = 0', 'c.consumePrism(c.prisms)']
  ])

  // A beacon can create or refresh a field even without an enemy reaction
  // (Q or C1). Reuse the engine's field without emitting extra reactions.
  overlay('pkg/reactable/stellarconduct.go', [
    ['var nearbyPolestarField *PolestarField', `r.EnsurePolestarField()
}

func (r *Reactable) EnsurePolestarField() {
	var nearbyPolestarField *PolestarField`]
  ])
  patch('prism', [
    ['"github.com/genshinsim/gcsim/pkg/core/info"', `"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"`],
    // Refresh the generation window without resetting the ongoing cadence.
    // A new window invalidates any final pending tick of the previous one.
    [`if c.prismSrc < 0 {
			src := c.Core.F
			c.prismSrc = src
			// TODO: does he gain a stack immediately or after a delay?
			// c.Core.Tasks.Add(func() { c.prismTicker(src) }, 1.5*60)
			c.prismTicker(src)
		}`, `src := c.Core.F
		c.prismSrc = src
		c.Core.Tasks.Add(func() { c.prismTicker(src) }, 48)`],
    ['c.prisms++', `if target, ok := c.Core.Combat.PrimaryTarget().(*enemy.Enemy); ok {
		if r, ok := target.Reactable.(*reactable.Reactable); ok {
			r.EnsurePolestarField()
		}
	}
	c.prisms++`],
    ['c.c4OnPrismGain()', 'c.c1OnPrismGain()'],
    ['c.c1OnPrismConsume()', 'c.c4OnPrismConsume()']
  ])
  patch('cons', [
    ['func (c *char) c1OnPrismConsume()', 'func (c *char) c1OnPrismGain()'],
    ['func (c *char) c4OnPrismGain()', 'func (c *char) c4OnPrismConsume()'],
    ['"github.com/genshinsim/gcsim/pkg/modifier"', `"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/reactable"`],
    // Use the field's enemy membership rather than a radius around the player.
    [`ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 10)
	for _, e := range c.Core.Combat.EnemiesWithinArea(ap, nil) {
		e, ok := e.(*enemy.Enemy)
		if !ok {`, `for _, e := range c.Core.Combat.Enemies() {
		e, ok := e.(*enemy.Enemy)
		if !ok || !e.ResistModIsActive(reactable.StellarConductShredKey) {`]
  ])
}
