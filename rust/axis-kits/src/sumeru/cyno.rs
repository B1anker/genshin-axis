use std::collections::HashMap;

use axis_core::stellar::POLESTAR_FIELD_KEY;
use axis_data::talents::cyno as T;

use super::particle_cb;
use crate::kit::*;

const C1_REV: &str = "cyno-together-we-rise";

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(14, 28);
    t[0][ATTACK] = 15;
    t[1] = init_normal_cancel_slice(17, 23);
    t[1][ATTACK] = 22;
    t[2] = init_normal_cancel_slice(22, 27);
    t[2][CHARGE] = 26;
    t[3] = init_normal_cancel_slice(27, 58);
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[14], &[17], &[13, 22], &[27]];
const ATTACK_HITLAG: [&[f64]; 4] = [&[0.01], &[0.06], &[0.0, 0.02], &[0.04]];
const ATTACK_DEFHALT: [&[bool]; 4] = [&[false], &[true], &[false, true], &[true]];

const ATTACKB_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(12, 28);
    t[0][ATTACK] = 16;
    t[1] = init_normal_cancel_slice(14, 35);
    t[1][ATTACK] = 31;
    t[2] = init_normal_cancel_slice(18, 41);
    t[2][CHARGE] = 39;
    t[3] = init_normal_cancel_slice(14, 36);
    t[3][ATTACK] = 27;
    t[4] = init_normal_cancel_slice(40, 62);
    t
};
const ATTACKB_HITMARKS: [&[i32]; 5] = [&[12], &[14], &[18], &[5, 14], &[40]];
const ATTACKB_HITLAG: [&[f64]; 5] = [&[0.01], &[0.01], &[0.03], &[0.01, 0.03], &[0.05]];
const ATTACKB_DEFHALT: [&[bool]; 5] = [&[false], &[false], &[false], &[false, false], &[true]];
const ATTACKB_RADIUS: [f64; 5] = [2.0, 2.0, 2.5, 2.5, 3.5];
const ATTACKB_OFFSET: [f64; 5] = [1.0, 1.0, -0.2, 0.8, 1.5];

fn extend_status(sim: &mut Sim, idx: usize, key: &str, ext: i32) -> bool {
    let f = sim.f;
    let mut found = None;
    if let Some(m) = sim.chars[idx]
        .mods
        .iter_mut()
        .find(|m| m.key == key && m.active(f))
    {
        m.extension += ext;
        if m.extension < 0 {
            m.extension = 0;
        }
        found = Some((m.event_idx, m.exp(), m.extension));
    }
    if let Some((event_idx, exp, total_ext)) = found {
        sim.log_set_ended(event_idx, exp);
        let eidx = sim.log_new("status", idx as i32, "mod extended");
        sim.log_w(eidx, "key", key);
        sim.log_w(eidx, "amt", ext);
        sim.log_w(eidx, "expiry", exp);
        sim.log_w(eidx, "ext", total_ext);
        true
    } else {
        false
    }
}

fn revelation(sim: &Sim, idx: usize) -> bool {
    *sim.chars[idx].params.get("revelation").unwrap_or(&1) > 0
}

fn is_stellar_radiance(sim: &Sim, idx: usize) -> bool {
    revelation(sim, idx)
        && sim.mod_active(idx, POLESTAR_FIELD_KEY)
}

fn trigger_skill_cd(sim: &mut Sim, idx: usize) {
    if sim.charges(idx, Action::Skill) > 0 {
        sim.set_cd(idx, Action::Skill, 450);
    }
    if sim.charges(idx, Action::SpecialSkill) > 0 {
        sim.set_cd(idx, Action::SpecialSkill, 180);
    }
}

fn cyno_q_stat() -> StatFn {
    Box::new(|_, _| {
        let mut st = new_stats();
        st[EM] = 100.0;
        Some(st)
    })
}

fn renewal_burst_mod(sim: &mut Sim, idx: usize, dur: i32) {
    sim.add_stat_mod(idx, "cyno-q", dur, true, EM, false, cyno_q_stat(), None);
}

