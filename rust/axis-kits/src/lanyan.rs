use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::lanyan as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct LanyanKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(11, 30);
    t[0][ATTACK] = 20;
    t[0][CHARGE] = 21;
    t[1] = init_normal_cancel_slice(37, 46);
    t[1][CHARGE] = 30;
    t[1][WALK] = 45;
    t[2] = init_normal_cancel_slice(21, 53);
    t[2][CHARGE] = 37;
    t[2][WALK] = 47;
    t[3] = init_normal_cancel_slice(40, 63);
    t[3][CHARGE] = 50;
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[11], &[17, 37], &[15, 21], &[40]];
const ATTACK_CQA: [i32; 4] = [11, 30, 21, 40];
const ATTACK_HALT: [&[f64]; 4] = [&[0.03], &[0.03, 0.0], &[0.03, 0.0], &[0.06]];
const ATTACK_DEF_HALT: [&[bool]; 4] = [&[true], &[true, true], &[false, false], &[true]];

const LEAP_BACK_STATUS: &str = "leap-back";
const LEAP_BACK_DUR: i32 = 66;
const HIT_GEN_SHIELD: i32 = 11;
const MISS_GEN_SHIELD: i32 = 15;
const DETECT_HITMARK: i32 = 7;
const SHIELD_KEY: &str = "Swallow-Wisp Pinion Dance (Shield)";
const BURST_HITMARKS: [i32; 3] = [30, 46, 51];

fn gen_shield(sim: &mut Sim, idx: usize, ele: Element) {
    let talent = char_talent(sim, idx, 1);
    let hp = T::SHIELDAMT[talent] * total_atk(sim, idx) + T::SHIELDFLAT[talent];
    sim.add_shield(idx, shield_type::LANYAN_SHIELD, SHIELD_KEY, -1, hp, 750, ele);
}

/// C2: normal attacks restore 40% of the shield while it is up.
fn restore_shield(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 1);
    let max = T::SHIELDAMT[talent] * total_atk(sim, idx) + T::SHIELDFLAT[talent];
    if let Some(mut shield) = sim.shield_of_type(shield_type::LANYAN_SHIELD).cloned() {
        shield.hp = (max * 0.4 + shield.hp).min(max);
        sim.add_typed_shield(shield);
    }
}

/// Rings fly from enemy to enemy; with C1 a second volley follows the first.
fn rings(sim: &mut Sim, idx: usize, name: &str, hitmarks: [i32; 3], absorbed: Element) {
    let mut ai = attack_info(idx, name, tag::ELEMENTAL_ART, Element::Anemo, T::RING[char_talent(sim, idx, 1)]);
    ai.icd_tag = icd_tag::LANYAN_RING_ATTACK;
    ai.icd_group = icd_group::LANYAN_RING_ATTACK;
    hitlag(&mut ai, 0.0, 0.01, true);
    if sim.chars[idx].ascension >= 4 {
        ai.flat_dmg = sim.stat(idx, EM) * 3.09;
    }
    let particles: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.ivar(idx, "particle_gen") != 0 {
            return;
        }
        sim.set_var(idx, "particle_gen", 1.0);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("lanyan", 3.0, Element::Anemo, delay);
    }));
    let mut target = sim.primary_target();
    for hitmark in hitmarks {
        let ap = AttackPattern::single_target(sim.enemies[target].key);
        sim.queue_attack(ai.clone(), ap.clone(), hitmark, hitmark, vec![particles.clone()]);
        if sim.chars[idx].ascension >= 1 && absorbed != Element::Anemo {
            let mut mixed = ai.clone();
            mixed.abil = format!("{name} ({})", absorbed.name());
            mixed.icd_tag = icd_tag::LANYAN_RING_ATTACK_MIX;
            mixed.icd_group = icd_group::LANYAN_RING_ATTACK_MIX;
            mixed.element = absorbed;
            mixed.mult *= 0.5;
            sim.queue_attack(mixed, ap, hitmark, hitmark, vec![particles.clone()]);
        }
        let area = pat_circle_on_pos(sim.enemies[target].pos, 8.0);
        let near: Vec<usize> = sim.enemies_within_area(&area).into_iter().filter(|e| *e != target).collect();
        if !near.is_empty() {
            target = near[sim.rng.intn(near.len() as i32) as usize];
        }
    }
}

