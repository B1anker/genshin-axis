use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_core::stellar::POLESTAR_FIELD_KEY;
use axis_data::talents::alyosha as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct AlyoshaKit;

// keys copied verbatim from the Go kit (including its "alyohsa" spellings)
const PARTICLE_ICD_KEY: &str = "alyosha-particle-icd";
const SKILL_MARK_KEY: &str = "alyohsa-hunters-mark";
const SKILL_BUFF_KEY: &str = "alyohsa-hunters-precision";
const BURST_KEY: &str = "alyosha-burst";

const SKILL_HITMARK: i32 = 18;
const SKILL_HOLD_HITMARK: i32 = 113;
const CHARGE_HITMARK: i32 = 24;

const ATTACK_HITMARKS: [[i32; 2]; 4] = [[13, 0], [14, 0], [17, 32], [18, 0]];
const ATTACK_HITLAG_HALT_FRAME: [[f64; 2]; 4] =
    [[0.04, 0.0], [0.04, 0.0], [0.0, 0.04], [0.04, 0.0]];
const ATTACK_DEF_HALT: [[bool; 2]; 4] =
    [[false, false], [true, false], [false, true], [true, false]];
const ATTACK_OFFSETS: [f64; 4] = [0.5, -0.2, 0.0, 1.0];
const ATTACK_FAN_ANGLES: [f64; 4] = [270.0, 360.0, 360.0, 360.0];

const V_STACKS: &str = "alyosha_skill_stacks";
const V_BURST_SRC: &str = "alyosha_burst_src";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut a = [[0; FRAMES_LEN]; 4];
    a[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0][0], 34);
    a[0][Action::Attack as usize] = 18;
    a[0][Action::Charge as usize] = 24;
    a[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1][0], 38);
    a[1][Action::Attack as usize] = 22;
    a[1][Action::Charge as usize] = 26;
    a[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2][1], 65);
    a[2][Action::Attack as usize] = 53;
    a[2][Action::Charge as usize] = 54;
    a[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3][0], 62);
    a[3][Action::Attack as usize] = 56;
    a
};

static CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(63);
    a[Action::Skill as usize] = 62;
    a[Action::Burst as usize] = 62;
    a[Action::Dash as usize] = CHARGE_HITMARK;
    a[Action::Jump as usize] = CHARGE_HITMARK;
    a[Action::Swap as usize] = 61;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(31);
    a[Action::Attack as usize] = 30;
    a[Action::Burst as usize] = 30;
    a[Action::Dash as usize] = 28;
    a[Action::Swap as usize] = 30;
    a
};

static SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(142);
    a[Action::Attack as usize] = 138;
    a[Action::Burst as usize] = 138;
    a[Action::Dash as usize] = 138;
    a[Action::Jump as usize] = 138;
    a[Action::Swap as usize] = 137;
    a
};

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(55); // Q -> E
    a[Action::Attack as usize] = 54;
    a[Action::Skill as usize] = 53;
    a[Action::Walk as usize] = 54;
    a[Action::Swap as usize] = 52;
    a
};

fn c6_max_skill_stacks(sim: &Sim, idx: usize) -> i32 {
    if sim.chars[idx].cons < 6 {
        1
    } else {
        2
    }
}

fn base_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, ac: &AttackCB| {
        if !ac.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 60, true);
        let key = sim.chars[idx].key.clone();
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle(&key, 5.0, Element::Electro, delay);
    }))
}

fn trigger_skill_mark_cb(idx: usize, can_apply: bool) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, ac: &AttackCB| {
        if !ac.target_is_enemy {
            return;
        }
        let Some(e) = sim.enemies.iter().position(|en| en.key == ac.target_key) else {
            return;
        };
        if sim.enemy_status_active(e, SKILL_MARK_KEY) {
            sim.delete_enemy_mod(e, SKILL_MARK_KEY);
            if !sim.mod_active(idx, SKILL_BUFF_KEY) {
                sim.set_var(idx, V_STACKS, 0.0);
            }
            let stacks = (sim.var(idx, V_STACKS) as i32 + 1).min(c6_max_skill_stacks(sim, idx));
            sim.set_var(idx, V_STACKS, stacks as f64);
            sim.add_status(idx, SKILL_BUFF_KEY, 15 * 60, true);
            return;
        }
        if can_apply {
            sim.add_enemy_status(e, SKILL_MARK_KEY, 15 * 60, true);
        }
    }))
}

