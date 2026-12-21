//! Weapon passives, batch 8.
//!
//! Weapons: blackcliffagate blackclifflongsword blackcliffpole blackcliffslasher blackcliffwarbow chainbreaker clashofkings kagurasverity lumidouceelegy otherworldlystory prototypearchaic serpentspine sturdybone thrillingtalesofdragonslayers toukaboushigure tulaytullahsremembrance twinnephrite windblumeode
//!
//! Shared family code (Go `engine/internal/weapons/common/<name>.go`): Blackcliff.
//!
//! `init` returns whether `key` belongs to this batch; stat-stick weapons without a
//! passive (Go `common.NewNoEffect()`) have no entry.
pub fn init(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    key: &str,
    refine: i32,
    params: &std::collections::HashMap<String, i32>,
) -> bool {
    let _ = (sim, idx, key, refine, params);
    false
}