fn reset_counters(sim: &mut Sim, idx: usize) {
    sim.chars[idx].normal_counter = 0;
    sim.set_var(idx, "normal_b", 0.0);
}

/// The burst state counts its own normal attacks.
fn advance_counter(sim: &mut Sim, idx: usize) {
    if on(sim, idx, "cyno-q") {
        let n = (sim.ivar(idx, "normal_b") + 1) % 5;
        sim.set_var(idx, "normal_b", n as f64);
    } else {
        advance_normal(sim, idx);
    }
}

fn c1(sim: &mut Sim, idx: usize) {
    stat_fn(sim, idx, "cyno-c1", 600, ATK_SPD, |s| (s.anim_state == AnimState::NormalAttack).then(|| sv(&[(ATK_SPD, 0.2)])));
}

/// Entering Pactsworn Pathclearer: C1's EM share for the radiance team and C2's stacks.
fn on_pactsworn(sim: &mut Sim, idx: usize, dur: i32) {
    let cons = sim.chars[idx].cons;
    if cons >= 1 && is_stellar_radiance(sim, idx) {
        stat(sim, idx, C1_REV, dur, &[(EM, 200.0)]);
    }
    if cons >= 2 && revelation(sim, idx) {
        sim.set_var(idx, "c2_rev", 0.0);
    }
}

fn c6_stacks(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons >= 6 {
        st(sim, idx, "cyno-c6", 480);
        let n = (sim.ivar(idx, "c6_stacks") + 4).min(8);
        sim.set_var(idx, "c6_stacks", n as f64);
    }
}

/// C2 and C6 callbacks of his normal attacks.
fn cons_cbs(sim: &Sim, idx: usize) -> Vec<AttackCallback> {
    let mut cbs = Vec::new();
    let cons = sim.chars[idx].cons;
    if cons >= 2 {
        cbs.push(on_enemy_cb(move |s| {
            if !icd(s, idx, "cyno-c2-icd", 6) {
                return;
            }
            let n = if on(s, idx, "cyno-c2") { s.ivar(idx, "c2_stacks") } else { 0 };
            s.set_var(idx, "c2_stacks", (n + 1).min(5) as f64);
            stat_fn(s, idx, "cyno-c2", 240, ELECTRO_P, move |s| Some(sv(&[(ELECTRO_P, 0.1 * s.var(idx, "c2_stacks"))])));
        }));
    }
    if cons >= 6 && sim.ivar(idx, "c6_stacks") > 0 && on(sim, idx, "cyno-c6") && on(sim, idx, "cyno-q") {
        cbs.push(on_enemy_cb(move |s| {
            if s.ivar(idx, "c6_stacks") == 0 || !on(s, idx, "cyno-c6") || !icd(s, idx, "cyno-c6-icd", 24) {
                return;
            }
            s.add_var(idx, "c6_stacks", -1.0);
            let direct = revelation(s, idx) && on(s, idx, C1_REV);
            let ai = bolt(s, idx, direct, true);
            let ap = s.pat_circle_player_to_primary(0.3);
            s.queue_attack(ai, ap, 0, 0, Vec::new());
        }));
    }
    cbs
}

/// Duststalker Bolt and C6's reskin of it.
fn bolt(sim: &Sim, idx: usize, stellar: bool, c6: bool) -> AttackInfo {
    let name = if c6 { "Raiment: Just Scales (C6)" } else { "Duststalker Bolt" };
    let a4 = if sim.chars[idx].ascension >= 4 { sim.stat(idx, EM) } else { 0.0 };
    if stellar {
        let mut ai = AttackInfo::new(idx, &format!("{name} (Stellar-Conduct)"), tag::DIRECT_STELLAR_CONDUCT, Element::Electro);
        ai.strike_type = StrikeType::Slash;
        ai.mult = 2.0;
        ai.ignore_def_percent = 1.0;
        ai.flat_dmg = a4 * 6.0;
        return ai;
    }
    let mut ai = attack_info(idx, name, tag::ELEMENTAL_ART_HOLD, Element::Electro, 1.0);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.strike_type = StrikeType::Slash;
    ai.flat_dmg = a4 * 2.5;
    if c6 {
        ai.is_deployable = true;
    } else {
        ai.icd_group = icd_group::CYNO_BOLT;
    }
    ai
}

