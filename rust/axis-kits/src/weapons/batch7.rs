//! Weapon passives, batch 7.
//!
//! Weapons: amenomakageuchi balladofthefjords bloodsoakedruins coolsteel darkironsword disasterandremorse emberwell fadingtwilight fruitoffulfillment hamayumi ibispiercer ironpoint kingssquire lightoffoliarincision lostprayertothesacredwinds moonweaversdawn nocturnescurtaincall prototyperancour reliquaryoftruth rust serenityscall silversword skyridergreatsword swordofnarzissenkreuz thealleyflash verdict whitelakefrostfeather whitetassel wolffang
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
