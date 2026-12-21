//! Artifact set passives, batch 1.
//!
//! Sets: adaycarvedfromrisingwinds aubadeofmorningstarandmoon celestialgift defenderswill theexile gildeddreams gladiatorsfinale nightoftheskysunveiling resolutionofsojourner
//!
//! `init` returns whether `key` belongs to this batch (`count` is the number of pieces,
//! `params` the set's `+params=[...]` from the character line).
pub fn init(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    key: &str,
    count: i32,
    params: &std::collections::HashMap<String, i32>,
) -> bool {
    let _ = (sim, idx, key, count, params);
    false
}