fn c2_make_burst_cb(sim: &Sim, idx: usize) -> AttackCallback {
    if sim.chars[idx].cons < 2 {
        return trigger_skill_mark_cb(idx, false);
    }
    let activate = trigger_skill_mark_cb(idx, false);
    let marked = Rc::new(Cell::new(false));
    let marked2 = marked.clone();
    Rc::new(RefCell::new(move |sim: &mut Sim, ac: &AttackCB| {
        if ac.target_is_enemy && !marked2.get() {
            if let Some(e) = sim.enemies.iter().position(|en| en.key == ac.target_key) {
                sim.add_enemy_status(e, SKILL_MARK_KEY, 15 * 60, true);
                marked2.set(true);
            }
        }
        (activate.borrow_mut())(sim, ac);
    }))
}

fn a1_on_burst_tick(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let active = sim.active;
    let src = 1.2 * total_atk(sim, idx);
    let bonus = sim.stat(idx, HEAL);
    sim.heal(idx, active, "Alyosha (C1)", src, bonus);
}

fn c4_on_burst_tick(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    let mut lowest_ind = idx;
    let mut lowest_hp = sim.chars[idx].hp_ratio;
    for i in 0..sim.chars.len() {
        if sim.chars[i].hp_ratio < lowest_hp {
            lowest_ind = i;
            lowest_hp = sim.chars[i].hp_ratio;
        }
    }
    let src = 0.6 * total_atk(sim, idx);
    let bonus = sim.stat(idx, HEAL);
    sim.heal(idx, lowest_ind, "Alyosha (C4)", src, bonus);
}

fn burst_ticker(sim: &mut Sim, idx: usize, src: i32, snap: Snapshot) {
    if sim.var(idx, V_BURST_SRC) as i32 != src {
        return;
    }
    if !sim.mod_active(idx, BURST_KEY) {
        return;
    }

    let t = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Burst", tag::ELEMENTAL_BURST, Element::Electro);
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::ALYOSHA_BURST;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURST[t];
    let ap = sim.pat_circle_on_player(None, 5.0);
    sim.queue_attack_with_snap(ai, snap.clone(), ap.clone(), 0, Vec::new());

    let mut ai_dog = AttackInfo::new(idx, "Tugarin", tag::ELEMENTAL_BURST, Element::Electro);
    ai_dog.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai_dog.icd_group = icd_group::ALYOSHA_BURST;
    ai_dog.strike_type = StrikeType::Default;
    ai_dog.durability = 25.0;
    ai_dog.mult = T::BURSTTICK[t];
    let ap_dog = sim.pat_circle_on_player(None, 5.0);
    let snap_dog = snap.clone();
    sim.add_task(
        Box::new(move |s| {
            // A bite queued by the outgoing field may still be in flight.
            // Only a valid bite can deal damage and apply the mark.
            if s.var(idx, V_BURST_SRC) as i32 == src && s.mod_active(idx, BURST_KEY) {
                let cb = c2_make_burst_cb(s, idx);
                s.queue_attack_with_snap(ai_dog, snap_dog, ap_dog, 0, vec![cb]);
            }
        }),
        39,
    );
    a1_on_burst_tick(sim, idx);
    c4_on_burst_tick(sim, idx);
    sim.add_task(Box::new(move |s| burst_ticker(s, idx, src, snap)), 120);
}

