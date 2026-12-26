use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_data::talents::wanderer as T;

use crate::kit::*;

const SKILL_KEY: &str = "windfavored-state";
const A4_KEY: &str = "wanderer-a4";
const A4_PREVENT: &str = "wanderer-a4-prevent";
const A1_ELECTRO_KEY: &str = "wanderer-a1-electro";
const A1_ELECTRO_ICD_KEY: &str = "wanderer-a1-electro-icd";
const A1_PYRO_KEY: &str = "wanderer-a1-pyro";
const A1_CRYO_KEY: &str = "wanderer-a1-cryo";
const PLUNGE_AVAILABLE_KEY: &str = "wanderer-plunge-available";

const ATTACK_FRAMES_NORMAL: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(11, 35);
    t[0][ATTACK] = 26;
    t[0][CHARGE] = 24;
    t[0][SKILL] = 12;
    t[0][BURST] = 12;
    t[0][DASH] = 12;
    t[1] = init_normal_cancel_slice(6, 39);
    t[1][ATTACK] = 18;
    t[1][CHARGE] = 27;
    t[1][SKILL] = 5;
    t[1][BURST] = 5;
    t[1][DASH] = 6;
    t[1][JUMP] = 5;
    t[1][SWAP] = 5;
    t[2] = init_normal_cancel_slice(41, 76);
    t[2][ATTACK] = 64;
    t[2][CHARGE] = 50;
    t[2][SKILL] = 33;
    t[2][BURST] = 33;
    t[2][DASH] = 34;
    t[2][JUMP] = 34;
    t[2][SWAP] = 33;
    t
};
const ATTACK_FRAMES_E: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(15, 43);
    t[0][ATTACK] = 30;
    t[0][CHARGE] = 31;
    t[1] = init_normal_cancel_slice(3, 34);
    t[1][ATTACK] = 17;
    t[1][CHARGE] = 23;
    t[1][SKILL] = 4;
    t[1][BURST] = 6;
    t[1][DASH] = 5;
    t[1][JUMP] = 5;
    t[2] = init_normal_cancel_slice(40, 70);
    t[2][ATTACK] = 54;
    t[2][CHARGE] = 53;
    t[2][SKILL] = 33;
    t[2][BURST] = 33;
    t[2][JUMP] = 33;
    t
};
const ATTACK_RELEASE_NORMAL: [&[i32]; 3] = [&[11], &[6], &[32, 41]];
const ATTACK_RELEASE_E: [&[i32]; 3] = [&[15], &[3], &[32, 40]];
const ATTACK_RADIUS_E: [f64; 3] = [2.5, 2.5, 3.0];
const ATTACK_CQA_NORMAL: [i32; 3] = [11, 5, 33];
const ATTACK_CQA_E: [i32; 3] = [15, 3, 33];
const A4_RELEASE: [i32; 4] = [16, 18, 21, 25];
const A4_HITMARK: i32 = 30;

const CHARGE_FRAMES_NORMAL: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(69);
    t[ATTACK] = 51;
    t[CHARGE] = 50;
    t[SKILL] = 49;
    t[BURST] = 49;
    t[DASH] = 37;
    t[JUMP] = 37;
    t[SWAP] = 47;
    t
};
const CHARGE_FRAMES_E: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(70);
    t[ATTACK] = 49;
    t[CHARGE] = 49;
    t[SKILL] = 38;
    t[BURST] = 38;
    t[DASH] = 38;
    t[JUMP] = 38;
    t
};
const BURST_FRAMES_NORMAL: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(101);
    t[ATTACK] = 94;
    t[CHARGE] = 96;
    t[SKILL] = 95;
    t[DASH] = 97;
    t[JUMP] = 96;
    t[SWAP] = 94;
    t
};
const BURST_FRAMES_E: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(145);
    t[ATTACK] = 117;
    t[CHARGE] = 119;
    t[DASH] = 119;
    t[JUMP] = 119;
    t[WALK] = 117;
    t
};

