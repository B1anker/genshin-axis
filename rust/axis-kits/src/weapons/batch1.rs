//! Weapon passives, batch 1.
//!
//! Weapons: absolution beyondthechrysalis breezebornerefrain elegyfortheend festeringdesire forgedbythegoldenmelody frostbreath goldenfrostboundoath huntersbow jadevista kitaincrossspear lightbearingmoonshard makhairaaquamarine masterkey moonpiercer oldmercspal primordialjadewingedspear rangegauge serpentspine staffofhoma staffofthescarletsands symphonistofscents tamayurateinoohanashi theblacksword thestringless thewidsith tidalshadow toukaboushigure ultimateoverlordsmegamagicsword
//!
//! `init` returns whether `key` belongs to this batch; stat-stick weapons without a
//! passive (Go `common.NewNoEffect()`) are simply not listed here.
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
