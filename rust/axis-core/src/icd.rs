// Internal cooldown (ICD) tags, groups, reset timers and sequences.

pub mod icd_tag {
    pub const NONE: u32 = 0;
    pub const AINO_BURST_MOON_HIT: u32 = 1;
    pub const ANASTASYA_HONOR_NA: u32 = 2;
    pub const BLOOM_DAMAGE: u32 = 3;
    pub const BOUNTIFUL_CORE_DAMAGE: u32 = 4;
    pub const BURGEON_DAMAGE: u32 = 5;
    pub const BURNING_DAMAGE: u32 = 6;
    pub const CHARLOTTE_KAMERA: u32 = 7;
    pub const CHARLOTTE_MARK: u32 = 8;
    pub const CHASCA_BURST: u32 = 9;
    pub const CHASCA_SHADOWHUNT: u32 = 10;
    pub const CHASCA_SHINING: u32 = 11;
    pub const CHASCA_TAP: u32 = 12;
    pub const CHIORI_SKILL: u32 = 13;
    pub const CITLALI_FROSTFALL_STORM: u32 = 14;
    pub const CITLALI_SPIRIT_VESSEL: u32 = 15;
    pub const COLLEI_SPROUT: u32 = 16;
    pub const CYNO_BOLT: u32 = 17;
    pub const DASH: u32 = 18;
    pub const DORI_C2: u32 = 19;
    pub const DORI_CHARGING_STATION: u32 = 20;
    pub const DURIN_BURST_BLACK: u32 = 21;
    pub const DURIN_BURST_TORNADO: u32 = 22;
    pub const DURIN_BURST_WHITE: u32 = 23;
    pub const EC_DAMAGE: u32 = 24;
    pub const ELEMENTAL_ART: u32 = 25;
    pub const ELEMENTAL_ART_ANEMO: u32 = 26;
    pub const ELEMENTAL_ART_CRYO: u32 = 27;
    pub const ELEMENTAL_ART_ELECTRO: u32 = 28;
    pub const ELEMENTAL_ART_HOLD: u32 = 29;
    pub const ELEMENTAL_ART_HYDRO: u32 = 30;
    pub const ELEMENTAL_ART_PYRO: u32 = 31;
    pub const ELEMENTAL_BURST: u32 = 32;
    pub const ELEMENTAL_BURST_ANEMO: u32 = 33;
    pub const ELEMENTAL_BURST_CRYO: u32 = 34;
    pub const ELEMENTAL_BURST_ELECTRO: u32 = 35;
    pub const ELEMENTAL_BURST_HYDRO: u32 = 36;
    pub const ELEMENTAL_BURST_PYRO: u32 = 37;
    pub const EMILIE_LUMIDOUCE: u32 = 38;
    pub const EXTRA_ATTACK: u32 = 39;
    pub const FURINA_CHEVALMARIN: u32 = 40;
    pub const FURINA_USHER: u32 = 41;
    pub const HYPERBLOOM_DAMAGE: u32 = 42;
    pub const IFA_SEDATION_MARK: u32 = 43;
    pub const IFA_SKILL: u32 = 44;
    pub const JAHODA_CONS: u32 = 45;
    pub const KINICH_LOOP_SHOT: u32 = 46;
    pub const KINICH_SCALESPIKER_CANNON: u32 = 47;
    pub const KLEE_FIRE_DAMAGE: u32 = 48;
    pub const LANYAN_RING_ATTACK: u32 = 49;
    pub const LANYAN_RING_ATTACK_MIX: u32 = 50;
    pub const LISA_ELECTRO: u32 = 51;
    pub const LYNEY_END_BOOM: u32 = 52;
    pub const LYNEY_END_BOOM_ENHANCED: u32 = 53;
    pub const MAVUIKA_FLAMESTRIDER: u32 = 54;
    pub const MONA_WATER_DAMAGE: u32 = 55;
    pub const NAHIDA_C6: u32 = 56;
    pub const NAHIDA_SKILL: u32 = 57;
    pub const NEUVILLETTE_C6: u32 = 58;
    pub const NILOU_TRANQUILITY_AURA: u32 = 59;
    pub const NORMAL_ATTACK: u32 = 60;
    pub const ODETTE_DANCE_DUO: u32 = 61;
    pub const ORORON_ELMENTAL_BURST: u32 = 62;
    pub const OVERLOAD_DAMAGE: u32 = 63;
    pub const QIQI_ELEMENTAL_ART: u32 = 64;
    pub const SANDRONE_BEAM: u32 = 65;
    pub const SANDRONE_EXTRA_ATTACK_LASER: u32 = 66;
    pub const SANDRONE_EXTRA_ATTACK_SWEEPING_FIRE: u32 = 67;
    pub const SHATTER: u32 = 68;
    pub const SKIRK_CONS: u32 = 69;
    pub const SUPERCONDUCT_DAMAGE: u32 = 70;
    pub const SWIRL_CRYO: u32 = 71;
    pub const SWIRL_ELECTRO: u32 = 72;
    pub const SWIRL_HYDRO: u32 = 73;
    pub const SWIRL_PYRO: u32 = 74;
    pub const TARTAGLIA_RIPTIDE_FLASH: u32 = 75;
    pub const TRAVELER_BLAZING_THRESHOLD: u32 = 76;
    pub const TRAVELER_CRYO_ICICLE: u32 = 77;
    pub const TRAVELER_DEWDROP: u32 = 78;
    pub const TRAVELER_ENHANCED_CA: u32 = 79;
    pub const TRAVELER_HOLD_DMG: u32 = 80;
    pub const TRAVELER_SCORCHING_THRESHOLD: u32 = 81;
    pub const TRAVELER_WAKE_OF_EARTH: u32 = 82;
    pub const VARESA_COMBAT_CYCLE: u32 = 83;
    pub const VARKA_EXTRA_ATTACK_ELEM: u32 = 84;
    pub const VARKA_EXTRA_ATTACK_WIND: u32 = 85;
    pub const VARKA_NORMAL_ATTACK_ELEM: u32 = 86;
    pub const VARKA_NORMAL_ATTACK_WIND: u32 = 87;
    pub const WANDERER_A4: u32 = 88;
    pub const WANDERER_C6: u32 = 89;
    pub const XILONEN_SKATE: u32 = 90;
    pub const YANFEI_FIRE: u32 = 91;
    pub const YELAN_BREAKTHROUGH: u32 = 92;
    pub const YELAN_BURST: u32 = 93;
}