const DASH_FRAMES_E: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(24);
    t[ATTACK] = 21;
    t[CHARGE] = 21;
    t[SKILL] = 5;
    t[DASH] = 22;
    t[JUMP] = 22;
    t[WALK] = 22;
    t
};
const JUMP_FRAMES_E: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(46);
    t[ATTACK] = 22;
    t[CHARGE] = 22;
    t[SKILL] = 5;
    t[BURST] = 5;
    t[DASH] = 5;
    t[WALK] = 45;
    t
};

fn a4_proc(sim: &mut Sim, idx: usize) -> bool {
    if !sim.mod_active(idx, A4_KEY) {
        return false;
    }
    if sim.mod_active(idx, A4_PREVENT) {
        return false;
    }
    sim.delete_mod(idx, A4_KEY);
    sim.add_status(idx, A4_PREVENT, 20, true);
    let mut a4_mult = 0.35;
    if sim.mod_active(idx, "wanderer-c1-atkspd") {
        a4_mult = 0.6;
    }
    let mut ai = AttackInfo::new(idx, "Gales of Reverie", tag::NONE, Element::Anemo);
    ai.icd_tag = icd_tag::WANDERER_A4;
    ai.icd_group = icd_group::WANDERER_A4;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = a4_mult;
    let pat = sim.pat_circle_player_to_primary(1.0);
    for i in 0..4 {
        sim.queue_attack(ai.clone(), pat.clone(), A4_RELEASE[i], A4_RELEASE[i] + A4_HITMARK, Vec::new());
    }
    true
}

fn a4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if sim.chars[idx].ascension < 4 {
            return;
        }
        if !sim.mod_active(idx, SKILL_KEY)
            || sim.mod_active(idx, A4_KEY)
            || sim.mod_active(idx, "wanderer-a4-icd")
        {
            return;
        }
        sim.add_status(idx, "wanderer-a4-icd", 6, true);
        let prob = sim.var(idx, "wanderer_a4_prob");
        if sim.rng.float64() > prob {
            sim.set_var(idx, "wanderer_a4_prob", prob + 0.12);
            return;
        }
        sim.set_var(idx, "wanderer_a4_prob", 0.16);
        sim.add_status(idx, A4_KEY, 20 * 60, true);
        if sim.anim_state == AnimState::Dash {
            a4_proc(sim, idx);
        }
    }))
}

fn a1_electro_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if sim.chars[idx].ascension < 1 {
            return;
        }
        if !sim.mod_active(idx, A1_ELECTRO_KEY) {
            return;
        }
        if sim.mod_active(idx, A1_ELECTRO_ICD_KEY) {
            return;
        }
        sim.add_status(idx, A1_ELECTRO_ICD_KEY, 12, true);
        sim.add_energy(idx, "wanderer-a1-electro-energy", 0.8);
    }))
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if !sim.mod_active(idx, SKILL_KEY) {
            return;
        }
        if sim.mod_active(idx, "wanderer-particle-icd") {
            return;
        }
        sim.add_status(idx, "wanderer-particle-icd", 2 * 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("wanderer", 1.0, Element::Anemo, delay);
    }))
}



fn add_a1_buff(sim: &mut Sim, idx: usize, ele: Element) {
    match ele {
        Element::Hydro => {
            let max = sim.ivar(idx, "wanderer_max_points") + 20;
            sim.set_var(idx, "wanderer_max_points", max as f64);
            let pts = sim.ivar(idx, "wanderer_points") + 20;
            sim.set_var(idx, "wanderer_points", pts as f64);
        }
        Element::Pyro => {
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[ATKP] = 0.3;
                Some(st)
            });
            sim.add_stat_mod(idx, A1_PYRO_KEY, 1200, true, ATKP, false, amount, None);
        }
        Element::Cryo => {
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[CR] = 0.2;
                Some(st)
            });
            sim.add_stat_mod(idx, A1_CRYO_KEY, 1200, true, CR, false, amount, None);
        }
        Element::Electro => {
            sim.add_status(idx, A1_ELECTRO_KEY, 1200, true);
        }
        _ => {}
    }
}

