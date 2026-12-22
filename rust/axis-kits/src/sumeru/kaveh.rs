use std::rc::Rc;
use std::collections::HashMap;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::kaveh as T;
use axis_gcsl::attr::*;

use super::particle_cb;
use crate::kit::*;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(27, 44);
    t[0][ATTACK] = 35;
    t[1] = init_normal_cancel_slice(22, 45);
    t[1][ATTACK] = 35;
    t[2] = init_normal_cancel_slice(33, 56);
    t[2][ATTACK] = 42;
    t[3] = init_normal_cancel_slice(40, 81);
    t[3][ATTACK] = 67;
    t
};
const ATTACK_HITMARKS: [i32; 4] = [27, 22, 33, 40];
const ATTACK_POISE: [f64; 4] = [107.738, 98.524, 123.542, 148.118];
const ATTACK_HITLAG: [f64; 4] = [0.1, 0.09, 0.09, 0.1];
const ATTACK_OFFSETS: [f64; 4] = [0.5, 0.5, 0.5, 2.5];
const ATTACK_FAN: [f64; 4] = [260.0, 260.0, 240.0, 360.0];
const ATTACK_RADII: [f64; 4] = [2.2, 2.2, 2.3, 2.3];
const ATTACK_RADII_BURST: [f64; 4] = [3.1, 3.1, 3.2, 3.1];

const BURST_KEY: &str = "kaveh-q";

fn rupture_dendro_cores(sim: &mut Sim, ap: &AttackPattern) {
    for g in 0..sim.gadgets.len() {
        if !sim.gadgets[g].alive || sim.gadgets[g].kind != 1 || sim.gadgets[g].bountiful {
            continue;
        }
        if ap.hits_circle(sim.gadgets[g].pos, sim.gadgets[g].radius) {
            sim.gadgets[g].duration = 1;
        }
    }
}

fn normal(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    let hm = ATTACK_HITMARKS[n];
    let radii = if sim.mod_active(idx, BURST_KEY) {
        &ATTACK_RADII_BURST
    } else {
        &ATTACK_RADII
    };
    let ap = sim.pat_circle_fan_on_player(
        Some(Point::new(0.0, ATTACK_OFFSETS[n])),
        radii[n],
        ATTACK_FAN[n],
    );
    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = ATTACK_POISE[n];
    ai.durability = 25.0;
    ai.mult = T::ATTACK[n][talent];
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
    ai.can_be_defense_halted = true;
    sim.queue_attack(ai, ap, hm, hm, Vec::new());
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
    advance_normal(sim, idx);
    Ok(info)
}

fn skill(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Artistic Ingenuity",
        tag::ELEMENTAL_ART,
        Element::Dendro,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILL[talent];
    let ap = sim.pat_circle_on_player(None, 5.0);
    let cb = particle_cb(
        "kaveh",
        Element::Dendro,
        "kaveh-particle-icd",
        12,
        false,
        2.0,
        0.0,
        0.0,
    );
    let rupture_ap = ap.clone();
    sim.queue_attack(ai, ap, 0, 35, vec![cb]);
    sim.add_task(
        Box::new(move |sim| rupture_dendro_cores(sim, &rupture_ap)),
        35 + 3,
    );
    if sim.chars[idx].cons >= 1 {
        core_later(sim, 33, move |sim| stat_v(sim, idx, "kaveh-c1", 180, sv(&[(HEAL, 0.25)])));
    }
    sim.set_cd_with_delay(idx, Action::Skill, 360, 33);
    let mut fr = init_abil_slice(52);
    fr[ATTACK] = 45;
    fr[SKILL] = 45;
    fr[BURST] = 45;
    fr[DASH] = 34;
    fr[JUMP] = 34;
    fr[SWAP] = 44;
    Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
}

fn burst(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    sim.set_var(idx, "kaveh_a4_stacks", 0.0);
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Painted Dome", tag::ELEMENTAL_BURST, Element::Dendro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 50.0;
    ai.mult = T::BURST[talent];
    let ap = sim.pat_circle_on_player(None, 5.0);
    sim.queue_attack(ai, ap.clone(), 36, 36, Vec::new());
    sim.set_cd(idx, Action::Burst, 1200);
    sim.consume_energy(idx, 3);
    let bonus = T::BURSTDMGBONUS[talent];
    sim.add_task(
        Box::new(move |sim| {
            rupture_dendro_cores(sim, &ap);
            sim.add_status(idx, BURST_KEY, 720, true);
            let amount: StatFn = Box::new(move |sim, _| {
                let stacks = sim.ivar(idx, "kaveh_a4_stacks");
                let mut st = new_stats();
                st[EM] = 25.0 * stacks as f64;
                Some(st)
            });
            sim.add_stat_mod(idx, "kaveh-a4", 720, true, EM, false, amount, None);
            if sim.chars[idx].cons >= 2 {
                stat(sim, idx, "kaveh-c2", 720, &[(ATK_SPD, 0.15)]);
            }
            for ci in 0..sim.chars.len() {
                let rfn: ReactFn = Box::new(move |_sim, _actor, ai| {
                    if ai.attack_tag == tag::BLOOM {
                        bonus
                    } else {
                        0.0
                    }
                });
                sim.add_react_bonus_mod(ci, "kaveh-q-dmg-bonus", 720, true, rfn);
            }
        }),
        36,
    );
    let mut fr = init_abil_slice(49);
    fr[ATTACK] = 48;
    fr[DASH] = 44;
    fr[JUMP] = 44;
    fr[WALK] = 48;
    fr[SWAP] = 42;
    Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
}

