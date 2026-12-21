use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::jean as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct JeanKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(13, 25);
    t[0][ATTACK] = 22;
    t[1] = init_normal_cancel_slice(6, 20);
    t[1][ATTACK] = 14;
    t[2] = init_normal_cancel_slice(17, 31);
    t[2][ATTACK] = 28;
    t[3] = init_normal_cancel_slice(37, 49);
    t[3][ATTACK] = 44;
    t[4] = init_normal_cancel_slice(25, 68);
    t
};
const ATTACK_HITMARKS: [i32; 5] = [13, 6, 17, 37, 25];
const ATTACK_HITLAG: [f64; 5] = [0.03, 0.03, 0.06, 0.06, 0.1];
const ATTACK_RADIUS: [f64; 5] = [1.5, 2.2, 2.8, 1.6, 1.6];
const ATTACK_OFFSETS: [f64; 5] = [1.5, -0.5, -1.0, 0.6, 0.6];
const ATTACK_FAN: [f64; 5] = [360.0, 150.0, 30.0, 360.0, 360.0];

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(57);
    t[BURST] = 56;
    t[DASH] = 36;
    t[JUMP] = 36;
    t[SWAP] = 39;
    t
};
const CHARGE_HITMARK: i32 = 36;

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(46);
    t[DASH] = 28;
    t[JUMP] = 28;
    t[SWAP] = 45;
    t
};
const SKILL_HITMARK: i32 = 21;
const BASE_PARTICLE_ICD_KEY: &str = "jean-base-particle-icd";
const EXTRA_PARTICLE_ICD_KEY: &str = "jean-extra-particle-icd";

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(90);
    t[ATTACK] = 88;
    t[SKILL] = 89;
    t[SWAP] = 88;
    t
};
const BURST_START: i32 = 40;
const BURST_KEY: &str = "jean-q";

fn base_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, BASE_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, BASE_PARTICLE_ICD_KEY, (0.3 * 60.0) as i32, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("jean", 2.0, Element::Anemo, delay);
    }))
}

fn extra_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, EXTRA_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, EXTRA_PARTICLE_ICD_KEY, 1 * 60, true);
        if sim.rng.float64() < 0.67 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("jean", 1.0, Element::Anemo, delay);
        }
    }))
}

// A1: Normal Attack hits have a 50% chance to heal all party members for 15% of Jean's ATK.
// The heal reads the attack snapshot (taken at the hitmark), which equals Jean's stats at
// the frame the hit lands.
fn a1_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        if sim.rng.float64() < 0.5 {
            let atk = sim.trace_stats_collect(idx).0[ATK];
            let bonus = sim.stat(idx, HEAL);
            sim.heal_all(idx, "Wind Companion", atk * 0.15, bonus);
        }
    }))
}

// A4: Dandelion Breeze regenerates 20% of its Energy (80 * 0.2 = 16).
fn a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    sim.add_energy(idx, "jean-a4", 16.0);
}

// C2: picking up an Elemental Orb/Particle while Jean is active grants 15% ATK SPD to the
// whole party for 15s.
fn setup_c2(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    sim.subscribe(EV_PARTICLE_RECEIVED, "jean-c2", move |sim, _ev| {
        if sim.active != idx {
            return;
        }
        for ci in 0..sim.chars.len() {
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[ATK_SPD] = 0.15;
                Some(st)
            });
            sim.add_stat_mod(ci, "jean-c2", 900, true, ATK_SPD, false, amount, None);
        }
    });
}

// C4: opponents inside the field have their Anemo RES decreased by 40% for 1.2s.
fn c4(sim: &mut Sim, area: &AttackPattern) {
    for e in sim.enemies_within_area(area) {
        sim.add_enemy_resist_mod(e, "jean-c4", Element::Anemo, -0.4, 72, true);
    }
}

#[allow(clippy::too_many_arguments)]
fn burst_tick(
    sim: &mut Sim,
    idx: usize,
    area: AttackPattern,
    heal_dot: f64,
    hpplus: f64,
    self_swirl: AttackInfo,
) {
    if sim.player_in_shape(&area) {
        let active = sim.active;
        sim.heal(idx, active, "Dandelion Field", heal_dot, hpplus);
        // Go swirls the player's own aura; the prototype has no player aura so the
        // reaction is a no-op there.
        let _ = self_swirl;
    }
    if sim.chars[idx].cons >= 4 {
        c4(sim, &area);
    }
}

