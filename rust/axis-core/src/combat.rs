use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_gcsl::attr::{Element, STAT_COUNT};

use crate::geometry::AttackPattern;
use crate::sim::Sim;

pub type Stats = [f64; STAT_COUNT];

pub fn new_stats() -> Stats {
    [0.0; STAT_COUNT]
}

pub fn stats_max_hp(s: &Stats) -> f64 {
    // Go keeps MaxHP fused explicitly with math.FMA so native and wasm agree.
    s[axis_gcsl::attr::BASE_HP].mul_add(1.0 + s[axis_gcsl::attr::HPP], s[axis_gcsl::attr::HP])
}

pub fn stats_total_atk(s: &Stats) -> f64 {
    s[axis_gcsl::attr::BASE_ATK] * (1.0 + s[axis_gcsl::attr::ATKP]) + s[axis_gcsl::attr::ATK]
}

pub fn stats_total_def(s: &Stats) -> f64 {
    s[axis_gcsl::attr::BASE_DEF] * (1.0 + s[axis_gcsl::attr::DEFP]) + s[axis_gcsl::attr::DEF]
}

pub fn format_stat(v: f64) -> String {
    let s = format!("{:.6}", v);
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".to_string() } else { s.to_string() }
}

pub fn pretty_stats_slice(values: &Stats) -> Vec<String> {
    let mut out = Vec::new();
    for (i, v) in values.iter().enumerate() {
        if *v == 0.0 {
            continue;
        }
        out.push(format!("{}: {}", axis_gcsl::attr::STAT_NAMES[i], format_stat(*v)));
    }
    out
}

pub mod tag {
    pub const NONE: i32 = 0;
    pub const NORMAL: i32 = 1;
    pub const EXTRA: i32 = 2;
    pub const PLUNGE: i32 = 3;
    pub const ELEMENTAL_ART: i32 = 4;
    pub const ELEMENTAL_ART_HOLD: i32 = 5;
    pub const ELEMENTAL_BURST: i32 = 6;
    pub const RELIC_SKILL: i32 = 7;
    pub const WEAPON_SKILL: i32 = 8;
    pub const MONA_BUBBLE_BREAK: i32 = 9;
    pub const NIGHTSOUL: i32 = 10;
    pub const KINICH_CANNON: i32 = 11;
    pub const VARKA_SPECIAL: i32 = 12;
    pub const SANDRONE_BEAM: i32 = 13;
    pub const VALERIY_SPECIAL: i32 = 14;
    pub const NONE_STAT: i32 = 16;
    pub const OVERLOAD_DAMAGE: i32 = 17;
    pub const SUPERCONDUCT_DAMAGE: i32 = 18;
    pub const EC_DAMAGE: i32 = 19;
    pub const SHATTER: i32 = 20;
    pub const SWIRL_PYRO: i32 = 21;
    pub const SWIRL_HYDRO: i32 = 22;
    pub const SWIRL_CRYO: i32 = 23;
    pub const SWIRL_ELECTRO: i32 = 24;
    pub const BURNING_DAMAGE: i32 = 25;
    pub const BLOOM: i32 = 26;
    pub const BOUNTIFUL_CORE: i32 = 27;
    pub const BURGEON: i32 = 28;
    pub const HYPERBLOOM: i32 = 29;
    pub const REACTION_LUNAR_CHARGE: i32 = 30;
    pub const REACTION_LUNAR_CRYSTALLIZE: i32 = 31;
    pub const DIRECT_LUNAR_CHARGED: i32 = 32;
    pub const DIRECT_LUNAR_BLOOM: i32 = 33;
    pub const DIRECT_LUNAR_CRYSTALLIZE: i32 = 34;
    pub const REACTION_STELLAR_SWIRL: i32 = 35;
    pub const DIRECT_STELLAR_CONDUCT: i32 = 36;
    pub const DIRECT_STELLAR_SWIRL: i32 = 37;

