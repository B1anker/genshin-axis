use std::cell::RefCell;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

/// Go `player.ErrInvalidChargeAction`.
pub const NEEDS_ATTACK: &str = "need to use attack right before charge";

pub fn total_atk(sim: &Sim, idx: usize) -> f64 {
    let base = sim.stat(idx, BASE_ATK);
    let atkp = sim.stat(idx, ATKP);
    let atk = sim.stat(idx, ATK);
    base * (1.0 + atkp) + atk
}

pub fn total_atk_non_extra(sim: &Sim, idx: usize) -> f64 {
    let base = sim.non_extra_stat(idx, BASE_ATK);
    let atkp = sim.non_extra_stat(idx, ATKP);
    let atk = sim.non_extra_stat(idx, ATK);
    base * (1.0 + atkp) + atk
}

pub fn total_def(sim: &Sim, idx: usize) -> f64 {
    let base = sim.stat(idx, BASE_DEF);
    let defp = sim.stat(idx, DEFP);
    let def = sim.stat(idx, DEF);
    base * (1.0 + defp) + def
}

pub fn total_def_non_extra(sim: &Sim, idx: usize) -> f64 {
    let base = sim.non_extra_stat(idx, BASE_DEF);
    let defp = sim.non_extra_stat(idx, DEFP);
    let def = sim.non_extra_stat(idx, DEF);
    base * (1.0 + defp) + def
}

pub fn pat_circle_on_primary(sim: &Sim, offset: Option<Point>, r: f64) -> AttackPattern {
    let e = sim.primary_target();
    let pos = sim.enemies[e].pos;
    let center = match offset {
        Some(off) => calc_offset_point(pos, off, default_direction()),
        None => pos,
    };
    AttackPattern::new_circle(center, r, default_direction(), 360.0)
}

pub fn pat_box_on_primary(sim: &Sim, offset: Option<Point>, w: f64, h: f64) -> AttackPattern {
    let e = sim.primary_target();
    let pos = sim.enemies[e].pos;
    let center = match offset {
        Some(off) => calc_offset_point(pos, off, default_direction()),
        None => pos,
    };
    AttackPattern::new_box(center, w, h, default_direction())
}

pub fn pat_circle_on_pos(pos: Point, r: f64) -> AttackPattern {
    AttackPattern::new_circle(pos, r, default_direction(), 360.0)
}

pub fn pat_box_player_to_primary(sim: &Sim, offset: Option<Point>, w: f64, h: f64) -> AttackPattern {
    let e = sim.primary_target();
    let dir = calc_direction(sim.player_pos, sim.enemies[e].pos);
    let center = match offset {
        Some(off) => calc_offset_point(sim.player_pos, off, dir),
        None => sim.player_pos,
    };
    AttackPattern::new_box(center, w, h, dir)
}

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

/// Fallback for actions a kit does not define; see `UNHANDLED_ACTION`.
pub fn make_ability(_action: Action) -> Result<ActionInfo, String> {
    Err(UNHANDLED_ACTION.into())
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
        ignore_override: false,
        can_be_overridden: true,
    });
}

/// Shared sprint passive: 20% less dash stamina while its owner is alive. The key is shared, so
/// two owners do not stack.
pub fn utility_dash(sim: &mut Sim, idx: usize) {
    sim.add_stam_percent_mod(
        "utility-dash",
        -1,
        Box::new(move |sim, a| {
            if a == Action::Dash && sim.chars[idx].hp_ratio > 0.0 {
                (-0.2, false)
            } else {
                (0.0, false)
            }
        }),
    );
}

/// `frames.InitAbilSlice(animation)` with overrides.
pub const fn abil_frames<const N: usize>(animation: i32, set: [(usize, i32); N]) -> [i32; FRAMES_LEN] {
    with_frames([animation; FRAMES_LEN], set)
}
/// `frames.InitNormalCancelSlice(hitmark, animation)` with overrides.
pub const fn normal_frames<const N: usize>(hitmark: i32, animation: i32, set: [(usize, i32); N]) -> [i32; FRAMES_LEN] {
    with_frames(init_normal_cancel_slice(hitmark, animation), set)
}
const fn with_frames<const N: usize>(mut f: [i32; FRAMES_LEN], set: [(usize, i32); N]) -> [i32; FRAMES_LEN] {
    let mut i = 0;
    while i < N {
        f[set[i].0] = set[i].1;
        i += 1;
    }
    f
}
/// Go `TraceSkillBonus`: raise a snapshotted stat and record where the bonus came from.
pub fn skill_bonus(snap: &mut Snapshot, idx: usize, stat: usize, amount: f64) {
    snap.stats[stat] += amount;
    let mut v = new_stats();
    v[stat] = amount;
    snap.trace_stats_owned("skill-snapshot", "skill", Some(idx), &v);
}
/// Integer action parameter with a default.
pub fn arg(params: &std::collections::HashMap<String, i32>, key: &str, default: i32) -> i32 {
    params.get(key).copied().unwrap_or(default)
}
/// Give an attack its hitlag: `halt` in seconds.
pub fn hitlag(ai: &mut AttackInfo, halt: f64, factor: f64, defense_halt: bool) {
    ai.hitlag_halt_frames = halt * 60.0;
    ai.hitlag_factor = factor;
    ai.can_be_defense_halted = defense_halt;
}

/// The usual polearm charged attack: a small circle at the primary target. `halt` is in seconds.
pub fn spear_charge(sim: &mut Sim, idx: usize, mult: f64, flat: f64, halt: f64, hitmark: i32, frames: [i32; FRAMES_LEN], cancel: i32) -> ActionInfo {
    let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
    ai.icd_tag = icd_tag::EXTRA_ATTACK;
    ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
    ai.strike_type = StrikeType::Spear;
    ai.durability = 25.0;
    ai.mult = mult;
    ai.flat_dmg = flat;
    hitlag(&mut ai, halt, 0.01, true);
    ai.is_deployable = true;
    let ap = sim.pat_circle_player_to_primary(0.8);
    sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
    ActionInfo::abil(frames, cancel, AnimState::ChargeAttack)
}