fn absorb_check_a1(sim: &mut Sim, idx: usize) {
    let pat = sim.pat_circle_on_player(None, 5.0);
    let mut valid = vec![
        Element::Pyro,
        Element::Hydro,
        Element::Electro,
        Element::Cryo,
    ];
    let mut proc = false;
    for _ in 0..2 {
        let ele = sim.absorb_check(idx, &pat, &valid).unwrap_or(Element::NoElement);
        if ele == Element::NoElement {
            continue;
        }
        add_a1_buff(sim, idx, ele);
        valid.retain(|e| *e != ele);
        proc = true;
    }
    if proc && sim.chars[idx].cons >= 4 {
        let ele = valid[sim.rng.intn(valid.len() as i32) as usize];
        add_a1_buff(sim, idx, ele);
    }
}

fn deplete_tick(sim: &mut Sim, idx: usize) {
    if sim.mod_active(idx, SKILL_KEY) {
        let pts = sim.ivar(idx, "wanderer_points") - 1;
        sim.set_var(idx, "wanderer_points", pts as f64);
        sim.add_task(Box::new(move |sim| deplete_tick(sim, idx)), 6);
    }
}

fn skill_end_routine(sim: &mut Sim, idx: usize) -> i32 {
    sim.delete_mod(idx, SKILL_KEY);
    sim.swap_cd = 26;
    sim.delete_mod(idx, A4_KEY);
    sim.delete_mod(idx, A4_PREVENT);
    sim.set_var(idx, "wanderer_points", 0.0);
    sim.set_var(idx, "wanderer_a4_prob", 0.16);
    sim.set_cd(idx, Action::Skill, 360);
    sim.delete_mod(idx, A1_PYRO_KEY);
    sim.delete_mod(idx, A1_CRYO_KEY);
    sim.delete_mod(idx, A1_ELECTRO_KEY);
    sim.delete_mod(idx, "wanderer-c1-atkspd");
    sim.add_status(idx, PLUNGE_AVAILABLE_KEY, 26, true);
    26
}

fn check_for_skill_end(sim: &mut Sim, idx: usize) -> i32 {
    if sim.mod_active(idx, SKILL_KEY) && sim.ivar(idx, "wanderer_points") <= 0 {
        return skill_end_routine(sim, idx);
    }
    0
}

fn skill_activate(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    sim.add_status(idx, SKILL_KEY, 20 * 60, true);
    sim.swap_cd = i16::MAX as i32;
    sim.set_var(idx, "wanderer_points", 100.0);
    sim.set_var(idx, "wanderer_max_points", 100.0);
    sim.set_var(idx, "wanderer_c6", 0.0);
    sim.add_task(Box::new(move |sim| deplete_tick(sim, idx)), 6);
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Hanega: Song of the Wind",
        tag::ELEMENTAL_ART,
        Element::Anemo,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILL[talent];
    let ap = sim.pat_circle_on_player(None, 6.0);
    sim.queue_attack(ai, ap, 2, 2, Vec::new());
    if sim.chars[idx].ascension >= 1 {
        absorb_check_a1(sim, idx);
    }
    if sim.chars[idx].cons >= 1 {
        stat(sim, idx, "wanderer-c1-atkspd", 1200, &[(ATK_SPD, 0.1)]);
    }
    let fr = init_abil_slice(28);
    Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Skill))
}

fn skill_deactivate(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let delay = skill_end_routine(sim, idx);
    let mut fr = init_abil_slice(delay);
    fr[LOW_PLUNGE] = 7;
    Ok(ActionInfo::abil(fr, 7, AnimState::Idle))
}