fn absorb_a1(sim: &mut Sim, idx: usize) -> Element {
    if sim.chars[idx].ascension < 1 {
        return Element::Anemo;
    }
    let pat = sim.pat_circle_on_player(None, 4.0);
    sim.absorb_check(idx, &pat, &[Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo]).unwrap_or(Element::Anemo)
}

impl CharacterKit for LanyanKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "particle_gen", 0.0);
        sim.set_var(idx, "absorbed", Element::Anemo as i32 as f64);
        if sim.chars[idx].cons >= 2 {
            sim.enemy_hit_hooks.push(Rc::new(RefCell::new(move |sim: &mut Sim, ae: &mut AttackEvent, _: usize| {
                if sim.shield_of_type(shield_type::LANYAN_SHIELD).is_some()
                    && ae.info.actor_index == sim.active
                    && ae.info.attack_tag == tag::NORMAL
                    && !sim.mod_active(idx, "lanyan-c2-icd")
                {
                    sim.add_status(idx, "lanyan-c2-icd", 120, true);
                    restore_shield(sim, idx);
                }
            })));
        }
        if sim.chars[idx].cons >= 6 {
            sim.set_num_charges(idx, Action::Skill, 2);
        }
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, LEAP_BACK_STATUS) {
            return Some((true, Failure::NoFailure));
        }
        None
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack | Action::Skill if sim.mod_active(idx, LEAP_BACK_STATUS) => {
                sim.delete_mod(idx, LEAP_BACK_STATUS);
                let stored = sim.ivar(idx, "absorbed");
                let absorbed = [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo]
                    .into_iter()
                    .find(|e| *e as i32 == stored)
                    .unwrap_or(Element::Anemo);
                rings(sim, idx, "Feathermoon Ring", [38, 62, 85], absorbed);
                if sim.chars[idx].cons >= 1 && sim.chars[idx].ascension >= 1 && absorbed != Element::Anemo {
                    rings(sim, idx, "Feathermoon Ring (C1)", [38, 64, 90], absorbed);
                }
                let fr = abil_frames(41, [(ATTACK, 37), (BURST, 39), (DASH, 38), (JUMP, 39)]);
                Ok(ActionInfo::abil(fr, 37, AnimState::Skill))
            }
            Action::Attack => {
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hms = ATTACK_HITMARKS[nc];
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Anemo);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    if ai.hitlag_halt_frames > 0.0 {
                        ai.hitlag_factor = 0.01;
                    }
                    let ap = match nc {
                        0 => sim.pat_box_on_player(Some(Point::new(0.0, -0.2)), 2.2, 3.0),
                        1 => sim.pat_box_on_player(Some(Point::new(0.0, -0.2)), 2.3, 3.0),
                        2 => sim.pat_circle_on_player(Some(Point::new(0.0, 0.3)), 2.2),
                        _ => sim.pat_circle_fan_on_player(Some(Point::new(0.0, 0.5)), 2.4, 240.0),
                    };
                    sim.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, ATTACK_CQA[nc]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let hold = (*params.get("hold").unwrap_or(&0)).clamp(0, 610);
                sim.set_var(idx, "particle_gen", 0.0);
                sim.set_var(idx, "absorbed", Element::Anemo as i32 as f64);
                sim.delete_mod(idx, LEAP_BACK_STATUS);
                let mut ai = AttackInfo::new(idx, "Swallow-Wisp Pinion Dance: Detect", tag::NONE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                let ap = sim.pat_box_on_player(None, 0.1, 5.0);
                let done = Rc::new(Cell::new(false));
                let leap_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if done.get() || !cb.target_is_enemy {
                        return;
                    }
                    done.set(true);
                    sim.add_status(idx, LEAP_BACK_STATUS, LEAP_BACK_DUR, true);
                    let ele = absorb_a1(sim, idx);
                    sim.set_var(idx, "absorbed", ele as i32 as f64);
                    sim.add_task(Box::new(move |sim| gen_shield(sim, idx, ele)), HIT_GEN_SHIELD);
                }));
                sim.queue_attack(ai, ap, DETECT_HITMARK + hold, DETECT_HITMARK + hold, vec![leap_cb]);
                sim.add_task(
                    Box::new(move |sim| {
                        if !sim.shield_active(SHIELD_KEY) {
                            gen_shield(sim, idx, Element::Anemo);
                        }
                    }),
                    DETECT_HITMARK + hold + MISS_GEN_SHIELD,
                );
                sim.set_cd_with_delay(idx, Action::Skill, 960, 4 + hold);
                let mut fr = init_abil_slice(49 + hold);
                fr[ATTACK] = 45 + hold;
                fr[BURST] = 46 + hold;
                fr[DASH] = 47 + hold;
                fr[JUMP] = 47 + hold;
                let mut fr_hit = init_abil_slice(80 + hold);
                fr_hit[ATTACK] = 33 + hold;
                fr_hit[SKILL] = 33 + hold;
                fr_hit[BURST] = 79 + hold;
                fr_hit[DASH] = 77 + hold;
                fr_hit[JUMP] = 79 + hold;
                Ok(ActionInfo {
                    frames: Frames::AbilStatus {
                        active: fr_hit,
                        inactive: fr,
                        char_idx: idx,
                        status: LEAP_BACK_STATUS,
                    },
                    animation_length: 80 + hold,
                    can_queue_after: DETECT_HITMARK + hold,
                    state: AnimState::Skill,
                    queued: Vec::new(),
                    paused_char: None,
                })
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Lustrous Moonrise", tag::ELEMENTAL_BURST, Element::Anemo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::BURST[talent];
                if sim.chars[idx].ascension >= 4 {
                    ai.flat_dmg = sim.stat(idx, EM) * 7.74;
                }
                let primary = sim.primary_enemy_idx();
                let ap = sim.pat_circle_on_enemy(primary, 6.0);
                for &hm in &BURST_HITMARKS {
                    sim.queue_attack(ai.clone(), ap.clone(), hm, hm, Vec::new());
                }
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 4);
                if sim.chars[idx].cons >= 4 {
                    let n = sim.chars.len();
                    for ch in 0..n {
                        let f: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[EM] = 60.0;
                            Some(st)
                        });
                        sim.add_stat_mod(ch, "lanyan-c4", 720, true, EM, false, f, None);
                    }
                }
                let mut fr = init_abil_slice(100);
                fr[ATTACK] = 75;
                fr[SKILL] = 75;
                fr[DASH] = 72;
                fr[SWAP] = 75;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Burst))
            }
            Action::Charge => {
                let mut ai = attack_info(idx, "Charged Attack", tag::EXTRA, Element::Anemo, T::CHARGE[char_talent(sim, idx, 0)]);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.is_deployable = true;
                for hitmark in [42, 49, 56] {
                    let ap = sim.pat_circle_player_to_primary(2.5);
                    sim.queue_attack(ai.clone(), ap, hitmark, hitmark, Vec::new());
                }
                Ok(ActionInfo::abil(abil_frames(70, [(ATTACK, 41), (SKILL, 44), (BURST, 44), (DASH, 59), (WALK, 59), (SWAP, 45)]), 41, AnimState::ChargeAttack))
            }
            other => make_ability(other),
        }
    }
}