    pub fn is_reaction(t: i32) -> bool {
        (NONE_STAT..=DIRECT_STELLAR_SWIRL).contains(&t)
    }
    pub fn is_direct(t: i32) -> bool {
        matches!(t, DIRECT_LUNAR_CHARGED | DIRECT_LUNAR_BLOOM | DIRECT_LUNAR_CRYSTALLIZE | DIRECT_STELLAR_CONDUCT | DIRECT_STELLAR_SWIRL)
    }
    pub fn is_lunar_direct(t: i32) -> bool {
        matches!(t, DIRECT_LUNAR_CHARGED | DIRECT_LUNAR_BLOOM | DIRECT_LUNAR_CRYSTALLIZE)
    }
    pub fn is_lunar_react(t: i32) -> bool {
        matches!(t, REACTION_LUNAR_CHARGE | REACTION_LUNAR_CRYSTALLIZE)
    }
    pub fn is_lunar(t: i32) -> bool {
        is_lunar_direct(t) || is_lunar_react(t)
    }
    pub fn is_stellar_direct(t: i32) -> bool {
        matches!(t, DIRECT_STELLAR_CONDUCT | DIRECT_STELLAR_SWIRL)
    }
    pub fn is_stellar_react(t: i32) -> bool {
        t == REACTION_STELLAR_SWIRL
    }
    pub fn is_stellar(t: i32) -> bool {
        is_stellar_direct(t) || is_stellar_react(t)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StrikeType {
    Default = 0,
    Pierce = 1,
    Blunt = 2,
    Slash = 3,
    Spear = 4,
}

pub mod icd_tag {
    pub const NONE: u32 = 0;
    pub const NORMAL_ATTACK: u32 = 1;
    pub const EXTRA_ATTACK: u32 = 2;
    pub const ELEMENTAL_ART: u32 = 3;
    pub const ELEMENTAL_ART_HOLD: u32 = 4;
    pub const ELEMENTAL_BURST: u32 = 5;
    pub const EC_DAMAGE: u32 = 6;
    pub const OVERLOAD_DAMAGE: u32 = 7;
    pub const BURNING_DAMAGE: u32 = 8;
    pub const SHATTER: u32 = 9;
    pub const SWIRL: u32 = 10;
    pub const SUPERCONDUCT_DAMAGE: u32 = 11;
    pub const SWIRL_ELECTRO: u32 = 12;
    pub const SWIRL_HYDRO: u32 = 13;
    pub const SWIRL_CRYO: u32 = 14;
    pub const SWIRL_PYRO: u32 = 15;
    pub const BLOOM_DAMAGE: u32 = 16;
    pub const BURGEON_DAMAGE: u32 = 17;
    pub const HYPERBLOOM_DAMAGE: u32 = 18;
    pub const CHASCA_BURST: u32 = 19;
    pub const CHASCA_SHADOWHUNT: u32 = 20;
    pub const CHASCA_SHINING: u32 = 21;
    pub const CHASCA_TAP: u32 = 22;
    pub const CITLALI_FROSTFALL_STORM: u32 = 23;
    pub const CITLALI_SPIRIT_VESSEL: u32 = 24;
    pub const IFA_SEDATION_MARK: u32 = 25;
    pub const IFA_SKILL: u32 = 26;
    pub const KINICH_LOOP_SHOT: u32 = 27;
    pub const KINICH_SCALESPIKER_CANNON: u32 = 28;
    pub const MAVUIKA_FLAMESTRIDER: u32 = 29;
    pub const ORORON_BURST: u32 = 30;
    pub const VARESA_COMBAT_CYCLE: u32 = 31;
    pub const XILONEN_SKATE: u32 = 32;
    pub const AINO_BURST_MOON_HIT: u32 = 33;
    pub const JAHODA_CONS: u32 = 34;
    pub const ELEMENTAL_BURST_PYRO: u32 = 35;
    pub const ELEMENTAL_BURST_HYDRO: u32 = 36;
    pub const ELEMENTAL_BURST_ELECTRO: u32 = 37;
    pub const ELEMENTAL_BURST_CRYO: u32 = 38;
    pub const ANASTASYA_HONOR_NA: u32 = 39;
    pub const ODETTE_DANCE_DUO: u32 = 40;
    pub const SANDRONE_EXTRA_ATTACK_SWEEPING_FIRE: u32 = 41;
    pub const SANDRONE_EXTRA_ATTACK_LASER: u32 = 42;
    pub const YELAN_BURST: u32 = 43;
    pub const YELAN_BREAKTHROUGH: u32 = 44;
    pub const YAOYAO_RADISH_SKILL: u32 = 45;
    pub const YAOYAO_RADISH_BURST: u32 = 46;
    pub const ELEMENTAL_BURST_ANEMO: u32 = 47;
    pub const LYNEY_END_BOOM: u32 = 48;
    pub const LYNEY_END_BOOM_ENHANCED: u32 = 49;
    pub const FURINA_CHEVALMARIN: u32 = 50;
    pub const FURINA_USHER: u32 = 51;
    pub const NEUVILLETTE_C6: u32 = 52;
    pub const EMILIE_LUMIDOUCE: u32 = 53;
    pub const TRAVELER_DEWDROP: u32 = 54;
    pub const BOUNTIFUL_CORE_DAMAGE: u32 = 55;
    pub const NAHIDA_SKILL: u32 = 56;
    pub const NILOU_TRANQUILITY_AURA: u32 = 57;
    pub const DASH: u32 = 58;
    pub const KLEE_FIRE_DAMAGE: u32 = 59;
    pub const LISA_ELECTRO: u32 = 60;
    pub const MONA_WATER_DAMAGE: u32 = 61;
    pub const DURIN_BURST_BLACK: u32 = 62;
    pub const DURIN_BURST_TORNADO: u32 = 63;
    pub const DURIN_BURST_WHITE: u32 = 64;
    pub const VARKA_EXTRA_ATTACK_ELEM: u32 = 65;
    pub const VARKA_EXTRA_ATTACK_WIND: u32 = 66;
    pub const VARKA_NORMAL_ATTACK_ELEM: u32 = 67;
    pub const VARKA_NORMAL_ATTACK_WIND: u32 = 68;
}

pub mod icd_group {
    pub const DEFAULT: usize = 0;
    pub const POLE_EXTRA_ATTACK: usize = 1;
    pub const REACTION_A: usize = 2;
    pub const REACTION_B: usize = 3;
    pub const BURNING: usize = 4;
    pub const CHASCA_BURST: usize = 5;
    pub const CHASCA_SHADOWHUNT: usize = 6;
    pub const CHASCA_SHINING: usize = 7;
    pub const CHASCA_TAP: usize = 8;
    pub const CITLALI_FROSTFALL_STORM: usize = 9;
    pub const IFA_SEDATION_MARK: usize = 10;
    pub const IFA_SKILL_HIT: usize = 11;
    pub const KINICH_LOOP_SHOT: usize = 12;
    pub const KINICH_SCALESPIKER_CANNON: usize = 13;
    pub const ORORON_BURST: usize = 14;
    pub const AINO_BURST_MOON_HIT: usize = 15;
    pub const JAHODA_BURST: usize = 16;
    pub const JAHODA_CONS: usize = 17;
    pub const ALYOSHA_BURST: usize = 18;
    pub const ANASTASYA_HONOR_NA: usize = 19;
    pub const ANASTASYA_SKILL: usize = 20;
    pub const ODETTE_DANCE_DUO: usize = 21;
    pub const SANDRONE_SWEEPING_FIRE: usize = 22;
    pub const VALERIY_BURST: usize = 23;
    pub const VESNA_SKILL: usize = 24;
    pub const MIZUKI_SKILL: usize = 25;
    pub const YELAN_BURST: usize = 26;
    pub const YELAN_BREAKTHROUGH: usize = 27;
    pub const YAOYAO_RADISH_SKILL: usize = 28;
    pub const YAOYAO_RADISH_BURST: usize = 29;
    pub const CHARLOTTE_KAMERA: usize = 30;
    pub const CHARLOTTE_MARK: usize = 31;
    pub const CHEVREUSE_BURST_MINES: usize = 32;
    pub const NAVIA_BURST: usize = 33;
    pub const LYNEY_EXTRA: usize = 34;
    pub const FURINA_SALON: usize = 35;
    pub const EMILIE_LUMIDOUCE: usize = 36;
    pub const ARLECCHINO_ART: usize = 37;
    pub const CLORINDE_ART: usize = 38;
    pub const SIGEWINNE: usize = 39;
    pub const SIGEWINNE_BURST: usize = 40;
    pub const ESCOFFIER_SKILL: usize = 41;
    pub const TRAVELER_BURST: usize = 42;
    pub const TRAVELER_DEWDROP: usize = 43;
    pub const TIGHNARI: usize = 44;
    pub const ALHAITHAM_EXTRA_ATTACK: usize = 45;
    pub const ALHAITHAM_PROJECTION_ATTACK: usize = 46;
    pub const CYNO_BOLT: usize = 47;
    pub const DORI_BURST: usize = 48;
    pub const LAYLA: usize = 49;
    pub const NAHIDA_SKILL: usize = 50;
    pub const NILOU: usize = 51;
    pub const AMBER: usize = 52;
    pub const DILUC: usize = 53;
    pub const DURIN_BURST_BLACK: usize = 54;
    pub const DURIN_BURST_WHITE: usize = 55;
    pub const DURIN_SKILL: usize = 56;
    pub const FISCHL: usize = 57;
    pub const VENTI: usize = 58;
    pub const COUNT: usize = 59;
}

pub fn icd_reset_timer(group: usize) -> i32 {
    match group {
        icd_group::DEFAULT => 150,
        icd_group::POLE_EXTRA_ATTACK => 30,
        icd_group::REACTION_A => 30,
        icd_group::REACTION_B => 30,
        icd_group::BURNING => 120,
        icd_group::CHARLOTTE_KAMERA => 240,
        icd_group::CHARLOTTE_MARK => 720,
        icd_group::CHEVREUSE_BURST_MINES => 180,
        icd_group::NAVIA_BURST => 720,
        icd_group::LYNEY_EXTRA => 60,
        icd_group::FURINA_SALON => 1800,
        icd_group::EMILIE_LUMIDOUCE => 120,
        icd_group::ARLECCHINO_ART => 600,
        icd_group::CLORINDE_ART => 60,
        icd_group::SIGEWINNE => 120,
        icd_group::SIGEWINNE_BURST => 114,
        icd_group::ESCOFFIER_SKILL => 90,
        icd_group::TRAVELER_BURST => 480,
        icd_group::TRAVELER_DEWDROP => 90,
        icd_group::CHASCA_BURST => 90,
        icd_group::CHASCA_SHADOWHUNT => 90,
        icd_group::CHASCA_SHINING => 90,
        icd_group::CHASCA_TAP => 90,
        icd_group::CITLALI_FROSTFALL_STORM => 90,
        icd_group::IFA_SEDATION_MARK => 120,
        icd_group::IFA_SKILL_HIT => 720,
        icd_group::KINICH_LOOP_SHOT => 120,
        icd_group::KINICH_SCALESPIKER_CANNON => 72,
        icd_group::ORORON_BURST => 180,
        icd_group::AINO_BURST_MOON_HIT => 108,
        icd_group::JAHODA_BURST => 900,
        icd_group::JAHODA_CONS => 900,
        icd_group::ALYOSHA_BURST => 96,
        icd_group::ANASTASYA_HONOR_NA => 150,
        icd_group::ANASTASYA_SKILL => 96,
        icd_group::ODETTE_DANCE_DUO => 180,
        icd_group::SANDRONE_SWEEPING_FIRE => 84,
        icd_group::VALERIY_BURST => 120,
        icd_group::VESNA_SKILL => 120,
        icd_group::MIZUKI_SKILL => 72,
        icd_group::YELAN_BURST => 120,
        icd_group::YELAN_BREAKTHROUGH => 18,
        icd_group::YAOYAO_RADISH_SKILL => 150,
        icd_group::YAOYAO_RADISH_BURST => 90,
        icd_group::TIGHNARI => 150,
        icd_group::ALHAITHAM_EXTRA_ATTACK => 120,
        icd_group::ALHAITHAM_PROJECTION_ATTACK => 720,
        icd_group::CYNO_BOLT => 150,
        icd_group::DORI_BURST => 180,
        icd_group::LAYLA => 180,
        icd_group::NAHIDA_SKILL => 60,
        icd_group::NILOU => 114,
        icd_group::AMBER => 60,
        icd_group::DILUC => 300,
        icd_group::DURIN_BURST_BLACK => 120,
        icd_group::DURIN_BURST_WHITE => 90,
        icd_group::DURIN_SKILL => 18,
        icd_group::FISCHL => 300,
        icd_group::VENTI => 60,
        _ => 150,
    }
}

pub fn ele_application_seq(group: usize, val: i32) -> f64 {
    match group {
        icd_group::DEFAULT | icd_group::NAVIA_BURST | icd_group::YELAN_BURST => {
            const SEQ: [f64; 24] = [
                1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0,
                1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0,
            ];
            let i = if (val as usize) < SEQ.len() { val as usize } else { SEQ.len() - 1 };
            SEQ[i]
        }
        icd_group::POLE_EXTRA_ATTACK | icd_group::BURNING | icd_group::LYNEY_EXTRA | icd_group::EMILIE_LUMIDOUCE | icd_group::CLORINDE_ART | icd_group::SIGEWINNE | icd_group::SIGEWINNE_BURST | icd_group::ESCOFFIER_SKILL | icd_group::TRAVELER_DEWDROP
        | icd_group::YELAN_BREAKTHROUGH
        | icd_group::YAOYAO_RADISH_SKILL
        | icd_group::YAOYAO_RADISH_BURST => {
            if val == 0 { 1.0 } else { 0.0 }
        }
        icd_group::CHASCA_BURST | icd_group::CHASCA_SHINING => {
            const SEQ: [f64; 6] = [1.0, 0.0, 1.0, 0.0, 1.0, 0.0];
            let i = (val as usize).min(SEQ.len() - 1);
            SEQ[i]
        }
        icd_group::CHASCA_SHADOWHUNT
        | icd_group::CHASCA_TAP
        | icd_group::CITLALI_FROSTFALL_STORM
        | icd_group::IFA_SEDATION_MARK => {
            if val == 0 { 1.0 } else { 0.0 }
        }
        icd_group::IFA_SKILL_HIT => {
            const SEQ: [f64; 18] = [
                1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0,
                1.0, 0.0,
            ];
            let i = (val as usize).min(SEQ.len() - 1);
            SEQ[i]
        }
        icd_group::KINICH_LOOP_SHOT | icd_group::KINICH_SCALESPIKER_CANNON => {
            if val == 0 { 1.0 } else { 0.0 }
        }
        icd_group::ORORON_BURST => {
            if val == 0 { 1.0 } else { 0.0 }
        }
        icd_group::TRAVELER_BURST => if matches!(val, 0 | 4 | 8) { 1.0 } else { 0.0 },
        icd_group::CHARLOTTE_KAMERA => {
            if val == 0 || val == 4 { 1.0 } else { 0.0 }
        }
        icd_group::ARLECCHINO_ART => if matches!(val, 0 | 3 | 6) { 1.0 } else { 0.0 },
        icd_group::CHEVREUSE_BURST_MINES => {
            if val == 0 || val == 3 { 1.0 } else { 0.0 }
        }
        icd_group::AINO_BURST_MOON_HIT => {
            if val == 0 { 1.0 } else { 0.0 }
        }
        icd_group::JAHODA_BURST => {
            if val < 20 && val % 4 == 0 { 1.0 } else { 0.0 }
        }
        icd_group::CHARLOTTE_MARK | icd_group::JAHODA_CONS | icd_group::FURINA_SALON => {
            if group == icd_group::FURINA_SALON { return if val < 24 && val % 2 == 0 { 1.0 } else { 0.0 }; }
            if val < 10 && val % 2 == 0 { 1.0 } else { 0.0 }
        }
        icd_group::ALYOSHA_BURST
        | icd_group::ANASTASYA_SKILL
        | icd_group::SANDRONE_SWEEPING_FIRE
        | icd_group::VALERIY_BURST
        | icd_group::VESNA_SKILL => seq2(val),
        icd_group::ANASTASYA_HONOR_NA => {
            const SEQ: [f64; 8] = [1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0];
            let i = (val as usize).min(SEQ.len() - 1);
            SEQ[i]
        }
        icd_group::ODETTE_DANCE_DUO | icd_group::MIZUKI_SKILL => {
            const SEQ: [f64; 4] = [1.0, 0.0, 0.0, 0.0];
            let i = (val as usize).min(SEQ.len() - 1);
            SEQ[i]
        }
        icd_group::TIGHNARI | icd_group::NILOU => {
            const SEQ: [f64; 12] = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0];
            let i = (val as usize).min(SEQ.len() - 1);
            SEQ[i]
        }
        icd_group::ALHAITHAM_EXTRA_ATTACK
        | icd_group::CYNO_BOLT
        | icd_group::DORI_BURST => {
            if val == 0 { 1.0 } else { 0.0 }
        }
        icd_group::ALHAITHAM_PROJECTION_ATTACK => {
            if val < 24 && val % 2 == 0 { 1.0 } else { 0.0 }
        }
        icd_group::LAYLA => {
            if val < 12 && (val == 0 || val == 7) { 1.0 } else { 0.0 }
        }
        icd_group::NAHIDA_SKILL => {
            if val == 0 { 1.5 } else { 0.0 }
        }
        icd_group::AMBER | icd_group::VENTI => {
            const SEQ: [f64; 24] = [
                1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0,
                1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0,
            ];
            let i = (val as usize).min(SEQ.len() - 1);
            SEQ[i]
        }
        icd_group::DILUC => {
            const SEQ: [f64; 30] = [
                1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0,
                1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0,
            ];
            let i = (val as usize).min(SEQ.len() - 1);
            SEQ[i]
        }
        icd_group::FISCHL => {
            const SEQ: [f64; 32] = [
                1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0,
                1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0,
            ];
            let i = (val as usize).min(SEQ.len() - 1);
            SEQ[i]
        }
        icd_group::DURIN_BURST_BLACK | icd_group::DURIN_BURST_WHITE | icd_group::DURIN_SKILL => {
            seq2(val)
        }
        _ => 1.0,
    }
}

/// Short alternating element sequence `[1, 0, 0, ...]`: the hit counter repeats the last entry.
fn seq2(val: i32) -> f64 {
    if val == 0 { 1.0 } else { 0.0 }
}

pub fn damage_seq(group: usize, val: i32) -> f64 {
    match group {
        icd_group::DEFAULT | icd_group::BURNING | icd_group::YELAN_BURST => 1.0,
        icd_group::POLE_EXTRA_ATTACK | icd_group::YELAN_BREAKTHROUGH => {
            if val == 0 { 1.0 } else { 0.0 }
        }
        icd_group::REACTION_A => {
            if val <= 1 { 1.0 } else { 0.0 }
        }
        icd_group::REACTION_B => {
            if val == 0 { 1.0 } else { 0.0 }
        }
        icd_group::CYNO_BOLT => {
            if val < 3 { 1.0 } else { 0.0 }
        }
        // Snezhnaya groups: every hit deals damage (sequences of all ones).
        icd_group::ALYOSHA_BURST
        | icd_group::ANASTASYA_HONOR_NA
        | icd_group::ANASTASYA_SKILL
        | icd_group::ODETTE_DANCE_DUO
        | icd_group::SANDRONE_SWEEPING_FIRE
        | icd_group::VALERIY_BURST
        | icd_group::VESNA_SKILL => 1.0,
        _ => 1.0,
    }
}

pub mod reaction_type {
    pub const OVERLOAD: &str = "overload";
    pub const SUPERCONDUCT: &str = "superconduct";
    pub const FREEZE: &str = "freeze";
    pub const MELT: &str = "melt";
    pub const VAPORIZE: &str = "vaporize";
    pub const ELECTROCHARGED: &str = "electrocharged";
    pub const SHATTER: &str = "shatter";
    pub const BURNING: &str = "burning";
    pub const QUICKEN: &str = "quicken";
    pub const AGGRAVATE: &str = "aggravate";
    pub const SPREAD: &str = "spread";
    pub const BLOOM: &str = "bloom";
    pub const LUNAR_CHARGED: &str = "lunarcharged";
    pub const LUNAR_BLOOM: &str = "lunarbloom";
    pub const LUNAR_CRYSTALLIZE: &str = "lunarcrystallize";
}

#[derive(Clone, Copy, Debug)]
pub struct SpecialReaction {
    pub target: usize,
    pub trigger: usize,
    pub credit: usize,
    pub contributors: [bool; 4],
}

#[derive(Clone, Debug)]
pub struct TraceSource {
    pub column: usize,
    pub key: String,
    pub stage: &'static str,
    pub amount: f64,
    pub source: Option<usize>,
    pub stat: Option<String>,
    pub value: f64,
    pub rate: f64,
    pub stacks: f64,
    pub factor: f64,
    pub extra: f64,
}

impl TraceSource {
    pub fn base(key: &str, stage: &'static str, amount: f64) -> Self {
        TraceSource {
            column: usize::MAX,
            key: key.to_string(),
            stage,
            amount,
            source: None,
            stat: None,
            value: 0.0,
            rate: 0.0,
            stacks: 0.0,
            factor: 0.0,
            extra: 0.0,
        }
    }
    pub fn to_value(&self) -> serde_json::Value {
        let mut m = serde_json::Map::new();
        m.insert("key".into(), serde_json::json!(self.key));
        m.insert("stage".into(), serde_json::json!(self.stage));
        m.insert("amount".into(), serde_json::json!(self.amount));
        if let Some(s) = self.source {
            m.insert("source".into(), serde_json::json!(s));
        }
        if let Some(st) = &self.stat {
            m.insert("stat".into(), serde_json::json!(st));
        }
        if self.value != 0.0 {
            m.insert("value".into(), serde_json::json!(self.value));
        }
        if self.rate != 0.0 {
            m.insert("rate".into(), serde_json::json!(self.rate));
        }
        if self.stacks != 0.0 {
            m.insert("stacks".into(), serde_json::json!(self.stacks));
        }
        if self.factor != 0.0 {
            m.insert("factor".into(), serde_json::json!(self.factor));
        }
        if self.extra != 0.0 {
            m.insert("extra".into(), serde_json::json!(self.extra));
        }
        serde_json::Value::Object(m)
    }
}

#[derive(Clone, Debug)]
pub struct TraceBaseInput {
    pub stat: &'static str,
    pub value: f64,
    pub per: f64,
    pub rate: f64,
    pub cap: f64,
}

impl TraceBaseInput {
    pub fn to_value(&self) -> serde_json::Value {
        serde_json::json!({
            "stat": self.stat,
            "value": self.value,
            "per": self.per,
            "rate": self.rate,
            "cap": self.cap,
        })
    }
}

/// Go `info.CritGroup`: hits sharing a group roll crit once per target.
#[derive(Clone)]
pub struct CritGroup(Rc<RefCell<HashMap<i32, bool>>>);

impl CritGroup {
    pub fn new() -> Self {
        CritGroup(Rc::new(RefCell::new(HashMap::new())))
    }
    /// The first hit on a target decides the crit for the whole group.
    pub fn resolve(&self, target: i32, rolled: bool) -> bool {
        let mut group = self.0.borrow_mut();
        if let Some(first) = group.get(&target) {
            return *first;
        }
        group.insert(target, rolled);
        rolled
    }
}

impl std::fmt::Debug for CritGroup {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_list().entries(self.0.borrow().values()).finish()
    }
}

