use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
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
const SHIELD_KEY: &str = "lanyan-shield";
const BURST_HITMARKS: [i32; 3] = [30, 46, 51];

fn gen_shield(sim: &mut Sim, idx: usize, ele: Element) {
    let talent = char_talent(sim, idx, 1);
    let hp = T::SHIELDAMT[talent] * total_atk(sim, idx) + T::SHIELDFLAT[talent];
    sim.add_shield(idx, shield_type::LANYAN_SHIELD, SHIELD_KEY, -1, hp, 750, ele);
}

fn absorb_a1(sim: &Sim, idx: usize) -> Element {
    if sim.chars[idx].ascension < 1 {
        return Element::Anemo;
    }
    let pat = sim.pat_circle_on_player(None, 4.0);
    for ele in [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo] {
        for e in &sim.enemies {
            if e.alive && pat.target_in_shape(e.pos, e.radius) && e.has_aura(ele) {
                return ele;
            }
        }
    }
    Element::Anemo
}

impl CharacterKit for LanyanKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "particle_gen", 0.0);
        sim.set_var(idx, "absorbed", Element::Anemo as i32 as f64);
        if sim.chars[idx].cons >= 6 {
            sim.chars[idx].cooldowns[Action::Skill.index()].max_charges = 2;
            sim.chars[idx].cooldowns[Action::Skill.index()].charges = 2;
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
                    let ap = sim.pat_circle_player_to_primary(1.0);
                    sim.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, ATTACK_CQA[nc]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                if sim.mod_active(idx, LEAP_BACK_STATUS) {
                    sim.delete_mod(idx, LEAP_BACK_STATUS);
                    let talent = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(idx, "Feathermoon Ring", tag::ELEMENTAL_ART, Element::Anemo);
                    ai.icd_tag = icd_tag::ELEMENTAL_ART;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.mult = T::RING[talent];
                    if sim.chars[idx].ascension >= 4 {
                        ai.flat_dmg = sim.stat(idx, EM) * 3.09;
                    }
                    let pcb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                        if !cb.target_is_enemy || sim.ivar(idx, "particle_gen") != 0 {
                            return;
                        }
                        sim.set_var(idx, "particle_gen", 1.0);
                        let delay = sim.chars[idx].particle_delay;
                        sim.queue_particle("lanyan", 3.0, Element::Anemo, delay);
                    }));
                    let ap = sim.pat_circle_player_to_primary(1.5);
                    for i in 0..3 {
                        sim.queue_attack(ai.clone(), ap.clone(), 16 + i * 8, 16 + i * 8, vec![pcb.clone()]);
                    }
                    let mut fr = init_abil_slice(40);
                    fr[DASH] = 28;
                    fr[JUMP] = 28;
                    fr[SWAP] = 35;
                    return Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill));
                }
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
            other => make_ability(other),
        }
    }
}
