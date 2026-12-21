//! Weapon passives, batch 8.
//!
//! Weapons: alleyhunter calamityqueller clashofkings covenantoffrostandsnow dawningfrost deathmatch debateclub earthshaker echoesoftheheart forestregalia fruitfulhook lionsroar missivewindspear predator prototypecrescent sharpshootersoath silverlight skywardatlas skywardspine snowtombedstarsilver starsealededict sturdybone summitshaper surfsup tulaytullahsremembrance vividnotions vortexvanquisher windblumeode xiphosmoonlight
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
