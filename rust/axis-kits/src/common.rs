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
        frames: Frames::Normal { table, row, atk_spd },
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

pub fn total_atk(sim: &Sim, idx: usize) -> f64 {
    stats_total_atk(&sim.snapshot_stats(idx))
}

pub fn total_def(sim: &Sim, idx: usize) -> f64 {
    stats_total_def(&sim.snapshot_stats(idx))
}

pub fn make_ability(action: Action) -> Result<ActionInfo, String> {
    Err(format!("action {} not implemented for prototype team", action.name()))
}
