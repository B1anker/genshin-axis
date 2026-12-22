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

const ATTACK_HITMARKS: [i32; 5] = [13, 6, 17, 37, 25];
const ATTACK_HITLAG_HALT_FRAME: [f64; 5] = [0.03, 0.03, 0.06, 0.06, 0.1];
const ATTACK_RADIUS: [f64; 5] = [1.5, 2.2, 2.8, 1.6, 1.6];
const ATTACK_OFFSETS: [f64; 5] = [1.5, -0.5, -1.0, 0.6, 0.6];
const ATTACK_FAN_ANGLES: [f64; 5] = [360.0, 150.0, 30.0, 360.0, 360.0];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 25);
    t[0][ATTACK] = 22;
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 20);
    t[1][ATTACK] = 14;
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 31);
    t[2][ATTACK] = 28;
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 49);
    t[3][ATTACK] = 44;
    t[4] = init_normal_cancel_slice(ATTACK_HITMARKS[4], 68);
    t
};

const CHARGE_HITMARK: i32 = 36;
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(57);
    f[BURST] = 56;
    f[DASH] = CHARGE_HITMARK;
    f[JUMP] = CHARGE_HITMARK;
    f[SWAP] = 39;
    f
};

const SKILL_HITMARK: i32 = 21;
const BASE_PARTICLE_ICD_KEY: &str = "jean-base-particle-icd";
const EXTRA_PARTICLE_ICD_KEY: &str = "jean-extra-particle-icd";
const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(46);
    f[DASH] = 28;
    f[JUMP] = 28;
    f[SWAP] = 45;
    f
};

const BURST_START: i32 = 40;
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(90);
    f[ATTACK] = 88;
    f[SKILL] = 89;
    f[SWAP] = 88;
    f
};

fn make_a1_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        if sim.rng.float64() < 0.5 {
            let src = sim.char_total_atk(idx) * 0.15;
            let bonus = sim.stat(idx, HEAL);
            sim.heal_party(idx, "Wind Companion", src, bonus);
        }
    }))
}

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
        sim.add_status(idx, EXTRA_PARTICLE_ICD_KEY, 60, true);
        if sim.rng.float64() < 0.67 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("jean", 1.0, Element::Anemo, delay);
        }
    }))
}

fn apply_c4(sim: &mut Sim, area: &AttackPattern) {
    let enemies = sim.enemies_within_area(area);
    for e in enemies {
        sim.add_enemy_resist_mod(e, "jean-c4", Element::Anemo, -0.4, 72, true);
    }
}

