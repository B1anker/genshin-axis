use std::cell::RefCell;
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

const DEFAULT_CONVERSION_ELEMENT: Element = Element::Physical;

const PARTICLE_ICD_KEY: &str = "varka-particle-icd";
const SKILL_KEY: &str = "sturm-und-drang";
const SKILL_HITMARK: i32 = 40;
const SKILL_CD: i32 = 16 * 60;
const FOUR_WINDS_CD: i32 = 11 * 60;

const A4_KEY: &str = "varka-a4-stacks";
const A4_ICD_KEY: &str = "varka-a4-icd";
const A1_MULTIPLIER: [f64; 3] = [1.0, 1.4, 2.2];

const C4_KEY: &str = "varka-c4";
const C6_FREE_SKILL_KEY: &str = "varka-c6-free-skill";
const C6_FREE_CA_KEY: &str = "varka-c6-free-charge";
const C6_DUR: i32 = 3 * 60;

const ATTACK_HITMARKS: [&[i32]; 5] = [&[19], &[18, 18 + 10], &[27, 27 + 16], &[19, 19 + 5], &[44, 44 + 1]];
const ATTACK_POISE_DMG: [&[f64]; 5] = [
    &[87.5334],
    &[32.0776, 59.5728],
    &[43.3742, 80.5521],
    &[74.1236, 39.9127],
    &[93.2701, 50.2223],
];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.03], &[0.0, 0.06], &[0.0, 0.06], &[0.0, 0.09], &[0.0, 0.1]];
const ATTACK_DEF_HALT: [&[bool]; 5] = [
    &[true],
    &[false, true],
    &[false, true],
    &[false, true],
    &[false, true],
];
const ATTACK_HITBOXES: [&[f64]; 5] = [&[2.0, 3.2], &[2.5], &[3.0], &[2.8], &[2.8]];
const ATTACK_OFFSETS: [&[f64]; 5] = [&[-0.5], &[0.5, 0.5], &[1.0, 1.5], &[1.2, 1.2], &[0.6, 0.6]];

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

const CHARGE_HITMARKS: [i32; 2] = [41, 41];
const CHARGE_HITLAG: [f64; 2] = [0.0, 0.09];
const CHARGE_DEF_HALT: [bool; 2] = [false, true];
const CHARGE_POISE_DMG: [f64; 2] = [78.0, 42.0];
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(67);
    t[ATTACK] = 58;
    t[SKILL] = 59;
    t[BURST] = 58;
    t[DASH] = CHARGE_HITMARKS[1];
    t[JUMP] = CHARGE_HITMARKS[1];
    t[SWAP] = 49;
    t[WALK] = 49;
    t
};

const AZURE_DEVOUR_HITMARKS: [i32; 4] = [40, 40, 40 + 20, 40 + 20];
const AZURE_DEVOUR_HITLAG: [f64; 4] = [0.0, 0.09, 0.0, 0.09];
const AZURE_DEVOUR_DEF_HALT: [bool; 4] = [false, true, false, true];
const AZURE_DEVOUR_POISE_DMG: [f64; 4] = [39.0, 21.0, 39.0, 21.0];
const AZURE_DEVOUR_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(75);
    t[ATTACK] = 64;
    t[CHARGE] = 74;
    t[SKILL] = 66;
    t[BURST] = 65;
    t[DASH] = AZURE_DEVOUR_HITMARKS[3];
    t[JUMP] = AZURE_DEVOUR_HITMARKS[3];
    t[SWAP] = AZURE_DEVOUR_HITMARKS[3];
    t
};

const FOUR_WINDS_HITMARK: [i32; 2] = [34, 34 + 9];
const FOUR_WINDS_HITLAG: [f64; 2] = [0.09, 0.0];
const FOUR_WINDS_DEF_HALT: [bool; 2] = [true, false];
const FOUR_WINDS_POISE_DMG: [f64; 2] = [65.0, 35.0];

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

const BURST_HITMARK: [i32; 2] = [112, 112 + 19];
const BURST_POISE_DMG: [f64; 2] = [130.0, 70.0];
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