pub fn init(sim: &mut Sim, idx: usize) {
    sim.chars[idx].on_snapshot = Some(Rc::new(move |s, ai, _| snapshot(s, idx, ai)));
    if sim.chars[idx].cons >= 4 {
        react_tags(sim, idx, "kaveh-c4", -1, &[tag::BLOOM], 0.6);
    }
    if sim.chars[idx].cons >= 6 {
        sim.subscribe(EV_ENEMY_HIT, "kaveh-c6", move |sim, ev| {
            let Event::EnemyHit { enemy, actor, attack_tag, .. } = ev else { return };
            if *actor != idx || !NACAPL.contains(attack_tag) || !sim.mod_active(idx, BURST_KEY) || on(sim, idx, "kaveh-c6-icd") {
                return;
            }
            sim.add_status(idx, "kaveh-c6-icd", 180, false);
            let mut ai = attack_info(idx, "Pairidaeza's Dreams (C6)", tag::NONE, Element::Dendro, 0.618);
            ai.icd_tag = icd_tag::NONE;
            hitlag(&mut ai, 0.09, 0.01, false);
            let ap = sim.pat_circle_on_enemy(*enemy, 4.0);
            sim.queue_attack(ai, ap.clone(), 0, 18, Vec::new());
            later(sim, idx, 18, move |sim| rupture_dendro_cores(sim, &ap));
        });
    }
    if sim.chars[idx].ascension >= 1 {
        sim.subscribe(EV_PLAYER_HIT, "kaveh-a1", move |sim, ev| {
            let (target, attack_tag) = match ev {
                Event::PlayerHit {
                    target, attack_tag, ..
                } => (*target, *attack_tag),
                _ => return,
            };
            if target != idx {
                return;
            }
            if !matches!(attack_tag, tag::BLOOM | tag::HYPERBLOOM | tag::BURGEON) {
                return;
            }
            if sim.mod_active(idx, "kaveh-a1-icd") {
                return;
            }
            sim.add_status(idx, "kaveh-a1-icd", 30, true);
            let src = 3.0 * sim.stat(idx, EM);
            let bonus = sim.stat(idx, HEAL);
            sim.heal(idx, idx, "Creator's Undertaking (A1)", src, bonus);
        });
    }
    if sim.chars[idx].ascension >= 4 {
        sim.subscribe(EV_ENEMY_HIT, "kaveh-a4", move |sim, ev| {
            let (actor, attack_tag) = match ev {
                Event::EnemyHit {
                    actor, attack_tag, ..
                } => (*actor, *attack_tag),
                _ => return,
            };
            let stacks = sim.ivar(idx, "kaveh_a4_stacks");
            if stacks >= 4 {
                return;
            }
            if actor != idx {
                return;
            }
            if !matches!(attack_tag, tag::NORMAL | tag::EXTRA | tag::PLUNGE) {
                return;
            }
            if !sim.mod_active(idx, BURST_KEY) {
                return;
            }
            if sim.mod_active(idx, "kaveh-a4-icd") {
                return;
            }
            sim.add_status(idx, "kaveh-a4-icd", 6, true);
            sim.set_var(idx, "kaveh_a4_stacks", (stacks + 1) as f64);
        });
    }
    sim.subscribe(EV_CHARACTER_SWAP, "kaveh-exit", move |sim, _ev| {
        sim.delete_mod(idx, BURST_KEY);
        sim.delete_mod(idx, "kaveh-a4");
        sim.delete_mod(idx, "kaveh-c2");
        for ci in 0..sim.chars.len() {
            sim.delete_mod(ci, "kaveh-q-dmg-bonus");
        }
    });
}

fn snapshot(sim: &Sim, idx: usize, ai: &mut AttackInfo) {
    if sim.mod_active(idx, BURST_KEY)
        && matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA | tag::PLUNGE)
    {
        ai.element = Element::Dendro;
    }
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    _params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => normal(sim, idx),
        Action::Skill => skill(sim, idx),
        Action::Burst => burst(sim, idx),
        other => make_ability(other),
    }
}