impl CharacterKit for JeanKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        setup_c2(sim, idx);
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
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
                ai.can_be_defense_halted = true;
                ai.mult = T::AUTO[n][talent];
                let ap = sim.pat_circle_fan_on_player(
                    Some(Point::new(0.0, ATTACK_OFFSETS[n])),
                    ATTACK_RADIUS[n],
                    ATTACK_FAN[n],
                );
                let cbs = if sim.chars[idx].ascension >= 1 { vec![a1_cb(idx)] } else { Vec::new() };
                sim.queue_attack(ai, ap, ATTACK_HITMARKS[n], ATTACK_HITMARKS[n], cbs);
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, ATTACK_HITMARKS[n]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                let ap = sim.pat_circle_fan_on_player(Some(Point::new(0.0, 1.0)), 1.8, 160.0);
                sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let hold = (*params.get("hold").unwrap_or(&0)).min(300);
                let hitmark = SKILL_HITMARK + hold;
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Gale Blade", tag::ELEMENTAL_ART, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::SKILL[talent];
                let mut snap = snap_for(sim, idx, &mut ai);
                if sim.chars[idx].cons >= 1 && params.get("hold").copied().unwrap_or(0) >= 60 {
                    // C1: holding for more than 1s adds 40% DMG to the skill.
                    let mut st = new_stats();
                    st[DMG_P] = 0.4;
                    snap.stats[DMG_P] += 0.4;
                    snap.trace_stats("skill-snapshot", "skill", &st);
                }
                let ap = sim.pat_box_on_player(None, 4.0, 4.1);
                sim.queue_attack_with_snap(
                    ai,
                    snap,
                    ap,
                    hitmark,
                    vec![base_particle_cb(idx), extra_particle_cb(idx)],
                );
                sim.set_cd_with_delay(idx, Action::Skill, 360, hitmark - 2);
                Ok(ActionInfo::abil_offset(SKILL_FRAMES, hold, SKILL_FRAMES[DASH] + hold, AnimState::Skill))
            }
            Action::Burst => {
                let enter = (*params.get("enter").unwrap_or(&0)).max(1);
                let delay = match params.get("enter_delay") {
                    Some(d) => *d,
                    None => 600 / enter,
                };
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Dandelion Breeze", tag::ELEMENTAL_BURST, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::BURST[talent];
                let snap = snap_for(sim, idx, &mut ai);

                // initial hit at 15f after burst start
                let ap = sim.pat_circle_on_player(None, 6.0);
                sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap, BURST_START + 15, Vec::new());

                // field status
                sim.add_core_status(BURST_KEY, 600 + BURST_START);

                // In/Out damage while the field is up
                let mut ai_inout = ai.clone();
                ai_inout.abil = "Dandelion Breeze (In/Out)".to_string();
                ai_inout.mult = T::BURSTENTER[talent];
                let ap_primary = sim.pat_circle_on_enemy(sim.primary_enemy_idx(), 6.0);
                for i in 0..enter {
                    sim.queue_attack_with_snap(
                        ai_inout.clone(),
                        snap.clone(),
                        ap_primary.clone(),
                        BURST_START + i * delay,
                        Vec::new(),
                    );
                }
                sim.queue_attack_with_snap(ai_inout, snap.clone(), ap_primary, 600 + BURST_START, Vec::new());

                // heal on burst start
                let hpplus = snap.stats[HEAL];
                let atk = stats_total_atk(&snap.stats);
                let heal = T::BURSTINITIALHEALFLAT[talent] + atk * T::BURSTINITIALHEALPER[talent];
                let heal_dot = T::BURSTDOTHEALFLAT[talent] + atk * T::BURSTDOTHEALPER[talent];
                sim.add_task(
                    Box::new(move |sim| {
                        sim.heal_all(idx, "Dandelion Breeze", heal, hpplus);
                    }),
                    BURST_START,
                );

                let burst_area = sim.pat_circle_on_player(None, 6.0);
                let self_swirl = AttackInfo::new(idx, "Dandelion Breeze (Self Swirl)", tag::NONE, Element::Anemo);
                let mut self_swirl = self_swirl;
                self_swirl.durability = 25.0;
                // C4 also applies once right before burst start
                if sim.chars[idx].cons >= 4 {
                    let area = burst_area.clone();
                    sim.add_task(Box::new(move |sim| c4(sim, &area)), BURST_START - 1);
                }
                // field ticks: heal the active character and swirl; ~10.6s, first tick at 100
                let mut i = 100;
                while i <= 600 + BURST_START {
                    let area = burst_area.clone();
                    let heal_dot = heal_dot;
                    let hpplus = hpplus;
                    let swirl = self_swirl.clone();
                    sim.add_task(
                        Box::new(move |sim| burst_tick(sim, idx, area, heal_dot, hpplus, swirl)),
                        i,
                    );
                    i += 60;
                }
                sim.consume_energy(idx, 41);
                sim.set_cd_with_delay(idx, Action::Burst, 1200, 38);
                sim.add_task(Box::new(move |sim| a4(sim, idx)), BURST_START + 1);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