fn elem_to_code(e: Element) -> i32 {
    match e {
        Element::Pyro => 1,
        Element::Hydro => 2,
        Element::Electro => 3,
        Element::Cryo => 4,
        _ => 0,
    }
}

fn code_to_elem(code: i32) -> Element {
    match code {
        1 => Element::Pyro,
        2 => Element::Hydro,
        3 => Element::Electro,
        4 => Element::Cryo,
        _ => DEFAULT_CONVERSION_ELEMENT,
    }
}

fn conversion_elem(sim: &Sim, idx: usize) -> Element {
    code_to_elem(sim.ivar(idx, "varka_conv_elem"))
}

fn convert_to_four_winds(sim: &Sim, idx: usize) -> bool {
    conversion_elem(sim, idx) != DEFAULT_CONVERSION_ELEMENT
}

fn use_special_skill(sim: &Sim, idx: usize) -> bool {
    sim.mod_active(idx, SKILL_KEY) && convert_to_four_winds(sim, idx)
}

fn get_conversion_elem(sim: &Sim) -> Element {
    for ele in [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo] {
        for ch in &sim.chars {
            if ch.element == ele {
                return ele;
            }
        }
    }
    DEFAULT_CONVERSION_ELEMENT
}

fn abil_with_offset(mut frames: [i32; FRAMES_LEN], offset: i32) -> [i32; FRAMES_LEN] {
    if offset != 0 {
        for f in &mut frames {
            *f += offset;
        }
    }
    frames
}

fn normal_attack_windup_info(
    sim: &Sim,
    idx: usize,
    table: &'static [[i32; FRAMES_LEN]],
    row: usize,
    hitmark: i32,
    windup: i32,
) -> ActionInfo {
    let atk_spd = sim.stat(idx, ATK_SPD);
    ActionInfo {
        frames: Frames::NormalWindup { table, row, atk_spd, windup },
        animation_length: table[row][INVALID] + windup,
        can_queue_after: hitmark + windup,
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        paused_char: None,
    }
}

fn attack_pattern(sim: &Sim, n: usize, i: usize) -> AttackPattern {
    let off = Some(Point::new(0.0, ATTACK_OFFSETS[n][i]));
    let hitbox = ATTACK_HITBOXES[n];
    if hitbox.len() == 1 {
        sim.pat_circle_on_player(off, hitbox[0])
    } else {
        sim.pat_box_on_player(off, hitbox[0], hitbox[1])
    }
}

fn a1_update_buff(sim: &mut Sim, idx: usize) {
    let buff = (total_atk_non_extra(sim, idx) * 0.1 / 1000.0).min(0.25);
    sim.set_var(idx, "varka_a1_buff", buff);
    sim.queue_char_task(idx, Box::new(move |sim| a1_update_buff(sim, idx)), 60);
}

fn a1_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }

    let conv = conversion_elem(sim, idx);
    let dmgp = conv.dmg_stat();

    sim.add_stat_mod(
        idx,
        "varka-a1-anemo",
        -1,
        false,
        ANEMO_P,
        false,
        Box::new(move |sim, _ci| {
            let mut st = new_stats();
            st[ANEMO_P] = sim.var(idx, "varka_a1_buff");
            Some(st)
        }),
        None,
    );

    let conv_key = format!("varka-a1-{}", conv.name());
    sim.add_stat_mod(
        idx,
        &conv_key,
        -1,
        false,
        dmgp,
        false,
        Box::new(move |sim, _ci| {
            let mut st = new_stats();
            st[dmgp] = sim.var(idx, "varka_a1_buff");
            Some(st)
        }),
        None,
    );

    a1_update_buff(sim, idx);

    let mut anemo_cnt = 0;
    let mut pyro_cnt = 0;
    let mut hydro_cnt = 0;
    let mut electro_cnt = 0;
    let mut cryo_cnt = 0;
    for ch in &sim.chars {
        match ch.element {
            Element::Anemo => anemo_cnt += 1,
            Element::Pyro => pyro_cnt += 1,
            Element::Hydro => hydro_cnt += 1,
            Element::Electro => electro_cnt += 1,
            Element::Cryo => cryo_cnt += 1,
            _ => {}
        }
    }

    let two_anemo = anemo_cnt >= 2;
    let two_phec = pyro_cnt >= 2 || hydro_cnt >= 2 || electro_cnt >= 2 || cryo_cnt >= 2;
    let mult = if two_anemo && two_phec {
        A1_MULTIPLIER[2]
    } else if two_anemo || two_phec {
        A1_MULTIPLIER[1]
    } else {
        A1_MULTIPLIER[0]
    };
    sim.set_var(idx, "varka_a1_mult", mult);
}

