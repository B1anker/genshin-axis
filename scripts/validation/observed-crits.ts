// Identify on-field hits by actor, ability and occurrence in the local
// window. Never require a particular proc, particle, balance or Q count.
// Use the actual sim roll for uncertain attacks (notably Danica in R3).
const a = (t, ability, crit = true) => ({ id: 'alyosha', t, ability, crit })
const d = (t, ability, crit = true, n = 1) => ({ id: 'danica', t, ability, crit, n })
export const critMarks = [
  d(0.75, 'Normal 0'),
  d(1.35, 'Skill'),
  a(2.52, 'Skill', false),
  a(3.39, 'Normal 0', false),
  a(3.81, 'Normal 1', false),
  d(8.31, 'Skill Entry'),
  d(9.21, 'Storm Anchor Normal 1'),
  d(9.87, 'Storm Anchor Normal 2', false),
  a(23.64, 'Skill', false),
  a(24.42, 'Normal 0'),
  a(24.87, 'Normal 1', false),
  d(29.31, 'Skill Entry', false),
  d(30.3, 'Storm Anchor Normal 1'),
  a(44.91, 'Tugarin'),
  a(45.24, 'Skill', false),
  d(50.16, 'Skill Entry', false),
  d(52.17, 'Burst (Stellar-Conduct)', false),
  d(52.17, 'Burst', false),
  a(64.62, 'Skill'),
  d(68.85, 'Skill Entry', false),
  d(71.07, 'Burst (Stellar-Conduct)', false),
  d(71.07, 'Burst', false),
  d(71.22, 'Burst', true, 2),
  a(84.12, 'Burst', false),
  a(84.48, 'Skill'),
  d(89.19, 'Skill Entry', false),
  d(91.26, 'Burst (Stellar-Conduct)'),
  d(91.26, 'Burst'),
  a(103.92, 'Skill', false),
  a(103.98, 'Burst'),
  d(108.63, 'Skill Entry'),
]
