//! Weapon passives, batch 14.
//!
//! Weapons: absolution akuoumaru alleyhunter beaconofthereedsea breezebornerefrain calamityofeshu covenantoffrostandsnow cranesechoingcall crimsonmoonssemblance dawningfrost mouunsmoon nightweaverslookingglass ringofyaxche skywardatlas skywardpride wavebreakersfin
//!
//! Shared family code (Go `engine/internal/weapons/common/<name>.go`): Wavebreaker.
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
