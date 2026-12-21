use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::gaming as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct GamingKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(25, 39);
    t[0][ATTACK] = 30;
    t[1] = init_normal_cancel_slice(18, 46);
    t[1][ATTACK] = 32;
    t[2] = init_normal_cancel_slice(34, 86);
    t[2][ATTACK] = 79;
    t[3] = init_normal_cancel_slice(48, 89);
    t[3][ATTACK] = 87;
    t
};
const ATTACK_HITMARKS: [i32; 4] = [25, 18, 34, 48];
const ATTACK_HALT: [f64; 4] = [0.10, 0.09, 0.12, 0.12];
const ATTACK_POISE: [f64; 4] = [112.13300323486328, 105.6989974975586, 142.60800170898438, 171.09500122070312];
const ATTACK_OFFSETS: [f64; 4] = [1.0, 1.0, -1.7, 2.0];
const ATTACK_FAN: [f64; 4] = [360.0, 270.0, 360.0, 360.0];

const SKILL_CD: i32 = 360;
const SKILL_CD_START: i32 = 4;
const BURST_KEY: &str = "gaming-q";
const BURST_START: i32 = 36;
const BURST_DURATION: i32 = 720;
const BURST_HITMARK: i32 = 60;
const BURST_CD: i32 = 900;
const BURST_ENERGY_FRAME: i32 = 7;
const MAN_CHAI_KEY: &str = "gaming-man-chai";
const SPECIAL_PLUNGE_HITMARK: i32 = 32;
const PARTICLE_ICD_KEY: &str = "gaming-particle-icd";

fn queue_man_chai(sim: &mut Sim, idx: usize, walk_back: i32) {
    if sim.mod_active(idx, MAN_CHAI_KEY) {
        return;
    }
    sim.add_status(idx, MAN_CHAI_KEY, walk_back, false);
    sim.add_task(
        Box::new(move |sim| {
            if sim.active != idx {
                return;
            }
            sim.reset_action_cooldown(idx, Action::Skill);
            sim.delete_mod(idx, MAN_CHAI_KEY);
            if sim.chars[idx].cons >= 1 {
                let bonus = sim.stat(idx, HEAL);
                sim.heal(idx, idx, "Bringer of Blessing", sim.char_max_hp(idx) * 0.15, bonus);
            }
        }),
        walk_back,
    );
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 180, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("gaming", 2.0, Element::Pyro, delay);
    }))
}