fn skill(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    if !sim.mod_active(idx, SKILL_KEY) {
        return skill_activate(sim, idx);
    }
    skill_deactivate(sim, idx)
}

fn attack_windup_normal(sim: &Sim, idx: usize) -> i32 {
    match sim.last_action.kind {
        Action::Attack => {
            if sim.chars[idx].normal_counter == 0 {
                3
            } else {
                0
            }
        }
        Action::Charge | Action::Burst => -2,
        _ => 0,
    }
}

fn attack_windup_e(sim: &Sim) -> i32 {
    match sim.last_action.kind {
        Action::Dash => -3,
        Action::Charge | Action::Jump => -2,
        _ => 0,
    }
}

fn charge_windup_normal(sim: &Sim) -> i32 {
    match sim.last_action.kind {
        Action::Attack => -2,
        Action::LowPlunge => -4,
        _ => 0,
    }
}

fn charge_windup_e(sim: &Sim) -> i32 {
    match sim.last_action.kind {
        Action::Attack => -4,
        Action::Charge | Action::Jump => -7,
        Action::Burst => -2,
        Action::Dash => -9,
        _ => 0,
    }
}

fn attack_info_with_windup(
    windup: i32,
    table: &'static [[i32; FRAMES_LEN]],
    row: usize,
    atkspd: f64,
    cqa: i32,
) -> ActionInfo {
    let mut fr = [0i32; FRAMES_LEN];
    for a in 0..FRAMES_LEN {
        fr[a] = windup + atk_spd_adjust(table[row][a], atkspd);
    }
    ActionInfo {
        frames: Frames::Abil(fr),
        animation_length: windup + table[row][INVALID],
        can_queue_after: windup + cqa,
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        paused_char: None,
    }
}

fn charge_info_with_windup(
    windup: i32,
    table: &'static [i32; FRAMES_LEN],
    atkspd: f64,
    cqa: i32,
) -> ActionInfo {
    let mut fr = [0i32; FRAMES_LEN];
    for a in 0..FRAMES_LEN {
        fr[a] = windup + atk_spd_adjust(table[a], atkspd);
    }
    ActionInfo {
        frames: Frames::Abil(fr),
        animation_length: windup + table[INVALID],
        can_queue_after: windup + cqa,
        state: AnimState::ChargeAttack,
        queued: Vec::new(),
        paused_char: None,
    }
}

fn attack(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let delay = check_for_skill_end(sim, idx);
    if sim.mod_active(idx, SKILL_KEY) {
        return windfavored_attack(sim, idx, params);
    }
    let windup = attack_windup_normal(sim, idx) + delay;
    let n = sim.chars[idx].normal_counter as usize;
    let travel = params.get("travel").copied().unwrap_or(5);
    let talent = char_talent(sim, idx, 0);
    for i in 0..T::ATTACK[n].len() {
        let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Anemo);
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = T::ATTACK[n][i][talent];
        let ap = sim.pat_circle_player_to_primary(1.0);
        let release = windup + ATTACK_RELEASE_NORMAL[n][i];
        let mut cbs = vec![a4_cb(idx), a1_electro_cb(idx)];
        cbs.extend(c6_cb(sim, idx, ai.mult));
        cbs.push(particle_cb(idx));
        sim.queue_attack(ai, ap, release, release + travel, cbs);
    }
    let atkspd = sim.stat(idx, ATK_SPD);
    let info = attack_info_with_windup(
        windup,
        &ATTACK_FRAMES_NORMAL,
        n,
        atkspd,
        ATTACK_CQA_NORMAL[n],
    );
    advance_normal(sim, idx);
    Ok(info)
}

