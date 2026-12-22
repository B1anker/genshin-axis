use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::varka as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct VarkaKit;

const SKILL_KEY: &str = "sturm-und-drang";
const SKILL_ABIL: &str = "Windbound Execution";
const SKILL_HITMARK: i32 = 40;
const PARTICLE_ICD_KEY: &str = "varka-particle-icd";
const SKILL_CD: i32 = 16 * 60;
const FOUR_WINDS_CD: i32 = 11 * 60;
const FOUR_WINDS_HITMARK: [i32; 2] = [34, 43];

const A4_KEY: &str = "varka-a4-stacks";
const A4_ICD_KEY: &str = "varka-a4-icd";
const C4_KEY: &str = "varka-c4";
const C6_FREE_SKILL_KEY: &str = "varka-c6-free-skill";
const C6_FREE_CA_KEY: &str = "varka-c6-free-charge";
const C6_DUR: i32 = 3 * 60;

// Go attacks.ICDTagVarka* (icd_tags.dm.go); the core re-exports Go's numbering.
const ICD_TAG_VARKA_NORMAL_ATTACK_ELEM: u32 = icd_tag::VARKA_NORMAL_ATTACK_ELEM;
const ICD_TAG_VARKA_NORMAL_ATTACK_WIND: u32 = icd_tag::VARKA_NORMAL_ATTACK_WIND;
const ICD_TAG_VARKA_EXTRA_ATTACK_ELEM: u32 = icd_tag::VARKA_EXTRA_ATTACK_ELEM;
const ICD_TAG_VARKA_EXTRA_ATTACK_WIND: u32 = icd_tag::VARKA_EXTRA_ATTACK_WIND;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(19, 46);
    t[0][ATTACK] = 23;
    t[0][CHARGE] = 22;
    t[1] = init_normal_cancel_slice(28, 46);
    t[1][ATTACK] = 29;
    t[1][CHARGE] = 30;
    t[2] = init_normal_cancel_slice(43, 60);
    t[2][ATTACK] = 55;
    t[2][CHARGE] = 48;
    t[3] = init_normal_cancel_slice(24, 47);
    t[3][ATTACK] = 40;
    t[3][CHARGE] = 28;
    t[4] = init_normal_cancel_slice(45, 82);
    t[4][ATTACK] = 73;
    t[4][CHARGE] = 48;
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[19], &[18, 28], &[27, 43], &[19, 24], &[44, 45]];
const ATTACK_POISE_DMG: [&[f64]; 5] = [
    &[87.5334],
    &[32.0776, 59.5728],
    &[43.3742, 80.5521],
    &[74.1236, 39.9127],
    &[93.2701, 50.2223],
];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.03], &[0.0, 0.06], &[0.0, 0.06], &[0.0, 0.09], &[0.0, 0.1]];
const ATTACK_DEF_HALTED: [&[bool]; 5] = [
    &[true],
    &[false, true],
    &[false, true],
    &[false, true],
    &[false, true],
];
const ATTACK_HITBOXES: [&[f64]; 5] = [&[2.0, 3.2], &[2.5], &[3.0], &[2.8], &[2.8]];
const ATTACK_OFFSETS: [&[f64]; 5] = [&[-0.5], &[0.5, 0.5], &[1.0, 1.5], &[1.2, 1.2], &[0.6, 0.6]];

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(55);
    t[ATTACK] = 49;
    t[CHARGE] = 49;
    t[BURST] = 44;
    t[SKILL] = 44;
    t[DASH] = 65 - 19;
    t[JUMP] = 73 - 30;
    t[SWAP] = 49;
    t
};

const SPECIAL_SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(68);
    t[ATTACK] = 55;
    t[CHARGE] = 64;
    t[SKILL] = 56;
    t[BURST] = 55;
    t[DASH] = 75 - 19;
    t[JUMP] = 85 - 30;
    t[WALK] = 65;
    t
};

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(67);
    t[ATTACK] = 58;
    t[BURST] = 58;
    t[SKILL] = 59;
    t[DASH] = 41;
    t[JUMP] = 41;
    t[SWAP] = 49;
    t[WALK] = 49;
    t
};
const CHARGE_HITMARKS: [i32; 2] = [41, 41];
const CHARGE_HITLAG: [f64; 2] = [0.0, 0.09];
const CHARGE_DEF_HALTED: [bool; 2] = [false, true];
const CHARGE_POISE_DMG: [f64; 2] = [78.0, 42.0];

