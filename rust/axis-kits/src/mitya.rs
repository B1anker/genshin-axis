use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_core::stellar::{StellarGadget, STELLAR_CONDUCT_ENABLE_KEY, STELLAR_CONDUCT_SHRED_KEY};
use axis_data::talents::mitya as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct MityaKit;

const ATTACK_HITMARKS: [i32; 3] = [19, 20, 32];

const CHARGE_HITMARK: i32 = 42;
const SPECIAL_CA_START: i32 = 62;
const SPECIAL_CA_TICK: i32 = 18;
const SPECIAL_CA_LAST_TICK: i32 = 21;
const SPECIAL_CA_FINISHER: i32 = 30;

const SKILL_HITMARK: i32 = 23;
const SKILL_CD_START: i32 = 22;
const SKILL_HOLD_HITMARK: i32 = 36;
const SKILL_HOLD_CD_START: i32 = 35;
const SKILL_INTERVAL: i32 = 88;
const MAX_PRISM_STACKS: i32 = 4;
const PRISM_GAIN_DUR: i32 = 3 * 60 - 1;

const BURST_HITMARK: i32 = 116;
const BURST_PRISM_DELAY: [i32; 3] = [119, 119, 119];

const SKILL_NONE: i32 = 0;
const SKILL_STATE_PRESS: i32 = 1;
const SKILL_STATE_HOLD: i32 = 2;

const SKILL_KEY: &str = "mitya-skill";
const PARTICLE_ICD_KEY: &str = "mitya-particle-icd";
const SKILL_RECAST_KEY: &str = "mitya-skill-recast";
const SKILL_RECAST_CD_KEY: &str = "mitya-skill-recast-cd";
const PRISM_GAIN_KEY: &str = "mitya-prism";
const STELLAR_BONUS_KEY: &str = "mitya-stellar-bonus";
const A1_KEY: &str = "mitya-a1";
const A4_KEY: &str = "mitya-a4";
const C1_KEY: &str = "mitya-c1";
const C1_ICD_KEY: &str = "mitya-c1-icd";
const C2_KEY: &str = "mitya-c2";
const C6_KEY: &str = "mitya-c6";
/// Go reactable.sscFieldDur (stellar.rs keeps it private).
const POLESTAR_FIELD_DUR: i32 = 6 * 60;

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut a = [[0; FRAMES_LEN]; 3];
    a[0] = init_normal_cancel_slice(19, 42);
    a[0][Action::Attack as usize] = 28;
    a[0][Action::Charge as usize] = 40;
    a[1] = init_normal_cancel_slice(20, 52);
    a[1][Action::Attack as usize] = 33;
    a[1][Action::Charge as usize] = 45;
    a[2] = init_normal_cancel_slice(32, 63);
    a[2][Action::Attack as usize] = 51;
    a[2][Action::Walk as usize] = 59;
    a
};

static CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(63);
    a[Action::Attack as usize] = 53;
    a[Action::Charge as usize] = 52;
    a[Action::Skill as usize] = 53;
    a[Action::Burst as usize] = 54;
    a[Action::Dash as usize] = CHARGE_HITMARK;
    a[Action::Jump as usize] = CHARGE_HITMARK;
    a[Action::Walk as usize] = 63;
    a[Action::Swap as usize] = 41;
    a
};

static SPECIAL_CHARGE_ENDLAG: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(14);
    a[Action::Attack as usize] = 3;
    a[Action::Skill as usize] = 1;
    a[Action::Burst as usize] = 3;
    a[Action::Dash as usize] = 0;
    a[Action::Jump as usize] = 0;
    a[Action::Walk as usize] = 1;
    a[Action::Swap as usize] = 0;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(29);
    a[Action::Attack as usize] = 27;
    a[Action::Charge as usize] = 24;
    a[Action::Skill as usize] = 25;
    a[Action::Burst as usize] = 25;
    a[Action::Dash as usize] = 29;
    a[Action::Jump as usize] = 27;
    a[Action::Walk as usize] = 28;
    a[Action::Swap as usize] = 23;
    a
};

static SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(57);
    a[Action::Attack as usize] = 55;
    a[Action::Charge as usize] = 55;
    a[Action::Skill as usize] = 55;
    a[Action::Burst as usize] = 55;
    a[Action::Dash as usize] = 44;
    a[Action::Jump as usize] = 44;
    a[Action::Swap as usize] = 43;
    a
};

static SKILL_RECAST_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(1);

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(130);
    a[Action::Attack as usize] = 109;
    a[Action::Charge as usize] = 106;
    a[Action::Skill as usize] = 107;
    a[Action::Dash as usize] = 107;
    a[Action::Jump as usize] = 107;
    a[Action::Swap as usize] = 106;
    a
};

/// Go `getSkillState`: the raw state only counts while the skill status is up.
fn skill_state(sim: &Sim, idx: usize) -> i32 {
    if !sim.mod_active(idx, SKILL_KEY) {
        return SKILL_NONE;
    }
    sim.ivar(idx, "skill_state")
}

fn prisms(sim: &Sim, idx: usize) -> i32 {
    sim.ivar(idx, "prisms")
}

fn can_detonate(sim: &Sim, idx: usize) -> bool {
    skill_state(sim, idx) == SKILL_STATE_HOLD && prisms(sim, idx) > 0
}

fn c1_max_prisms(sim: &Sim, idx: usize) -> i32 {
    if sim.chars[idx].cons < 1 { 0 } else { 1 }
}

fn c6_prism_mult(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 6 || skill_state(sim, idx) != SKILL_STATE_PRESS {
        0.0
    } else {
        0.15
    }
}

fn a1_prism_gain_dur(sim: &Sim, idx: usize) -> i32 {
    if sim.chars[idx].ascension < 1 || skill_state(sim, idx) != SKILL_STATE_HOLD {
        0
    } else {
        3 * 60
    }
}

fn a4_prism_dur(sim: &Sim, idx: usize) -> i32 {
    if sim.chars[idx].ascension < 4 { 0 } else { 4 * 60 }
}

/// Go addPrism calls `Reactable.EnsurePolestarField()`; the Rust core only does that
/// on the reaction path, so refresh an existing field under the player here.
fn ensure_polestar_field(sim: &mut Sim) {
    for gi in 0..sim.gadgets.len() {
        let area = match &sim.gadgets[gi].stellar {
            Some(StellarGadget::Field(f)) => f.area.clone(),
            _ => continue,
        };
        if !sim.gadgets[gi].alive || !sim.player_in_shape(&area) {
            continue;
        }
        sim.gadgets[gi].duration = POLESTAR_FIELD_DUR;
        return;
    }
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 6 * 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("mitya", 5.0, Element::Electro, delay);
    }))
}

fn prism_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "prism_src") != src {
        return;
    }
    if !sim.mod_active(idx, PRISM_GAIN_KEY) {
        sim.set_var(idx, "prism_src", -1.0);
        return;
    }
    add_prism(sim, idx);
    sim.add_task(Box::new(move |sim| prism_ticker(sim, idx, src)), 90);
}

fn add_prism(sim: &mut Sim, idx: usize) {
    ensure_polestar_field(sim);
    let p = prisms(sim, idx) + 1;
    sim.set_var(idx, "prisms", p as f64);
    let max = MAX_PRISM_STACKS + c1_max_prisms(sim, idx);
    if skill_state(sim, idx) == SKILL_STATE_PRESS && p > max {
        consume_prism(sim, idx, 1);
        let talent = char_talent(sim, idx, 1);
        let mut ai = AttackInfo::new(idx, "Prism Surge (Stellar-Conduct)", tag::DIRECT_STELLAR_CONDUCT, Element::Electro);
        ai.mult = T::SKILLPRISMSURGE[talent] * (1.0 + c6_prism_mult(sim, idx));
        ai.use_em = true;
        ai.ignore_def_percent = 1.0;
        let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 5.0);
        sim.queue_attack(ai, pat, 0, 0, Vec::new());
    } else {
        let capped = p.min(max);
        sim.set_var(idx, "prisms", capped as f64);
    }
    a4_on_prism_gain(sim, idx);
    c1_on_prism_gain(sim, idx);
    let src = sim.f;
    sim.set_var(idx, "prism_remove_src", src as f64);
    sim.add_task(
        Box::new(move |sim| {
            if sim.ivar(idx, "prism_remove_src") != src {
                return;
            }
            sim.set_var(idx, "prisms", 0.0);
        }),
        6 * 60 + a4_prism_dur(sim, idx),
    );
}

