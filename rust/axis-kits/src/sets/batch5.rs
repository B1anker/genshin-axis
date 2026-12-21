//! Artifact set passives, batch 5.
//!
//! Sets: braveheart crimsonwitchofflames echoesofanoffering finaleofthedeepgalleries heartofthefurnace instructor shimenawasreminiscence thundersoother viridescentvenerer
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