const AZURE_DEVOUR_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(75);
    t[ATTACK] = 64;
    t[CHARGE] = 74;
    t[SKILL] = 66;
    t[BURST] = 65;
    t[DASH] = 60;
    t[JUMP] = 60;
    t[SWAP] = 60;
    t
};
const AZURE_DEVOUR_HITMARKS: [i32; 4] = [40, 40, 60, 60];
const AZURE_DEVOUR_HITLAG: [f64; 4] = [0.0, 0.09, 0.0, 0.09];
const AZURE_DEVOUR_DEF_HALTED: [bool; 4] = [false, true, false, true];
const AZURE_DEVOUR_POISE_DMG: [f64; 4] = [39.0, 21.0, 39.0, 21.0];

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(152);
    t[ATTACK] = 137;
    t[SKILL] = 138;
    t[DASH] = 157 - 19;
    t[JUMP] = 167 - 30;
    t[WALK] = 140;
    t[SWAP] = 136;
    t
};
const BURST_HITMARKS: [i32; 2] = [112, 131];
const BURST_POISE_DMG: [f64; 2] = [130.0, 70.0];

fn use_special_skill(sim: &Sim, idx: usize) -> bool {
    sim.mod_active(idx, SKILL_KEY) && convert_to_four_winds(sim, idx)
}

fn convert_to_four_winds(sim: &Sim, idx: usize) -> bool {
    sim.var(idx, "varka_conversion_ele") != Element::Physical as usize as f64
}

fn conversion_ele(sim: &Sim, idx: usize) -> Element {
    ele_from_index(sim.var(idx, "varka_conversion_ele"))
}

fn ele_from_index(v: f64) -> Element {
    match v as i32 {
        1 => Element::Pyro,
        2 => Element::Hydro,
        3 => Element::Dendro,
        4 => Element::Electro,
        5 => Element::Cryo,
        6 => Element::Anemo,
        7 => Element::Geo,
        _ => Element::Physical,
    }
}

fn c6_free_ca(sim: &Sim, idx: usize) -> bool {
    if sim.chars[idx].cons < 6 {
        return false;
    }
    sim.mod_active(idx, C6_FREE_CA_KEY)
}

fn c6_free_skill(sim: &Sim, idx: usize) -> bool {
    if sim.chars[idx].cons < 6 {
        return false;
    }
    sim.mod_active(idx, C6_FREE_SKILL_KEY)
}

fn a1_skill_multi(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 1 {
        return 1.0;
    }
    sim.var(idx, "varka_a1_multiplier")
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 18, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("varka", 6.0, Element::Anemo, delay);
    }))
}

// Go `hexSkillCDReduction`: 1s off the special skill per stack in a 2+ Hexerei party, else 0.5s.
fn hex_skill_cd_reduction(sim: &Sim, idx: usize) -> i32 {
    if !crate::hexerei_enabled("varka", &sim.chars[idx].params) {
        return 30;
    }
    let count = sim
        .chars
        .iter()
        .filter(|c| crate::hexerei_enabled(&c.key, &c.params))
        .count() as i32;
    if count < 2 {
        return 30;
    }
    60
}

fn four_winds_cd_red_cb(idx: usize) -> AttackCallback {
    // Go creates one closure per queued hit (attack.go), each with its own `done`.
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.ivar(idx, "varka_fw_cd_stacks") >= 15 {
            return;
        }
        if !sim.mod_active(idx, SKILL_KEY) {
            return;
        }
        if done.get() {
            return;
        }
        done.set(true);
        let stacks = sim.ivar(idx, "varka_fw_cd_stacks") + 1;
        sim.set_var(idx, "varka_fw_cd_stacks", stacks as f64);
        let amt = hex_skill_cd_reduction(sim, idx);
        sim.reduce_action_cooldown(idx, Action::SpecialSkill, amt);
    }))
}

fn a1_update_buff(sim: &mut Sim, idx: usize) {
    let atk = sim.non_extra_stat(idx, BASE_ATK) * (1.0 + sim.non_extra_stat(idx, ATKP))
        + sim.non_extra_stat(idx, ATK);
    let buff = (atk * 0.1 / 1000.0).min(0.25);
    sim.set_var(idx, "varka_a1_buff", buff);
    sim.queue_char_task(idx, Box::new(move |sim| a1_update_buff(sim, idx)), 60);
}

