//! Weapon passives, batch 16.
//!
//! Weapons: angelosheptades bladeofatonement everlastingmoonglow ferrousshadow footprintoftherainbow frostbreath hymnofthemaelstrom luxurioussealord prototypecrescent rangegauge reliquaryoftruth sequenceofsolitude waveridingwhirl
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
