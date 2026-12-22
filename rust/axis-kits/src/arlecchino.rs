use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::arlecchino as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub struct ArlecchinoKit;
const MASK: &str = "masque-of-the-red-death";
const HEAL_NAME: &str = "Balemoon Rising (Heal)";
const FRAMES: [[i32; FRAMES_LEN]; 6] = {
    let mut f = [[0; FRAMES_LEN]; 6];
    f[0] = init_normal_cancel_slice(11, 24);
    f[0][ATTACK] = 11;
    f[0][CHARGE] = 17;
    f[1] = init_normal_cancel_slice(16, 31);
    f[1][ATTACK] = 21;
    f[1][CHARGE] = 26;
    f[2] = init_normal_cancel_slice(17, 39);
    f[2][ATTACK] = 31;
    f[2][CHARGE] = 33;
    f[3] = init_normal_cancel_slice(35, 55);
    f[3][ATTACK] = 49;
    f[3][CHARGE] = 49;
    f[4] = init_normal_cancel_slice(21, 43);
    f[4][ATTACK] = 30;
    f[4][CHARGE] = 33;
    f[5] = init_normal_cancel_slice(44, 59);
    f[5][ATTACK] = 58;
    f[5][CHARGE] = 55;
    f
};
fn apply_mask(s: &Sim, idx: usize, ai: &mut AttackInfo) {
    if s.mod_active(idx, MASK) {
        ai.element = Element::Pyro;
        ai.ignore_infusion = true;
    }
}
fn bond_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || !s.mod_active(idx, MASK) || s.mod_active(idx, "bond-consume-icd")
        {
            return;
        }
        s.add_status(idx, "bond-consume-icd", 2, true);
        let amt = -0.075 * s.chars[idx].hp_debt;
        s.modify_hp_debt(idx, amt);
        s.reduce_action_cooldown(idx, Action::Skill, 48);
    }))
}
fn directive_tick(s: &mut Sim, idx: usize, e: usize, src: i32, count: i32) {
    if s.enemies[e].tags.get("directive-src").copied() != Some(src)
        || !s.enemy_status_active(e, "directive")
    {
        return;
    }
    let mut ai = AttackInfo::new(
        idx,
        "Blood Debt Directive",
        tag::ELEMENTAL_ART,
        Element::Pyro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::ARLECCHINO_ELEMENTAL_ART;
    ai.durability = 25.0;
    ai.mult = t::SKILLSIGIL[char_talent(s, idx, 1)];
    s.queue_attack(
        ai,
        AttackPattern::single_target(s.enemies[e].key),
        0,
        0,
        Vec::new(),
    );
    if count > 1 {
        s.queue_enemy_task(
            e,
            Box::new(move |s| directive_tick(s, idx, e, src, count - 1)),
            300,
        );
    }
}
fn directive_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let Some(e) = s.enemies.iter().position(|e| e.key == cb.target_key) else {
            return;
        };
        if !s.mod_active(idx, "arlecchino-particle-icd") {
            s.add_status(idx, "arlecchino-particle-icd", 18, false);
            s.queue_particle(
                "arlecchino",
                5.0,
                Element::Pyro,
                s.chars[idx].particle_delay,
            );
        }
        s.add_enemy_status(e, "directive", 1800, true);
        let src = s.f;
        let lvl = if s.chars[idx].cons >= 2 && s.chars[idx].ascension >= 1 {
            2
        } else {
            1
        };
        s.enemies[e].tags.insert("directive-src".into(), src);
        s.enemies[e].tags.insert("directive".into(), lvl);
        s.queue_enemy_task(e, Box::new(move |s| directive_tick(s, idx, e, src, 2)), 300);
        if s.chars[idx].ascension >= 1 {
            s.queue_enemy_task(
                e,
                Box::new(move |s| {
                    if s.enemies[e].tags.get("directive-src").copied() != Some(src) {
                        return;
                    }
                    let level = s.enemies[e].tags.get("directive").copied().unwrap_or(0);
                    if level > 0 && level < 2 {
                        s.enemies[e].tags.insert("directive".into(), level + 1);
                    }
                }),
                300,
            );
        }
    }))
}
fn grant_debt(s: &mut Sim, idx: usize, ratio: f64) {
    let mut amt = ratio * s.char_max_hp(idx);
    if s.mod_active(idx, "directive-limit") {
        amt = (s.var(idx, "arle-debt-max") - s.var(idx, "arle-skill-debt")).min(amt);
    }
    if amt > 0.0 {
        s.set_var(idx, "arle-skill-debt", s.var(idx, "arle-skill-debt") + amt);
        s.modify_hp_debt(idx, amt);
    }
}
fn clear_directive(s: &mut Sim, e: usize) {
    s.enemies[e].tags.remove("directive");
    s.enemies[e].tags.remove("directive-src");
    s.delete_enemy_mod(e, "directive");
}
fn c2(s: &mut Sim, idx: usize) {
    if s.chars[idx].cons < 2 || s.chars[idx].ascension < 1 || s.mod_active(idx, "arlecchino-c2-icd")
    {
        return;
    }
    s.add_status(idx, "arlecchino-c2-icd", 600, true);
    let mut ai = AttackInfo::new(idx, "Balemoon Bloodfire (C2)", tag::NONE, Element::Pyro);
    ai.durability = 25.0;
    ai.mult = 9.0;
    let pat = pat_circle_on_primary(s, Some(Point::new(0.0, 3.0)), 6.5);
    s.queue_attack(ai, pat, 50, 50, Vec::new());
}
fn absorb(s: &mut Sim, idx: usize) {
    let area = s.pat_circle_on_player(Some(Point::new(0.0, 3.0)), 6.5);
    let es: Vec<usize> = s
        .enemies
        .iter()
        .enumerate()
        .filter(|(i, e)| {
            e.alive && area.shape.point_in_shape(e.pos) && s.enemy_status_active(*i, "directive")
        })
        .map(|(i, _)| i)
        .collect();
    for e in es {
        let level = s.enemies[e]
            .tags
            .get("directive")
            .copied()
            .unwrap_or(0)
            .clamp(0, 2);
        grant_debt(s, idx, [0.0, 0.65, 1.3][level as usize]);
        clear_directive(s, e);
        if s.chars[idx].cons >= 4 && !s.mod_active(idx, "arlecchino-c4-icd") {
            s.add_status(idx, "arlecchino-c4-icd", 600, true);
            s.reduce_action_cooldown(idx, Action::Burst, 120);
            s.add_energy(idx, "arlecchino-c4", 15.0);
        }
        if level >= 2 {
            c2(s, idx);
        }
    }
}
fn c6_skill(s: &mut Sim, idx: usize) {
    if s.chars[idx].cons < 6 || s.mod_active(idx, "arlecchino-c6-icd") {
        return;
    }
    s.add_status(idx, "arlecchino-c6-icd", 900, true);
    let a: AttackFn = Box::new(|_, _, ai, _, _| {
        if !matches!(ai.attack_tag, tag::NORMAL | tag::ELEMENTAL_BURST) {
            return None;
        }
        let mut v = new_stats();
        v[CR] = 0.1;
        v[CD] = 0.7;
        Some(v)
    });
    s.add_attack_mod(idx, "arlecchino-c6", 1200, true, a);
}
impl CharacterKit for ArlecchinoKit {
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        let a: StatFn = Box::new(|_, _| {
            let mut v = new_stats();
            v[PYRO_P] = 0.4;
            Some(v)
        });
        s.add_stat_mod(idx, "arlecchino-passive", -1, false, PYRO_P, false, a, None);
        s.subscribe(EV_HP_DEBT, "arlecchino-bol", move |s, e| {
            if let Event::HpDebt { target, .. } = e {
                if *target != idx {
                    return;
                }
                if s.chars[idx].hp_debt >= s.char_max_hp(idx) * 0.3 {
                    s.add_status(idx, MASK, -1, false);
                } else {
                    s.delete_mod(idx, MASK);
                }
            }
        });
        if s.chars[idx].ascension >= 1 {
            s.subscribe(EV_TARGET_DIED, "arlecchino-a1-kill", move |s, e| {
                let Event::TargetDied { enemy, .. } = e else {
                    return;
                };
                if s.enemy_status_active(*enemy, "directive") {
                    grant_debt(s, idx, 1.3);
                    clear_directive(s, *enemy);
                }
            });
        }
        Ok(())
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn can_receive_heal(&self, idx: usize, caller: usize, message: &str) -> bool {
        idx == caller && message == HEAL_NAME
    }
    fn allow_charge_without_normal(&self, _: &Sim, _: usize) -> bool {
        true
    }
    fn next_queue_item_is_valid(
        &self,
        s: &Sim,
        idx: usize,
        a: Action,
    ) -> Option<Result<(), String>> {
        if s.ivar(idx, "arle-early") != 0 && !matches!(a, Action::Dash | Action::Jump) {
            Some(Err(format!(
                "arlecchino: Cannot early cancel Charged Attack with {}",
                a.name()
            )))
        } else {
            None
        }
    }
    fn action(
        &mut self,
        s: &mut Sim,
        idx: usize,
        a: Action,
        p: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match a {
            Action::Attack => {
                let n = s.chars[idx].normal_counter as usize;
                let hits: &[i32] = match n {
                    0 => &[11],
                    1 => &[16],
                    2 => &[17],
                    3 => &[24, 35],
                    4 => &[21],
                    _ => &[44],
                };
                for (i, &hit) in hits.iter().enumerate() {
                    let mult = t::ATTACK[n][i][char_talent(s, idx, 0)];
                    s.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            let mut ai = AttackInfo::new(
                                idx,
                                &format!("Normal {n}"),
                                tag::NORMAL,
                                Element::Physical,
                            );
                            ai.icd_tag = icd_tag::NORMAL_ATTACK;
                            ai.strike_type = if n == 4 {
                                StrikeType::Spear
                            } else {
                                StrikeType::Slash
                            };
                            ai.durability = 25.0;
                            ai.mult = mult;
                            ai.hitlag_factor = if s.chars[idx].normal_counter == 3 && i == 0 {
                                0.0
                            } else {
                                0.01
                            };
                            ai.hitlag_halt_frames = if n <= 2 || n == 5 { 1.2 } else { 0.0 };
                            ai.can_be_defense_halted = !(n == 3 && i == 1) && n != 4;
                            let empowered = s.mod_active(idx, MASK);
                            if empowered {
                                ai.element = Element::Pyro;
                                ai.ignore_infusion = true;
                                let ratio = s.chars[idx].hp_debt / s.char_max_hp(idx);
                                ai.flat_dmg = (t::MASQUE[char_talent(s, idx, 0)]
                                    + if s.chars[idx].cons >= 1 { 1.0 } else { 0.0 })
                                    * ratio
                                    * total_atk(s, idx);
                            }
                            let off = match n {
                                0 => Point::new(0.0, -0.15),
                                1 => Point::new(0.0, 0.5),
                                2 => Point::new(0.0, -1.2),
                                3 => Point::new(-0.5, 0.7),
                                4 => Point::new(0.0, 2.4),
                                _ => Point::new(0.0, 2.5),
                            };
                            let pat = match n {
                                0 => s.pat_box_on_player(
                                    Some(off),
                                    1.9,
                                    if empowered { 4.2 } else { 3.0 },
                                ),
                                1 => s.pat_circle_fan_on_player(
                                    Some(off),
                                    if empowered { 3.1 } else { 2.6 },
                                    300.0,
                                ),
                                2 => s.pat_box_on_player(
                                    Some(off),
                                    if empowered { 3.4 } else { 1.9 },
                                    if empowered { 5.6 } else { 4.0 },
                                ),
                                3 => s.pat_circle_on_player(
                                    Some(off),
                                    if empowered { 3.3 } else { 2.8 },
                                ),
                                4 => s.pat_circle_on_player(
                                    Some(off),
                                    if empowered { 2.8 } else { 2.5 },
                                ),
                                _ => s.pat_circle_on_player(
                                    Some(off),
                                    if empowered { 3.7 } else { 3.0 },
                                ),
                            };
                            s.queue_attack(ai, pat, 0, 0, vec![bond_cb(idx)]);
                        }),
                        hit,
                    );
                }
                let info = normal_attack_info(s, idx, &FRAMES, n, *hits.last().unwrap());
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Charge => {
                let windup = if s.anim_state == AnimState::NormalAttack {
                    12
                } else {
                    0
                };
                let early = *p.get("early_cancel").unwrap_or(&0) > 0;
                s.queue_char_task(idx, Box::new(move |s| absorb(s, idx)), 12 - windup);
                if early {
                    s.set_var(idx, "arle-early", 1.0);
                    return Ok(ActionInfo {
                        frames: Frames::Constant(13 - windup),
                        animation_length: 36,
                        can_queue_after: 13 - windup,
                        state: AnimState::ChargeAttack,
                        queued: Vec::new(),
                        paused_char: None,
                    });
                }
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                        ai.icd_tag = icd_tag::EXTRA_ATTACK;
                        ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                        ai.strike_type = StrikeType::Spear;
                        ai.durability = 25.0;
                        ai.hitlag_halt_frames = 0.02;
                        ai.hitlag_factor = 0.01;
                        ai.can_be_defense_halted = true;
                        ai.mult = t::CHARGE[char_talent(s, idx, 0)];
                        apply_mask(s, idx, &mut ai);
                        let pat = pat_circle_on_primary(s, Some(Point::new(0.0, 0.9)), 4.0);
                        s.queue_attack(ai, pat, 0, 0, Vec::new());
                    }),
                    37 - windup,
                );
                let mut f = init_abil_slice(60 - windup);
                f[ATTACK] = 42 - windup;
                f[CHARGE] = 53 - windup;
                f[SKILL] = 42 - windup;
                f[BURST] = 42 - windup;
                f[DASH] = 37 - windup;
                f[JUMP] = 37 - windup;
                f[SWAP] = 58 - windup;
                Ok(ActionInfo::abil(f, 37 - windup, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let lvl = char_talent(s, idx, 1);
                let mut ai =
                    AttackInfo::new(idx, "All is Ash (Spike)", tag::ELEMENTAL_ART, Element::Pyro);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::ARLECCHINO_ELEMENTAL_ART;
                ai.durability = 25.0;
                ai.mult = t::SKILLSPIKE[lvl];
                let pat = s.pat_circle_on_player(None, 0.5);
                s.queue_attack(ai, pat, 17, 17, Vec::new());
                let mut ai = AttackInfo::new(
                    idx,
                    "All is Ash (Cleave)",
                    tag::ELEMENTAL_ART,
                    Element::Pyro,
                );
                ai.durability = 25.0;
                ai.can_be_defense_halted = true;
                ai.mult = t::SKILLFINAL[lvl];
                let pat = pat_circle_on_primary(s, Some(Point::new(0.0, 4.5)), 6.0);
                s.queue_attack(ai, pat, 38, 38, vec![directive_cb(idx)]);
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        s.add_status(idx, "directive-limit", 2100, true);
                        s.set_var(idx, "arle-debt-max", 1.45 * s.char_max_hp(idx));
                        s.set_var(idx, "arle-skill-debt", 0.0);
                    }),
                    39,
                );
                s.set_cd_with_delay(idx, Action::Skill, 1800, 16);
                s.queue_char_task(idx, Box::new(move |s| c6_skill(s, idx)), 38);
                let mut f = init_abil_slice(77);
                f[ATTACK] = 70;
                f[CHARGE] = 65;
                f[BURST] = 70;
                f[DASH] = 72;
                f[JUMP] = 73;
                f[SWAP] = 60;
                Ok(ActionInfo::abil(f, 60, AnimState::Skill))
            }
            Action::Burst => {
                s.queue_char_task(idx, Box::new(move |s| absorb(s, idx)), 22);
                s.queue_char_task(
                    idx,
                    Box::new(move |s| s.reset_action_cooldown(idx, Action::Skill)),
                    107,
                );
                let mut ai =
                    AttackInfo::new(idx, "Balemoon Rising", tag::ELEMENTAL_BURST, Element::Pyro);
                ai.durability = 25.0;
                ai.mult = t::BURST[char_talent(s, idx, 2)];
                let pat = s.pat_circle_on_player(Some(Point::new(0.0, 6.0)), 6.5);
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        if s.chars[idx].cons >= 6 {
                            ai.flat_dmg +=
                                total_atk(s, idx) * 7.0 * s.chars[idx].hp_debt / s.char_max_hp(idx);
                        }
                        s.queue_attack(ai, pat, 0, 0, Vec::new());
                    }),
                    110,
                );
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let amt = 1.5 * s.chars[idx].hp_debt + 1.5 * total_atk(s, idx);
                        s.heal(idx, idx, HEAL_NAME, amt, s.stat(idx, HEAL));
                    }),
                    123,
                );
                s.set_cd(idx, Action::Burst, 900);
                s.consume_energy(idx, 12);
                let mut f = init_abil_slice(146);
                f[ATTACK] = 113;
                f[CHARGE] = 124;
                f[DASH] = 111;
                f[JUMP] = 113;
                f[SWAP] = 145;
                Ok(ActionInfo::abil(f, 111, AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge => {
                if s.airborne != AirborneSource::Xianyun {
                    return Err(format!("{} can only be used while airborne", a.name()));
                }
                let high = a == Action::HighPlunge;
                let lvl = char_talent(s, idx, 0);
                let off = Some(Point::new(0.0, 1.0));
                if *p.get("collision").unwrap_or(&0) > 0 {
                    let mut ai =
                        AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
                    ai.strike_type = StrikeType::Slash;
                    ai.mult = t::COLLISION[lvl];
                    apply_mask(s, idx, &mut ai);
                    let pat = s.pat_circle_on_player(off, 1.0);
                    s.queue_attack(ai, pat, 41, 41, Vec::new());
                }
                let hit = if high { 48 } else { 47 };
                let mut ai = AttackInfo::new(
                    idx,
                    if high { "High Plunge" } else { "Low Plunge" },
                    tag::PLUNGE,
                    Element::Physical,
                );
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = if high { 150.0 } else { 100.0 };
                ai.durability = 25.0;
                ai.mult = if high {
                    t::HIGHPLUNGE[lvl]
                } else {
                    t::LOWPLUNGE[lvl]
                };
                apply_mask(s, idx, &mut ai);
                let pat = s.pat_circle_on_player(off, if high { 5.0 } else { 3.0 });
                s.queue_attack(ai, pat, hit, hit, Vec::new());
                let mut f = init_abil_slice(if high { 81 } else { 79 });
                f[ATTACK] = 62;
                f[CHARGE] = if high { 73 } else { 69 };
                f[SKILL] = if high { 64 } else { 60 };
                f[BURST] = if high { 63 } else { 61 };
                f[JUMP] = if high { 80 } else { 78 };
                f[WALK] = if high { 78 } else { 75 };
                f[SWAP] = if high { 66 } else { 63 };
                Ok(ActionInfo::abil(
                    f,
                    if high { 62 } else { 61 },
                    AnimState::PlungeAttack,
                ))
            }
            Action::Dash => {
                s.set_var(idx, "arle-early", 0.0);
                Ok(s.default_dash(idx, p))
            }
            Action::Jump => {
                s.set_var(idx, "arle-early", 0.0);
                Ok(s.default_jump(idx))
            }
            other => make_ability(other),
        }
    }
}
