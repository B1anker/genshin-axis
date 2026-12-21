// Durin's first E opens a six-second transformation window. E or N1 inside
// that window selects the form and returns energy before we check Q.
export function supportCombo(id, variant = 0) {
  if (id !== 'durin') return null
  const black = variant === 1
  return {
    script: `if .durin.skill.ready { durin skill, ${black ? 'attack' : 'skill'}; }
if .durin.burst.ready { durin burst; }`,
    title: black ? '杜林黑龙' : '杜林白龙',
    reason: black
      ? '杜林战技接普攻转为黑龙，利用爆发增强自身蒸发和融化伤害。'
      : '杜林连按两次战技转为白龙，爆发期间可通过超载、燃烧、火扩散或火结晶降低对应抗性。',
  }
}
