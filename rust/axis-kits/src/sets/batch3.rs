//! Artifact set passives, batch 3.
//!
//! Sets: bloodstainedchivalry retracingbolide deepwoodmemories epochaladvent martialartist nighttimewhispersintheechoingwoods nymphsdream paleflame tenacityofthemillelith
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