fn na_pattern(sim: &Sim, n: usize, i: usize) -> AttackPattern {
    let hitbox = ATTACK_HITBOXES[n];
    let y = ATTACK_OFFSETS[n][i];
    if hitbox.len() == 1 {
        sim.pat_circle_on_player(Some(Point::new(0.0, y)), hitbox[0])
    } else {
        sim.pat_box_on_player(Some(Point::new(0.0, y)), hitbox[0], hitbox[1])
    }
}

fn attack_info_entry(sim: &mut Sim, idx: usize, n: usize, i: usize) -> (AttackInfo, AttackPattern, i32) {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = ATTACK_POISE_DMG[n][i];
    ai.durability = 25.0;
    ai.mult = T::ATTACK[n][i][talent];
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
    ai.can_be_defense_halted = ATTACK_DEF_HALTED[n][i];
    let ap = na_pattern(sim, n, i);
    let hm = ATTACK_HITMARKS[n][i];
    (ai, ap, hm)
}

fn normal_action_info(sim: &Sim, idx: usize, n: usize, windup: i32) -> ActionInfo {
    let atk_spd = sim.stat(idx, ATK_SPD);
    let last = *ATTACK_HITMARKS[n].last().unwrap();
    ActionInfo {
        frames: Frames::NormalOffset { table: &ATTACK_FRAMES, row: n, atk_spd, offset: windup },
        animation_length: ATTACK_FRAMES[n][INVALID] + windup,
        can_queue_after: last + windup,
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        on_removed: None,
        paused_char: None,
    }
}

fn skill_attack(sim: &mut Sim, idx: usize) -> ActionInfo {
    let conv = conversion_ele(sim, idx);
    let ele = [conv, Element::Anemo];
    let mut icd_tag = [ICD_TAG_VARKA_NORMAL_ATTACK_ELEM, ICD_TAG_VARKA_NORMAL_ATTACK_WIND];
    if conv == Element::Physical {
        icd_tag[0] = icd_tag::NORMAL_ATTACK;
    }

    let offset = if sim.chars[idx].normal_counter == 1 || sim.chars[idx].normal_counter == 2 { 1 } else { 0 };
    let mut windup = 0;
    if matches!(
        sim.anim_state,
        AnimState::Idle | AnimState::Swap | AnimState::Jump | AnimState::Dash | AnimState::Walk
    ) {
        windup = 5;
    }

    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 1);
    for i in 0..ATTACK_HITMARKS[n].len() {
        let e = ele[(i + offset) % 2];
        let mut ai = AttackInfo::new(idx, &format!("Sturm und Drang Normal {n}"), tag::NORMAL, e);
        ai.icd_tag = icd_tag[(i + offset) % 2];
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = ATTACK_POISE_DMG[n][i];
        ai.ignore_infusion = e != Element::Physical;
        ai.durability = 25.0;
        ai.mult = T::SKILLATTACK[n][i][talent] * a1_skill_multi(sim, idx);
        ai.hitlag_factor = 0.01;
        ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
        ai.can_be_defense_halted = ATTACK_DEF_HALTED[n][i];
        let ap = na_pattern(sim, n, i);
        let delay = ATTACK_HITMARKS[n][i] + windup;
        sim.queue_attack(ai, ap, delay, delay, vec![four_winds_cd_red_cb(idx)]);
    }
    advance_normal(sim, idx);
    normal_action_info(sim, idx, n, windup)
}

