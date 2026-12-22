use std::collections::HashMap;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::sim::*;
use axis_data::talents::tighnari;
use axis_gcsl::attr::*;

use super::particle_cb;
use crate::kit::*;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(14, 26);
    t[1] = init_normal_cancel_slice(12, 23);
    t[2] = init_normal_cancel_slice(25, 37);
    t[3] = init_normal_cancel_slice(28, 68);
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[14], &[12], &[13, 25], &[28]];
const AIMED_HITMARKS: [i32; 2] = [14, 86];
const AIMED_WREATH_HITMARK: i32 = 175;
const AIMED_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(23);
    t[0][DASH] = 14;
    t[0][JUMP] = 14;
    t[1] = init_abil_slice(94);
    t[1][DASH] = 86;
    t[1][JUMP] = 86;
    t
};
const AIMED_WREATH_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(183);
    t[DASH] = 175;
    t[JUMP] = 175;
    t
};

pub fn init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension >= 4 {
        let amount: AttackFn = Box::new(|sim, ci, ai, _target, is_enemy| {
            if !is_enemy || (ai.attack_tag != tag::EXTRA && ai.attack_tag != tag::ELEMENTAL_BURST) {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = (sim.stat(ci, EM) * 0.0006).min(0.6);
            Some(st)
        });
        sim.add_attack_mod(idx, "tighnari-a4", -1, false, amount);
    }
    if sim.chars[idx].cons >= 4 {
        let buff = |sim: &mut Sim, em: f64| {
            for c in all(sim) {
                stat(sim, c, "tighnari-c4", 480, &[(EM, em)]);
            }
        };
        on_ev(sim, EV_BURST, "tighnari-c4", move |sim| {
            if sim.active == idx {
                buff(sim, 60.0);
            }
        });
        on_react(sim, &["burning", "bloom", "lunarbloom", "quicken", "spread"], "tighnari-c4", move |sim, r| {
            if r.enemy.is_some() && r.actor == idx && r.tag == tag::ELEMENTAL_BURST {
                buff(sim, 120.0);
            }
        });
    }
    if sim.chars[idx].cons >= 1 {
        let amount: AttackFn = Box::new(|_, _, ai, _, is_enemy| {
            if !is_enemy || ai.attack_tag != tag::EXTRA {
                return None;
            }
            let mut st = new_stats();
            st[CR] = 0.15;
            Some(st)
        });
        sim.add_attack_mod(idx, "tighnari-c1", -1, false, amount);
    }
}

fn normal(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let n = sim.chars[idx].normal_counter as usize;
    let travel = params.get("travel").copied().unwrap_or(10);
    let talent = char_talent(sim, idx, 0);
    for (i, &hm) in ATTACK_HITMARKS[n].iter().enumerate() {
        let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Pierce;
        ai.durability = 25.0;
        ai.mult = tighnari::ATTACK[n][i][talent];
        let ap = arrow(sim);
        sim.queue_attack(ai, ap, hm, hm + travel, Vec::new());
    }
    let last = *ATTACK_HITMARKS[n].last().unwrap();
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
    advance_normal(sim, idx);
    Ok(info)
}

fn regular_aimed(
    sim: &mut Sim,
    idx: usize,
    hold: usize,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    let travel = *params.get("travel").unwrap_or(&10);
    let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Fully-Charged Aimed Shot", tag::EXTRA, Element::Dendro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = tighnari::FULLAIM[talent];
    ai.hit_weak_point = weakspot;
    ai.hitlag_halt_frames = 0.12 * 60.0;
    ai.hitlag_factor = 0.01;
    ai.hitlag_on_headshot_only = true;
    ai.is_deployable = true;
    if hold == 0 {
        ai.abil = "Aimed Shot".to_string();
        ai.element = Element::Physical;
        ai.mult = tighnari::AIM[talent];
    }
    let hm = AIMED_HITMARKS[hold];
    let ap = arrow(sim);
    sim.queue_attack(ai, ap, hm, hm + travel, Vec::new());
    Ok(ActionInfo::abil(AIMED_FRAMES[hold], hm, AnimState::Aim))
}