fn c2_init(sim: &mut Sim, idx: usize) {
    sim.events.subscribe_enemy_hit(
        "cyno-c2-revelation",
        Rc::new(move |s, _, ae| {
            let a = ae.info.actor_index;
            if [tag::NORMAL, tag::EXTRA].contains(&ae.info.attack_tag) && on(s, a, C1_REV) && icd(s, a, "cyno-c2-revelation-icd", 6) {
                let n = (s.ivar(idx, "c2_rev") + 1).min(5);
                s.set_var(idx, "c2_rev", n as f64);
            }
        }),
    );
    for c in all(sim) {
        react(sim, c, "cyno-c2-revelation", -1, move |s, ai| {
            if ai.attack_tag == tag::DIRECT_STELLAR_CONDUCT && on(s, c, C1_REV) {
                0.16 * s.var(idx, "c2_rev")
            } else {
                0.0
            }
        });
    }
}

fn c4_init(sim: &mut Sim, idx: usize) {
    const KINDS: &[&str] = &[
        "overload", "electrocharged", "lunarcharged", "superconduct", "stellar-conduct", "quicken", "aggravate", "hyperbloom", "swirl-electro",
    ];
    on_react(sim, KINDS, "cyno-c4", move |s, r| {
        if r.enemy.is_none() && r.kind != "hyperbloom" {
            return;
        }
        if r.actor != idx {
            if revelation(s, idx) && on(s, r.actor, C1_REV) && icd(s, idx, "cyno-c4-revelation-icd", 18 * 60) {
                energy(s, idx, "cyno-c4-revelation", 20.0);
            }
            return;
        }
        if !on(s, idx, "cyno-q") || s.ivar(idx, "c4_count") > 4 {
            return;
        }
        s.add_var(idx, "c4_count", 1.0);
        for c in all(s) {
            if c != idx {
                energy(s, c, "cyno-c4", 3.0);
            }
        }
    });
}

fn try_burst_pp_slide(sim: &mut Sim, idx: usize, hitmark: i32) {
    let duration = sim.mod_duration(idx, "cyno-q");
    if duration > 0 && duration < hitmark {
        let add = hitmark - duration + 1;
        extend_status(sim, idx, "cyno-q", add);
        extend_status(sim, idx, C1_REV, add);
    }
}

fn a1(sim: &mut Sim, idx: usize, src: i32) {
    if !sim.mod_active(idx, "cyno-q") {
        return;
    }
    if sim.ivar(idx, "burst_src") != src {
        return;
    }
    sim.set_var(idx, "a1_extended", 0.0);
    sim.add_status(idx, "cyno-a1", 84, true);
    sim.queue_char_task(idx, Box::new(move |sim| a1(sim, idx, src)), 234);
}

fn revelation_on_skill(sim: &mut Sim, idx: usize) {
    if !revelation(sim, idx) {
        return;
    }
    if sim.mod_active(idx, "cyno-q") {
        return;
    }
    sim.set_var(idx, "c4_count", 0.0);
    sim.set_var(idx, "c6_stacks", 0.0);
    let f = sim.f;
    renewal_burst_mod(sim, idx, 379);
    sim.set_var(idx, "burst_src", f as f64);
    sim.set_var(idx, "burst_extension", 2.0);
    if sim.chars[idx].ascension >= 1 {
        let src = f;
        sim.queue_char_task(idx, Box::new(move |sim| a1(sim, idx, src)), 265);
    }
    on_pactsworn(sim, idx, 379);
}

fn a1_buff(sim: &mut Sim, idx: usize) {
    let amount: AttackFn = Box::new(|_, _, ai, _, _| {
        if ai.abil != "Mortuary Rite" {
            return None;
        }
        let mut st = new_stats();
        st[DMG_P] = 0.35;
        Some(st)
    });
    sim.add_attack_mod(idx, "cyno-a1-dmg", 60, true, amount);
}