#[derive(Clone, Debug)]
pub struct AttackInfo {
    pub crit_group: Option<CritGroup>,
    pub trace_flat: Vec<TraceSource>,
    pub trace_elevation: Vec<TraceSource>,
    pub trace_base_mods: [f64; 4],
    pub trace_base_inputs: [Option<TraceBaseInput>; 4],
    pub trace_transform: Option<serde_json::Map<String, serde_json::Value>>,
    pub trace_catalyze: Option<serde_json::Map<String, serde_json::Value>>,
    pub actor_index: usize,
    pub damage_src: i32,
    pub abil: String,
    pub attack_tag: i32,
    pub icd_tag: u32,
    pub icd_group: usize,
    pub element: Element,
    pub durability: f64,
    pub poise_dmg: f64,
    pub base_dmg_bonus: f64,
    pub elevation: f64,
    pub mult: f64,
    pub strike_type: StrikeType,
    pub use_def: bool,
    pub use_hp: bool,
    pub use_em: bool,
    pub flat_dmg: f64,
    pub ignore_def_percent: f64,
    pub ignore_infusion: bool,
    pub amped: bool,
    pub amp_mult: f64,
    pub amp_type: &'static str,
    pub catalyzed: bool,
    pub catalyzed_type: &'static str,
    pub source_is_sim: bool,
    pub hitlag_halt_frames: f64,
    pub hitlag_factor: f64,
    pub can_be_defense_halted: bool,
    pub is_deployable: bool,
    pub hitlag_on_headshot_only: bool,
    pub hit_weak_point: bool,
    pub no_impulse: bool,
    pub additional_tags: Vec<i32>,
    pub trace_preview: bool,
    /// Frame the snapshot was taken, filled in while attack mods are evaluated.
    pub snapshot_frame: i32,
}