pub mod icd_group {
    pub const DEFAULT: usize = 0;
    pub const POLE_EXTRA_ATTACK: usize = 1;
    pub const REACTION_A: usize = 2;
    pub const REACTION_B: usize = 3;
    pub const BURNING: usize = 4;
    pub const AINO_BURST_MOON_HIT: usize = 5;
    pub const ALHAITHAM_EXTRA_ATTACK: usize = 6;
    pub const ALHAITHAM_PROJECTION_ATTACK: usize = 7;
    pub const ALYOSHA_BURST: usize = 8;
    pub const AMBER: usize = 9;
    pub const ANASTASYA_HONOR_NA: usize = 10;
    pub const ANASTASYA_SKILL: usize = 11;
    pub const ARLECCHINO_ELEMENTAL_ART: usize = 12;
    pub const AYAKA_EXTRA_ATTACK: usize = 13;
    pub const BAIZHU_C2: usize = 14;
    pub const CHARLOTTE_KAMERA: usize = 15;
    pub const CHARLOTTE_MARK: usize = 16;
    pub const CHASCA_BURST: usize = 17;
    pub const CHASCA_SHADOWHUNT: usize = 18;
    pub const CHASCA_SHINING: usize = 19;
    pub const CHASCA_TAP: usize = 20;
    pub const CHEVREUSE_BURST_MINES: usize = 21;
    pub const CHIORI_SKILL: usize = 22;
    pub const CITLALI_FROSTFALL_STORM: usize = 23;
    pub const CLORINDE_ELEMENTAL_ART: usize = 24;
    pub const COLLEI_BURST: usize = 25;
    pub const CYNO_BOLT: usize = 26;
    pub const DILUC: usize = 27;
    pub const DORI_BURST: usize = 28;
    pub const DURIN_BURST_BLACK: usize = 29;
    pub const DURIN_BURST_WHITE: usize = 30;
    pub const DURIN_SKILL: usize = 31;
    pub const EMILIE_LUMIDOUCE: usize = 32;
    pub const ESCOFFIER_SKILL: usize = 33;
    pub const FISCHL: usize = 34;
    pub const FURINA_SALON_SOLITAIRE: usize = 35;
    pub const IFA_SEDATION_MARK: usize = 36;
    pub const IFA_SKILL_HIT: usize = 37;
    pub const JAHODA_BURST: usize = 38;
    pub const JAHODA_CONS: usize = 39;
    pub const KINICH_LOOP_SHOT: usize = 40;
    pub const KINICH_SCALESPIKER_CANNON: usize = 41;
    pub const LANYAN_RING_ATTACK: usize = 42;
    pub const LANYAN_RING_ATTACK_MIX: usize = 43;
    pub const LAYLA: usize = 44;
    pub const LYNEY_EXTRA: usize = 45;
    pub const MIZUKI_SKILL: usize = 46;
    pub const NAHIDA_SKILL: usize = 47;
    pub const NAVIA_BURST: usize = 48;
    pub const NILOU: usize = 49;
    pub const ODETTE_DANCE_DUO: usize = 50;
    pub const ORORON_ELEMENTAL_BURST: usize = 51;
    pub const SANDRONE_SWEEPING_FIRE: usize = 52;
    pub const SIGEWINNE: usize = 53;
    pub const SIGEWINNE_BURST: usize = 54;
    pub const TIGHNARI: usize = 55;
    pub const TRAVELER_BURST: usize = 56;
    pub const TRAVELER_CRYO_ICICLE: usize = 57;
    pub const TRAVELER_DEWDROP: usize = 58;
    pub const VALERIY_BURST: usize = 59;
    pub const VENTI: usize = 60;
    pub const VESNA_SKILL: usize = 61;
    pub const WANDERER_A4: usize = 62;
    pub const WANDERER_C6: usize = 63;
    pub const XIAO_DASH: usize = 64;
    pub const YAE_CHARGED: usize = 65;
    pub const YAOYAO_RADISH_BURST: usize = 66;
    pub const YAOYAO_RADISH_SKILL: usize = 67;
    pub const YELAN_BREAKTHROUGH: usize = 68;
    pub const YELAN_BURST: usize = 69;
    pub const COUNT: usize = 70;
}

/// Frames until each group's counters reset.
pub const RESET_TIMER: [i32; 70] = [150, 30, 30, 30, 120, 108, 120, 720, 96, 60, 150, 96, 600, 30, 240, 240, 720, 90, 90, 90, 90, 180, 114, 90, 60, 180, 150, 300, 180, 120, 90, 18, 120, 90, 300, 1800, 120, 720, 900, 900, 120, 72, 150, 150, 180, 60, 72, 60, 720, 114, 180, 180, 84, 120, 114, 150, 480, 150, 90, 120, 60, 120, 60, 120, 6, 30, 90, 150, 18, 120];
/// Element applied by the nth hit; the last entry repeats.
pub const ELEMENT_SEQUENCE: [&[f64]; 70] = [
    &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
    &[1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
    &[1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0],
    &[1.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
    &[1.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
];
/// Damage multiplier of the nth hit; the last entry repeats.
pub const DAMAGE_SEQUENCE: [&[f64]; 70] = [
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0],
    &[1.0, 1.0],
    &[1.0, 1.0, 1.0],
    &[1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    &[1.0, 0.0, 0.0, 0.0],
    &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
];