impl CharacterKit for AlyoshaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // skillInit: Hunter's Precision ATK% buff for the active character
        let n = sim.chars.len();
        for i in 0..n {
            let amount: StatFn = Box::new(move |s, ci| {
                if !s.mod_active(idx, SKILL_BUFF_KEY) {
                    return None;
                }
                if s.active != ci {
                    return None;
                }
                let t = char_talent(s, idx, 1);
                let mut st = new_stats();
                st[ATKP] = T::SKILLBUFF[t] * s.var(idx, V_STACKS);
                Some(st)
            });
            sim.add_stat_mod(i, &format!("{SKILL_BUFF_KEY}-atkp"), -1, false, ATKP, false, amount, None);
        }

        // a4Init: dmg% on art/burst hits scaling with ER
        if sim.chars[idx].ascension >= 4 {
            let amount: AttackFn = Box::new(move |s, ci, info: &AttackInfo, _, _| {
                match info.attack_tag {
                    t if t == tag::ELEMENTAL_ART || t == tag::ELEMENTAL_ART_HOLD || t == tag::ELEMENTAL_BURST => {}
                    _ => return None,
                }
                let mut st = new_stats();
                st[DMG_P] = (s.stat(ci, ER) / 0.01 * 0.0035).min(0.7);
                Some(st)
            });
            sim.add_attack_mod(idx, "alyosha-a4", -1, false, amount);
        }

        // stellarInit: +20% reaction bonus per stack on the active character's direct stellar conduct
        for i in 0..n {
            let amount: ReactFn = Box::new(move |s, ci, ai: &AttackInfo| {
                if !s.mod_active(idx, POLESTAR_FIELD_KEY) {
                    return 0.0;
                }
                if !s.mod_active(idx, SKILL_BUFF_KEY) {
                    return 0.0;
                }
                if ai.attack_tag != tag::DIRECT_STELLAR_CONDUCT {
                    return 0.0;
                }
                if s.active != ci {
                    return 0.0;
                }
                0.2 * s.var(idx, V_STACKS)
            });
            sim.add_react_bonus_mod(i, "alyosha-ssc", -1, false, amount);
        }

        // c1Init: energy on electro reactions
        if sim.chars[idx].cons >= 1 {
            let hook = move |s: &mut Sim, _ev: &Event| {
                if s.mod_active(idx, "alyosha-c1-icd") {
                    return;
                }
                s.add_status(idx, "alyosha-c1-icd", 18 * 60, true);
                s.add_energy(idx, "alyosha-c1", 15.0);
            };
            sim.subscribe(EV_OVERLOAD, "alyosha-c1", hook);
            sim.subscribe(EV_ELECTROCHARGED, "alyosha-c1", hook);
            sim.subscribe(EV_LUNAR_CHARGED, "alyosha-c1", hook);
            sim.subscribe(EV_SUPERCONDUCT, "alyosha-c1", hook);
            sim.subscribe(EV_STELLAR_CONDUCT, "alyosha-c1", hook);
            sim.subscribe(EV_SWIRL_ELECTRO, "alyosha-c1", hook);
            sim.subscribe(EV_CRYSTALLIZE_ELECTRO, "alyosha-c1", hook);
            sim.subscribe(EV_QUICKEN, "alyosha-c1", hook);
            sim.subscribe(EV_AGGRAVATE, "alyosha-c1", hook);
        }

        // c6Init: +100 EM for the active character while at 2+ stacks
        if sim.chars[idx].cons >= 6 {
            for i in 0..n {
                let amount: StatFn = Box::new(move |s, ci| {
                    if !s.mod_active(idx, SKILL_BUFF_KEY) {
                        return None;
                    }
                    if s.var(idx, V_STACKS) < 2.0 {
                        return None;
                    }
                    if s.active != ci {
                        return None;
                    }
                    let mut st = new_stats();
                    st[EM] = 100.0;
                    Some(st)
                });
                sim.add_stat_mod(i, "alyosha-c6-em", -1, false, EM, false, amount, None);
            }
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
                let t = char_talent(sim, idx, 0);
                for (i, mults) in T::ATTACK[nc].iter().enumerate() {
                    let mut ai =
                        AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = if nc == 2 { StrikeType::Spear } else { StrikeType::Slash };
                    ai.durability = 25.0;
                    ai.mult = mults[t];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG_HALT_FRAME[nc][i];
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let ap = match nc {
                        1 | 2 => sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), {
                            if nc == 1 {
                                1.8
                            } else {
                                2.2
                            }
                        }, {
                            if nc == 1 {
                                2.7
                            } else {
                                3.6
                            }
                        }),
                        _ => sim.pat_circle_fan_on_player(
                            Some(Point::new(0.0, ATTACK_OFFSETS[nc])),
                            if nc == 0 { 1.8 } else { 2.3 },
                            ATTACK_FAN_ANGLES[nc],
                        ),
                    };
                    let hm = ATTACK_HITMARKS[nc][i];
                    let mut cbs = Vec::new();
                    if nc == 3 {
                        cbs.push(trigger_skill_mark_cb(idx, true));
                    }
                    sim.queue_attack(ai, ap, hm, hm, cbs);
                }
                let info = normal_attack_info(
                    sim,
                    idx,
                    &ATTACK_FRAMES,
                    nc,
                    ATTACK_HITMARKS[nc][T::ATTACK[nc].len() - 1],
                );
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Spear;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[t];
                ai.hitlag_halt_frames = 0.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                let ap = sim.pat_circle_player_to_primary(0.8);
                sim.queue_attack(ai, ap, 0, CHARGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(
                    CHARGE_FRAMES,
                    CHARGE_HITMARK,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                let hold = params.get("hold").copied().unwrap_or(0) > 0;
                let cbs = vec![base_particle_cb(idx), trigger_skill_mark_cb(idx, true)];
                if hold {
                    let t = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(idx, "Skill (Hold)", tag::ELEMENTAL_ART, Element::Electro);
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLHOLD[t];
                    let ap = sim.pat_box_on_player(None, 4.0, 4.1);
                    sim.queue_attack(ai, ap, SKILL_HOLD_HITMARK, SKILL_HOLD_HITMARK, cbs);
                    sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, 111);
                    return Ok(ActionInfo::abil(
                        SKILL_HOLD_FRAMES,
                        SKILL_HOLD_FRAMES[Action::Swap as usize],
                        AnimState::Skill,
                    ));
                }
                let t = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Skill", tag::ELEMENTAL_ART, Element::Electro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILLTAP[t];
                let ap = sim.pat_box_on_player(None, 4.0, 4.1);
                sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, cbs);
                sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, 16);
                Ok(ActionInfo::abil(
                    SKILL_FRAMES,
                    SKILL_FRAMES[Action::Dash as usize],
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                let src = sim.f;
                let handoff = 17;
                let duration = 14 * 60 + if sim.chars[idx].cons >= 2 { 6 * 60 } else { 0 };
                sim.add_task(
                    Box::new(move |s| {
                        s.set_var(idx, V_BURST_SRC, src as f64);
                        s.add_status(idx, BURST_KEY, duration - handoff, true);
                    }),
                    handoff,
                );
                sim.add_task(
                    Box::new(move |s| {
                        if src != s.var(idx, V_BURST_SRC) as i32 {
                            return;
                        }
                        let mut ai =
                            AttackInfo::new(idx, "Burst", tag::ELEMENTAL_BURST, Element::Electro);
                        ai.mult = T::BURST[char_talent(s, idx, 2)];
                        let snap = s.make_snapshot(idx, &mut ai);
                        s.add_task(Box::new(move |s| burst_ticker(s, idx, src, snap)), 79 - 30);
                    }),
                    30,
                );
                sim.set_cd(idx, Action::Burst, 18 * 60);
                sim.consume_energy(idx, 7);
                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[Action::Swap as usize],
                    AnimState::Burst,
                ))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
