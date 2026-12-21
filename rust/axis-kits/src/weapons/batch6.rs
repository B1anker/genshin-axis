//! Weapon passives, batch 6.
//!
//! Weapons: amosbow apprenticesnotes ashgravendrinkinghorn filletblade frostbearer gestofthemightywolf hakushinring hereticsmoltenblade ironsting katsuragikirinagamasa keyofkhajnisut lithicblade lithicspear magicguide mountainbracingbolt newbough prototypeamber rainslasher redhornstonethresher rightfulreward skywardpride songofbrokenpines splendoroftranquilwaters starcallerswatch tomeoftheeternalflow wanderingevenstar wastergreatsword whiteirongreatsword wintersheavyheart wolfsgravestone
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