pub fn init(sim: &mut Sim, idx: usize) {
    sim.subscribe(
        EV_CHARACTER_SWAP,
        &format!("cyno-burst-clear-{idx}"),
        move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx && sim.mod_active(idx, "cyno-q") {
                    sim.delete_mod(idx, "cyno-q");
                    sim.delete_mod(idx, "cyno-a1");
                    sim.delete_mod(idx, "cyno-c6");
                    sim.set_var(idx, "c6_stacks", 0.0);
                }
            }
            reset_counters(sim, idx);
        },
    );
    let cons = sim.chars[idx].cons;
    let rev = revelation(sim, idx);
    if cons >= 1 && rev {
        on_swap(sim, "cyno-c1-revelation", move |s, prev, next| {
            let dur = s.mod_duration(idx, C1_REV);
            if prev == idx && dur > 0 {
                s.delete_mod(idx, C1_REV);
                stat(s, next, C1_REV, dur, &[(EM, 200.0)]);
            }
        });
    }
    if cons >= 2 && rev {
        c2_init(sim, idx);
    }
    if cons >= 4 {
        c4_init(sim, idx);
    }
}

fn normal(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    if sim.mod_active(idx, "cyno-q") {
        return attack_b(sim, idx);
    }
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    for (i, &hm) in ATTACK_HITMARKS[n].iter().enumerate() {
        let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = if n == 2 {
            StrikeType::Spear
        } else {
            StrikeType::Slash
        };
        ai.durability = 25.0;
        ai.hitlag_halt_frames = ATTACK_HITLAG[n][i];
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = ATTACK_DEFHALT[n][i];
        ai.mult = T::ATTACK[n][i][talent];
        let ap = match n {
            0 => sim.pat_circle_fan_on_player(Some(Point::new(0.0, 0.5)), 1.8, 270.0),
            1 => sim.pat_box_on_player(Some(Point::new(0.0, -0.2)), 1.8, 2.7),
            2 => sim.pat_box_on_player(None, 2.2, 3.6),
            _ => sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 2.3),
        };
        let cbs = cons_cbs(sim, idx);
        sim.queue_attack(ai, ap, hm, hm, cbs);
    }
    let last = *ATTACK_HITMARKS[n].last().unwrap();
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
    advance_counter(sim, idx);
    Ok(info)
}

fn attack_b(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let n = sim.ivar(idx, "normal_b") as usize;
    let last = *ATTACKB_HITMARKS[n].last().unwrap();
    try_burst_pp_slide(sim, idx, last);
    let cbs = cons_cbs(sim, idx);
    let talent = char_talent(sim, idx, 2);
    let flat = if sim.chars[idx].ascension >= 4 {
        sim.stat(idx, EM) * 1.5
    } else {
        0.0
    };
    for (i, &hm) in ATTACKB_HITMARKS[n].iter().enumerate() {
        let mut ai = AttackInfo::new(
            idx,
            &format!("Pactsworn Pathclearer {n}"),
            tag::NORMAL,
            Element::Electro,
        );
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = if n == 2 || n == 4 {
            StrikeType::Blunt
        } else {
            StrikeType::Slash
        };
        if n == 2 {
            ai.poise_dmg = 64.0248;
        }
        if n == 4 {
            ai.poise_dmg = 77.7;
        }
        ai.durability = 25.0;
        ai.hitlag_halt_frames = ATTACKB_HITLAG[n][i];
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = ATTACKB_DEFHALT[n][i];
        ai.mult = T::ATTACKB[n][i][talent];
        ai.flat_dmg = flat;
        ai.ignore_infusion = true;
        let ap = if n == 2 {
            sim.pat_box_on_player(Some(Point::new(0.0, ATTACKB_OFFSET[n])), 2.5, 6.0)
        } else {
            sim.pat_circle_on_player(Some(Point::new(0.0, ATTACKB_OFFSET[n])), ATTACKB_RADIUS[n])
        };
        let cbs = cbs.clone();
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                sim.queue_attack(ai, ap, 0, 0, cbs);
            }),
            hm,
        );
    }
    let info = normal_attack_info(sim, idx, &ATTACKB_FRAMES, n, last);
    advance_counter(sim, idx);
    Ok(info)
}