fn windfavored_attack(
    sim: &mut Sim,
    idx: usize,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    let windup = attack_windup_e(sim);
    let n = sim.chars[idx].normal_counter as usize;
    let travel = params.get("travel").copied().unwrap_or(5);
    let talent_atk = char_talent(sim, idx, 0);
    let talent_skill = char_talent(sim, idx, 1);
    for i in 0..T::ATTACK[n].len() {
        let mut ai = AttackInfo::new(
            idx,
            &format!("Normal {n} (Windfavored)"),
            tag::NORMAL,
            Element::Anemo,
        );
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = T::SKILLNABONUS[talent_skill] * T::ATTACK[n][i][talent_atk];
        let ap = sim.pat_circle_player_to_primary(ATTACK_RADIUS_E[n]);
        let release = windup + ATTACK_RELEASE_E[n][i];
        let mut cbs = vec![a4_cb(idx), a1_electro_cb(idx)];
        cbs.extend(c6_cb(sim, idx, ai.mult));
        cbs.push(particle_cb(idx));
        sim.queue_attack(ai, ap, release, release + travel, cbs);
    }
    let atkspd = sim.stat(idx, ATK_SPD);
    let info = attack_info_with_windup(windup, &ATTACK_FRAMES_E, n, atkspd, ATTACK_CQA_E[n]);
    advance_normal(sim, idx);
    Ok(info)
}

fn charge_attack(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let delay = check_for_skill_end(sim, idx);
    if sim.mod_active(idx, SKILL_KEY) {
        return windfavored_charge_attack(sim, idx);
    }
    let windup = charge_windup_normal(sim) + delay;
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Anemo);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::CHARGE[talent];
    let ap = sim.pat_circle_on_enemy(sim.primary_enemy_idx(), 2.5);
    let hm = windup + 34;
    let cbs = vec![a4_cb(idx), a1_electro_cb(idx), particle_cb(idx)];
    sim.queue_attack(ai, ap, hm, hm, cbs);
    let atkspd = sim.stat(idx, ATK_SPD);
    Ok(charge_info_with_windup(
        windup,
        &CHARGE_FRAMES_NORMAL,
        atkspd,
        CHARGE_FRAMES_NORMAL[DASH],
    ))
}

fn windfavored_charge_attack(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let windup = charge_windup_e(sim);
    let talent_atk = char_talent(sim, idx, 0);
    let talent_skill = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Charge Attack (Windfavored)",
        tag::EXTRA,
        Element::Anemo,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLCABONUS[talent_skill] * T::CHARGE[talent_atk];
    let ap = sim.pat_circle_on_enemy(sim.primary_enemy_idx(), 3.5);
    let hm = windup + 36;
    let cbs = vec![a4_cb(idx), a1_electro_cb(idx), particle_cb(idx)];
    sim.queue_attack(ai, ap, hm, hm, cbs);
    let atkspd = sim.stat(idx, ATK_SPD);
    Ok(charge_info_with_windup(
        windup,
        &CHARGE_FRAMES_E,
        atkspd,
        CHARGE_FRAMES_E[DASH],
    ))
}

fn burst(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let delay = check_for_skill_end(sim, idx);
    if sim.mod_active(idx, SKILL_KEY) {
        return windfavored_burst(sim, idx);
    }
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "Kyougen: Five Ceremonial Plays",
        tag::ELEMENTAL_BURST,
        Element::Anemo,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURST[talent];
    let ap = sim.pat_circle_on_enemy(sim.primary_enemy_idx(), 5.0);
    for i in 0..5 {
        sim.queue_attack(
            ai.clone(),
            ap.clone(),
            delay + 55,
            delay + 92 + i * 6,
            Vec::new(),
        );
    }
    sim.set_cd(idx, Action::Burst, 15 * 60);
    sim.consume_energy(idx, 5);
    let mut fr = [0i32; FRAMES_LEN];
    for a in 0..FRAMES_LEN {
        fr[a] = delay + BURST_FRAMES_NORMAL[a];
    }
    Ok(ActionInfo {
        frames: Frames::Abil(fr),
        animation_length: delay + BURST_FRAMES_NORMAL[INVALID],
        can_queue_after: delay + BURST_FRAMES_NORMAL[ATTACK],
        state: AnimState::Burst,
        queued: Vec::new(),
        paused_char: None,
    })
}

