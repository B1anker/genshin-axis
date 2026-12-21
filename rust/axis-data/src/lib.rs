#![allow(non_upper_case_globals, dead_code, unused_imports)]
//! Static tables for the Phase 0 prototype team.
//!
//! `data/catalog.json` is dumped from the Go engine's `pkg/catalog` tables and
//! `data/talents.json` by `gen_talents.py`; `build.rs` turns both into statics.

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
