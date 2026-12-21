//! Weapon passives, batch 5.
//!
//! Weapons: astralvulturescrimsonplumage athousandfloatingdreams azurelight balladoftheboundlessblue beginnersprotector blackcliffagate blackclifflongsword blackcliffpole blackcliffslasher blackcliffwarbow calamityofeshu compoundbow dodocotales everlastingmoonglow ferrousshadow freedomsworn halberd hymnofthemaelstrom jadefallssplendor mappamare memoryofdust mitternachtswaltz oathsworneye portablepowersaw prospectorsshovel rainbowserpentsrainbow sacrificialjade sapwoodblade scionoftheblazingsun silverdawn snarehook twinnephrite wineandsong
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