fn charge(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    if sim.mod_active(idx, "cyno-q") {
        return charge_b(sim, idx);
    }
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Physical);
    ai.icd_tag = icd_tag::EXTRA_ATTACK;
    ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
    ai.strike_type = StrikeType::Spear;
    ai.durability = 25.0;
    ai.hitlag_halt_frames = 0.0;
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;
    ai.is_deployable = true;
    ai.mult = T::CHARGE[talent];
    let ap = sim.pat_circle_player_to_primary(0.8);
    sim.queue_attack(ai, ap, 0, 24, Vec::new());
    let mut fr = init_abil_slice(63);
    fr[BURST] = 62;
    fr[DASH] = 24;
    fr[JUMP] = 24;
    fr[SWAP] = 61;
    Ok(ActionInfo::abil(fr, 24, AnimState::ChargeAttack))
}

fn charge_b(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    try_burst_pp_slide(sim, idx, 27);
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "Pactsworn Pathclearer Charge",
        tag::EXTRA,
        Element::Electro,
    );
    ai.icd_tag = icd_tag::EXTRA_ATTACK;
    ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
    ai.strike_type = StrikeType::Spear;
    ai.durability = 25.0;
    ai.hitlag_halt_frames = 0.0;
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;
    ai.is_deployable = true;
    ai.ignore_infusion = true;
    ai.mult = T::CHARGEB[talent];
    let ap = sim.pat_circle_player_to_primary(0.8);
    sim.queue_attack(ai, ap, 0, 27, Vec::new());
    let mut fr = init_abil_slice(65);
    fr[SKILL] = 63;
    fr[DASH] = 27;
    fr[JUMP] = 27;
    fr[SWAP] = 63;
    Ok(ActionInfo::abil(fr, 27, AnimState::ChargeAttack))
}

fn skill(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    if sim.mod_active(idx, "cyno-q") {
        return skill_b(sim, idx);
    }
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Secret Rite: Chasmic Soulfarer",
        tag::ELEMENTAL_ART,
        Element::Electro,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 25.0;
    ai.mult = T::SKILL[talent];
    let pc = particle_cb(
        "cyno",
        Element::Electro,
        "cyno-particle-icd",
        30,
        true,
        3.0,
        0.0,
        0.0,
    );
    let ap = sim.pat_circle_player_to_primary(1.0);
    sim.queue_attack(ai, ap, 21, 21, vec![pc]);
    sim.add_task(Box::new(move |sim| trigger_skill_cd(sim, idx)), 17);
    revelation_on_skill(sim, idx);
    let mut fr = init_abil_slice(43);
    fr[DASH] = 31;
    fr[JUMP] = 32;
    fr[SWAP] = 42;
    Ok(ActionInfo::abil(fr, 31, AnimState::Skill))
}

fn skill_b(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Mortuary Rite", tag::ELEMENTAL_ART, Element::Electro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 75.0;
    ai.durability = 25.0;
    ai.mult = T::SKILLB[talent];
    ai.hitlag_halt_frames = 0.03 * 60.0;
    ai.hitlag_factor = 0.01;
    let pc = || {
        particle_cb(
            "cyno",
            Element::Electro,
            "cyno-particle-icd",
            30,
            true,
            1.0,
            0.33,
            2.0,
        )
    };
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.5)), 6.0);
    if !sim.mod_active(idx, "cyno-a1") {
        sim.queue_attack(ai, ap, 28, 28, vec![pc()]);
    } else {
        a1_buff(sim, idx);
        if sim.chars[idx].cons >= 1 && on(sim, idx, "cyno-c1") {
            c1(sim, idx);
        }
        c6_stacks(sim, idx);
        sim.queue_attack(ai, ap.clone(), 28, 28, vec![pc()]);
        let stellar = is_stellar_radiance(sim, idx);
        let extra = bolt(sim, idx, stellar, false);
        let bolt_ap = sim.pat_circle_player_to_primary(0.3);
        for _ in 0..3 {
            sim.queue_attack(extra.clone(), bolt_ap.clone(), 28, 28, vec![pc()]);
        }
    }
    if sim.ivar(idx, "burst_extension") < 2 {
        extend_status(sim, idx, "cyno-q", 240);
        extend_status(sim, idx, C1_REV, 240);
        sim.set_var(
            idx,
            "burst_extension",
            (sim.ivar(idx, "burst_extension") + 1) as f64,
        );
    }
    try_burst_pp_slide(sim, idx, 28);
    sim.add_task(Box::new(move |sim| trigger_skill_cd(sim, idx)), 26);
    let mut fr = init_abil_slice(34);
    fr[DASH] = 30;
    fr[JUMP] = 31;
    fr[SWAP] = 33;
    Ok(ActionInfo::abil(fr, 30, AnimState::Skill))
}