fn a1_skill_multi(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 1 {
        return 1.0;
    }
    sim.var(idx, "varka_a1_mult")
}

fn a4_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }

    sim.subscribe(EV_REACTION, "varka-a4-swirl", move |sim, ev| {
        let Event::Reaction { actor, reaction, .. } = ev else {
            return;
        };
        if !matches!(
            reaction.as_str(),
            "swirl-pyro" | "swirl-hydro" | "swirl-electro" | "swirl-cryo" | "stellar-swirl"
        ) {
            return;
        }
        let actor_idx = *actor;
        if sim.mod_active(actor_idx, A4_ICD_KEY) {
            return;
        }
        sim.add_status(actor_idx, A4_ICD_KEY, 60, true);

        let stacks = if sim.mod_active(idx, A4_KEY) {
            (sim.ivar(idx, "varka_a4_stacks") + 1).min(4)
        } else {
            1
        };
        sim.set_var(idx, "varka_a4_stacks", stacks as f64);
        sim.add_status(idx, A4_KEY, 8 * 60, true);
    });

    sim.add_attack_mod(
        idx,
        "varka-a4",
        -1,
        false,
        Box::new(move |sim, _ci, ai, _key, _is_enemy| {
            if ai.attack_tag != tag::NORMAL
                && ai.attack_tag != tag::EXTRA
                && !ai.additional_tags.contains(&tag::VARKA_SPECIAL)
            {
                return None;
            }
            if !sim.mod_active(idx, A4_KEY) {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = sim.ivar(idx, "varka_a4_stacks") as f64 * 0.075;
            Some(st)
        }),
    );
}

fn hex_skill_cd_reduction(sim: &Sim, idx: usize) -> i32 {
    if !sim.chars[idx].is_hexerei || sim.get_hexerei_count() < 2 {
        30
    } else {
        60
    }
}

fn c1_on_skill(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    sim.set_var(idx, "varka_c1_extra", 1.0);
    sim.reset_action_cooldown(idx, Action::SpecialSkill);
}

fn c1_on_special_skill(sim: &mut Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 1 {
        return 1.0;
    }
    if sim.ivar(idx, "varka_c1_extra") > 0 {
        sim.set_var(idx, "varka_c1_extra", 0.0);
        return 2.0;
    }
    1.0
}

fn c2_on_special_skill(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    let mut ai = AttackInfo::new(idx, "Varka C2", tag::NONE, Element::Anemo);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 20.0;
    ai.durability = 0.0;
    ai.mult = 8.0;
    let ap = sim.pat_circle_on_player(None, 7.0);
    sim.queue_attack(ai, ap, 10, 10, Vec::new());
}

fn c4_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    sim.subscribe(EV_REACTION, C4_KEY, move |sim, ev| {
        let Event::Reaction { actor, reaction, .. } = ev else {
            return;
        };
        if *actor != idx {
            return;
        }
        let ele = match reaction.as_str() {
            "swirl-pyro" => Element::Pyro,
            "swirl-hydro" => Element::Hydro,
            "swirl-electro" => Element::Electro,
            "swirl-cryo" | "stellar-swirl" => Element::Cryo,
            _ => return,
        };
        let dmgp = ele.dmg_stat();
        let anemo_key = format!("{C4_KEY}-anemo");
        let ele_key = format!("{C4_KEY}-{}", ele.name());
        let n = sim.chars.len();
        for ci in 0..n {
            sim.add_stat_mod(
                ci,
                &anemo_key,
                10 * 60,
                true,
                ANEMO_P,
                false,
                Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ANEMO_P] = 0.2;
                    Some(st)
                }),
                None,
            );
        }
        for ci in 0..n {
            sim.add_stat_mod(
                ci,
                &ele_key,
                10 * 60,
                true,
                dmgp,
                false,
                Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[dmgp] = 0.2;
                    Some(st)
                }),
                None,
            );
        }
    });
}

