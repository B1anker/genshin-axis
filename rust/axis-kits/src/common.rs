use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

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
        frames: Frames::Normal { table, row, atk_spd },
        animation_length: table[row][INVALID],
        can_queue_after: hitmark,
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        on_removed: None,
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
    Err(format!("action {} not implemented for prototype team", action.name()))
}
