// Run after the coordinated-hit overlay in patchPrecision. A premature
// Electro hit can clear Cryo before the next Cryo application, turning
// subsequent Hydro into Freeze. Preserve the actual attack queue order.
export function patchFreeze(overlay) {
  // The skill specifies a 1.5 s minimum interval. The anchor's response
  // window is an estimate, including the contact at frame 10, not a second
  // delay on top of the 15 frames. Comparing 10 vs 15 on the two fixed
  // rotations also checks the cost of missing eligible contacts.
  overlay('internal/characters/danica/skill.go', [
    // Frozen targets distinguish the chain sweep from the falling
    // anchor. Only the entry impact breaks the ice before application.
    ['StrikeType:         attacks.StrikeTypeBlunt,','StrikeType:         attacks.StrikeTypeDefault,'],
    ['Abil:             "Skill Entry",\n\t\t\tAttackTag:        attacks.AttackTagDirectStellarConduct,\n\t\t\tStrikeType:       attacks.StrikeTypeDefault,',
     'Abil:             "Skill Entry",\n\t\t\tAttackTag:        attacks.AttackTagDirectStellarConduct,\n\t\t\tStrikeType:       attacks.StrikeTypeBlunt,'],
    ['if c.Core.Player.Active() != atk.Info.ActorIndex {',`// An Electro-Charged tick owned by the driver isn't an attack
		// by that driver. Direct stellar/lunar hits are still eligible.
		tag := atk.Info.AttackTag
		if tag.IsReaction() && !tag.IsDirect() {
			return
		}
		if c.Core.Player.Active() != atk.Info.ActorIndex {`],
    ['c.AddStatus(skillICDKey, 1.5*60, true)', `const (
			anchorResponse = 15
			anchorContact  = 10
		)
		c.AddStatus(skillICDKey, anchorResponse+1.5*60, true)`],
    [`delay := 10
		switch atk.Info.AttackTag {
		case attacks.AttackTagElementalArt:
			delay = 9
		case attacks.AttackTagDirectStellarConduct:
			delay = 14
		}
		c.Core.QueueAttack(ai, ap, delay, delay)`,
      'c.Core.QueueAttack(ai, ap, anchorContact, anchorContact)']
  ])
}