fn burst(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    for k in ["burst_extension", "c4_count", "c6_stacks"] {
        sim.set_var(idx, k, 0.0);
    }
    let f = sim.f;
    renewal_burst_mod(sim, idx, 712);
    sim.set_var(idx, "burst_src", f as f64);
    if sim.chars[idx].ascension >= 1 {
        let src = f;
        sim.queue_char_task(idx, Box::new(move |sim| a1(sim, idx, src)), 328);
    }
    sim.set_cd(idx, Action::Burst, 1200);
    sim.consume_energy(idx, 3);
    if sim.chars[idx].cons >= 1 {
        c1(sim, idx);
    }
    on_pactsworn(sim, idx, 712);
    c6_stacks(sim, idx);
    let mut fr = init_abil_slice(86);
    fr[ATTACK] = 84;
    fr[SKILL] = 84;
    fr[DASH] = 84;
    fr[SWAP] = 83;
    Ok(ActionInfo::abil(fr, 83, AnimState::Burst))
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => normal(sim, idx),
        Action::Charge => charge(sim, idx),
        Action::Skill => skill(sim, idx),
        Action::Burst => burst(sim, idx),
        Action::Dash => {
            let info = sim.default_dash(idx, params);
            if sim.active == idx
                && sim.mod_active(idx, "cyno-a1")
                && sim.ivar(idx, "a1_extended") == 0
            {
                extend_status(sim, idx, "cyno-a1", 17);
                sim.set_var(idx, "a1_extended", 1.0);
            }
            Ok(info)
        }
        Action::LowPlunge | Action::HighPlunge => {
            let key = if sim.mod_active(idx, "cyno-q") { "cyno#burst" } else { "cyno" };
            sim.plunge(idx, key, action, params, |_, _| {})
        }
        other => make_ability(other),
    }
}

pub fn action_ready(
    sim: &Sim,
    idx: usize,
    action: Action,
    _params: &HashMap<String, i32>,
) -> Option<(bool, Failure)> {
    if action != Action::Skill || !sim.mod_active(idx, "cyno-q") {
        return None;
    }
    let sp = sim.chars[idx].cooldowns[Action::SpecialSkill.index()].charges;
    Some(if sp <= 0 {
        (false, Failure::SkillCD)
    } else {
        (true, Failure::NoFailure)
    })
}

pub fn next_queue_item_is_valid(
    sim: &Sim,
    idx: usize,
    action: Action,
) -> Option<Result<(), String>> {
    if action != Action::Charge || !sim.mod_active(idx, "cyno-q") {
        return None;
    }
    if sim.ivar(idx, "normal_b") == 0 {
        return Some(Err("need to use attack right before charge".into()));
    }
    Some(Ok(()))
}

pub fn reset_action_cooldown(sim: &mut Sim, idx: usize, action: Action) -> bool {
    if action == Action::Skill {
        sim.reset_action_cooldown_base(idx, Action::Skill);
        sim.reset_action_cooldown_base(idx, Action::SpecialSkill);
        return true;
    }
    false
}

pub fn reduce_action_cooldown(sim: &mut Sim, idx: usize, action: Action, v: i32) -> bool {
    if action == Action::Skill {
        sim.reduce_action_cooldown_base(idx, Action::Skill, v);
        sim.reduce_action_cooldown_base(idx, Action::SpecialSkill, v);
        return true;
    }
    false
}