fn c6_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    // Matches Go cons.go: AffectedStat is AnemoP while the returned stat is CD.
    sim.add_stat_mod(
        idx,
        "varka-c6-cdmg",
        -1,
        false,
        ANEMO_P,
        false,
        Box::new(move |sim, _ci| {
            let stacks = sim.ivar(idx, "varka_a4_stacks");
            if stacks == 0 {
                return None;
            }
            let mut st = new_stats();
            st[CD] = stacks as f64 * 0.2;
            Some(st)
        }),
        None,
    );
}

fn c6_on_skill(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    sim.add_status(idx, C6_FREE_CA_KEY, C6_DUR, true);
}

fn c6_on_skill_ca(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    sim.add_status(idx, C6_FREE_SKILL_KEY, C6_DUR, true);
}

fn c6_free_ca(sim: &Sim, idx: usize) -> bool {
    sim.chars[idx].cons >= 6 && sim.mod_active(idx, C6_FREE_CA_KEY)
}

fn c6_on_free_ca(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    sim.delete_mod(idx, C6_FREE_CA_KEY);
}

fn c6_free_skill(sim: &Sim, idx: usize) -> bool {
    sim.chars[idx].cons >= 6 && sim.mod_active(idx, C6_FREE_SKILL_KEY)
}

fn c6_on_free_skill(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    sim.delete_mod(idx, C6_FREE_SKILL_KEY);
}

fn four_winds_cd_red_cb(idx: usize) -> AttackCallback {
    let mut done = false;
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let stacks = sim.ivar(idx, "varka_four_winds_cd_stacks");
        if stacks >= 15 {
            return;
        }
        if !sim.mod_active(idx, SKILL_KEY) {
            return;
        }
        if done {
            return;
        }
        done = true;
        sim.set_var(idx, "varka_four_winds_cd_stacks", (stacks + 1) as f64);

        let amt = hex_skill_cd_reduction(sim, idx);
        sim.reduce_action_cooldown(idx, Action::SpecialSkill, amt);
    }))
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

fn skill_attack(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let conv = conversion_elem(sim, idx);
    let ele = [conv, Element::Anemo];
    let icd_tags = [
        if conv == DEFAULT_CONVERSION_ELEMENT {
            icd_tag::NORMAL_ATTACK
        } else {
            icd_tag::VARKA_NORMAL_ATTACK_ELEM
        },
        icd_tag::VARKA_NORMAL_ATTACK_WIND,
    ];

    let n = sim.chars[idx].normal_counter as usize;
    let offset = match n {
        1 | 2 => 1,
        _ => 0,
    };
    let windup = match sim.anim_state {
        AnimState::Idle | AnimState::Swap | AnimState::Jump | AnimState::Dash | AnimState::Walk => 5,
        _ => 0,
    };

    let te = char_talent(sim, idx, 1);
    let a1_mult = a1_skill_multi(sim, idx);
    for (i, &delay) in ATTACK_HITMARKS[n].iter().enumerate() {
        let elem = ele[(i + offset) % 2];
        let mut ai = AttackInfo::new(
            idx,
            &format!("Sturm und Drang Normal {n}"),
            tag::NORMAL,
            elem,
        );
        ai.icd_tag = icd_tags[(i + offset) % 2];
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = ATTACK_POISE_DMG[n][i];
        ai.ignore_infusion = elem != Element::Physical;
        ai.durability = 25.0;
        ai.mult = T::SKILLATTACK[n][i][te] * a1_mult;
        ai.hitlag_factor = 0.01;
        ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
        ai.can_be_defense_halted = ATTACK_DEF_HALT[n][i];

        let ap = attack_pattern(sim, n, i);
        sim.queue_attack(ai, ap, delay + windup, delay + windup, vec![four_winds_cd_red_cb(idx)]);
    }

    let last_hm = *ATTACK_HITMARKS[n].last().unwrap();
    let info = normal_attack_windup_info(sim, idx, &ATTACK_FRAMES, n, last_hm, windup);
    advance_normal(sim, idx);
    Ok(info)
}

