use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::barbara as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct BarbaraKit;

const BARB_SKILL_KEY: &str = "barbara-e";
const SKILL_DURATION: i32 = 15 * 60 + 1;
const SKILL_CD_START: i32 = 3;
const SKILL_HITMARKS: [i32; 2] = [42, 78];

const ATTACK_HITMARKS: [i32; 4] = [6, 11, 12, 32];
const ATTACK_RADIUS: [f64; 4] = [1.0, 1.0, 1.0, 2.0];
const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 23);
    t[0][ATTACK] = 15;
    t[0][CHARGE] = 18;
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 28);
    t[1][ATTACK] = 21;
    t[1][CHARGE] = 24;
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 30);
    t[2][ATTACK] = 22;
    t[2][CHARGE] = 28;
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 60);
    t[3][DASH] = 2;
    t[3][JUMP] = 3;
    t[3][SWAP] = 2;
    t[3][WALK] = 57;
    t
};

const CHARGE_HITMARK: i32 = 55;
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(89);
    t[DASH] = 56;
    t[JUMP] = 56;
    t[SWAP] = 55;
    t[SKILL] = 88;
    t[BURST] = 87;
    t[CHARGE] = 88;
    t
};

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(55);
    t[WALK] = 54;
    t[DASH] = 4;
    t[JUMP] = 5;
    t[SWAP] = 53;
    t[SKILL] = 54;
    t[ATTACK] = 54;
    t[CHARGE] = 54;
    t
};

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(195);
    t[ATTACK] = 141;
    t[CHARGE] = 140;
    t[SKILL] = 141;
    t[DASH] = 160;
    t[JUMP] = 160;
    t
};

const DASH_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(21);
    t[SWAP] = 20;
    t[SKILL] = 2;
    t[BURST] = 1;
    t[CHARGE] = 20;
    t
};

const LOW_PLUNGE_HITMARK: i32 = 44;
const HIGH_PLUNGE_HITMARK: i32 = 45;
const COLLISION_HITMARK: i32 = LOW_PLUNGE_HITMARK - 6;
const LOW_PLUNGE_RADIUS: f64 = 3.0;
const HIGH_PLUNGE_RADIUS: f64 = 3.5;

const LOW_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(66);
    t[ATTACK] = 57;
    t[CHARGE] = 55 - 9;
    t[SKILL] = LOW_PLUNGE_HITMARK;
    t[BURST] = LOW_PLUNGE_HITMARK;
    t[DASH] = LOW_PLUNGE_HITMARK;
    t[SWAP] = 48;
    t
};

const HIGH_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(68);
    t[ATTACK] = 59;
    t[CHARGE] = 57 - 8;
    t[SKILL] = HIGH_PLUNGE_HITMARK;
    t[BURST] = HIGH_PLUNGE_HITMARK;
    t[DASH] = HIGH_PLUNGE_HITMARK;
    t[JUMP] = 67;
    t[SWAP] = 50;
    t
};

fn c1_tick(sim: &mut Sim, idx: usize, delay: i32) {
    sim.add_task(
        Box::new(move |sim| {
            sim.add_energy(idx, "barbara-c1", 1.0);
            c1_tick(sim, idx, 0);
        }),
        delay + 10 * 60,
    );
}

fn activate_a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.add_stam_percent_mod("barb-a1-stam", SKILL_DURATION, Box::new(|_, _| (-0.12, false)));
}

fn activate_c2(sim: &mut Sim, idx: usize) {
    for i in 0..sim.chars.len() {
        if i == idx {
            continue;
        }
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[HYDRO_P] = 0.15;
            Some(st)
        });
        sim.add_stat_mod(i, "barbara-c2", SKILL_DURATION, false, NO_STAT, false, amount, None);
    }
}

fn barbara_self_tick(sim: &mut Sim, idx: usize, heal_amt: f64, hpplus: f64, skill_init_f: i32) {
    if sim.ivar(idx, "barb_skill_init_f") != skill_init_f {
        return;
    }
    if sim.core_status_duration(BARB_SKILL_KEY) == 0 {
        return;
    }
    let active = sim.active;
    sim.heal(idx, active, "Melody Loop (Tick)", heal_amt, hpplus);
    // Wet for 0.3s.
    sim.apply_self_infusion(Element::Hydro, 25.0, 18);
    sim.add_task(
        Box::new(move |sim| barbara_self_tick(sim, idx, heal_amt, hpplus, skill_init_f)),
        5 * 60,
    );
}