fn windfavored_burst(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "Kyougen: Five Ceremonial Plays (Windfavored)",
        tag::ELEMENTAL_BURST,
        Element::Anemo,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURST[talent];
    if sim.chars[idx].cons >= 2 {
        let used = sim.ivar(idx, "wanderer_max_points") - sim.ivar(idx, "wanderer_points");
        stat(sim, idx, "wanderer-c2-burstbonus", BURST_FRAMES_E[INVALID], &[(DMG_P, (used as f64 * 0.04).min(2.0))]);
    }
    let ap = sim.pat_circle_on_enemy(sim.primary_enemy_idx(), 5.0);
    for i in 0..5 {
        sim.queue_attack(ai.clone(), ap.clone(), 55, 92 + i * 6, Vec::new());
    }
    sim.set_cd(idx, Action::Burst, 15 * 60);
    sim.consume_energy(idx, 5);
    sim.swap_cd = 26;
    sim.set_var(idx, "wanderer_points", 0.0);
    let fr = BURST_FRAMES_E;
    Ok(ActionInfo::abil(fr, fr[WALK], AnimState::Burst))
}

fn windfavored_dash(sim: &mut Sim, idx: usize) -> ActionInfo {
    let a4_triggered = a4_proc(sim, idx);
    if !a4_triggered {
        sim.add_var(idx, "wanderer_points", -15.0);
    }
    ActionInfo::abil(DASH_FRAMES_E, DASH_FRAMES_E[SKILL], AnimState::Dash)
}

fn dash(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let delay = check_for_skill_end(sim, idx);
    if sim.mod_active(idx, SKILL_KEY) {
        return Ok(windfavored_dash(sim, idx));
    }
    let p = params.clone();
    let fnow = sim.f;
    sim.tasks.add(
        Box::new(move |sim| {
            sim.apply_dash_cd(idx);
            let len = sim.dash_length(idx);
            let pp = p.clone();
            sim.add_task(
                Box::new(move |sim| {
                    let req = sim.abil_stam_cost(idx, Action::Dash, &pp);
                    sim.use_stam(req, Action::Dash);
                }),
                len - 1,
            );
        }),
        delay,
        fnow,
    );
    let length = sim.dash_length(idx) + delay;
    let fr = init_abil_slice(length);
    Ok(ActionInfo::abil(fr, length, AnimState::Dash))
}

fn jump(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let delay = check_for_skill_end(sim, idx);
    if sim.mod_active(idx, SKILL_KEY) {
        return Ok(ActionInfo::abil(
            JUMP_FRAMES_E,
            JUMP_FRAMES_E[SKILL],
            AnimState::Jump,
        ));
    }
    let length = sim.default_jump(idx).animation_length + delay;
    Ok(ActionInfo::abil(init_abil_slice(length), length, AnimState::Jump))
}

fn walk(sim: &mut Sim, idx: usize, p: &Params) -> ActionInfo {
    let f = check_for_skill_end(sim, idx) + arg(p, "f", 1);
    ActionInfo::abil(init_abil_slice(f), f, AnimState::Walk)
}