fn four_winds(sim: &mut Sim, idx: usize, c6_free: bool) -> ActionInfo {
    let conv = conversion_ele(sim, idx);
    let ele = [conv, Element::Anemo];

    // c1OnSpecialSkill
    let mut c1_mult = 1.0;
    if sim.chars[idx].cons >= 1 && sim.ivar(idx, "varka_c1_extra") > 0 {
        sim.set_var(idx, "varka_c1_extra", 0.0);
        c1_mult = 2.0;
    }

    let talent = char_talent(sim, idx, 1);
    for i in 0..2 {
        let mut ai = AttackInfo::new(idx, "Four Winds' Ascension", tag::ELEMENTAL_ART, ele[i]);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = [65.0, 35.0][i];
        ai.durability = 25.0;
        ai.mult = T::SKILLASCENSION[i][talent] * a1_skill_multi(sim, idx) * c1_mult;
        ai.hitlag_halt_frames = [0.09, 0.0][i] * 60.0;
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = [true, false][i];
        let ap = sim.pat_circle_on_player(None, 6.5);
        let hm = FOUR_WINDS_HITMARK[i];
        sim.queue_attack(ai, ap, hm, hm, Vec::new());
    }

    if !c6_free {
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                sim.set_cd(idx, Action::SpecialSkill, FOUR_WINDS_CD);
                // c6OnSkill
                if sim.chars[idx].cons >= 6 {
                    sim.add_status(idx, C6_FREE_CA_KEY, C6_DUR, true);
                }
            }),
            39,
        );
    } else if sim.chars[idx].cons >= 6 {
        sim.delete_mod(idx, C6_FREE_CA_KEY);
    }

    // c2OnSpecialSkill
    if sim.chars[idx].cons >= 2 {
        let mut ai = AttackInfo::new(idx, "Varka C2", tag::NONE, Element::Anemo);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = 20.0;
        ai.mult = 8.0;
        let ap = sim.pat_circle_on_player(None, 7.0);
        sim.queue_attack(ai, ap, 10, 10, Vec::new());
    }

    ActionInfo::abil(SPECIAL_SKILL_FRAMES, SPECIAL_SKILL_FRAMES[BURST], AnimState::Skill)
}

fn skill_charge(sim: &mut Sim, idx: usize) -> ActionInfo {
    if use_special_skill(sim, idx) && (sim.charges(idx, Action::SpecialSkill) > 0 || c6_free_ca(sim, idx)) {
        return skill_azure_devour(sim, idx, c6_free_ca(sim, idx));
    }

    let mut windup = 14;
    if matches!(sim.anim_state, AnimState::NormalAttack | AnimState::ChargeAttack) {
        windup = 0;
    }

    let conv = conversion_ele(sim, idx);
    let ele = [conv, Element::Anemo];
    let mut icd_tag = [ICD_TAG_VARKA_EXTRA_ATTACK_ELEM, ICD_TAG_VARKA_EXTRA_ATTACK_WIND];
    if conv == Element::Physical {
        icd_tag[0] = icd_tag::EXTRA_ATTACK;
    }

    let talent = char_talent(sim, idx, 1);
    for i in 0..2 {
        let mut ai = AttackInfo::new(idx, "Sturm und Drang Charge", tag::EXTRA, ele[i]);
        ai.icd_tag = icd_tag[i];
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = CHARGE_POISE_DMG[i];
        ai.ignore_infusion = ele[i] != Element::Physical;
        ai.durability = 25.0;
        ai.mult = T::SKILLCHARGE[i][talent] * a1_skill_multi(sim, idx);
        ai.hitlag_halt_frames = CHARGE_HITLAG[i] * 60.0;
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = CHARGE_DEF_HALTED[i];
        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 2.5);
        let hm = CHARGE_HITMARKS[i];
        sim.queue_attack(ai, ap, hm, hm, Vec::new());
    }

    ActionInfo::abil_offset(CHARGE_FRAMES, windup, CHARGE_HITMARKS[1] + windup, AnimState::ChargeAttack)
}

