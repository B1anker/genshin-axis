#![allow(non_upper_case_globals, dead_code, unused_imports, clippy::approx_constant)]
//! Static tables for characters, weapons and kits.
//!
//! `data/catalog.json` is dumped from the Go engine by `go run ./tools/rustcatalog`
//! and `data/talents.json` by `gen_talents.py`; `build.rs` turns both into statics.

include!(concat!(env!("OUT_DIR"), "/data.rs"));

pub struct PromoAdd {
    pub prop: &'static str,
    pub value: f64,
}

pub struct Promo {
    pub max_level: i32,
    pub props: &'static [PromoAdd],
}

pub struct CharData {
    pub key: &'static str,
    pub rarity: i64,
    pub element: &'static str,
    pub weapon_class: &'static str,
    pub body: &'static str,
    pub region: &'static str,
    pub base_hp: f64,
    pub base_atk: f64,
    pub base_def: f64,
    pub em: f64,
    pub hp_curve: &'static [f64],
    pub atk_curve: &'static [f64],
    pub def_curve: &'static [f64],
    pub promo: &'static [Promo],
}

pub struct WeaponProp {
    pub prop: &'static str,
    pub value: f64,
    pub curve: &'static [f64],
}

pub struct WeaponData {
    pub key: &'static str,
    pub class: &'static str,
    pub rarity: i64,
    pub props: &'static [WeaponProp],
    pub promo: &'static [Promo],
}

pub fn character(key: &str) -> Option<&'static CharData> {
    chars_data::ALL.iter().copied().find(|c| c.key == key)
}

pub fn weapon(key: &str) -> Option<&'static WeaponData> {
    weapons_data::ALL.iter().copied().find(|w| w.key == key)
}

pub fn curve(name: &str) -> Option<&'static [f64]> {
    curves::curve(name)
}

/// Character base data indexed by team slot order; faster than `character` in loops.
pub fn character_index(key: &str) -> Option<usize> {
    chars_data::ALL.iter().position(|c| c.key == key)
}

pub fn character_at(i: usize) -> &'static CharData {
    chars_data::ALL[i]
}

fn lookup_alias(table: &[(&'static str, &'static str)], name: &str) -> Option<&'static str> {
    let lower = name.to_ascii_lowercase();
    let name = lower.as_str();
    table.binary_search_by(|e| e.0.cmp(name)).ok().map(|i| table[i].1)
}

/// Canonical character key for a config name or alias (case-insensitive, like Go's shortcut map).
pub fn canonical_char(name: &str) -> Option<&'static str> {
    lookup_alias(CHAR_ALIASES, name)
}

pub fn canonical_weapon(name: &str) -> Option<&'static str> {
    lookup_alias(WEAPON_ALIASES, name)
}

pub fn canonical_set(name: &str) -> Option<&'static str> {
    lookup_alias(SET_ALIASES, name)
}

pub fn set_keys() -> &'static [&'static str] {
    SET_KEYS
}

pub fn char_keys() -> impl Iterator<Item = &'static str> {
    chars_data::ALL.iter().map(|c| c.key)
}

pub fn weapon_keys() -> impl Iterator<Item = &'static str> {
    weapons_data::ALL.iter().map(|w| w.key)
}
