use axis_data::talents::kukishinobu as T;

use crate::kit::*;

#[derive(Default)]
pub struct KukiShinobuKit {
    ring_src: Var,
}

const RING: &str = "kuki-e";
const HITMARKS: [i32; 4] = [12, 13, 13, 23];
static FRAMES: [[i32; FRAMES_LEN]; 4] = [
    normal_frames(12, 23, [(ATTACK, 19)]),
    normal_frames(13, 27, [(ATTACK, 17)]),
    normal_frames(13, 50, [(ATTACK, 42)]),
    normal_frames(23, 57, []),
];

fn particle(i: usize) -> AttackCallback {
    on_enemy_cb(move |s| {
        if on(s, i, "kuki-particle-icd") {
            return;
        }
        s.add_status(i, "kuki-particle-icd", 12, false);
        if s.rng.float64() < 0.45 {
            let delay = s.chars[i].particle_delay;
            s.queue_particle("kukishinobu", 1.0, Element::Electro, delay);
        }
    })
}

fn bell_tick(s: &mut Sim, i: usize, ring_src: Var, src: i32) {
    if ring_src.get() != src {
        return;
    }
    let t = char_talent(s, i, 1);
    let em = if s.chars[i].ascension >= 4 { s.stat(i, EM) } else { 0.0 };
    let mut ai = attack_info(i, "Grass Ring of Sanctification", tag::ELEMENTAL_ART, Element::Electro, T::SKILLDOT[t]);
    ai.flat_dmg = em * 0.25;
    let ap = s.pat_circle_on_player(None, 4.0);
    s.queue_attack(ai, ap, 2, 2, vec![particle(i)]);
    let src_hp = T::SKILLHEALPP[t] * s.char_max_hp(i) + T::SKILLHEALFLAT[t] + em * 0.75;
    let (active, bonus) = (s.active, s.stat(i, HEAL));
    s.heal(i, active, "Grass Ring of Sanctification Healing", src_hp, bonus);
    if s.core_status_active(RING) {
        core_later(s, 90, move |s| bell_tick(s, i, ring_src, src));
    }
}

impl CharacterKit for KukiShinobuKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        if s.chars[i].ascension >= 1 {
            stat_fn(s, i, "kuki-a1", -1, HEAL, move |s| (s.chars[i].hp_ratio <= 0.5).then(|| sv(&[(HEAL, 0.15)])));
        }
        if s.chars[i].cons >= 4 {
            on_any_dmg(s, "kuki-c4", move |s, h| {
                let on_field = h.actor == s.active && h.is(&[tag::NORMAL, tag::EXTRA, tag::PLUNGE]);
                if !on_field || !s.core_status_active(RING) || !icd(s, i, "kuki-c4-icd", 300) {
                    return;
                }
                let mut ai = attack_info(i, "Thundergrass Mark (C4)", tag::ELEMENTAL_ART, Element::Electro, 0.0);
                ai.icd_tag = icd_tag::NONE;
                ai.flat_dmg = s.char_max_hp(i) * 0.097;
                let ap = s.pat_circle_on_enemy(h.enemy, 2.0);
                s.queue_attack(ai, ap, 5, 5, vec![particle(i)]);
            });
        }
        if s.chars[i].cons >= 6 {
            on_drain(s, "kuki-c6", move |s, _, amount| {
                let hp = s.chars[i].hp_ratio;
                if amount <= 0.0 || on(s, i, "kuki-c6-icd") || hp > 0.25 {
                    return;
                }
                if hp <= 0.0 {
                    let one = 1.0 / s.char_max_hp(i);
                    s.set_hp_ratio(i, one);
                }
                s.add_status(i, "kuki-c6-icd", 3600, false);
                stat(s, i, "kuki-c6", 900, &[(EM, 150.0)]);
            });
        }
        Ok(())
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, _p: &Params) -> Acted {
        Ok(match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, T::AUTO[n][char_talent(s, i, 0)]);
                ai.strike_type = StrikeType::Slash;
                hitlag(&mut ai, [0.03, 0.03, 0.06, 0.10][n], 0.01, true);
                let ap = match n {
                    0 => s.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 1.5),
                    1 => s.pat_circle_on_player(Some(Point::new(0.0, 0.6)), 1.5),
                    2 => s.pat_box_on_player(Some(Point::new(0.0, -0.2)), 6.0, 3.3),
                    _ => s.pat_circle_on_player(Some(Point::new(0.0, 1.2)), 2.2),
                };
                s.queue_attack(ai, ap, HITMARKS[n], HITMARKS[n], Vec::new());
                let info = normal_attack_info(s, i, &FRAMES, n, HITMARKS[n]);
                advance_normal(s, i);
                info
            }
            Action::Charge => {
                for (n, hitmark) in [14, 25].into_iter().enumerate() {
                    let mut ai = attack_info(i, format!("Charge {n}"), tag::EXTRA, Element::Physical, T::CHARGE[n][char_talent(s, i, 0)]);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    hitlag(&mut ai, [0.0, 0.10][n], 0.01, n == 1);
                    let ap = s.pat_circle_on_player(None, 2.8);
                    s.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
                }
                ActionInfo::abil(abil_frames(35, [(DASH, 31), (JUMP, 31), (SWAP, 29)]), 25, AnimState::ChargeAttack)
            }
            Action::Skill => {
                // Only drains above 20% HP, and never below it.
                if s.chars[i].hp_ratio > 0.2 {
                    let (hp, max) = (s.current_hp(i), s.char_max_hp(i));
                    let mut drain = 0.3 * hp;
                    if (hp - drain) / max <= 0.2 {
                        drain = hp - 0.2 * max;
                    }
                    s.drain_hp(i, "Sanctifying Ring", drain);
                }
                let mut ai = attack_info(i, "Sanctifying Ring", tag::ELEMENTAL_ART, Element::Electro, T::SKILL[char_talent(s, i, 1)]);
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 30.0;
                ai.flat_dmg = s.stat(i, EM) * 0.25;
                let ap = s.pat_circle_on_player(None, 4.0);
                s.queue_attack(ai, ap, 11, 11, Vec::new());
                let ring_src = self.ring_src.clone();
                core_later(s, 23, move |s| {
                    let src = s.f;
                    s.status_add(RING, if s.chars[i].cons >= 2 { 900 } else { 720 });
                    ring_src.set(src);
                    core_later(s, 90, move |s| bell_tick(s, i, ring_src, src));
                });
                s.set_cd_with_delay(i, Action::Skill, 900, 7);
                ActionInfo::abil(abil_frames(52, [(ATTACK, 50), (DASH, 12), (JUMP, 11), (SWAP, 50)]), 11, AnimState::Skill)
            }
            Action::Burst => {
                let mut ai = attack_info(i, "Gyoei Narukami Kariyama Rite", tag::ELEMENTAL_BURST, Element::Electro, 0.0);
                ai.flat_dmg = s.char_max_hp(i) * T::BURST[char_talent(s, i, 2)];
                let snap = snap_for(s, i, &mut ai);
                let hits = if s.chars[i].hp_ratio <= 0.5 { 12 } else { 7 };
                let r = if s.chars[i].cons >= 1 { 6.0 } else { 4.0 };
                for n in 0..hits {
                    let ap = s.pat_circle_on_primary(r);
                    s.queue_attack_with_snap(ai.clone(), snap.clone(), ap, 50 + n * 17, Vec::new());
                }
                s.consume_energy(i, 4);
                s.set_cd(i, Action::Burst, 900);
                ActionInfo::abil(abil_frames(63, [(ATTACK, 62), (SKILL, 62), (SWAP, 62)]), 62, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