fn consume_prism(sim: &mut Sim, idx: usize, count: i32) {
    for _ in 0..count {
        let p = prisms(sim, idx) - 1;
        sim.set_var(idx, "prisms", p as f64);
        c4_on_prism_consume(sim, idx);
        c6_on_prism_consume(sim, idx);
    }
    if prisms(sim, idx) < 0 {
        sim.set_var(idx, "prisms", 0.0);
    }
}

fn a4_on_prism_gain(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let dur = sim.mod_duration(idx, A4_KEY);
    if dur > 0 {
        let stacks = (sim.ivar(idx, "a4_stacks") + 1).min(4);
        sim.set_var(idx, "a4_stacks", stacks as f64);
        sim.extend_status(idx, A4_KEY, 15 * 60 - dur);
        return;
    }
    sim.set_var(idx, "a4_stacks", 1.0);
    sim.add_stat_mod(
        idx,
        A4_KEY,
        15 * 60,
        true,
        CR,
        false,
        Box::new(move |sim, _ci| {
            let mut m = new_stats();
            m[CR] = 0.05 * sim.ivar(idx, "a4_stacks") as f64;
            Some(m)
        }),
        None,
    );
}

fn c1_on_prism_gain(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 1 || sim.mod_active(idx, C1_ICD_KEY) {
        return;
    }
    sim.add_status(idx, C1_ICD_KEY, 8 * 60, true);
    sim.add_energy(idx, C1_KEY, 10.0);
}

fn c4_on_prism_consume(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    let stacks = sim.ivar(idx, "c4_stacks") + 1;
    sim.set_var(idx, "c4_stacks", stacks as f64);
    if stacks < 5 {
        return;
    }
    sim.set_var(idx, "c4_stacks", 0.0);
    let mut ai = AttackInfo::new(idx, "Mitya C4", tag::DIRECT_STELLAR_CONDUCT, Element::Electro);
    ai.mult = 3.0;
    ai.use_em = true;
    ai.ignore_def_percent = 1.0;
    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 5.0);
    sim.queue_attack(ai, pat, 0, 0, Vec::new());
}

fn c6_on_prism_consume(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 || skill_state(sim, idx) != SKILL_STATE_HOLD {
        return;
    }
    if sim.rng.float64() < 0.34 {
        add_prism(sim, idx);
    }
}

fn skill_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "skill_src") != src {
        return;
    }
    if !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Skill Pulse", tag::ELEMENTAL_ART, Element::Electro);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.durability = 25.0;
    ai.mult = T::SKILLPULSE[talent] * (1.0 + c6_prism_mult(sim, idx));
    let pat = sim.pat_circle_on_primary(3.0);
    sim.queue_attack(ai, pat, 0, 0, Vec::new());
    sim.add_task(Box::new(move |sim| skill_ticker(sim, idx, src)), SKILL_INTERVAL);
}

fn skill_detonate(sim: &mut Sim, idx: usize) {
    let p = prisms(sim, idx);
    if p == 0 {
        return;
    }
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Prism Shatter (Stellar-Conduct)", tag::DIRECT_STELLAR_CONDUCT, Element::Electro);
    ai.mult = T::SKILLPRISMSHARDPERPRISM[talent] * p as f64 * (1.0 + c6_prism_mult(sim, idx));
    ai.use_em = true;
    ai.ignore_def_percent = 1.0;
    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 5.0);
    sim.queue_attack(ai, pat, 0, 0, Vec::new());
    consume_prism(sim, idx, p);
}

