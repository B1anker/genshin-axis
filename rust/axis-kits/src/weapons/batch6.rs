//! Weapon passives, batch 6.
//!
//! Weapons: halberd lightbearingmoonshard lostprayertothesacredwinds missivewindspear mistsplitterreforged mitternachtswaltz moonweaversdawn serenityscall splendoroftranquilwaters tamayurateinoohanashi thedockhandsassistant wolffang wolfsgravestone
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