fn skill_azure_devour(sim: &mut Sim, idx: usize, c6_free: bool) -> Result<ActionInfo, String> {
    let windup = match sim.anim_state {
        AnimState::NormalAttack | AnimState::ChargeAttack => 0,
        _ => 14,
    };

    let conv = conversion_elem(sim, idx);
    let ele = [conv, Element::Anemo, conv, Element::Anemo];
    let icd_tags = [
        icd_tag::VARKA_EXTRA_ATTACK_ELEM,
        icd_tag::VARKA_EXTRA_ATTACK_WIND,
        icd_tag::VARKA_EXTRA_ATTACK_ELEM,
        icd_tag::VARKA_EXTRA_ATTACK_WIND,
    ];

    let c1_mult = c1_on_special_skill(sim, idx);
    let a1_mult = a1_skill_multi(sim, idx);
    let te = char_talent(sim, idx, 1);
    for (i, &hitmark) in AZURE_DEVOUR_HITMARKS.iter().enumerate() {
        let mut ai = AttackInfo::new(idx, "Azure Devour", tag::EXTRA, ele[i]);
        ai.icd_tag = icd_tags[i];
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = AZURE_DEVOUR_POISE_DMG[i];
        ai.ignore_infusion = ele[i] != Element::Physical;
        ai.durability = 25.0;
        ai.mult = T::SKILLAZUREDEVOUR[i][te] * a1_mult * c1_mult;
        ai.hitlag_halt_frames = AZURE_DEVOUR_HITLAG[i] * 60.0;
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = AZURE_DEVOUR_DEF_HALT[i];

        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 3.0);
        sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
    }

    if !c6_free {
        sim.set_cd(idx, Action::SpecialSkill, FOUR_WINDS_CD);
        c6_on_skill_ca(sim, idx);
    } else {
        c6_on_free_ca(sim, idx);
    }

    c2_on_special_skill(sim, idx);

    Ok(ActionInfo::abil(
        abil_with_offset(AZURE_DEVOUR_FRAMES, windup),
        AZURE_DEVOUR_HITMARKS[3] + windup,
        AnimState::ChargeAttack,
    ))
}

fn skill_charge(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    if use_special_skill(sim, idx)
        && (sim.chars[idx].cooldowns[SPECIAL_SKILL].charges > 0 || c6_free_ca(sim, idx))
    {
        return skill_azure_devour(sim, idx, c6_free_ca(sim, idx));
    }

    let windup = match sim.anim_state {
        AnimState::NormalAttack | AnimState::ChargeAttack => 0,
        _ => 14,
    };

    let conv = conversion_elem(sim, idx);
    let ele = [conv, Element::Anemo];
    let icd_tags = [
        if conv == DEFAULT_CONVERSION_ELEMENT {
            icd_tag::EXTRA_ATTACK
        } else {
            icd_tag::VARKA_EXTRA_ATTACK_ELEM
        },
        icd_tag::VARKA_EXTRA_ATTACK_WIND,
    ];

    let a1_mult = a1_skill_multi(sim, idx);
    let te = char_talent(sim, idx, 1);
    for (i, &hitmark) in CHARGE_HITMARKS.iter().enumerate() {
        let mut ai = AttackInfo::new(idx, "Sturm und Drang Charge", tag::EXTRA, ele[i]);
        ai.icd_tag = icd_tags[i];
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = CHARGE_POISE_DMG[i];
        ai.ignore_infusion = ele[i] != Element::Physical;
        ai.durability = 25.0;
        ai.mult = T::SKILLCHARGE[i][te] * a1_mult;
        ai.hitlag_halt_frames = CHARGE_HITLAG[i] * 60.0;
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = CHARGE_DEF_HALT[i];

        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 2.5);
        sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
    }

    Ok(ActionInfo::abil(
        abil_with_offset(CHARGE_FRAMES, windup),
        CHARGE_HITMARKS[1] + windup,
        AnimState::ChargeAttack,
    ))
}