fn add_skill_state(sim: &mut Sim, idx: usize, new_state: i32) {
    if skill_state(sim, idx) == SKILL_STATE_PRESS {
        skill_detonate(sim, idx);
    }
    sim.set_var(idx, "skill_state", new_state as f64);
    sim.add_status(idx, SKILL_RECAST_KEY, 283 + 90, false);
    sim.add_status(idx, SKILL_RECAST_CD_KEY, 90, false);
    sim.add_status(idx, SKILL_KEY, 25 * 60, false);
    if sim.chars[idx].cons >= 1 {
        add_prism(sim, idx);
    }
    if sim.chars[idx].cons >= 2 {
        let src = sim.f;
        sim.set_var(idx, "c2_src", src as f64);
        c2_ticker(sim, idx, src);
    }
    if new_state == SKILL_STATE_PRESS {
        let src = sim.f;
        sim.set_var(idx, "skill_src", src as f64);
        sim.add_task(Box::new(move |sim| skill_ticker(sim, idx, src)), SKILL_INTERVAL);
        sim.add_task(
            Box::new(move |sim| {
                if sim.ivar(idx, "skill_src") != src {
                    return;
                }
                skill_detonate(sim, idx);
            }),
            25 * 60,
        );
    } else {
        sim.set_var(idx, "skill_src", -1.0);
    }
}

fn c2_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    if sim.ivar(idx, "c2_src") != src {
        return;
    }
    sim.queue_char_task(idx, Box::new(move |sim| c2_ticker(sim, idx, src)), 60);
    for e in 0..sim.enemies.len() {
        if !sim.enemy_has_mod(e, STELLAR_CONDUCT_SHRED_KEY) {
            continue;
        }
        sim.add_enemy_resist_mod(e, &format!("{C2_KEY}-Cryo"), Element::Cryo, -0.2, 2 * 60, true);
        sim.add_enemy_resist_mod(e, &format!("{C2_KEY}-Electro"), Element::Electro, -0.2, 2 * 60, true);
    }
}

fn attack(sim: &mut Sim, idx: usize) -> ActionInfo {
    let nc = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Electro);
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.durability = 25.0;
    ai.mult = T::ATTACK[nc][talent];
    let pat = sim.pat_circle_player_to_primary(1.2);
    let hm = ATTACK_HITMARKS[nc];
    sim.queue_attack(ai, pat, hm, hm, Vec::new());
    let atk_spd = sim.stat(idx, ATK_SPD);
    let info = ActionInfo {
        frames: Frames::Dynamic(Rc::new(move |sim, next| {
            if skill_state(sim, idx) == SKILL_STATE_HOLD {
                return hm;
            }
            atk_spd_adjust(ATTACK_FRAMES[nc][next.index()], atk_spd)
        })),
        animation_length: ATTACK_FRAMES[nc][INVALID],
        can_queue_after: hm,
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        paused_char: None,
    };
    advance_normal(sim, idx);
    info
}

fn charge(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    if can_detonate(sim, idx) {
        return Ok(special_charge_attack(sim, idx));
    }
    let windup = match sim.anim_state {
        AnimState::Idle | AnimState::ChargeAttack | AnimState::Skill => 13,
        AnimState::Burst => 11,
        _ => 0,
    };
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Electro);
    ai.durability = 25.0;
    ai.mult = T::CHARGE[talent];
    let pat = sim.pat_circle_on_primary(3.5);
    let d = CHARGE_HITMARK + windup;
    sim.queue_attack(ai, pat, d, d, Vec::new());
    Ok(ActionInfo {
        frames: Frames::Dynamic(Rc::new(move |_sim, next| CHARGE_FRAMES[next.index()] + windup)),
        animation_length: CHARGE_FRAMES[INVALID] + windup,
        can_queue_after: CHARGE_FRAMES[Action::Swap as usize] + windup,
        state: AnimState::ChargeAttack,
        queued: Vec::new(),
        paused_char: None,
    })
}