fn skill_azure_devour(sim: &mut Sim, idx: usize, c6_free: bool) -> ActionInfo {
    let mut windup = 14;
    if matches!(sim.anim_state, AnimState::NormalAttack | AnimState::ChargeAttack) {
        windup = 0;
    }

    let conv = conversion_ele(sim, idx);
    let ele = [conv, Element::Anemo, conv, Element::Anemo];
    let icd_tag = [
        ICD_TAG_VARKA_EXTRA_ATTACK_ELEM,
        ICD_TAG_VARKA_EXTRA_ATTACK_WIND,
        ICD_TAG_VARKA_EXTRA_ATTACK_ELEM,
        ICD_TAG_VARKA_EXTRA_ATTACK_WIND,
    ];

    // c1OnSpecialSkill
    let mut c1_mult = 1.0;
    if sim.chars[idx].cons >= 1 && sim.ivar(idx, "varka_c1_extra") > 0 {
        sim.set_var(idx, "varka_c1_extra", 0.0);
        c1_mult = 2.0;
    }

    let talent = char_talent(sim, idx, 1);
    for i in 0..4 {
        let mut ai = AttackInfo::new(idx, "Azure Devour", tag::EXTRA, ele[i]);
        ai.icd_tag = icd_tag[i];
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = AZURE_DEVOUR_POISE_DMG[i];
        ai.ignore_infusion = ele[i] != Element::Physical;
        ai.durability = 25.0;
        ai.mult = T::SKILLAZUREDEVOUR[i][talent] * a1_skill_multi(sim, idx) * c1_mult;
        ai.hitlag_halt_frames = AZURE_DEVOUR_HITLAG[i] * 60.0;
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = AZURE_DEVOUR_DEF_HALTED[i];
        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 3.0);
        let hm = AZURE_DEVOUR_HITMARKS[i];
        sim.queue_attack(ai, ap, hm, hm, Vec::new());
    }
    if !c6_free {
        sim.set_cd(idx, Action::SpecialSkill, FOUR_WINDS_CD);
        // c6OnSkillCA
        if sim.chars[idx].cons >= 6 {
            sim.add_status(idx, C6_FREE_SKILL_KEY, C6_DUR, true);
        }
    } else if sim.chars[idx].cons >= 6 {
        sim.delete_mod(idx, C6_FREE_CA_KEY);
    }

    // c2OnSpecialSkill
    if sim.chars[idx].cons >= 2 {
        let mut ai = AttackInfo::new(idx, "Varka C2", tag::NONE, Element::Anemo);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = 20.0;
        ai.mult = 8.0;
        let ap = sim.pat_circle_on_player(None, 7.0);
        sim.queue_attack(ai, ap, 10, 10, Vec::new());
    }

    ActionInfo::abil_offset(AZURE_DEVOUR_FRAMES, windup, AZURE_DEVOUR_HITMARKS[3] + windup, AnimState::ChargeAttack)
}