fn four_winds(sim: &mut Sim, idx: usize, c6_free: bool) -> Result<ActionInfo, String> {
    let conv = conversion_elem(sim, idx);
    let ele = [conv, Element::Anemo];
    let c1_mult = c1_on_special_skill(sim, idx);
    let a1_mult = a1_skill_multi(sim, idx);
    let te = char_talent(sim, idx, 1);

    for i in 0..2 {
        let mut ai = AttackInfo::new(idx, "Four Winds' Ascension", tag::ELEMENTAL_ART, ele[i]);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = FOUR_WINDS_POISE_DMG[i];
        ai.durability = 25.0;
        ai.mult = T::SKILLASCENSION[i][te] * a1_mult * c1_mult;
        ai.additional_tags.push(tag::VARKA_SPECIAL);
        ai.hitlag_halt_frames = FOUR_WINDS_HITLAG[i] * 60.0;
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = FOUR_WINDS_DEF_HALT[i];

        let ap = sim.pat_circle_on_player(None, 6.5);
        sim.queue_attack(ai, ap, FOUR_WINDS_HITMARK[i], FOUR_WINDS_HITMARK[i], Vec::new());
    }

    if !c6_free {
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                sim.set_cd(idx, Action::SpecialSkill, FOUR_WINDS_CD);
                c6_on_skill(sim, idx);
            }),
            39,
        );
    } else {
        c6_on_free_skill(sim, idx);
    }

    c2_on_special_skill(sim, idx);

    Ok(ActionInfo::abil(
        SPECIAL_SKILL_FRAMES,
        SPECIAL_SKILL_FRAMES[BURST],
        AnimState::Skill,
    ))
}