impl AttackInfo {
    pub fn new(actor_index: usize, abil: &str, attack_tag: i32, element: Element) -> Self {
        AttackInfo {
            crit_group: None,
            trace_flat: Vec::new(),
            trace_elevation: Vec::new(),
            trace_base_mods: [0.0; 4],
            trace_base_inputs: [None, None, None, None],
            trace_transform: None,
            trace_catalyze: None,
            actor_index,
            damage_src: 0,
            abil: abil.to_string(),
            attack_tag,
            icd_tag: icd_tag::NONE,
            icd_group: icd_group::DEFAULT,
            element,
            durability: 0.0,
            poise_dmg: 0.0,
            base_dmg_bonus: 0.0,
            elevation: 0.0,
            mult: 0.0,
            strike_type: StrikeType::Default,
            use_def: false,
            use_hp: false,
            use_em: false,
            flat_dmg: 0.0,
            ignore_def_percent: 0.0,
            ignore_infusion: false,
            amped: false,
            amp_mult: 0.0,
            amp_type: "",
            catalyzed: false,
            catalyzed_type: "",
            source_is_sim: false,
            hitlag_halt_frames: 0.0,
            hitlag_factor: 0.0,
            can_be_defense_halted: false,
            is_deployable: false,
            hitlag_on_headshot_only: false,
            hit_weak_point: false,
            no_impulse: false,
            additional_tags: Vec::new(),
            trace_preview: false,
            snapshot_frame: 0,
        }
    }

