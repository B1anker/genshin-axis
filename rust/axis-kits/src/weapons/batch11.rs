//! Weapon passives, batch 11.
//!
//! Weapons: ateaspoonoftranscendence favoniuscodex favoniusgreatsword favoniuslance favoniuswarbow gestofthemightywolf hunterspath katsuragikirinagamasa keyofkhajnisut moonpiercer rainslasher recurvebow silverlight skyridergreatsword songofstillness theblacksword thedaybreakchronicles
//!
//! Shared family code (Go `engine/internal/weapons/common/<name>.go`): Favonius.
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
