//! Weapon passives, batch 1.
//!
//! Weapons: azurelight coolsteel echoesoftheheart fleuvecendreferryman forestregalia fruitoffulfillment goldenfrostboundoath makhairaaquamarine oathsworneye predator sacrificialbow sacrificialgreatsword snowtombedstarsilver symphonistofscents wintersheavyheart
//!
//! Shared family code (Go `engine/internal/weapons/common/<name>.go`): Sacrificial.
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