fn special_charge_attack(sim: &mut Sim, idx: usize) -> ActionInfo {
    let windup = if sim.anim_state == AnimState::Idle { 14 } else { 0 };
    sim.set_var(idx, "sc_dur", (SPECIAL_CA_START + windup) as f64);
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let talent = char_talent(sim, idx, 0);
            let mut ai = AttackInfo::new(idx, "Special Charge", tag::EXTRA, Element::Electro);
            ai.icd_tag = icd_tag::EXTRA_ATTACK;
            ai.durability = 25.0;
            ai.mult = T::CHARGESPECIAL[talent];
            let pat = sim.pat_circle_on_primary(5.0);
            sim.queue_attack(ai, pat, 0, 0, Vec::new());
            let src = sim.f;
            sim.set_var(idx, "sc_tick_src", src as f64);
            special_charge_ticker(sim, idx, src);
        }),
        SPECIAL_CA_START + windup,
    );
    ActionInfo {
        frames: Frames::Dynamic(Rc::new(move |sim, next| {
            sim.ivar(idx, "sc_dur") + SPECIAL_CHARGE_ENDLAG[next.index()]
        })),
        animation_length: 1200,
        can_queue_after: SPECIAL_CA_START + windup + SPECIAL_CHARGE_ENDLAG[SWAP],
        state: AnimState::ChargeAttack,
        queued: Vec::new(),
        paused_char: None,
    }
}

fn special_charge_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if prisms(sim, idx) == 0 {
        return;
    }
    if sim.ivar(idx, "sc_tick_src") != src {
        return;
    }
    if prisms(sim, idx) > 1 {
        let d = sim.ivar(idx, "sc_dur") + SPECIAL_CA_TICK;
        sim.set_var(idx, "sc_dur", d as f64);
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                special_charge_ssc(sim, idx, 0);
                special_charge_ticker(sim, idx, src);
            }),
            SPECIAL_CA_TICK,
        );
    } else {
        let d = sim.ivar(idx, "sc_dur") + SPECIAL_CA_LAST_TICK + SPECIAL_CA_FINISHER;
        sim.set_var(idx, "sc_dur", d as f64);
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                special_charge_ssc(sim, idx, SPECIAL_CA_FINISHER);
            }),
            SPECIAL_CA_LAST_TICK,
        );
    }
}

fn special_charge_ssc(sim: &mut Sim, idx: usize, delay: i32) {
    if prisms(sim, idx) <= 0 {
        return;
    }
    consume_prism(sim, idx, 1);
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Special Charge (Stellar-Conduct)", tag::DIRECT_STELLAR_CONDUCT, Element::Electro);
    ai.mult = T::CHARGESSC[talent];
    ai.use_em = true;
    ai.ignore_def_percent = 1.0;
    let pat = sim.pat_circle_on_primary(5.0);
    sim.queue_attack(ai, pat, delay, delay, Vec::new());
}

fn skill(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    if params.get("recast").copied().unwrap_or(0) != 0 {
        return skill_recast(sim, idx);
    }
    if params.get("hold").copied().unwrap_or(0) != 0 {
        return Ok(skill_hold(sim, idx));
    }
    Ok(skill_press(sim, idx))
}

fn skill_press(sim: &mut Sim, idx: usize) -> ActionInfo {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let talent = char_talent(sim, idx, 1);
            let mut ai = AttackInfo::new(idx, "Skill (Press)", tag::ELEMENTAL_ART, Element::Electro);
            ai.durability = 25.0;
            ai.mult = T::SKILLPRESS[talent];
            let pat = sim.pat_box_on_player(Some(Point::new(0.0, -0.4)), 2.5, 10.0);
            sim.queue_attack(ai, pat, SKILL_HITMARK - SKILL_CD_START, SKILL_HITMARK - SKILL_CD_START, vec![particle_cb(idx)]);
            add_skill_state(sim, idx, SKILL_STATE_PRESS);
        }),
        SKILL_CD_START,
    );
    sim.set_cd_with_delay(idx, Action::Skill, 18 * 60, SKILL_CD_START);
    ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[Action::Swap as usize], AnimState::Skill)
}

