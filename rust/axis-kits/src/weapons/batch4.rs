//! Weapon passives, batch 4.
//!
//! Weapons: angelosheptades ateaspoonoftranscendence athameartis blacktassel cloudforged crimsonmoonssemblance dragonsbane dragonspinespear dullblade eyeofperception fangofthemountainking flowingpurity footprintoftherainbow hunterspath luxurioussealord messenger mistsplitterreforged peakpatrolsong prototypestarglitter recurvebow royalbow royalgreatsword royalgrimoire royallongsword royalspear sequenceofsolitude skyridersword thedockhandsassistant theviridescenthunt thrillingtalesofdragonslayers thunderingpulse travelershandysword waveridingwhirl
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