    pub fn add_lunar_base_dmg(&mut self, tracing: bool, slot: usize, stat: &'static str, value: f64, per: f64, rate: f64, cap: f64) {
        let bonus = (value / per * rate).min(cap);
        self.base_dmg_bonus += bonus;
        if tracing && slot < 4 {
            self.trace_base_mods[slot] += bonus;
            self.trace_base_inputs[slot] = Some(TraceBaseInput { stat, value, per, rate, cap });
        }
    }
    pub fn crit_group_resolve(&self, target: i32, rolled: bool) -> bool {
        match &self.crit_group {
            None => rolled,
            Some(group) => group.resolve(target, rolled),
        }
    }
    /// Go `TraceBaseStat`: record the operand of a base DMG bonus for the trace and
    /// return the stat value; the caller applies the bonus itself.
    pub fn trace_base_stat(&mut self, enabled: bool, slot: usize, stat: &'static str, value: f64, per: f64, rate: f64, cap: f64) -> f64 {
        if enabled && slot < 4 {
            self.trace_base_inputs[slot] = Some(TraceBaseInput { stat, value, per, rate, cap });
        }
        value
    }
    pub fn has_tag(&self, t: i32) -> bool {
        self.attack_tag == t || self.additional_tags.contains(&t)
    }
    pub fn is_nightsoul(&self) -> bool {
        self.has_tag(tag::NIGHTSOUL)
    }
    pub fn with_nightsoul(mut self) -> Self {
        if !self.additional_tags.contains(&tag::NIGHTSOUL) {
            self.additional_tags.push(tag::NIGHTSOUL);
        }
        self
    }
    pub fn trace_scale(
        &mut self,
        tracing: bool,
        key: &str,
        stage: &'static str,
        source: usize,
        stat: &str,
        value: f64,
        rate: f64,
        stacks: Option<f64>,
    ) -> f64 {
        let amt = match stacks {
            Some(st) => value * rate * st,
            None => value * rate,
        };
        if tracing && amt.abs() > 1e-12 {
            let mut src = TraceSource::base(key, stage, amt);
            src.source = Some(source);
            src.stat = Some(stat.to_string());
            src.value = value;
            src.rate = rate;
            if let Some(st) = stacks {
                src.stacks = st;
            }
            self.trace_flat.push(src);
        }
        amt
    }
}

