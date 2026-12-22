use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::dori as T;
use axis_gcsl::attr::*;

use super::particle_cb;
use crate::kit::*;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(27, 44);
    t[1] = init_normal_cancel_slice(33, 46);
    t[2] = init_normal_cancel_slice(60, 108);
    t
};
const ATTACK_HITMARKS: [&[i32]; 3] = [&[27], &[19, 33], &[60]];
const ATTACK_POISE: [f64; 3] = [95.22, 46.5175, 127.42];
const ATTACK_HITLAG_HALT: [&[f64]; 3] = [&[0.1], &[0.0, 0.0], &[0.08]];
const ATTACK_DEF_HALT: [&[bool]; 3] = [&[true], &[false, false], &[true]];
const ATTACK_OFFSETS: [f64; 3] = [0.5, 0.5, 1.0];

pub fn init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    const KINDS: &[&str] = &[
        "overload", "electrocharged", "lunarcharged", "superconduct", "stellarconduct",
        "quicken", "aggravate", "hyperbloom", "crystallize-electro", "swirl-electro",
    ];
    on_react(sim, KINDS, "dori-a1", move |sim, r| {
        if r.enemy.is_some() || r.kind == "hyperbloom" {
            dori_a1_try(sim, idx, r.actor);
        }
    });
}

fn dori_a1_try(sim: &mut Sim, idx: usize, actor: usize) {
    if sim.active != actor {
        return;
    }
    if sim.mod_active(idx, "dori-a1") {
        return;
    }
    sim.add_status(idx, "dori-a1", 180, true);
    sim.reduce_action_cooldown(idx, Action::Skill, 60);
}

fn attack(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    let hitmarks = ATTACK_HITMARKS[n];
    let mut cbs = Vec::new();
    if sim.chars[idx].cons >= 6 && infused(sim, idx, "dori-c6") {
        cbs.push(on_enemy_cb(move |sim| {
            if sim.active == idx && infused(sim, idx, "dori-c6") && icd(sim, idx, "dori-c6-heal-icd", 6) {
                let src = 0.04 * sim.char_max_hp(idx);
                let bonus = sim.stat(idx, HEAL);
                sim.heal_party(idx, "dori-c6-heal", src, bonus);
            }
        }));
    }
    for (i, &hm) in hitmarks.iter().enumerate() {
        let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = ATTACK_POISE[n];
        ai.durability = 25.0;
        ai.mult = T::AUTO[n][i][talent];
        ai.hitlag_factor = 0.01;
        ai.hitlag_halt_frames = ATTACK_HITLAG_HALT[n][i] * 60.0;
        ai.can_be_defense_halted = ATTACK_DEF_HALT[n][i];
        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[n])), 2.0);
        let cbs = cbs.clone();
        sim.queue_char_task(
            idx,
            Box::new(move |sim: &mut Sim| {
                sim.queue_attack(ai, ap, 0, 0, cbs);
            }),
            hm,
        );
    }
    let last = *hitmarks.last().unwrap();
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
    advance_normal(sim, idx);
    Ok(info)
}

fn after_sales_cb(idx: usize, talent: usize, after_count: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if done.get() {
            return;
        }
        done.set(true);
        let _ = cb;
        let mut ae = AttackInfo::new(
            idx,
            "After-Sales Service Round",
            tag::ELEMENTAL_ART,
            Element::Electro,
        );
        ae.icd_tag = icd_tag::ELEMENTAL_ART;
        ae.icd_group = icd_group::DEFAULT;
        ae.strike_type = StrikeType::Default;
        ae.durability = 25.0;
        ae.mult = T::SKILLAFTER[talent];
        let marks = [46, 59, 59];
        for i in 0..after_count {
            let ap = sim.pat_circle_player_to_primary(1.0);
            sim.queue_attack(ae.clone(), ap, 0, marks[i], Vec::new());
        }
    }))
}

fn a4_cb(idx: usize, er: f64) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if done.get() {
            return;
        }
        done.set(true);
        let mut energy = er * 5.0;
        if energy > 15.0 {
            energy = 15.0;
        }
        sim.add_energy(idx, "dori-a4", energy);
    }))
}

fn skill(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 1);
    let travel = *params.get("travel").unwrap_or(&10);
    let mut ai = AttackInfo::new(
        idx,
        "Troubleshooter Shot",
        tag::ELEMENTAL_ART,
        Element::Electro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILL[talent];
    let ap = sim.pat_circle_player_to_primary(1.0);

    if sim.chars[idx].cons >= 6 {
        infuse(sim, idx, "dori-c6", Element::Electro, 228, true);
    }
    let after_count = if sim.chars[idx].cons >= 1 { 3 } else { 2 };
    let mut cbs = vec![after_sales_cb(idx, talent, after_count)];
    if sim.chars[idx].ascension >= 4 {
        // Snapshot of the shot is taken now (snapshotDelay 0), so ER is fixed here.
        let er = sim.snapshot_stats(idx)[ER];
        cbs.push(a4_cb(idx, er));
    }
    cbs.push(particle_cb(
        "dori",
        Element::Electro,
        "dori-particle-icd",
        90,
        true,
        2.0,
        0.0,
        0.0,
    ));
    sim.queue_attack(ai, ap, 0, 16 + travel, cbs);
    sim.set_cd_with_delay(idx, Action::Skill, 9 * 60, 16);

    let mut fr = init_abil_slice(44);
    fr[DASH] = 43;
    fr[SWAP] = 43;
    Ok(ActionInfo::abil(fr, 43, AnimState::Skill))
}