impl CharacterKit for JeanKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 2 {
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
        // C6 (incoming DMG reduction) is not implemented in Go either.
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
                ai.mult = T::AUTO[n][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG_HALT_FRAME[n] * 60.0;
                ai.can_be_defense_halted = true;

                let ap = sim.pat_circle_fan_on_player(
                    Some(Point::new(0.0, ATTACK_OFFSETS[n])),
                    ATTACK_RADIUS[n],
                    ATTACK_FAN_ANGLES[n],
                );
                let hm = ATTACK_HITMARKS[n];
                let cbs = if sim.chars[idx].ascension >= 1 {
                    vec![make_a1_cb(idx)]
                } else {
                    Vec::new()
                };
                sim.queue_attack(ai, ap, hm, hm, cbs);

                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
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
                let hold_raw = *params.get("hold").unwrap_or(&0);
                let hold = hold_raw.min(300);
                let hitmark = SKILL_HITMARK + hold;

                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Gale Blade", tag::ELEMENTAL_ART, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::SKILL[talent];

                let mut snap = snap_for(sim, idx, &mut ai);
                if sim.chars[idx].cons >= 1 && hold_raw >= 60 {
                    snap.stats[DMG_P] += 0.4;
                    if snap.tracing {
                        let mut st = new_stats();
                        st[DMG_P] = 0.4;
                        snap.trace_stats_owned("jean-c1", "skill", Some(idx), &st);
                    }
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

                let mut fr = SKILL_FRAMES;
                for f in fr.iter_mut() {
                    *f += hold;
                }
                Ok(ActionInfo::abil(fr, SKILL_FRAMES[DASH] + hold, AnimState::Skill))
            }
            Action::Burst => {
                let enter = (*params.get("enter").unwrap_or(&0)).max(1);
                let delay = params.get("enter_delay").copied().unwrap_or(600 / enter);

                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Dandelion Breeze", tag::ELEMENTAL_BURST, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::BURST[talent];
                let snap = snap_for(sim, idx, &mut ai);

                let burst_area = sim.pat_circle_on_player(None, 6.0);
                // Initial hit at 15f after burst start.
                sim.queue_attack_with_snap(ai.clone(), snap.clone(), burst_area.clone(), BURST_START + 15, Vec::new());

                // Field status.
                sim.add_core_status("jean-q", 600 + BURST_START);

                // In/Out damage hits.
                ai.abil = "Dandelion Breeze (In/Out)".to_string();
                ai.mult = T::BURSTENTER[talent];
                for i in 0..enter {
                    let pat = sim.pat_circle_on_primary(6.0);
                    sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat, BURST_START + i * delay, Vec::new());
                }
                // In/Out damage on field expiry.
                let pat_exp = sim.pat_circle_on_primary(6.0);
                sim.queue_attack_with_snap(ai, snap.clone(), pat_exp, 600 + BURST_START, Vec::new());

                // Healing values snapshotted on burst cast.
                let hpplus = snap.stats[HEAL];
                let atk = stats_total_atk(&snap.stats);
                let heal = T::BURSTINITIALHEALFLAT[talent] + atk * T::BURSTINITIALHEALPER[talent];
                let heal_dot = T::BURSTDOTHEALFLAT[talent] + atk * T::BURSTDOTHEALPER[talent];

                sim.add_task(
                    Box::new(move |sim| {
                        sim.heal_party(idx, "Dandelion Breeze", heal, hpplus);
                    }),
                    BURST_START,
                );

                // C4 also applies once right before burst start.
                if sim.chars[idx].cons >= 4 {
                    let area_c4 = burst_area.clone();
                    sim.add_task(
                        Box::new(move |sim| {
                            apply_c4(sim, &area_c4);
                        }),
                        BURST_START - 1,
                    );
                }

                // Duration is ~10.6s, first tick starts at frame 100, +60 each.
                for i in (100..=600 + BURST_START).step_by(60) {
                    let area_tick = burst_area.clone();
                    sim.add_task(
                        Box::new(move |sim| {
                            if sim.player_in_shape(&area_tick) {
                                let active = sim.active;
                                sim.heal(idx, active, "Dandelion Field", heal_dot, hpplus);
                                let mut ai = AttackInfo::new(idx, "Dandelion Breeze (Self Swirl)", tag::NONE, Element::Anemo);
                                ai.durability = 25.0;
                                let mut ae = AttackEvent {
                                    info: ai,
                                    pattern: AttackPattern::single_target(0),
                                    snapshot: Snapshot::empty(),
                                    source_frame: sim.f,
                                    callbacks: Vec::new(),
                                    reacted: false,
                                    trace_reactions: Vec::new(),
                                    attack_sequence: 0,
                                    attack_id: 0,
                                    special_reaction: None,
                                };
                                sim.react_with_self(&mut ae);
                            }
                            if sim.chars[idx].cons >= 4 {
                                apply_c4(sim, &area_tick);
                            }
                        }),
                        i,
                    );
                }

                sim.consume_energy(idx, 41);
                sim.set_cd_with_delay(idx, Action::Burst, 1200, 38);

                // A4: regenerate 20% of Dandelion Breeze's Energy (16).
                sim.add_task(
                    Box::new(move |sim| {
                        if sim.chars[idx].ascension >= 4 {
                            sim.add_energy(idx, "jean-a4", 16.0);
                        }
                    }),
                    BURST_START + 1,
                );

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
