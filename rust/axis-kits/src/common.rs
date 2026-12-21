use std::cell::RefCell;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

pub fn normal_attack_info(
    sim: &Sim,
    idx: usize,
    table: &'static [[i32; FRAMES_LEN]],
    row: usize,
    hitmark: i32,
) -> ActionInfo {
    let atk_spd = sim.stat(idx, ATK_SPD);
    ActionInfo {
        frames: Frames::Normal {
            table,
            row,
            atk_spd,
        },
        animation_length: table[row][INVALID],
        can_queue_after: hitmark,
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        paused_char: None,
    }
}

pub fn advance_normal(sim: &mut Sim, idx: usize) {
    let c = &mut sim.chars[idx];
    c.normal_counter += 1;
    if c.normal_counter >= c.normal_hit_num {
        c.normal_counter = 0;
    }
}

pub fn snap_for(sim: &mut Sim, idx: usize, ai: &mut AttackInfo) -> Snapshot {
    sim.make_snapshot(idx, ai)
}

pub fn char_talent(sim: &Sim, idx: usize, which: usize) -> usize {
    sim.chars[idx].talent_lvl(which)
}

pub fn make_ability(action: Action) -> Result<ActionInfo, String> {
    Err(format!(
        "action {} not implemented for prototype team",
        action.name()
    ))
}

/// Standard one-particle-generation-per-skill callback used by the ported kits.
pub fn particle_cb(
    idx: usize,
    source: &'static str,
    element: Element,
    count: f64,
    icd_frames: i32,
) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, "particle-icd") {
            return;
        }
        sim.add_status(idx, "particle-icd", icd_frames, false);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle(source, count, element, delay);
    }))
}

pub fn attack_info(
    idx: usize,
    name: impl Into<String>,
    attack_tag: i32,
    element: Element,
    mult: f64,
) -> AttackInfo {
    let name = name.into();
    let mut ai = AttackInfo::new(idx, &name, attack_tag, element);
    ai.icd_tag = match attack_tag {
        tag::NORMAL => icd_tag::NORMAL_ATTACK,
        tag::EXTRA => icd_tag::EXTRA_ATTACK,
        tag::ELEMENTAL_ART => icd_tag::ELEMENTAL_ART,
        tag::ELEMENTAL_BURST => icd_tag::ELEMENTAL_BURST,
        _ => icd_tag::NONE,
    };
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = mult;
    ai
}

#[allow(clippy::too_many_arguments)]
pub fn normal_action(
    sim: &mut Sim,
    idx: usize,
    frames: &'static [[i32; FRAMES_LEN]],
    hitmarks: &[&[i32]],
    radii: &[f64],
    element: Element,
    strike_type: StrikeType,
    mult: impl Fn(usize, usize, usize) -> f64,
) -> Result<ActionInfo, String> {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    for i in 0..hitmarks[n].len() {
        let mut ai = attack_info(
            idx,
            format!("Normal {n}"),
            tag::NORMAL,
            element,
            mult(n, i, talent),
        );
        ai.strike_type = strike_type;
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = true;
        let ap = sim.pat_circle_player_to_primary(radii[n]);
        let hm = hitmarks[n][i];
        sim.queue_char_task(
            idx,
            Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, Vec::new())),
            hm,
        );
    }
    let last = *hitmarks[n].last().unwrap();
    let info = normal_attack_info(sim, idx, frames, n, last);
    advance_normal(sim, idx);
    Ok(info)
}

pub fn simple_ability_frames(animation: i32, earliest: i32) -> [i32; FRAMES_LEN] {
    let mut frames = init_abil_slice(animation);
    frames[DASH] = earliest;
    frames[JUMP] = earliest;
    frames
}

pub fn add_stat(sim: &mut Sim, idx: usize, key: &str, duration: i32, stat: usize, value: f64) {
    let amount: StatFn = Box::new(move |_, _| {
        let mut stats = new_stats();
        stats[stat] = value;
        Some(stats)
    });
    sim.add_stat_mod(idx, key, duration, true, stat, false, amount, None);
}

pub fn add_team_stat(
    sim: &mut Sim,
    idx: usize,
    key: &str,
    duration: i32,
    stat: usize,
    value: f64,
    include_self: bool,
) {
    for ci in 0..sim.chars.len() {
        if include_self || ci != idx {
            add_stat(sim, ci, key, duration, stat, value);
        }
    }
}

pub fn set_infusion(sim: &mut Sim, idx: usize, key: &str, element: Element, duration: i32) {
    sim.infusions[idx] = Some(Infusion {
        key: key.to_string(),
        ele: element,
        tags: vec![tag::NORMAL, tag::EXTRA, tag::PLUNGE],
        expiry: (sim.f + duration) as f64,
    });
}