fn barbara_melody_tick(sim: &mut Sim, idx: usize, ai: AttackInfo, skill_init_f: i32) {
    if sim.ivar(idx, "barb_skill_init_f") != skill_init_f {
        return;
    }
    if sim.core_status_duration(BARB_SKILL_KEY) == 0 {
        return;
    }
    let ap = sim.pat_circle_on_player(None, 1.0);
    sim.queue_attack(ai.clone(), ap, -1, 0, Vec::new());
    sim.add_task(
        Box::new(move |sim| barbara_melody_tick(sim, idx, ai, skill_init_f)),
        90,
    );
}

fn plunge_collision(sim: &mut Sim, idx: usize, delay: i32) {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Hydro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 0.0;
    ai.mult = T::COLLISION[talent];
    let ap = sim.pat_circle_on_player(None, 1.5);
    sim.queue_attack(ai, ap, delay, delay, Vec::new());
}

impl CharacterKit for BarbaraKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_PARTICLE_RECEIVED, "barbara-a4", move |sim, _| {
                if sim.core_status_duration(BARB_SKILL_KEY) == 0 {
                    return;
                }
                let count = sim.ivar(idx, "barb_a4_extend");
                if count == 5 {
                    return;
                }
                sim.set_var(idx, "barb_a4_extend", (count + 1) as f64);
                if let Some(entry) = sim.statuses.get_mut(BARB_SKILL_KEY) {
                    if entry.expiry > sim.f {
                        entry.expiry += 60;
                    }
                }
            });
        }
        if sim.chars[idx].cons >= 1 {
            c1_tick(sim, idx, 1);
        }
        if sim.chars[idx].cons >= 6 {
            sim.subscribe(EV_HP_DRAIN, "barbara-c6", move |sim, event| {
                let Event::HpDrain { target, amount, .. } = *event else { return };
                if amount <= 0.0 || target != sim.active || target == idx
                    || sim.chars[target].hp_ratio > 0.0 || sim.f < sim.ivar(idx, "barbara-c6-until")
                {
                    return;
                }
                // Match the one-HP recovery used by Go's checkc6.
                sim.set_hp_ratio(target, 1.0 / sim.char_max_hp(target));
                sim.set_var(idx, "barbara-c6-until", (sim.f + 15 * 60 * 60) as f64);
            });
        }
        Ok(())
    }

    fn next_queue_item_is_valid(&self, sim: &Sim, idx: usize, action: Action) -> Option<Result<(), String>> {
        if action == Action::Charge
            && sim.last_action.kind == Action::Attack
            && sim.chars[idx].normal_counter == 0
        {
            return Some(Err("charge attack cannot be used after N4".into()));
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
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Hydro);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];

                let done = Rc::new(Cell::new(false));
                let cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || done.get() {
                        return;
                    }
                    if sim.core_status_duration(BARB_SKILL_KEY) > 0 {
                        let te = char_talent(sim, idx, 1);
                        let src = T::PROCHPP[te] * sim.char_max_hp(idx) + T::PROCHP[te];
                        let bonus = sim.stat(idx, HEAL);
                        sim.heal_party(idx, "Melody Loop (Normal Attack)", src, bonus);
                        done.set(true);
                    }
                }));

                let ap = sim.pat_circle_player_to_primary(ATTACK_RADIUS[n]);
                sim.queue_attack(ai, ap, ATTACK_HITMARKS[n], ATTACK_HITMARKS[n], vec![cb]);
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, ATTACK_FRAMES[n][DASH]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Hydro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];

                let done = Rc::new(Cell::new(false));
                let heal_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || done.get() {
                        return;
                    }
                    if sim.core_status_duration(BARB_SKILL_KEY) > 0 {
                        let te = char_talent(sim, idx, 1);
                        let src = 4.0 * (T::PROCHPP[te] * sim.char_max_hp(idx) + T::PROCHP[te]);
                        let bonus = sim.stat(idx, HEAL);
                        sim.heal_party(idx, "Melody Loop (Charged Attack)", src, bonus);
                        done.set(true);
                    }
                }));

                let mut cbs = vec![heal_cb];
                if sim.chars[idx].cons >= 4 {
                    let energy_count = Rc::new(Cell::new(0));
                    let c4_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                        if !cb.target_is_enemy {
                            return;
                        }
                        if sim.core_status_duration(BARB_SKILL_KEY) > 0 && energy_count.get() < 5 {
                            sim.add_energy(idx, "barbara-c4", 1.0);
                            energy_count.set(energy_count.get() + 1);
                        }
                    }));
                    cbs.push(c4_cb);
                }

                let windup = if sim.anim_state == AnimState::NormalAttack { 14 } else { 0 };
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 5.0)), 3.0);
                sim.queue_attack(ai, ap, CHARGE_HITMARK - windup, CHARGE_HITMARK - windup, cbs);

                let mut fr = CHARGE_FRAMES;
                for v in fr.iter_mut() {
                    *v -= windup;
                }
                Ok(ActionInfo::abil(fr, CHARGE_HITMARK - windup, AnimState::ChargeAttack))
            }
            Action::Skill => {
                sim.set_var(idx, "barb_a4_extend", 0.0);
                let te = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    "Let the Show Begin♪ (Droplet)",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILL[te];

                for hm in SKILL_HITMARKS {
                    let ap = sim.pat_circle_on_player(None, 3.0);
                    sim.queue_attack(ai.clone(), ap, 5, hm, Vec::new());
                }

                let skill_init_f = sim.f;
                sim.set_var(idx, "barb_skill_init_f", skill_init_f as f64);

                let stats = sim.snapshot_stats(idx);
                let hpplus = stats[HEAL];
                let heal = T::SKILLHP[te] + T::SKILLHPP[te] * sim.char_max_hp(idx);

                ai.abil = "Let the Show Begin♪ (Melody Loop)".to_string();
                ai.attack_tag = tag::NONE;
                ai.mult = 0.0;
                ai.hitlag_factor = 0.05;
                ai.hitlag_halt_frames = 0.05 * 60.0;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;

                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_core_status(BARB_SKILL_KEY, SKILL_DURATION);
                        activate_a1(sim, idx);
                        barbara_self_tick(sim, idx, heal, hpplus, skill_init_f);
                        barbara_melody_tick(sim, idx, ai, skill_init_f);
                    }),
                    SKILL_CD_START,
                );

                if sim.chars[idx].cons >= 2 {
                    activate_c2(sim, idx);
                    sim.set_cd_with_delay(idx, Action::Skill, (32.0 * 60.0 * 0.85) as i32, SKILL_CD_START);
                } else {
                    sim.set_cd_with_delay(idx, Action::Skill, 32 * 60, SKILL_CD_START);
                }

                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let stats = sim.snapshot_stats(idx);
                let bonus = stats[HEAL];
                sim.add_task(
                    Box::new(move |sim| {
                        let tq = char_talent(sim, idx, 2);
                        let src = T::BURSTHP[tq] + T::BURSTHPP[tq] * sim.char_max_hp(idx);
                        sim.heal_party(idx, "Shining Miracle♪", src, bonus);
                    }),
                    77,
                );

                sim.consume_energy(idx, 6);
                sim.set_cd_with_delay(idx, Action::Burst, 20 * 60, 1);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[CHARGE], AnimState::Burst))
            }
            Action::Dash => {
                let _ = sim.default_dash(idx, params);
                Ok(ActionInfo::abil(DASH_FRAMES, DASH_FRAMES[BURST], AnimState::Dash))
            }
            Action::Jump => Ok(sim.default_jump(idx)),
            Action::LowPlunge => {
                let airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if airborne == AirborneSource::Grounded {
                    return Err("low_plunge can only be used while airborne".into());
                }
                if params.get("collision").copied().unwrap_or(0) > 0 {
                    plunge_collision(sim, idx, COLLISION_HITMARK);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Low Plunge", tag::PLUNGE, Element::Hydro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::LOWPLUNGE[talent];
                let ap = sim.pat_circle_on_player(None, LOW_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, LOW_PLUNGE_HITMARK, LOW_PLUNGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(
                    LOW_PLUNGE_FRAMES,
                    LOW_PLUNGE_FRAMES[DASH],
                    AnimState::PlungeAttack,
                ))
            }
            Action::HighPlunge => {
                let airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if airborne == AirborneSource::Grounded {
                    return Err("high_plunge can only be used while airborne".into());
                }
                if params.get("collision").copied().unwrap_or(0) > 0 {
                    plunge_collision(sim, idx, COLLISION_HITMARK);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "High Plunge", tag::PLUNGE, Element::Hydro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::HIGHPLUNGE[talent];
                let ap = sim.pat_circle_on_player(None, HIGH_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, HIGH_PLUNGE_HITMARK, HIGH_PLUNGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(
                    HIGH_PLUNGE_FRAMES,
                    HIGH_PLUNGE_FRAMES[DASH],
                    AnimState::PlungeAttack,
                ))
            }
            other => make_ability(other),
        }
    }
}