fn low_plunge(sim: &mut Sim, idx: usize, p: &Params) -> Acted {
    let delay = if check_for_skill_end(sim, idx) > 0 { 7 } else { 0 };
    sim.airborne = AirborneSource::Grounded;
    if !on(sim, idx, PLUNGE_AVAILABLE_KEY) {
        return Err("only plunge after skill ends".into());
    }
    sim.delete_mod(idx, PLUNGE_AVAILABLE_KEY);
    let t = char_talent(sim, idx, 0);
    if arg(p, "collision", 0) > 0 {
        let mut ai = attack_info(idx, "Plunge Collision", tag::PLUNGE, Element::Anemo, T::PLUNGE[t]);
        ai.durability = 0.0;
        let ap = sim.pat_circle_on_player(None, 1.5);
        sim.queue_attack(ai, ap, 36 + delay, 36 + delay, Vec::new());
    }
    let ai = attack_info(idx, "Low Plunge Attack", tag::PLUNGE, Element::Anemo, T::LOWPLUNGE[t]);
    let ap = sim.pat_circle_on_player(None, 3.0);
    sim.queue_attack(ai, ap, 41 + delay, 41 + delay, Vec::new());
    let fr = abil_frames(72, [(ATTACK, 65), (CHARGE, 64), (BURST, 65), (DASH, 41), (SWAP, 57)]);
    Ok(ActionInfo::abil(fr, 41, AnimState::PlungeAttack))
}

fn c6_cb(sim: &Sim, idx: usize, mult: f64) -> Option<AttackCallback> {
    if sim.chars[idx].cons < 6 {
        return None;
    }
    let done = var(false);
    Some(Rc::new(RefCell::new(move |s: &mut Sim, a: &AttackCB| {
        let pts = s.ivar(idx, "wanderer_points");
        if done.get() || !on(s, idx, SKILL_KEY) || pts <= 0 {
            return;
        }
        done.set(true);
        if s.ivar(idx, "wanderer_c6") < 5 && pts < 40 && icd(s, idx, "wanderer-c6-icd", 12) {
            s.add_var(idx, "wanderer_c6", 1.0);
            s.add_var(idx, "wanderer_points", 4.0);
        }
        let Some(e) = s.enemies.iter().position(|e| e.key == a.target_key) else { return };
        let mut ai = attack_info(idx, "Shugen: The Curtains’ Melancholic Sway", tag::NORMAL, Element::Anemo, mult * 0.4);
        ai.icd_tag = icd_tag::WANDERER_C6;
        ai.icd_group = icd_group::WANDERER_C6;
        let ap = s.pat_circle_on_enemy(e, 2.0);
        s.queue_attack(ai, ap, 8, 8, Vec::new());
    })))
}

pub fn action_stam(
    sim: &Sim,
    idx: usize,
    action: Action,
    _params: &HashMap<String, i32>,
) -> Option<f64> {
    if matches!(action, Action::Charge | Action::Dash) && sim.mod_active(idx, SKILL_KEY) {
        return Some(0.0);
    }
    None
}

pub fn condition(sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
    match fields[0].as_str() {
        "skydweller-points" => Some(Ok(if sim.mod_active(idx, SKILL_KEY) {
            sim.ivar(idx, "wanderer_points") as f64
        } else {
            0.0
        })),
        _ => None,
    }
}

pub fn init(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "wanderer_max_points", 100.0);
    sim.set_var(idx, "wanderer_a4_prob", 0.16);
    sim.subscribe(
        EV_STATE_CHANGE,
        &format!("wanderer-onremoved-{idx}"),
        move |sim, ev| {
            if let Event::StateChange { prev, next, .. } = ev {
                if *prev == AnimState::Burst
                    && *next == AnimState::Swap
                    && sim.active == idx
                    && sim.mod_active(idx, SKILL_KEY)
                    && sim.ivar(idx, "wanderer_points") <= 0
                {
                    skill_end_routine(sim, idx);
                }
            }
        },
    );
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => attack(sim, idx, params),
        Action::Charge => charge_attack(sim, idx),
        Action::Skill => skill(sim, idx),
        Action::Burst => burst(sim, idx),
        Action::Dash => dash(sim, idx, params),
        Action::Jump => jump(sim, idx),
        Action::Walk => Ok(walk(sim, idx, params)),
        Action::LowPlunge => low_plunge(sim, idx, params),
        other => make_ability(other),
    }
}