impl CharacterKit for VarkaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hex = *sim.chars[idx].params.get("hexerei").unwrap_or(&1);
        sim.chars[idx].is_hexerei = hex != 0;

        sim.set_num_charges(idx, Action::SpecialSkill, 2);

        let conv = get_conversion_elem(sim);
        sim.set_var(idx, "varka_conv_elem", elem_to_code(conv) as f64);
        sim.set_var(idx, "varka_four_winds_cd_stacks", 0.0);
        sim.set_var(idx, "varka_a1_buff", 0.0);
        sim.set_var(idx, "varka_a1_mult", 1.0);
        sim.set_var(idx, "varka_a4_stacks", 0.0);
        sim.set_var(idx, "varka_c1_extra", 0.0);

        sim.subscribe(EV_CHARACTER_SWAP, "varka-exit", move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx && sim.mod_active(idx, SKILL_KEY) {
                    sim.delete_mod(idx, SKILL_KEY);
                }
            }
        });

        a1_init(sim, idx);
        a4_init(sim, idx);
        c4_init(sim, idx);
        c6_init(sim, idx);

        Ok(())
    }

    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _p: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if action == Action::Skill && use_special_skill(sim, idx) {
            if sim.chars[idx].cooldowns[SPECIAL_SKILL].charges > 0 || c6_free_skill(sim, idx) {
                return Some((true, Failure::NoFailure));
            }
            return Some((false, Failure::SkillCD));
        }
        None
    }

    fn action_stam(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _p: &HashMap<String, i32>,
    ) -> Option<f64> {
        if action == Action::Charge {
            if use_special_skill(sim, idx)
                && (sim.chars[idx].cooldowns[SPECIAL_SKILL].charges > 0 || c6_free_ca(sim, idx))
            {
                return Some(0.0);
            }
            return Some(50.0);
        }
        None
    }

    fn charges(&self, sim: &Sim, idx: usize, action: Action) -> Option<i32> {
        if action == Action::Skill && use_special_skill(sim, idx) {
            return Some(sim.chars[idx].cooldowns[SPECIAL_SKILL].charges);
        }
        None
    }

    fn cooldown(&self, sim: &Sim, idx: usize, action: Action) -> Option<i32> {
        if action == Action::Skill && use_special_skill(sim, idx) {
            let cd = &sim.chars[idx].cooldowns[SPECIAL_SKILL];
            if cd.queue.is_empty() {
                return Some(0);
            }
            return Some(cd.started + cd.queue[0] - sim.f);
        }
        None
    }

    fn reduce_action_cooldown(&mut self, sim: &mut Sim, idx: usize, action: Action, v: i32) -> bool {
        if action == Action::Skill && use_special_skill(sim, idx) {
            sim.reduce_action_cooldown(idx, Action::SpecialSkill, v);
        }
        false
    }

    fn reset_action_cooldown(&mut self, sim: &mut Sim, idx: usize, action: Action) -> bool {
        if action == Action::Skill && use_special_skill(sim, idx) {
            sim.reset_action_cooldown(idx, Action::SpecialSkill);
        }
        false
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
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                if sim.mod_active(idx, SKILL_KEY) {
                    return skill_attack(sim, idx);
                }

                let windup = match sim.anim_state {
                    AnimState::Idle | AnimState::Swap | AnimState::Jump | AnimState::Dash => 5,
                    _ => 0,
                };

                let n = sim.chars[idx].normal_counter as usize;
                let ta = char_talent(sim, idx, 0);
                for (i, mult) in T::ATTACK[n].iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = ATTACK_POISE_DMG[n][i];
                    ai.durability = 25.0;
                    ai.mult = mult[ta];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[n][i];

                    let ap = attack_pattern(sim, n, i);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, Vec::new());
                        }),
                        windup + ATTACK_HITMARKS[n][i],
                    );
                }

                let last_hm = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_windup_info(sim, idx, &ATTACK_FRAMES, n, last_hm, windup);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                if sim.mod_active(idx, SKILL_KEY) {
                    return skill_charge(sim, idx);
                }

                let windup = match sim.anim_state {
                    AnimState::NormalAttack | AnimState::ChargeAttack => 0,
                    _ => 14,
                };

                let ta = char_talent(sim, idx, 0);
                for (i, &hitmark) in CHARGE_HITMARKS.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = CHARGE_POISE_DMG[i];
                    ai.durability = 25.0;
                    ai.mult = T::CHARGE[i][ta];
                    ai.hitlag_halt_frames = CHARGE_HITLAG[i] * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = CHARGE_DEF_HALT[i];

                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 2.5);
                    sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
                }

                Ok(ActionInfo::abil(
                    abil_with_offset(CHARGE_FRAMES, windup),
                    CHARGE_HITMARKS[1] + windup,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                if use_special_skill(sim, idx) {
                    return four_winds(sim, idx, c6_free_skill(sim, idx));
                }

                let te = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    "Windbound Execution",
                    tag::ELEMENTAL_ART,
                    Element::Anemo,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0;
                ai.durability = 25.0;
                ai.mult = T::SKILLINITIAL[te];
                ai.hitlag_halt_frames = 0.09 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;

                let ap = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, vec![particle_cb(idx)]);

                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.add_status(idx, SKILL_KEY, 12 * 60, true);

                        if convert_to_four_winds(sim, idx) {
                            sim.set_var(idx, "varka_four_winds_cd_stacks", 0.0);

                            sim.discard_action_cooldown(idx, Action::SpecialSkill, FOUR_WINDS_CD);

                            let avail = sim.chars[idx].cooldowns[SPECIAL_SKILL].charges;
                            for _ in 0..avail {
                                sim.set_cd(idx, Action::SpecialSkill, FOUR_WINDS_CD);
                            }

                            c1_on_skill(sim, idx);
                        }
                    }),
                    SKILL_HITMARK - 1,
                );
                sim.set_cd_with_delay(idx, Action::Skill, SKILL_CD, 39);

                Ok(ActionInfo::abil(
                    SKILL_FRAMES,
                    SKILL_FRAMES[JUMP],
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                let conv = conversion_elem(sim, idx);
                let ele0 = if conv == DEFAULT_CONVERSION_ELEMENT {
                    Element::Anemo
                } else {
                    conv
                };
                let ele = [ele0, Element::Anemo];
                let tq = char_talent(sim, idx, 2);

                for (i, &hitmark) in BURST_HITMARK.iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        "Northwind Avatar",
                        tag::ELEMENTAL_BURST,
                        ele[i],
                    );
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = BURST_POISE_DMG[i];
                    ai.durability = 25.0;
                    ai.mult = T::BURST[i][tq];

                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 7.0);
                    sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
                }

                sim.extend_status(idx, SKILL_KEY, (2.3 * 60.0) as i32);
                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 4);

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[SWAP],
                    AnimState::Burst,
                ))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