fn burst(sim: &mut Sim, idx: usize, params: &Params) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "Alcazarzaray's Exactitude: Connector DMG",
        tag::ELEMENTAL_BURST,
        Element::Electro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DORI_BURST;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURST[talent];
    let snap = sim.make_snapshot(idx, &mut ai);

    let burst_center = calc_offset_point(sim.player_pos, Point::new(0.0, 5.0), sim.player_dir);
    let burst_area = AttackPattern::new_circle(burst_center, 10.0, sim.player_dir, 360.0);
    let burst_pos = burst_center;
    let icd_src = Rc::new(RefCell::new([i32::MIN / 2; 4]));
    let (c2, c4) = (sim.chars[idx].cons >= 2, sim.chars[idx].cons >= 4);
    let c2_travel = arg(params, "c2_travel", 10);

    for i in 0..32 {
        let ai_tick = ai.clone();
        let icd_src = icd_src.clone();
        let snap_tick = snap.clone();
        let area = burst_area.clone();
        sim.add_task(
            Box::new(move |sim: &mut Sim| {
                if !sim.player_in_shape(&area) {
                    return;
                }
                let p = sim.player_pos;
                let distance = p.distance(burst_pos);
                let dir = calc_direction(p, burst_pos);
                let spawn = calc_offset_point(burst_pos, Point::new(0.0, -distance), dir);
                let pat = AttackPattern::new_box(spawn, 1.0, distance, dir);
                sim.queue_attack_with_snap(ai_tick.clone(), snap_tick.clone(), pat, 0, Vec::new());
                let active = sim.active;
                sim.drain_hp_from(active, "Alcazarzaray's Exactitude: Connector DMG", 0.0, true);
                if sim.f > icd_src.borrow()[active] + 180 {
                    let dur = if sim.player_aura_count() == 0 { 20.0 } else { 25.0 };
                    sim.apply_self_infusion(Element::Electro, dur, 570);
                    icd_src.borrow_mut()[active] = sim.f;
                }
                if c4 {
                    if sim.chars[active].hp_ratio < 0.5 {
                        sim.add_heal_bonus_mod_for(active, "dori-c4-healbonus", 48, true, Box::new(|_, _| 0.5));
                    }
                    if sim.chars[active].energy / sim.chars[active].energy_max < 0.5 {
                        stat(sim, active, "dori-c4-er-bonus", 48, &[(ER, 0.3)]);
                    }
                }
            }),
            24 * i + 28,
        );
    }

    let heal_bonus = snap.stats[HEAL];
    let energy_regen = T::BURSTENERGY[talent];
    for i in 0..6 {
        let area = burst_area.clone();
        sim.add_task(
            Box::new(move |sim: &mut Sim| {
                if !sim.player_in_shape(&area) {
                    return;
                }
                if c2 {
                    let mut ai = attack_info(idx, "Special Franchise (C2)", tag::NONE, Element::Electro, 0.5);
                    ai.icd_tag = icd_tag::DORI_C2;
                    let ap = sim.pat_circle_player_to_primary(1.0);
                    sim.queue_attack(ai, ap, 0, c2_travel, Vec::new());
                }
                let max_hp = sim.char_max_hp(idx);
                let src = T::BURSTHEALPP[talent] * max_hp + T::BURSTHEALFLAT[talent];
                let active = sim.active;
                sim.heal(
                    idx,
                    active,
                    "Alcazarzaray's Exactitude: Healing",
                    src,
                    heal_bonus,
                );
                sim.add_energy(
                    active,
                    "Alcazarzaray's Exactitude: Energy Regen",
                    energy_regen,
                );
            }),
            120 * i + 11,
        );
    }

    sim.consume_energy(idx, 4);
    sim.set_cd_with_delay(idx, Action::Burst, 1200, 1);

    let mut fr = init_abil_slice(58);
    fr[ATTACK] = 57;
    fr[SKILL] = 57;
    fr[JUMP] = 57;
    fr[SWAP] = 56;
    Ok(ActionInfo::abil(fr, 56, AnimState::Burst))
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => attack(sim, idx),
        Action::Skill => skill(sim, idx, params),
        Action::Burst => burst(sim, idx, params),
        other => make_ability(other),
    }
}