impl CharacterKit for VarkaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // conversion element: first of pyro/hydro/electro/cryo present on the team
        let mut conv = Element::Physical;
        'outer: for ele in [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo] {
            for ci in 0..sim.chars.len() {
                if sim.chars[ci].element == ele {
                    conv = ele;
                    break 'outer;
                }
            }
        }
        sim.set_var(idx, "varka_conversion_ele", conv as usize as f64);
        sim.set_var(idx, "varka_fw_cd_stacks", 0.0);
        sim.set_var(idx, "varka_c1_extra", 0.0);
        sim.set_var(idx, "varka_a1_buff", 0.0);
        sim.set_var(idx, "varka_a1_multiplier", 1.0);
        sim.set_var(idx, "varka_a4_stacks", 0.0);

        // extra skill charges (c.SetNumCharges(ActionSpecialSkill, 2))
        {
            let cd = &mut sim.chars[idx].cooldowns[Action::SpecialSkill.index()];
            cd.additional = 1;
            cd.max_charges = 2;
            cd.charges = 2;
        }

        sim.subscribe(EV_CHARACTER_SWAP, "varka-exit", move |sim, ev| {
            let Event::CharacterSwap { prev, .. } = ev else {
                return;
            };
            // do nothing if previous char wasn't varka
            if *prev != idx {
                return;
            }
            if !sim.mod_active(idx, SKILL_KEY) {
                return;
            }
            sim.delete_mod(idx, SKILL_KEY);
        });

        // A1
        if sim.chars[idx].ascension >= 1 {
            let dmgp_stat = conv.dmg_stat();
            if dmgp_stat != NO_STAT {
                let amount: StatFn = Box::new(|sim, ci| {
                    let mut st = new_stats();
                    st[ANEMO_P] = sim.var(ci, "varka_a1_buff");
                    Some(st)
                });
                sim.add_stat_mod(idx, "varka-a1-anemo", -1, false, ANEMO_P, false, amount, None);
                let amount: StatFn = Box::new(move |sim, ci| {
                    let mut st = new_stats();
                    st[dmgp_stat] = sim.var(ci, "varka_a1_buff");
                    Some(st)
                });
                sim.add_stat_mod(idx, &format!("varka-a1-{}", conv.name()), -1, false, dmgp_stat, false, amount, None);
            }
            a1_update_buff(sim, idx); // initial update runs immediately; then every 1s

            let mut anemo_count = 0;
            let mut phec_counts = [0i32; 4];
            for ci in 0..sim.chars.len() {
                match sim.chars[ci].element {
                    Element::Anemo => anemo_count += 1,
                    Element::Pyro => phec_counts[0] += 1,
                    Element::Hydro => phec_counts[1] += 1,
                    Element::Electro => phec_counts[2] += 1,
                    Element::Cryo => phec_counts[3] += 1,
                    _ => {}
                }
            }
            let two_anemo = anemo_count >= 2;
            let two_phec = phec_counts.iter().any(|&c| c >= 2);
            let mult = if two_anemo && two_phec {
                2.2
            } else if two_anemo || two_phec {
                1.4
            } else {
                1.0
            };
            sim.set_var(idx, "varka_a1_multiplier", mult);
        }

        // A4
        if sim.chars[idx].ascension >= 4 {
            for evt in [EV_SWIRL_PYRO, EV_SWIRL_HYDRO, EV_SWIRL_ELECTRO, EV_SWIRL_CRYO] {
                sim.subscribe(evt, "varka-a4", move |sim, ev| {
                    let Event::Swirl { actor, .. } = ev else {
                        return;
                    };
                    let actor = *actor;
                    if sim.mod_active(actor, A4_ICD_KEY) {
                        return;
                    }
                    sim.add_status(actor, A4_ICD_KEY, 60, true);
                    if sim.mod_active(idx, A4_KEY) {
                        let stacks = (sim.ivar(idx, "varka_a4_stacks") + 1).min(4);
                        sim.set_var(idx, "varka_a4_stacks", stacks as f64);
                    } else {
                        sim.set_var(idx, "varka_a4_stacks", 1.0);
                    }
                    sim.add_status(idx, A4_KEY, 8 * 60, true);
                });
            }

            let amount: AttackFn = Box::new(move |sim, ci, info: &AttackInfo, _target, _is_enemy| {
                if info.attack_tag != tag::NORMAL
                    && info.attack_tag != tag::EXTRA
                    // Go also accepts AdditionalTags=[AttackTagVarkaSpecial], carried by
                    // "Four Winds' Ascension"; the core has no additional tags, so the
                    // ability name stands in for it.
                    && info.abil != "Four Winds' Ascension"
                {
                    return None;
                }
                if !sim.mod_active(ci, A4_KEY) {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = sim.var(ci, "varka_a4_stacks") as f64 * 0.075;
                Some(st)
            });
            sim.add_attack_mod(idx, "varka-a4", -1, false, amount);
        }

        // C4
        if sim.chars[idx].cons >= 4 {
            for (evt, ele) in [
                (EV_SWIRL_PYRO, Element::Pyro),
                (EV_SWIRL_HYDRO, Element::Hydro),
                (EV_SWIRL_ELECTRO, Element::Electro),
                (EV_SWIRL_CRYO, Element::Cryo),
            ] {
                sim.subscribe(evt, C4_KEY, move |sim, ev| {
                    let Event::Swirl { actor, .. } = ev else {
                        return;
                    };
                    if *actor != idx {
                        return;
                    }
                    for ci in 0..sim.chars.len() {
                        let amount: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[ANEMO_P] = 0.2;
                            Some(st)
                        });
                        sim.add_stat_mod(ci, "varka-c4-anemo", 10 * 60, true, ANEMO_P, false, amount, None);
                        let dmgp_stat = ele.dmg_stat();
                        if dmgp_stat == NO_STAT {
                            continue;
                        }
                        let amount: StatFn = Box::new(move |_, _| {
                            let mut st = new_stats();
                            st[dmgp_stat] = 0.2;
                            Some(st)
                        });
                        sim.add_stat_mod(ci, &format!("varka-c4-{}", ele.name()), 10 * 60, true, dmgp_stat, false, amount, None);
                    }
                });
            }
        }

        // C6
        if sim.chars[idx].cons >= 6 {
            let amount: StatFn = Box::new(|sim, ci| {
                if sim.ivar(ci, "varka_a4_stacks") == 0 {
                    return None;
                }
                let mut st = new_stats();
                st[CD] = sim.var(ci, "varka_a4_stacks") as f64 * 0.2;
                Some(st)
            });
            sim.add_stat_mod(idx, "varka-c6-cdmg", -1, false, ANEMO_P, false, amount, None);
        }

        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _params: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && use_special_skill(sim, idx) {
            if sim.charges(idx, Action::SpecialSkill) > 0 || c6_free_skill(sim, idx) {
                return Some((true, Failure::NoFailure));
            }
            return Some((false, Failure::SkillCD));
        }
        None
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge {
            if use_special_skill(sim, idx) && (sim.charges(idx, Action::SpecialSkill) > 0 || c6_free_ca(sim, idx)) {
                return Some(0.0);
            }
            return Some(50.0);
        }
        None
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                if sim.mod_active(idx, SKILL_KEY) {
                    return Ok(skill_attack(sim, idx));
                }

                let mut windup = 0;
                if matches!(
                    sim.anim_state,
                    AnimState::Idle | AnimState::Swap | AnimState::Jump | AnimState::Dash
                ) {
                    windup = 5;
                }

                let n = sim.chars[idx].normal_counter as usize;
                for i in 0..ATTACK_HITMARKS[n].len() {
                    let (ai, ap, hm) = attack_info_entry(sim, idx, n, i);
                    let delay = windup + hm;
                    sim.queue_char_task(idx, Box::new(move |sim| {
                        sim.queue_attack(ai, ap, 0, 0, Vec::new());
                    }), delay);
                }
                advance_normal(sim, idx);
                Ok(normal_action_info(sim, idx, n, windup))
            }
            Action::Charge => {
                if sim.mod_active(idx, SKILL_KEY) {
                    return Ok(skill_charge(sim, idx));
                }

                let mut windup = 14;
                if matches!(sim.anim_state, AnimState::NormalAttack | AnimState::ChargeAttack) {
                    windup = 0;
                }

                let talent = char_talent(sim, idx, 0);
                for i in 0..2 {
                    let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = CHARGE_POISE_DMG[i];
                    ai.durability = 25.0;
                    ai.mult = T::CHARGE[i][talent];
                    ai.hitlag_halt_frames = CHARGE_HITLAG[i] * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = CHARGE_DEF_HALTED[i];
                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 2.5);
                    let hm = CHARGE_HITMARKS[i];
                    sim.queue_attack(ai, ap, hm, hm, Vec::new());
                }

                Ok(ActionInfo::abil_offset(CHARGE_FRAMES, windup, CHARGE_HITMARKS[1] + windup, AnimState::ChargeAttack))
            }
            Action::Skill => {
                if use_special_skill(sim, idx) {
                    return Ok(four_winds(sim, idx, c6_free_skill(sim, idx)));
                }

                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, SKILL_ABIL, tag::ELEMENTAL_ART, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0;
                ai.durability = 25.0;
                ai.mult = T::SKILLINITIAL[talent];
                ai.hitlag_halt_frames = 0.09 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let ap = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, vec![particle_cb(idx)]);

                let conv_phys = !convert_to_four_winds(sim, idx);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.add_status(idx, SKILL_KEY, 12 * 60, true);

                        if !conv_phys {
                            sim.set_var(idx, "varka_fw_cd_stacks", 0.0);

                            // discard any in progress CD queues
                            sim.discard_action_cooldown(idx, Action::SpecialSkill, FOUR_WINDS_CD);

                            // discard any ready special skill charges and start a new CD for each charge
                            let charges = sim.chars[idx].cooldowns[Action::SpecialSkill.index()].charges;
                            for _ in 0..charges {
                                sim.set_cd(idx, Action::SpecialSkill, FOUR_WINDS_CD);
                            }

                            // must be called after the CDs are reset
                            // c1OnSkill
                            if sim.chars[idx].cons >= 1 {
                                sim.set_var(idx, "varka_c1_extra", 1.0);
                                sim.reset_action_cooldown(idx, Action::SpecialSkill);
                            }
                        }
                    }),
                    SKILL_HITMARK - 1,
                );
                sim.set_cd_with_delay(idx, Action::Skill, SKILL_CD, 39);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[JUMP], AnimState::Skill))
            }
            Action::Burst => {
                let conv = conversion_ele(sim, idx);
                let ele = [if conv == Element::Physical { Element::Anemo } else { conv }, Element::Anemo];
                let talent = char_talent(sim, idx, 2);
                for i in 0..2 {
                    let mut ai = AttackInfo::new(idx, "Northwind Avatar", tag::ELEMENTAL_BURST, ele[i]);
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = BURST_POISE_DMG[i];
                    ai.durability = 25.0;
                    ai.mult = T::BURST[i][talent];
                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 7.0);
                    let hm = BURST_HITMARKS[i];
                    sim.queue_attack(ai, ap, hm, hm, Vec::new());
                }

                // apparently extends E by 2.3s even though it's not in the description
                sim.extend_status(idx, SKILL_KEY, 138);

                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 4);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
