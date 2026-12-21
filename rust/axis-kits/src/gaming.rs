use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::gaming as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub struct GamingKit;
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut f = [[0; FRAMES_LEN]; 4];
    f[0] = init_normal_cancel_slice(25, 39);
    f[0][ATTACK] = 30;
    f[1] = init_normal_cancel_slice(18, 46);
    f[1][ATTACK] = 32;
    f[2] = init_normal_cancel_slice(34, 86);
    f[2][ATTACK] = 79;
    f[3] = init_normal_cancel_slice(48, 89);
    f[3][ATTACK] = 87;
    f
};
const SPECIAL: &str = "Charmed Cloudstrider";
fn a1_heal(s: &mut Sim, idx: usize) {
    if !s.mod_active(idx, "gaming-a1") {
        return;
    }
    let amount = s.char_max_hp(idx) * 0.015;
    s.heal(idx, idx, "Dance of Amity (A1)", amount, s.stat(idx, HEAL));
    s.queue_char_task(idx, Box::new(move |s| a1_heal(s, idx)), 12);
}
fn man_chai(s: &mut Sim, idx: usize) {
    if s.mod_active(idx, "gaming-man-chai") {
        return;
    }
    let delay = s.ivar(idx, "gaming-man-chai-delay");
    s.add_status(idx, "gaming-man-chai", delay, false);
    s.add_task(
        Box::new(move |s| {
            if s.active != idx {
                return;
            }
            s.reset_action_cooldown(idx, Action::Skill);
            s.delete_mod(idx, "gaming-man-chai");
            if s.chars[idx].cons >= 1 {
                let amount = s.char_max_hp(idx) * 0.15;
                s.heal(
                    idx,
                    idx,
                    "Bringer of Blessing (C1)",
                    amount,
                    s.stat(idx, HEAL),
                );
            }
        }),
        delay,
    );
}
fn special(s: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> ActionInfo {
    let delay = *params.get("man_chai_delay").unwrap_or(&0);
    s.set_var(
        idx,
        "gaming-man-chai-delay",
        if delay > 0 { delay } else { 92 } as f64,
    );
    let mut ai = AttackInfo::new(idx, SPECIAL, tag::PLUNGE, Element::Pyro);
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 150.0;
    ai.durability = 25.0;
    ai.mult = t::SKILL[char_talent(s, idx, 1)];
    ai.ignore_infusion = true;
    let cb: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if !s.mod_active(idx, "gaming-particle-icd") {
            s.add_status(idx, "gaming-particle-icd", 180, true);
            s.queue_particle("gaming", 2.0, Element::Pyro, s.chars[idx].particle_delay);
        }
        if s.chars[idx].ascension >= 1 && !s.mod_active(idx, "gaming-a1") {
            s.add_status(idx, "gaming-a1", 48, true);
            s.queue_char_task(idx, Box::new(move |s| a1_heal(s, idx)), 12);
        }
        if s.chars[idx].cons >= 4 && !s.mod_active(idx, "gaming-c4") {
            s.add_status(idx, "gaming-c4", 12, true);
            s.add_energy(idx, "gaming-c4", 2.0);
        }
    }));
    let pat = s.pat_circle_on_player(None, if s.chars[idx].cons >= 6 { 6.0 } else { 4.0 });
    s.queue_attack(ai, pat, 32, 32, vec![cb]);
    s.add_task(
        Box::new(move |s| {
            if s.mod_active(idx, "gaming-q") && s.chars[idx].hp_ratio > 0.5 {
                man_chai(s, idx);
            }
            let max = s.char_max_hp(idx);
            let current = s.current_hp(idx);
            if s.chars[idx].hp_ratio > 0.1 {
                let amount = (max * 0.15).min(current - 0.1 * max);
                s.drain_hp(idx, SPECIAL, amount);
            }
        }),
        33,
    );
    let mut f = init_abil_slice(99);
    f[ATTACK] = 52;
    f[SKILL] = 52;
    f[BURST] = 52;
    f[DASH] = 32;
    f[WALK] = 74;
    f[SWAP] = 69;
    ActionInfo::abil(f, 32, AnimState::PlungeAttack)
}
impl CharacterKit for GamingKit {
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        if s.chars[idx].ascension >= 4 {
            let stat: StatFn = Box::new(move |s, _| {
                if s.chars[idx].hp_ratio >= 0.5 {
                    return None;
                }
                let mut v = new_stats();
                v[HEAL] = 0.2;
                Some(v)
            });
            s.add_stat_mod(
                idx,
                "gaming-a4-heal-bonus",
                -1,
                false,
                HEAL,
                false,
                stat,
                None,
            );
            let atk: AttackFn = Box::new(move |s, _, ai, _, _| {
                if s.chars[idx].hp_ratio < 0.5 || ai.abil != SPECIAL {
                    return None;
                }
                let mut v = new_stats();
                v[DMG_P] = 0.2;
                Some(v)
            });
            s.add_attack_mod(idx, "gaming-a4-dmg-bonus", -1, false, atk);
        }
        if s.chars[idx].cons >= 6 {
            let atk: AttackFn = Box::new(|_, _, ai, _, _| {
                if ai.abil != SPECIAL {
                    return None;
                }
                let mut v = new_stats();
                v[CR] = 0.2;
                v[CD] = 0.4;
                Some(v)
            });
            s.add_attack_mod(idx, "gaming-c6", -1, false, atk);
        }
        if s.chars[idx].cons >= 2 {
            s.subscribe(EV_HEAL, "gaming-c2", move |s, e| {
                let Event::Heal {
                    requested_target, overheal, ..
                } = e
                else {
                    return;
                };
                if *requested_target != Some(idx) || *overheal <= 0.0 {
                    return;
                }
                let a: StatFn = Box::new(|_, _| {
                    let mut v = new_stats();
                    v[ATKP] = 0.2;
                    Some(v)
                });
                s.add_stat_mod(idx, "gaming-c2", 300, true, ATKP, false, a, None);
            });
        }
        s.subscribe(EV_CHARACTER_SWAP, "gaming-exit", move |s, e| {
            if let Event::CharacterSwap { prev, .. } = e {
                if *prev == idx && s.mod_active(idx, "gaming-q") {
                    s.delete_mod(idx, "gaming-q");
                }
            }
        });
        Ok(())
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn action(
        &mut self,
        s: &mut Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = s.chars[idx].normal_counter as usize;
                let hit = [25, 18, 34, 48][n];
                let mut ai =
                    AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.strike_type = StrikeType::Blunt;
                ai.durability = 25.0;
                ai.poise_dmg = [
                    112.13300323486328,
                    105.6989974975586,
                    142.60800170898438,
                    171.09500122070312,
                ][n];
                ai.mult = t::ATTACK[n][char_talent(s, idx, 0)];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = [6.0, 5.4, 7.2, 7.2][n];
                ai.can_be_defense_halted = true;
                let offset = Some(Point::new(0.0, [1.0, 1.0, -1.7, 2.0][n]));
                let pat = if n == 2 {
                    s.pat_box_on_player(offset, 2.5, 4.0)
                } else {
                    s.pat_circle_fan_on_player(offset, 2.0, if n == 1 { 270.0 } else { 360.0 })
                };
                s.queue_attack(ai, pat, hit, hit, Vec::new());
                let info = normal_attack_info(s, idx, &FRAMES, n, hit);
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Skill => {
                s.set_cd_with_delay(idx, Action::Skill, 360, 4);
                let mut f = init_abil_slice(64);
                f[LOW_PLUNGE] = 23;
                f[HIGH_PLUNGE] = 23;
                f[JUMP] = 63;
                f[WALK] = 62;
                f[SWAP] = 63;
                Ok(ActionInfo::abil(f, 23, AnimState::Skill))
            }
            Action::LowPlunge | Action::HighPlunge => {
                if s.last_action.kind == Action::Skill {
                    return Ok(special(s, idx, params));
                }
                if s.airborne != AirborneSource::Xianyun {
                    return Err(format!("{} can only be used while airborne", action.name()));
                }
                let high = action == Action::HighPlunge;
                let talent = char_talent(s, idx, 0);
                if *params.get("collision").unwrap_or(&0) > 0 {
                    let mut ai =
                        AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
                    ai.strike_type = StrikeType::Slash;
                    ai.mult = t::COLLISION[talent];
                    let pat = s.pat_circle_on_player(None, 1.0);
                    s.queue_attack(ai, pat, 37, 37, Vec::new());
                }
                let hit = if high { 46 } else { 43 };
                let mut ai = AttackInfo::new(
                    idx,
                    if high { "High Plunge" } else { "Low Plunge" },
                    tag::PLUNGE,
                    Element::Physical,
                );
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = if high { 200.0 } else { 150.0 };
                ai.durability = 25.0;
                ai.mult = if high {
                    t::HIGHPLUNGE[talent]
                } else {
                    t::LOWPLUNGE[talent]
                };
                let pat = s
                    .pat_circle_on_player(Some(Point::new(0.0, 1.0)), if high { 5.0 } else { 3.0 });
                s.queue_attack(ai, pat, hit, hit, Vec::new());
                let mut f = init_abil_slice(if high { 87 } else { 84 });
                f[ATTACK] = if high { 58 } else { 56 };
                f[SKILL] = if high { 57 } else { 56 };
                f[BURST] = if high { 57 } else { 56 };
                f[DASH] = hit;
                if high {
                    f[WALK] = 86
                };
                f[SWAP] = if high { 69 } else { 67 };
                Ok(ActionInfo::abil(f, hit, AnimState::PlungeAttack))
            }
            Action::Burst => {
                let delay = *params.get("man_chai_delay").unwrap_or(&0);
                s.set_var(
                    idx,
                    "gaming-man-chai-delay",
                    if delay > 0 { delay } else { 100 } as f64,
                );
                s.add_task(
                    Box::new(move |s| {
                        s.add_status(idx, "gaming-q", 720, true);
                        let amount = s.char_max_hp(idx) * 0.3;
                        s.heal(idx, idx, "Suanni's Gilded Dance", amount, s.stat(idx, HEAL));
                    }),
                    36,
                );
                s.add_task(Box::new(move |s| man_chai(s, idx)), 61);
                let mut ai = AttackInfo::new(
                    idx,
                    "Suanni's Gilded Dance",
                    tag::ELEMENTAL_BURST,
                    Element::Pyro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.durability = 25.0;
                ai.mult = t::BURST[char_talent(s, idx, 2)];
                let pat = s.pat_circle_on_player(None, 5.0);
                s.queue_attack(ai, pat, 60, 60, Vec::new());
                s.set_cd(idx, Action::Burst, 900);
                s.consume_energy(idx, 7);
                let mut f = init_abil_slice(77);
                f[ATTACK] = 63;
                f[SKILL] = 63;
                f[DASH] = 66;
                f[JUMP] = 65;
                f[WALK] = 63;
                Ok(ActionInfo::abil(f, 63, AnimState::Burst))
            }
            Action::Dash => Ok(s.default_dash(idx, params)),
            Action::Jump => Ok(s.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