fn skill_hold(sim: &mut Sim, idx: usize) -> ActionInfo {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let talent = char_talent(sim, idx, 1);
            let mut ai = AttackInfo::new(idx, "Skill (Hold)", tag::ELEMENTAL_ART, Element::Electro);
            ai.durability = 25.0;
            ai.mult = T::SKILLHOLD[talent];
            let pat = AttackPattern::single_target(sim.primary_target_key());
            sim.queue_attack(ai, pat, SKILL_HOLD_HITMARK - SKILL_HOLD_CD_START, SKILL_HOLD_HITMARK - SKILL_HOLD_CD_START, vec![particle_cb(idx)]);
            add_skill_state(sim, idx, SKILL_STATE_HOLD);
        }),
        SKILL_HOLD_CD_START,
    );
    sim.set_cd_with_delay(idx, Action::Skill, 18 * 60, SKILL_HOLD_CD_START);
    ActionInfo::abil(SKILL_HOLD_FRAMES, SKILL_HOLD_FRAMES[Action::Swap as usize], AnimState::Skill)
}

fn skill_recast(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    if !sim.mod_active(idx, SKILL_RECAST_KEY) {
        return Err("cannot recast skill, not in recast period".to_string());
    }
    sim.add_status(idx, SKILL_RECAST_CD_KEY, 90, false);
    if skill_state(sim, idx) == SKILL_STATE_PRESS {
        sim.set_var(idx, "skill_state", SKILL_STATE_HOLD as f64);
        sim.set_var(idx, "skill_src", -1.0);
    } else {
        sim.set_var(idx, "skill_state", SKILL_STATE_PRESS as f64);
        let src = sim.f;
        sim.set_var(idx, "skill_src", src as f64);
        sim.add_task(Box::new(move |sim| skill_ticker(sim, idx, src)), SKILL_INTERVAL);
        let dur = sim.mod_duration(idx, SKILL_KEY);
        sim.add_task(
            Box::new(move |sim| {
                if sim.ivar(idx, "skill_src") != src {
                    return;
                }
                skill_detonate(sim, idx);
            }),
            dur,
        );
    }
    Ok(ActionInfo::abil(SKILL_RECAST_FRAMES, SKILL_RECAST_FRAMES[Action::Dash as usize], AnimState::Skill))
}

fn burst(sim: &mut Sim, idx: usize) -> ActionInfo {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let talent = char_talent(sim, idx, 2);
            let mut ai = AttackInfo::new(idx, "Burst", tag::ELEMENTAL_BURST, Element::Electro);
            ai.durability = 50.0;
            ai.mult = T::BURST[talent];
            ai.flat_dmg = T::BURSTEM[talent] * sim.stat(idx, EM);
            let pat = sim.pat_circle_on_player(None, 6.0);
            sim.queue_attack(ai, pat, 0, 0, Vec::new());
        }),
        BURST_HITMARK,
    );
    for delay in BURST_PRISM_DELAY {
        sim.queue_char_task(idx, Box::new(move |sim| add_prism(sim, idx)), delay);
    }
    sim.set_cd(idx, Action::Burst, 15 * 60);
    sim.consume_energy(idx, 4);
    ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[Action::Swap as usize], AnimState::Burst)
}