#[derive(Clone, Debug)]
pub struct Snapshot {
    pub stats: Stats,
    pub char_lvl: i32,
    pub source_frame: i32,
    pub tracing: bool,
    pub trace_bonuses: Vec<TraceSource>,
    pub logs: Vec<(String, serde_json::Value)>,
}

impl Snapshot {
    pub fn empty() -> Self {
        Snapshot {
            stats: new_stats(),
            char_lvl: 0,
            source_frame: 0,
            tracing: false,
            trace_bonuses: Vec::new(),
            logs: Vec::new(),
        }
    }
    pub fn trace_stats(&mut self, key: &str, stage: &'static str, values: &Stats) {
        self.trace_stats_owned(key, stage, None, values);
    }
    pub fn trace_stats_owned(&mut self, key: &str, stage: &'static str, owner: Option<usize>, values: &Stats) {
        if !self.tracing {
            return;
        }
        for (k, amount) in values.iter().enumerate() {
            if *amount != 0.0
                && (k == axis_gcsl::attr::DMG_P
                    || k == axis_gcsl::attr::CR
                    || k == axis_gcsl::attr::CD
                    || (k >= axis_gcsl::attr::PYRO_P && k <= axis_gcsl::attr::PHY_P))
            {
                let mut src = TraceSource::base(key, stage, *amount);
                src.column = k;
                src.source = owner;
                self.trace_bonuses.push(src);
            }
        }
    }
}

