use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::ifa as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct IfaKit;

const ATTACK_HITMARKS: [i32; 3] = [10, 13, 42];
const ATTACK_SKILL_INTERVAL: i32 = 54;
const CHARGE_HITMARK: i32 = 45;
const CHARGE_SKILL_INTERVAL: i32 = 42;
const BURST_HITMARK: i32 = 41;
const SEDATION_MARK_HM: i32 = 38;
const SEDATION_MARK_CAP: i32 = 4;
const LOW_PLUNGE_HM: i32 = 38;
const COLLISION_HM: i32 = LOW_PLUNGE_HM - 6;
const SKILL_CANCEL_PLUNGE_HM: i32 = 39;
const C6_EXT_FRAME: i32 = 11;

const PLUNGE_AVAIL_KEY: &str = "ifa-plunge-available";
const HEAL_TAP_ICD_KEY: &str = "tonicshot-tap-healing-icd";
const HEAL_HOLD_ICD_KEY: &str = "tonicshot-hold-healing-icd";
const C1_ENERGY_KEY: &str = "ifa-c1-energy";
const C1_ICD_KEY: &str = "ifa-c1-energy-icd";

fn attack_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 3] = {
        let mut t = [
            init_normal_cancel_slice(ATTACK_HITMARKS[0], 27),
            init_normal_cancel_slice(ATTACK_HITMARKS[1], 31),
            init_normal_cancel_slice(ATTACK_HITMARKS[2], 90),
        ];
        t[0][ATTACK] = 15;
        t[0][CHARGE] = 18;
        t[1][ATTACK] = 20;
        t[1][CHARGE] = 19;
        t[2][WALK] = 88;
        t[2][CHARGE] = 81;
        t
    };
    &TABLE
}

fn team_nightsoul(sim: &Sim) -> f64 {
    sim.chars.iter().map(|c| c.nightsoul_points).sum()
}

fn exit_nightsoul(sim: &mut Sim, idx: usize) {
    if !sim.ns_has_blessing(idx) {
        return;
    }
    sim.swap_cd = 37;
    sim.ns_exit_blessing(idx);
    sim.ns_clear(idx);
    sim.set_var(idx, "ifa_ns_src", -1.0);
    sim.set_cd(idx, Action::Skill, 450);
    sim.chars[idx].normal_hit_num = 3;
    sim.chars[idx].normal_counter = 0;
    sim.last_stam_use = sim.ivar(idx, "ifa_last_stam_f");
    sim.add_status(idx, PLUNGE_AVAIL_KEY, 26, true);
}

fn reduce_ns_points(sim: &mut Sim, idx: usize, val: f64) {
    sim.ns_consume(idx, val);
    if sim.ns_points(idx) < 0.001 {
        exit_nightsoul(sim, idx);
    }
}

fn ns_reduce_task(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "ifa_ns_src") != src {
        return;
    }
    reduce_ns_points(sim, idx, 0.8);
    sim.add_task(Box::new(move |s| ns_reduce_task(s, idx, src)), 6);
}

fn heal_skill(sim: &mut Sim, idx: usize) {
    let t = char_talent(sim, idx, 1);
    let em = sim.stat(idx, EM);
    let amt = T::SKILLHEAL[t] * em + T::SKILLHEALFLAT[t];
    let bonus = sim.stat(idx, HEAL);
    sim.heal_party(idx, "Tonicshot Healing", amt, bonus);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.ivar(idx, "ifa_particle_icd") != 0 {
            return;
        }
        sim.set_var(idx, "ifa_particle_icd", 1.0);
        let p = if sim.rng.float64() < 0.3 { 5.0 } else { 4.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("ifa", p, Element::Anemo, delay);
    }))
}

fn heal_cb(idx: usize, key: &'static str) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if sim.mod_active(idx, key) {
            return;
        }
        sim.add_status(idx, key, 6, true);
        heal_skill(sim, idx);
    }))
}

fn c1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if sim.chars[idx].cons < 1 || sim.mod_active(idx, C1_ICD_KEY) {
            return;
        }
        sim.add_energy(idx, C1_ENERGY_KEY, 6.0);
        sim.add_status(idx, C1_ICD_KEY, 8 * 60, true);
    }))
}

fn plunge_collision(sim: &mut Sim, idx: usize, delay: i32) {
    let t = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Anemo);
    ai.mult = T::COLLISION[t];
    if sim.ns_has_blessing(idx) {
        ai = ai.with_nightsoul();
    }
    let pat = sim.pat_circle_on_player(None, 1.5);
    sim.queue_attack(ai, pat, delay, delay, Vec::new());
}