impl CharacterKit for MityaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // prismInit: every Stellar Conduct (any actor) feeds the prism gain window.
        sim.set_var(idx, "prism_src", -1.0);
        sim.set_var(idx, "skill_src", -1.0);
        sim.subscribe(EV_STELLAR_CONDUCT, "mitya-prism", move |sim, _ev| {
            let was_active = sim.mod_active(idx, PRISM_GAIN_KEY);
            sim.add_status(idx, PRISM_GAIN_KEY, PRISM_GAIN_DUR + a1_prism_gain_dur(sim, idx), false);
            if was_active {
                return;
            }
            let src = sim.f;
            sim.set_var(idx, "prism_src", src as f64);
            sim.add_task(Box::new(move |sim| prism_ticker(sim, idx, src)), 48);
        });

        // stellarInit: EM-scaled base damage on direct Stellar-Conduct hits.
        sim.set_custom(STELLAR_CONDUCT_ENABLE_KEY, 1.0);
        sim.subscribe_enemy_hit(STELLAR_BONUS_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
            if ae.info.attack_tag != tag::DIRECT_STELLAR_CONDUCT {
                return;
            }
            let em = sim.stat(idx, EM);
            let v = ae.info.trace_base_stat(sim.tracing, idx, "em", em, 1.0, 0.028e-2, 0.14);
            let bonus = (v * 0.028e-2).min(0.14);
            ae.info.base_dmg_bonus += bonus;
            if sim.tracing {
                ae.info.trace_base_mods[idx] += bonus;
            }
        });

        // A1: 30 EM per prism to the whole party while the press skill state is up.
        if sim.chars[idx].ascension >= 1 {
            for ci in 0..sim.chars.len() {
                sim.add_stat_mod(
                    ci,
                    A1_KEY,
                    -1,
                    false,
                    EM,
                    false,
                    Box::new(move |sim, _ci| {
                        if skill_state(sim, idx) != SKILL_STATE_PRESS {
                            return None;
                        }
                        let mut m = new_stats();
                        m[EM] = 30.0 * prisms(sim, idx) as f64;
                        Some(m)
                    }),
                    None,
                );
            }
        }

        // C1: 40% CD to the active character while the skill is up.
        if sim.chars[idx].cons >= 1 {
            for ci in 0..sim.chars.len() {
                sim.add_stat_mod(
                    ci,
                    C1_KEY,
                    -1,
                    false,
                    CD,
                    false,
                    Box::new(move |sim, c| {
                        if sim.active != c || !sim.mod_active(idx, SKILL_KEY) {
                            return None;
                        }
                        let mut m = new_stats();
                        m[CD] = 0.4;
                        Some(m)
                    }),
                    None,
                );
            }
        }

        // C2: 123 EM (press, party-wide) / 234 EM (hold, active only).
        if sim.chars[idx].cons >= 2 {
            for ci in 0..sim.chars.len() {
                sim.add_stat_mod(
                    ci,
                    C2_KEY,
                    -1,
                    false,
                    EM,
                    false,
                    Box::new(move |sim, c| {
                        match skill_state(sim, idx) {
                            SKILL_STATE_PRESS => {
                                let mut m = new_stats();
                                m[EM] = 123.0;
                                Some(m)
                            }
                            SKILL_STATE_HOLD => {
                                if sim.active != c {
                                    return None;
                                }
                                let mut m = new_stats();
                                m[EM] = 234.0;
                                Some(m)
                            }
                            _ => None,
                        }
                    }),
                    None,
                );
            }
        }

        // C6: direct Stellar-Conduct hits get +20% elevation damage.
        if sim.chars[idx].cons >= 6 {
            sim.subscribe_apply_attack(C6_KEY, move |_sim, _e, ae| {
                if ae.info.attack_tag != tag::DIRECT_STELLAR_CONDUCT {
                    return;
                }
                ae.info.elevation += 0.2;
            });
        }
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && p.get("recast").copied().unwrap_or(0) != 0 {
            if sim.mod_active(idx, SKILL_RECAST_CD_KEY) {
                return Some((false, Failure::SkillCD));
            }
            return Some((true, Failure::NoFailure));
        }
        None
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge && can_detonate(sim, idx) {
            return Some(0.0);
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("core") => Some(Ok(skill_state(sim, idx) as f64)),
            Some("prisms") => Some(Ok(prisms(sim, idx) as f64)),
            _ => None,
        }
    }

    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => Ok(attack(sim, idx)),
            Action::Charge => charge(sim, idx),
            Action::Skill => skill(sim, idx, params),
            Action::Burst => Ok(burst(sim, idx)),
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
}