fn wreath_aimed(
    sim: &mut Sim,
    idx: usize,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    let travel = *params.get("travel").unwrap_or(&10);
    let wreath_travel = *params.get("wreath").unwrap_or(&35);
    let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
    let mut skip = 0;
    if sim.mod_active(idx, "vijnanasuffusion") {
        skip = 142;
        let arrows = sim.ivar(idx, "wreatharrows") - 1;
        sim.set_var(idx, "wreatharrows", arrows as f64);
        if arrows <= 0 {
            sim.delete_mod(idx, "vijnanasuffusion");
        }
    }
    if sim.chars[idx].cons >= 6 {
        skip += 54;
    }
    if skip > AIMED_WREATH_HITMARK {
        skip = AIMED_WREATH_HITMARK;
    }
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(
        idx,
        "Fully-Charged Aimed Shot (Wreath Arrow)",
        tag::EXTRA,
        Element::Dendro,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = tighnari::WREATH[talent];
    ai.hit_weak_point = weakspot;
    ai.hitlag_halt_frames = 0.12 * 60.0;
    ai.hitlag_factor = 0.01;
    ai.hitlag_on_headshot_only = true;
    ai.is_deployable = true;
    let ap = arrow(sim);
    let hitmark = AIMED_WREATH_HITMARK - skip;
    sim.queue_attack(ai, ap, hitmark, hitmark + travel, Vec::new());
    if sim.chars[idx].ascension >= 1 {
        sim.add_task(
            Box::new(move |sim: &mut Sim| {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[EM] = 50.0;
                    Some(st)
                });
                sim.add_stat_mod(idx, "tighnari-a1", 4 * 60, false, EM, false, amount, None);
            }),
            hitmark + 1,
        );
    }
    let talent_atk = talent;
    let snap_delay = hitmark + travel;
    let cons6 = sim.chars[idx].cons >= 6;
    sim.add_task(
        Box::new(move |sim: &mut Sim| {
            let mut c_ai = AttackInfo::new(idx, "Clusterbloom Arrow", tag::EXTRA, Element::Dendro);
            c_ai.icd_tag = icd_tag::EXTRA_ATTACK;
            c_ai.icd_group = icd_group::TIGHNARI;
            c_ai.strike_type = StrikeType::Pierce;
            c_ai.durability = 25.0;
            c_ai.mult = tighnari::CLUSTERBLOOM[talent_atk];
            let snap = sim.make_snapshot(idx, &mut c_ai);
            let pat = sim.pat_circle_player_to_primary(1.0);
            for _ in 0..4 {
                sim.queue_attack_with_snap(
                    c_ai.clone(),
                    snap.clone(),
                    pat.clone(),
                    wreath_travel,
                    Vec::new(),
                );
            }
            if cons6 {
                let mut c6 = AttackInfo::new(
                    idx,
                    "Karma Adjudged From the Leaden Fruit",
                    tag::EXTRA,
                    Element::Dendro,
                );
                c6.icd_tag = icd_tag::NONE;
                c6.icd_group = icd_group::DEFAULT;
                c6.strike_type = StrikeType::Pierce;
                c6.durability = 25.0;
                c6.mult = 1.5;
                sim.queue_attack_with_snap(c6, snap, pat, wreath_travel, Vec::new());
            }
        }),
        snap_delay,
    );
    let mut fr = [0i32; FRAMES_LEN];
    for i in 0..FRAMES_LEN {
        fr[i] = AIMED_WREATH_FRAMES[i] - skip;
    }
    Ok(ActionInfo::abil(fr, hitmark, AnimState::Aim))
}

fn aimed(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let mut hold = *params.get("hold").unwrap_or(&1);
    if sim.mod_active(idx, "vijnanasuffusion") {
        hold = 2;
    }
    match hold {
        0 => regular_aimed(sim, idx, 0, params),
        1 => regular_aimed(sim, idx, 1, params),
        2 => wreath_aimed(sim, idx, params),
        other => Err(format!("invalid hold param supplied, got {other}")),
    }
}

fn skill(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let travel = params.get("travel").copied().unwrap_or(5);
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Vijnana-Phala Mine",
        tag::ELEMENTAL_ART,
        Element::Dendro,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = tighnari::SKILL[talent];
    let cb = particle_cb(
        "tighnari",
        Element::Dendro,
        "tighnari-particle-icd",
        18,
        true,
        3.0,
        0.5,
        4.0,
    );
    let ap = sim.pat_circle_player_to_primary(6.0);
    let area = ap.clone();
    sim.queue_attack(ai, ap, 15, 15 + travel, vec![cb]);
    sim.set_cd_with_delay(idx, Action::Skill, 12 * 60, 13);
    sim.add_task(
        Box::new(move |sim| {
            sim.add_status(idx, "vijnanasuffusion", 12 * 60, false);
            sim.set_var(idx, "wreatharrows", 3.0);
        }),
        13,
    );
    if sim.chars[idx].cons >= 2 {
        later(sim, idx, 15 + travel, move |sim| {
            for i in (0..480).step_by(30) {
                let area = area.clone();
                core_later(sim, i, move |sim| {
                    if sim.player_in_shape(&area) {
                        stat_nh(sim, idx, "tighnari-c2", 360, &[(DENDRO_P, 0.2)]);
                    }
                });
            }
        });
    }
    let mut fr = init_abil_slice(30);
    fr[ATTACK] = 20;
    fr[AIM] = 20;
    fr[BURST] = 22;
    fr[DASH] = 23;
    fr[JUMP] = 23;
    fr[SWAP] = 21;
    Ok(ActionInfo::abil(fr, 20, AnimState::Skill))
}

fn burst(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let travel = params.get("travel").copied().unwrap_or(0);
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "Tanglevine Shaft",
        tag::ELEMENTAL_BURST,
        Element::Dendro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = tighnari::BURST[talent];
    let primary = [112, 117, 120, 121, 126, 128];
    let secondary = [147, 153, 160, 161, 171, 175];
    let ap = sim.pat_circle_player_to_primary(1.0);
    for &hm in &primary {
        sim.queue_attack(ai.clone(), ap.clone(), 77, hm + travel, Vec::new());
    }
    let mut ai2 = ai.clone();
    ai2.abil = "Secondary Tanglevine Shaft".to_string();
    ai2.mult = tighnari::BURSTSECOND[talent];
    for i in 0..6 {
        sim.queue_attack(
            ai2.clone(),
            ap.clone(),
            primary[i] + travel,
            secondary[i] + travel,
            Vec::new(),
        );
    }
    sim.consume_energy(idx, 7);
    sim.set_cd(idx, Action::Burst, 12 * 60);
    let mut fr = init_abil_slice(118);
    fr[ATTACK] = 114;
    fr[AIM] = 114;
    fr[SKILL] = 117;
    fr[DASH] = 117;
    fr[SWAP] = 115;
    Ok(ActionInfo::abil(fr, 114, AnimState::Burst))
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => normal(sim, idx, params),
        Action::Aim => aimed(sim, idx, params),
        Action::Skill => skill(sim, idx, params),
        Action::Burst => burst(sim, idx, params),
        other => make_ability(other),
    }
}