fn special_plunge(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> ActionInfo {
    let walk_back = *params.get("man_chai_delay").unwrap_or(&92);
    let walk_back = if walk_back > 0 { walk_back } else { 92 };
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Charmed Cloudstrider", tag::PLUNGE, Element::Pyro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 150.0;
    ai.durability = 25.0;
    ai.mult = T::SKILL[talent];
    ai.ignore_infusion = true;
    let r = if sim.chars[idx].cons >= 6 { 6.0 } else { 5.0 };
    let ap = sim.pat_circle_on_player(None, r);
    sim.queue_attack(ai, ap, SPECIAL_PLUNGE_HITMARK, SPECIAL_PLUNGE_HITMARK, vec![particle_cb(idx)]);
    sim.add_task(
        Box::new(move |sim| {
            if sim.mod_active(idx, BURST_KEY) && sim.chars[idx].hp_ratio > 0.5 {
                queue_man_chai(sim, idx, walk_back);
            }
            if sim.chars[idx].hp_ratio > 0.1 {
                sim.drain_hp_ratio(idx, 0.15, 0.1);
            }
        }),
        SPECIAL_PLUNGE_HITMARK + 1,
    );
    let mut fr = init_abil_slice(99);
    fr[ATTACK] = 52;
    fr[SKILL] = 52;
    fr[BURST] = 52;
    fr[DASH] = SPECIAL_PLUNGE_HITMARK;
    fr[WALK] = 74;
    fr[SWAP] = 69;
    ActionInfo::abil(fr, fr[DASH], AnimState::PlungeAttack)
}

impl CharacterKit for GamingKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.subscribe(EV_CHARACTER_SWAP, &format!("gaming-exit-{idx}"), move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx {
                    sim.delete_mod(idx, BURST_KEY);
                }
            }
        });
        if sim.chars[idx].ascension >= 4 {
            let f: AttackFn = Box::new(move |sim, actor, ai, _, _| {
                if ai.attack_tag == tag::PLUNGE && sim.chars[actor].hp_ratio >= 0.5 {
                    let mut st = new_stats();
                    st[DMG_P] = 0.2;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "gaming-a4", -1, false, f);
        }
        if sim.chars[idx].cons >= 6 {
            let f: AttackFn = Box::new(|_, _, ai, _, _| {
                if ai.abil == "Charmed Cloudstrider" {
                    let mut st = new_stats();
                    st[CR] = 0.2;
                    st[CD] = 0.4;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "gaming-c6", -1, false, f);
        }
        Ok(())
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
            Action::Attack => {
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE[nc];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HALT[nc] * 60.0;
                ai.can_be_defense_halted = true;
                let ap = if nc == 2 {
                    sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 2.5, 4.0)
                } else {
                    sim.pat_circle_fan_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 2.0, ATTACK_FAN[nc])
                };
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, ap, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::LowPlunge | Action::HighPlunge => {
                if sim.last_action.kind == Action::Skill {
                    return Ok(special_plunge(sim, idx, params));
                }
                let high = action == Action::HighPlunge;
                let talent = char_talent(sim, idx, 0);
                let (abil, mult, hm, poise, r, len) = if high {
                    ("High Plunge", T::HIGHPLUNGE[talent], 46, 200.0, 5.0, 87)
                } else {
                    ("Low Plunge", T::LOWPLUNGE[talent], 43, 150.0, 3.0, 84)
                };
                if *params.get("collision").unwrap_or(&0) > 0 {
                    let mut col = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
                    col.icd_tag = icd_tag::NONE;
                    col.icd_group = icd_group::DEFAULT;
                    col.strike_type = StrikeType::Slash;
                    col.mult = T::COLLISION[talent];
                    let ap = sim.pat_circle_on_player(None, 1.0);
                    sim.queue_attack(col, ap, 37, 37, Vec::new());
                }
                let mut ai = AttackInfo::new(idx, abil, tag::PLUNGE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = poise;
                ai.durability = 25.0;
                ai.mult = mult;
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), r);
                sim.queue_attack(ai, ap, hm, hm, Vec::new());
                let mut fr = init_abil_slice(len);
                fr[ATTACK] = if high { 58 } else { 56 };
                fr[SKILL] = if high { 57 } else { 56 };
                fr[BURST] = if high { 57 } else { 56 };
                fr[DASH] = hm;
                fr[SWAP] = if high { 69 } else { 67 };
                Ok(ActionInfo::abil(fr, hm, AnimState::PlungeAttack))
            }
            Action::Skill => {
                sim.set_cd_with_delay(idx, Action::Skill, SKILL_CD, SKILL_CD_START);
                let mut fr = init_abil_slice(64);
                fr[LOW_PLUNGE] = 23;
                fr[HIGH_PLUNGE] = 23;
                fr[JUMP] = 63;
                fr[WALK] = 62;
                fr[SWAP] = 63;
                Ok(ActionInfo::abil(fr, 23, AnimState::Skill))
            }
            Action::Burst => {
                let wb = *params.get("man_chai_delay").unwrap_or(&100);
                let wb = if wb > 0 { wb } else { 100 };
                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_status(idx, BURST_KEY, BURST_DURATION, true);
                        let bonus = sim.stat(idx, HEAL);
                        sim.heal(idx, idx, "Suanni's Gilded Dance", sim.char_max_hp(idx) * 0.3, bonus);
                    }),
                    BURST_START,
                );
                sim.add_task(Box::new(move |sim| queue_man_chai(sim, idx, wb)), BURST_HITMARK + 1);
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Suanni's Gilded Dance", tag::ELEMENTAL_BURST, Element::Pyro);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let ap = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());
                sim.set_cd(idx, Action::Burst, BURST_CD);
                sim.consume_energy(idx, BURST_ENERGY_FRAME);
                let mut fr = init_abil_slice(77);
                fr[ATTACK] = 63;
                fr[SKILL] = 63;
                fr[DASH] = 66;
                fr[JUMP] = 65;
                fr[WALK] = 63;
                Ok(ActionInfo::abil(fr, 63, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
