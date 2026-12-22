//! Weapon passives and artifact set bonuses, written with the helpers in [`dsl`].
mod bow;
mod catalyst;
mod claymore;
mod common;
pub mod dsl;
pub mod sets;
mod spear;
mod sword;

use axis_core::sim::Sim;

type Init = fn(&mut Sim, dsl::G, &str) -> bool;

/// Attach the passive of weapon `key`; returns false when no class knows it.
pub fn init_weapon(s: &mut Sim, idx: usize, key: &str, refine: i32) -> bool {
    let g = dsl::G::new(s, idx, refine);
    let classes: [Init; 5] = [bow::init, catalyst::init, claymore::init, spear::init, sword::init];
    classes.iter().any(|init| init(s, g, key))
}