impl CharacterKit for IfaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].ascension >= 1 {
            for ch in 0..sim.chars.len() {
                let amt: ReactFn = Box::new(move |s, _, ai| {
                    if !s.ns_has_blessing(idx) {
                        return 0.0;
                    }
                    let mut ns = team_nightsoul(s);
                    if s.chars[idx].cons >= 2 {
                        ns += (ns - 60.0).max(0.0) * 3.0;
                    }
                    let cap = 150.0 + if s.chars[idx].cons >= 2 && s.chars[idx].ascension >= 1 { 50.0 } else { 0.0 };
                    ns = ns.min(cap);
                    match ai.attack_tag {
                        tag::SWIRL_PYRO
                        | tag::SWIRL_HYDRO
                        | tag::SWIRL_ELECTRO
                        | tag::SWIRL_CRYO
                        | tag::EC_DAMAGE => 0.015 * ns,
                        tag::REACTION_LUNAR_CHARGE
                        | tag::DIRECT_LUNAR_CHARGED
                        | tag::REACTION_STELLAR_SWIRL
                        | tag::DIRECT_STELLAR_SWIRL => 0.002 * ns,
                        _ => 0.0,
                    }
                });
                sim.add_react_bonus_mod(ch, "ifa-a1", -1, false, amt);
            }
        }

        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_NIGHTSOUL_BURST, "ifa-a4-on-nightsoul-burst", move |s, _ev| {
                let amt: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[EM] = 80.0;
                    Some(st)
                });
                s.add_stat_mod(idx, "ifa-a4", 10 * 60, true, EM, false, amt, None);
            });
        }

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Swap && sim.ns_points(idx) > 0.0 {
            return Some((false, Failure::SwapCD));
        }
        None
    }

    fn action_stam(&self, sim: &Sim, idx: usize, _action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if sim.ns_has_blessing(idx) {
            return Some(0.0);
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        sim.ns_condition(idx, fields)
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
                let travel = *params.get("travel").unwrap_or(&0);
                if sim.ns_has_blessing(idx) {
                    let ts = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(idx, "Tonic Shot", tag::NORMAL, Element::Anemo).with_nightsoul();
                    ai.icd_tag = icd_tag::IFA_SKILL;
                    ai.icd_group = icd_group::IFA_SKILL_HIT;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLDMG[ts];
                    let pat = sim.pat_circle_on_primary(3.0);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            if !s.ns_has_blessing(idx) {
                                return;
                            }
                            s.queue_attack(
                                ai,
                                pat,
                                travel,
                                travel,
                                vec![particle_cb(idx), heal_cb(idx, HEAL_TAP_ICD_KEY), c1_cb(idx)],
                            );
                        }),
                        3,
                    );
                    let atk_spd = sim.stat(idx, ATK_SPD);
                    let mut raw = init_normal_cancel_slice(0, ATTACK_SKILL_INTERVAL);
                    raw[CHARGE] = CHARGE_SKILL_INTERVAL;
                    let mut fr = [0; FRAMES_LEN];
                    for k in 0..FRAMES_LEN {
                        fr[k] = atk_spd_adjust(raw[k], atk_spd);
                    }
                    return Ok(ActionInfo {
                        frames: Frames::Abil(fr),
                        animation_length: ATTACK_SKILL_INTERVAL,
                        can_queue_after: 0,
                        state: AnimState::NormalAttack,
                        queued: Vec::new(),
                        paused_char: None,
                        on_removed: None,
                    });
                }
                let nc = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Anemo);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][t];
                let pat = sim.pat_circle_on_primary(0.7);
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_char_task(idx, Box::new(move |s| s.queue_attack(ai, pat, 0, 0, Vec::new())), hm + travel);
                let info = normal_attack_info(sim, idx, attack_table(), nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let travel = *params.get("travel").unwrap_or(&0);
                if sim.ns_has_blessing(idx) {
                    let ts = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(idx, "Tonic Shot", tag::NORMAL, Element::Anemo).with_nightsoul();
                    ai.icd_tag = icd_tag::IFA_SKILL;
                    ai.icd_group = icd_group::IFA_SKILL_HIT;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLDMG[ts];
                    let pat = sim.pat_circle_on_primary(3.0);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            if !s.ns_has_blessing(idx) {
                                return;
                            }
                            s.queue_attack(
                                ai,
                                pat,
                                travel,
                                travel,
                                vec![particle_cb(idx), heal_cb(idx, HEAL_HOLD_ICD_KEY), c1_cb(idx)],
                            );
                        }),
                        1,
                    );
                    let c6_ext = if sim.chars[idx].cons >= 6 && sim.rng.float64() <= 0.5 {
                        let mut c6ai = AttackInfo::new(idx, "Tonic Shot C6", tag::NORMAL, Element::Anemo).with_nightsoul();
                        c6ai.icd_tag = icd_tag::IFA_SKILL;
                        c6ai.icd_group = icd_group::IFA_SKILL_HIT;
                        c6ai.durability = 25.0;
                        c6ai.mult = 1.2;
                        let c6pat = sim.pat_circle_on_primary(3.0);
                        sim.queue_char_task(
                            idx,
                            Box::new(move |s| {
                                if s.ns_has_blessing(idx) {
                                    s.queue_attack(c6ai, c6pat, 0, 0, Vec::new());
                                }
                            }),
                            C6_EXT_FRAME + 1,
                        );
                        C6_EXT_FRAME
                    } else {
                        0
                    };
                    let atk_spd = sim.stat(idx, ATK_SPD);
                    let mut raw = init_normal_cancel_slice(0, CHARGE_SKILL_INTERVAL);
                    raw[ATTACK] = ATTACK_SKILL_INTERVAL;
                    let mut fr = [0; FRAMES_LEN];
                    for k in 0..FRAMES_LEN {
                        fr[k] = atk_spd_adjust(raw[k] + c6_ext, atk_spd);
                    }
                    return Ok(ActionInfo {
                        frames: Frames::Abil(fr),
                        animation_length: ATTACK_SKILL_INTERVAL + c6_ext,
                        can_queue_after: 0,
                        state: AnimState::NormalAttack,
                        queued: Vec::new(),
                        paused_char: None,
                        on_removed: None,
                    });
                }
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Anemo);
                ai.durability = 25.0;
                ai.mult = T::CHARGE[t];
                let pat = sim.pat_circle_on_primary(1.5);
                sim.queue_attack(ai, pat, CHARGE_HITMARK + travel, CHARGE_HITMARK + travel, Vec::new());
                let mut fr = init_abil_slice(86);
                fr[ATTACK] = 64;
                fr[CHARGE] = 64;
                fr[SKILL] = 64;
                fr[BURST] = 64;
                fr[DASH] = CHARGE_HITMARK;
                fr[JUMP] = CHARGE_HITMARK;
                fr[SWAP] = 62;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::ChargeAttack))
            }
            Action::Skill => {
                if sim.ns_has_blessing(idx) {
                    if *params.get("hold").unwrap_or(&0) == 1 {
                        sim.delete_mod(idx, PLUNGE_AVAIL_KEY);
                        if *params.get("collision").unwrap_or(&0) > 0 {
                            plunge_collision(sim, idx, COLLISION_HM);
                        }
                        let t = char_talent(sim, idx, 0);
                        let mut ai = AttackInfo::new(idx, "Low Plunge Attack", tag::PLUNGE, Element::Anemo).with_nightsoul();
                        ai.durability = 25.0;
                        ai.mult = T::PLUNGELOW[t];
                        let pat = sim.pat_circle_on_player(None, 3.0);
                        sim.queue_attack(ai, pat, SKILL_CANCEL_PLUNGE_HM, SKILL_CANCEL_PLUNGE_HM, Vec::new());
                        sim.add_task(
                            Box::new(move |s| {
                                exit_nightsoul(s, idx);
                                s.delete_mod(idx, PLUNGE_AVAIL_KEY);
                                s.swap_cd = 0;
                            }),
                            SKILL_CANCEL_PLUNGE_HM,
                        );
                        let mut fr = init_abil_slice(69);
                        fr[ATTACK] = 50;
                        fr[CHARGE] = 49;
                        fr[SKILL] = SKILL_CANCEL_PLUNGE_HM;
                        fr[BURST] = 49;
                        fr[DASH] = 63 - 19;
                        fr[JUMP] = 58;
                        fr[SWAP] = 55;
                        return Ok(ActionInfo::abil(fr, fr[DASH], AnimState::PlungeAttack));
                    }
                    exit_nightsoul(sim, idx);
                    let mut fr = init_abil_slice(44);
                    fr[ATTACK] = 43;
                    fr[BURST] = 42;
                    fr[JUMP] = 43;
                    fr[WALK] = 41;
                    fr[SWAP] = 42;
                    fr[LOW_PLUNGE] = 6;
                    return Ok(ActionInfo::abil(fr, fr[LOW_PLUNGE], AnimState::Skill));
                }
                sim.set_var(idx, "ifa_particle_icd", 0.0);
                sim.ns_enter_blessing(idx, 80.0);
                let src = sim.f;
                sim.set_var(idx, "ifa_ns_src", src as f64);
                sim.add_task(Box::new(move |s| ns_reduce_task(s, idx, src)), 4);
                sim.set_var(idx, "ifa_last_stam_f", sim.last_stam_use as f64);
                let mut fr = init_abil_slice(589 + 42);
                fr[ATTACK] = 31;
                fr[CHARGE] = 28;
                fr[SKILL] = 17;
                fr[BURST] = 5;
                fr[DASH] = 28;
                Ok(ActionInfo::abil(fr, fr[BURST], AnimState::Skill))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Compound Sedation Field", tag::ELEMENTAL_BURST, Element::Anemo).with_nightsoul();
                ai.durability = 25.0;
                ai.mult = T::BURSTDMG[t];
                sim.set_var(idx, "ifa_sedation_cnt", 0.0);
                let ap = sim.pat_circle_on_primary(6.0);
                let ap_c = ap.clone();
                sim.add_task(
                    Box::new(move |s| {
                        let mut targets = Vec::new();
                        for ei in 0..s.enemies.len() {
                            if s.enemies[ei].alive && ap_c.hits_circle(s.enemies[ei].pos, s.enemies[ei].radius) {
                                targets.push(ei);
                            }
                        }
                        for ei in targets {
                            let cnt = s.ivar(idx, "ifa_sedation_cnt");
                            if cnt >= SEDATION_MARK_CAP {
                                break;
                            }
                            s.set_var(idx, "ifa_sedation_cnt", (cnt + 1) as f64);
                            let mut absorbed = Element::NoElement;
                            for ele in [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo] {
                                if s.enemies[ei].has_aura(ele) {
                                    absorbed = ele;
                                    break;
                                }
                            }
                            if absorbed == Element::NoElement {
                                continue;
                            }
                            let mut abs_ai = AttackInfo::new(idx, "Sedation Mark", tag::ELEMENTAL_BURST, absorbed).with_nightsoul();
                            abs_ai.icd_tag = icd_tag::IFA_SEDATION_MARK;
                            abs_ai.icd_group = icd_group::IFA_SEDATION_MARK;
                            abs_ai.durability = 25.0;
                            abs_ai.mult = T::BURSTMARK[t];
                            let pat = s.pat_circle_on_enemy(ei, 2.5);
                            s.queue_attack(abs_ai, pat, SEDATION_MARK_HM, SEDATION_MARK_HM, Vec::new());
                        }
                    }),
                    BURST_HITMARK,
                );
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());
                if sim.chars[idx].cons >= 4 {
                    let amt: StatFn = Box::new(|_, _| {
                        let mut st = new_stats();
                        st[EM] = 100.0;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "ifa-c4", 15 * 60, true, EM, false, amt, None);
                }
                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 4);

                let in_ns = sim.ns_has_blessing(idx);
                let fr = if in_ns {
                    let mut f = init_abil_slice(79);
                    f[ATTACK] = 67;
                    f[CHARGE] = 68;
                    f[SKILL] = 68;
                    f[DASH] = 64;
                    f
                } else {
                    let mut f = init_abil_slice(95);
                    f[ATTACK] = 79;
                    f[CHARGE] = 79;
                    f[SKILL] = 79;
                    f[DASH] = 78;
                    f[JUMP] = 79;
                    f[SWAP] = 76;
                    f
                };
                Ok(ActionInfo {
                    frames: Frames::Abil(fr),
                    animation_length: 95,
                    can_queue_after: 64,
                    state: AnimState::Burst,
                    queued: Vec::new(),
                    paused_char: None,
                    on_removed: None,
                })
            }
            Action::LowPlunge => {
                if !sim.mod_active(idx, PLUNGE_AVAIL_KEY) {
                    return Err("only plunge after skill ends".into());
                }
                sim.delete_mod(idx, PLUNGE_AVAIL_KEY);
                if *params.get("collision").unwrap_or(&0) > 0 {
                    plunge_collision(sim, idx, COLLISION_HM);
                }
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Low Plunge Attack", tag::PLUNGE, Element::Anemo);
                ai.durability = 25.0;
                ai.mult = T::PLUNGELOW[t];
                let pat = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai, pat, LOW_PLUNGE_HM, LOW_PLUNGE_HM, Vec::new());
                let mut fr = init_abil_slice(71);
                fr[ATTACK] = 50;
                fr[CHARGE] = 50;
                fr[SKILL] = LOW_PLUNGE_HM;
                fr[BURST] = 50;
                fr[DASH] = 61 - 19;
                fr[WALK] = 69;
                fr[SWAP] = 57;
                Ok(ActionInfo::abil(fr, LOW_PLUNGE_HM, AnimState::PlungeAttack))
            }
            Action::Dash => {
                if sim.ns_has_blessing(idx) {
                    reduce_ns_points(sim, idx, 13.5);
                    sim.apply_dash_cd(idx);
                    let mut fr = init_abil_slice(23);
                    fr[ATTACK] = 17;
                    fr[BURST] = 15;
                    fr[SKILL] = 9;
                    return Ok(ActionInfo::abil(fr, fr[SKILL], AnimState::Dash));
                }
                Ok(sim.default_dash(idx, params))
            }
            Action::Jump => {
                if sim.ns_has_blessing(idx) {
                    return Err("ifa jump in nightsoul blessing not implemented".into());
                }
                Ok(sim.default_jump(idx))
            }
            other => make_ability(other),
        }
    }
}