#[derive(Clone, Debug)]
pub struct AttackCB {
    pub target_key: i32,
    pub target_is_enemy: bool,
    pub damage: f64,
    pub is_crit: bool,
    pub actor_index: usize,
    pub abil: String,
    pub attack_tag: i32,
    pub element: Element,
    pub source_frame: i32,
}

pub type AttackCallback = Rc<RefCell<dyn FnMut(&mut Sim, &AttackCB)>>;

#[derive(Clone)]
pub struct AttackEvent {
    pub info: AttackInfo,
    pub pattern: AttackPattern,
    pub snapshot: Snapshot,
    pub source_frame: i32,
    pub callbacks: Vec<AttackCallback>,
    pub reacted: bool,
    pub trace_reactions: Vec<String>,
    pub attack_sequence: i32,
    pub attack_id: u64,
    pub special_reaction: Option<SpecialReaction>,
}

impl AttackEvent {
    pub fn new_blank() -> Self {
        AttackEvent {
            info: AttackInfo::new(0, "", 0, Element::NoElement),
            pattern: AttackPattern::single_target(0),
            snapshot: Snapshot::empty(),
            source_frame: 0,
            callbacks: Vec::new(),
            reacted: false,
            trace_reactions: Vec::new(),
            attack_sequence: 0,
            attack_id: 0,
            special_reaction: None,
        }
    }
}

