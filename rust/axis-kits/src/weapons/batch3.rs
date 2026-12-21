//! Weapon passives, batch 3.
//!
//! Weapons: aquasimulacra blackmarrowlantern bloodtaintedgreatsword chainbreaker cranesechoingcall crescentpike dialoguesofthedesertsages emeraldorb endoftheline exaiphanesblade flameforgedinsight fleuvecendreferryman fracturedhalo kagurasverity nightweaverslookingglass otherworldlystory polarstar primordialjadecutter sacrificersstaff seasonedhuntersbow silvershowerheartstrings songofthevigil sunnymorningsleepin swordofdescension thedaybreakchronicles thefirstgreatmagic theunforged urakumisugiri whiteblind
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
