//! Weapon passives, batch 9.
//!
//! Weapons: astralvulturescrimsonplumage blackmarrowlantern bloodsoakedruins emeraldorb festeringdesire hakushinring harangeppakufutsu masterkey messenger primordialjadewingedspear redhornstonethresher royalbow royalgreatsword royalgrimoire royallongsword royalspear starsealededict surfsup
//!
//! Shared family code (Go `engine/internal/weapons/common/<name>.go`): Royal.
//!
//! `init` returns whether `key` belongs to this batch; stat-stick weapons without a
//! passive (Go `common.NewNoEffect()`) have no entry.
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