pub mod mod_key {
    use axis_gcsl::attr::Element;
    // ReactionModKey indices (order mirrors Go's info.ReactionModKey).
    pub const ELECTRO: usize = 1;
    pub const PYRO: usize = 2;
    pub const CRYO: usize = 3;
    pub const HYDRO: usize = 4;
    pub const BURNING_FUEL: usize = 5;
    pub const SPECIAL_DECAY_DELIM: usize = 6;
    pub const DENDRO: usize = 7;
    pub const QUICKEN: usize = 8;
    pub const FROZEN: usize = 9;
    pub const ANEMO: usize = 10;
    pub const GEO: usize = 11;
    pub const BURNING: usize = 12;
    pub const END: usize = 13;

    pub fn element_of(k: usize) -> Element {
        match k {
            ELECTRO => Element::Electro,
            PYRO => Element::Pyro,
            CRYO => Element::Cryo,
            HYDRO => Element::Hydro,
            BURNING_FUEL => Element::Dendro,
            DENDRO => Element::Dendro,
            QUICKEN => Element::Quicken,
            FROZEN => Element::Frozen,
            ANEMO => Element::Anemo,
            GEO => Element::Geo,
            BURNING => Element::Pyro,
            _ => Element::NoElement,
        }
    }
    pub fn name(k: usize) -> &'static str {
        match k {
            ELECTRO => "electro",
            PYRO => "pyro",
            CRYO => "cryo",
            HYDRO => "hydro",
            BURNING_FUEL => "dendro-fuel",
            DENDRO => "dendro",
            QUICKEN => "quicken",
            FROZEN => "frozen",
            ANEMO => "anemo",
            GEO => "geo",
            BURNING => "burning",
            _ => "",
        }
    }
    pub fn from_element(e: Element) -> Option<usize> {
        match e {
            Element::Electro => Some(ELECTRO),
            Element::Pyro => Some(PYRO),
            Element::Cryo => Some(CRYO),
            Element::Hydro => Some(HYDRO),
            Element::Dendro => Some(DENDRO),
            _ => None,
        }
    }
}

pub const ZERO_DUR: f64 = 0.00000000001;

pub const REACTION_LVL_BASE: [f64; 200] = [
    17.16561, 18.53505, 19.90485, 21.2749, 22.6454, 24.64961,
    26.64064, 28.86859, 31.36768, 34.14334, 37.201, 40.66,
    44.44667, 48.56352, 53.74848, 59.0819, 64.42004, 69.72446,
    75.12314, 80.58478, 86.11203, 91.70374, 97.24463, 102.8127,
    108.4096, 113.2017, 118.1029, 122.9793, 129.7273, 136.2929,
    142.6709, 149.029, 155.417, 161.8255, 169.1063, 176.5181,
    184.0727, 191.7095, 199.5569, 207.3821, 215.3989, 224.1657,
    233.5022, 243.3506, 256.0631, 268.5435, 281.5261, 295.0136,
    309.0672, 323.6016, 336.7575, 350.5303, 364.4827, 378.6192,
    398.6004, 416.3983, 434.387, 452.9511, 472.6062, 492.8849,
    513.5685, 539.1032, 565.5106, 592.5388, 624.4434, 651.4702,
    679.4968, 707.7941, 736.6715, 765.6403, 794.7734, 824.6774,
    851.1578, 877.7421, 914.2291, 946.7468, 979.4114, 1011.223,
    1044.792, 1077.444, 1109.998, 1142.977, 1176.37, 1210.184,
    1253.836, 1288.953, 1325.484, 1363.457, 1405.097, 1446.854,
    1462.788, 1475.696, 1497.964, 1516.942, 1561.468, 1593.506,
    1621.026, 1643.868, 1662.138, 1674.809, 2084.636, 2139.05,
    2193.213, 2234.173, 2284.824, 2303.822, 2322.88, 2342.0,
    2361.181, 2380.423, 2399.728, 2419.094, 2438.523, 2458.013,
    2491.481, 2515.024, 2538.644, 2562.341, 2586.115, 2609.967,
    2633.897, 2657.905, 2681.991, 2706.156, 2730.399, 2740.806,
    2751.238, 2761.696, 2772.18, 2782.689, 2793.224, 2803.785,
    2814.371, 2824.984, 2835.622, 2846.287, 2856.977, 2867.694,
    2878.437, 2889.206, 2900.001, 2910.823, 2921.67, 2932.545,
    2943.446, 2954.373, 2965.327, 2976.308, 2987.315, 2998.349,
    3009.41, 3020.498, 3031.613, 3042.754, 3053.923, 3065.119,
    3076.342, 3087.592, 3098.869, 3110.174, 3121.506, 3132.865,
    3144.252, 3155.666, 3167.108, 3178.577, 3190.075, 3201.6,
    3213.152, 3224.733, 3236.341, 3247.977, 3259.642, 3271.334,
    3283.054, 3294.803, 3306.58, 3318.385, 3330.218, 3342.08,
    3353.97, 3365.889, 3377.836, 3389.812, 3401.816, 3413.849,
    3425.911, 3438.002, 3450.121, 3462.269, 3474.447, 3486.653,
    3498.888, 3511.153, 3523.447, 3535.623, 3547.975, 3560.356,
    3572.767, 3585.207,
];
