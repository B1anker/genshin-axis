//! Weapon passives, batch 2.
//!
//! Weapons: akuoumaru aquilafavonia beaconofthereedsea bladeofatonement cashflowsupervision cinnabarspindle etherlightspindlelute favoniuscodex favoniusgreatsword favoniuslance favoniuswarbow finaleofthedeep flowerwreathedfeathers fluteofezpitzal harangeppakufutsu harbingerofdawn kagotsurubeisshin lumidouceelegy mailedflower mouunsmoon pocketgrimoire prospectorsdrill prototypearchaic ravenbow ringofyaxche sacrificialbow sacrificialgreatsword skywardharp slingshot solarpearl songofstillness talkingstick thebell theflute wavebreakersfin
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
