use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::durin as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct DurinKit;

const NORMAL_HIT_NUM: usize = 4;
const ATTACK_HITMARKS: [&[i32]; NORMAL_HIT_NUM] = [&[11], &[9], &[14, 14 + 23], &[38]];
const ATTACK_HITLAG_HALT_FRAME: [&[f64]; NORMAL_HIT_NUM] =
    [&[0.02], &[0.03], &[0.00, 0.03], &[0.05]];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; NORMAL_HIT_NUM] = {
    let mut t = [[0; FRAMES_LEN]; NORMAL_HIT_NUM];
    t[0] = init_normal_cancel_slice(11, 29);
    t[0][ATTACK] = 19;
    t[0][CHARGE] = 21;
    t[1] = init_normal_cancel_slice(9, 30);
    t[1][ATTACK] = 14;
    t[1][CHARGE] = 21;
    t[2] = init_normal_cancel_slice(14 + 23, 55);
    t[2][ATTACK] = 48;
    t[2][CHARGE] = 43;
    t[3] = init_normal_cancel_slice(38, 66);
    t[3][WALK] = 65;
    t
};

const CHARGE_HITMARK: i32 = 17;
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(58);
    t[ATTACK] = 53;
    t[SKILL] = 52;
    t[BURST] = 52;
    t[DASH] = CHARGE_HITMARK;
    t[JUMP] = CHARGE_HITMARK;
    t[SWAP] = 51;
    t
};

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(49);
    t[ATTACK] = 16;
    t[SKILL] = 15;
    t[BURST] = 4;
    t[DASH] = 14;
    t[JUMP] = 14;
    t[SWAP] = 13;
    t
};

const SKILL_RECAST_WHITE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(83);
    t[ATTACK] = 62;
    t[SKILL] = 53;
    t[BURST] = 50;
    t[DASH] = 46;
    t[JUMP] = 47;
    t[SWAP] = 48;
    t
};

const SKILL_RECAST_BLACK_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(67);
    t[ATTACK] = 64;
    t[SKILL] = 48;
    t[BURST] = 45;
    t[DASH] = 42;
    t[JUMP] = 41;
    t[SWAP] = 43;
    t
};

const SKILL_BLACK_HITMARKS: [i32; 3] = [32, 32 + 5, 32 + 5 + 5];
const SKILL_WHITE_HITMARK: i32 = 35;

const PARTICLE_ICD_KEY: &str = "durin-particle-icd";
const SKILL_WINDOW_KEY: &str = "durin-essential-transformation";
const SKILL_WINDOW_DUR: i32 = 6 * 60;
const WHITE_KEY: &str = "confirmation-of-purity";
const BLACK_KEY: &str = "denial-of-darkness";
const ENERGY_ICD_KEY: &str = "durin-skill-energy-icd";

const BURST_INIT_HITMARKS: [i32; 3] = [97, 97 + 24, 154];
const BURST_TICKS_WHITE: usize = 20;
const BURST_TICKS_BLACK: usize = 16;
const BURST_INTERVAL_WHITE: f64 = 58.8;
const BURST_INTERVAL_BLACK: f64 = 73.6;
const BURST_FIRST_TICK_DELAY_WHITE: f64 = 154.0 + 60.0 - BURST_INTERVAL_WHITE;
const BURST_FIRST_TICK_DELAY_BLACK: f64 = 154.0 + 95.0 - BURST_INTERVAL_BLACK;
const BURST_CD: i32 = 18 * 60;
const BURST_DURATION: i32 = 1230; // 20.5 * 60

const BURST_KEY_WHITE: &str = "durin-burst-white";
const BURST_KEY_BLACK: &str = "durin-burst-black";
const A1_BLACK_KEY: &str = "durin-a1-black";
const C1_KEY: &str = "durin-c1";

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(104);
    t[ATTACK] = 103;
    t[SKILL] = 103;
    t[DASH] = 102;
    t[JUMP] = 104;
    t[WALK] = 102;
    t[SWAP] = 102;
    t
};

const VAR_BURST_SRC: &str = "durin_burst_src";
const VAR_A4_STACKS: &str = "durin_a4_stacks";

fn hexerei_a1_bonus(sim: &Sim, idx: usize) -> f64 {
    if !sim.chars[idx].is_hexerei || sim.get_hexerei_count() < 2 {
        return 1.0;
    }
    1.75
}

fn apply_a1_res_shred(sim: &mut Sim, idx: usize, enemy_idx: usize, elements: &[Element]) {
    if !sim.mod_active(idx, BURST_KEY_WHITE) {
        return;
    }
    let val = -0.20 * hexerei_a1_bonus(sim, idx);
    for &ele in elements {
        let key = format!("durin-a1-{}", ele.name());
        sim.add_enemy_resist_mod(enemy_idx, &key, ele, val, 6 * 60, true);
    }
}

fn a1_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.subscribe(EV_OVERLOAD, "durin-a1-hook-overload", move |sim, ev| {
        if let Event::Overload { enemy, .. } = ev {
            apply_a1_res_shred(sim, idx, *enemy, &[Element::Electro, Element::Pyro]);
        }
    });
    sim.subscribe(EV_REACTION, "durin-a1-hook-swirl-pyro", move |sim, ev| {
        let Event::Reaction {
            reaction,
            target_key,
            ..
        } = ev
        else {
            return;
        };
        if reaction != "swirl-pyro" {
            return;
        }
        if let Some(ei) = sim.enemies.iter().position(|e| e.key == *target_key) {
            apply_a1_res_shred(sim, idx, ei, &[Element::Anemo, Element::Pyro]);
        }
    });
    sim.subscribe(
        EV_CRYSTALLIZE_PYRO,
        "durin-a1-hook-crystallize-pyro",
        move |sim, ev| {
            if let Event::CrystallizePyro { enemy, .. } = ev {
                apply_a1_res_shred(sim, idx, *enemy, &[Element::Geo, Element::Pyro]);
            }
        },
    );
    sim.subscribe(EV_BURNING, "durin-a1-hook-burning", move |sim, ev| {
        if let Event::Burning { enemy, .. } = ev {
            apply_a1_res_shred(sim, idx, *enemy, &[Element::Dendro, Element::Pyro]);
        }
    });
    sim.subscribe(EV_ENEMY_DAMAGE, "durin-a1-hook-on-dmg", move |sim, ev| {
        let Event::EnemyDamage { enemy, element, .. } = ev else {
            return;
        };
        if sim.enemies[*enemy].aura_dura(mod_key::BURNING) <= ZERO_DUR {
            return;
        }
        if !matches!(element, Element::Dendro | Element::Pyro) {
            return;
        }
        apply_a1_res_shred(sim, idx, *enemy, &[Element::Dendro, Element::Pyro]);
    });
}

fn a1_on_burst(sim: &mut Sim, idx: usize, is_white: bool) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    if is_white {
        sim.delete_mod(idx, A1_BLACK_KEY);
        return;
    }
    sim.add_react_bonus_mod(
        idx,
        A1_BLACK_KEY,
        BURST_DURATION,
        true,
        Box::new(move |sim, _ci, ai| {
            if ai.amped {
                0.40 * hexerei_a1_bonus(sim, idx)
            } else {
                0.0
            }
        }),
    );
}

fn a4_on_burst(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    sim.set_var(idx, VAR_A4_STACKS, 10.0);
}

fn a4_dmg(sim: &mut Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 4 {
        return 1.0;
    }
    let stacks = sim.ivar(idx, VAR_A4_STACKS);
    if stacks <= 0 {
        return 1.0;
    }
    if !sim.mod_active(idx, BURST_KEY_WHITE) && !sim.mod_active(idx, BURST_KEY_BLACK) {
        return 1.0;
    }
    sim.set_var(idx, VAR_A4_STACKS, (stacks - 1) as f64);
    let bonus = (total_atk(sim, idx) / 100.0 * 0.03).min(0.75);
    1.0 + bonus
}

fn c4_c1_consume_mult(sim: &mut Sim, idx: usize) -> i32 {
    if sim.chars[idx].cons < 4 {
        return 1;
    }
    if sim.rng.float64() < 0.3 {
        return 0;
    }
    1
}

fn c1_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    sim.subscribe_enemy_hit("durin-c1-white-hook", move |sim, _enemy_idx, atk| {
        if !matches!(
            atk.info.attack_tag,
            tag::ELEMENTAL_BURST
                | tag::ELEMENTAL_ART
                | tag::ELEMENTAL_ART_HOLD
                | tag::NORMAL
                | tag::EXTRA
                | tag::PLUNGE
        ) {
            return;
        }
        let actor = atk.info.actor_index;
        if actor == idx {
            return;
        }
        let stacks = sim.chars[actor].tags.get(C1_KEY).copied().unwrap_or(0);
        if stacks <= 0 {
            return;
        }
        if !sim.mod_active(idx, BURST_KEY_WHITE) {
            return;
        }
        if actor != sim.active {
            return;
        }
        let consume = c4_c1_consume_mult(sim, idx);
        sim.chars[actor]
            .tags
            .insert(C1_KEY.to_string(), stacks - consume);
        atk.info.flat_dmg += 0.6 * total_atk(sim, idx);
    });

    sim.subscribe_enemy_hit("durin-c1-black-hook", move |sim, _enemy_idx, atk| {
        if atk.info.attack_tag != tag::ELEMENTAL_BURST {
            return;
        }
        if atk.info.actor_index != idx {
            return;
        }
        let stacks = sim.chars[idx].tags.get(C1_KEY).copied().unwrap_or(0);
        if stacks == 0 {
            return;
        }
        if !sim.mod_active(idx, BURST_KEY_BLACK) {
            return;
        }
        let consume = 2 * c4_c1_consume_mult(sim, idx);
        sim.chars[idx]
            .tags
            .insert(C1_KEY.to_string(), stacks - consume);
        atk.info.flat_dmg += 1.5 * total_atk(sim, idx);
    });
}

fn c1_on_burst(sim: &mut Sim, idx: usize, is_white: bool) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    if is_white {
        sim.chars[idx].tags.remove(C1_KEY);
        for ci in 0..sim.chars.len() {
            if ci == idx {
                continue;
            }
            sim.chars[ci].tags.insert(C1_KEY.to_string(), 20);
        }
        return;
    }
    sim.chars[idx].tags.insert(C1_KEY.to_string(), 20);
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        sim.chars[ci].tags.remove(C1_KEY);
    }
}

fn c2_make_buff(sim: &mut Sim, idx: usize, elements: &[Element]) {
    if !sim.mod_active(idx, BURST_KEY_WHITE) && !sim.mod_active(idx, BURST_KEY_BLACK) {
        return;
    }
    for &elem in elements {
        let stat = elem.dmg_stat();
        let key = format!("durin-c2-{}", elem.name());
        for ci in 0..sim.chars.len() {
            sim.add_stat_mod(
                ci,
                &key,
                6 * 60,
                true,
                stat,
                false,
                Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[stat] = 0.5;
                    Some(st)
                }),
                None,
            );
        }
    }
}

fn c2_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    sim.subscribe(EV_OVERLOAD, "durin-c2-hook-overload", move |sim, _ev| {
        c2_make_buff(sim, idx, &[Element::Electro, Element::Pyro]);
    });
    sim.subscribe(EV_REACTION, "durin-c2-hook-swirl-pyro", move |sim, ev| {
        if let Event::Reaction { reaction, .. } = ev {
            if reaction == "swirl-pyro" {
                c2_make_buff(sim, idx, &[Element::Anemo, Element::Pyro]);
            }
        }
    });
    sim.subscribe(
        EV_CRYSTALLIZE_PYRO,
        "durin-c2-hook-crystallize-pyro",
        move |sim, _ev| {
            c2_make_buff(sim, idx, &[Element::Geo, Element::Pyro]);
        },
    );
    sim.subscribe(EV_BURNING, "durin-c2-hook-burning", move |sim, _ev| {
        c2_make_buff(sim, idx, &[Element::Dendro, Element::Pyro]);
    });
    sim.subscribe(EV_VAPORIZE, "durin-c2-hook-vaporize", move |sim, _ev| {
        c2_make_buff(sim, idx, &[Element::Hydro, Element::Pyro]);
    });
    sim.subscribe(EV_MELT, "durin-c2-hook-melt", move |sim, _ev| {
        c2_make_buff(sim, idx, &[Element::Cryo, Element::Pyro]);
    });
    sim.subscribe(EV_ENEMY_DAMAGE, "durin-c2-hook-on-dmg", move |sim, ev| {
        let Event::EnemyDamage { enemy, element, .. } = ev else {
            return;
        };
        if sim.enemies[*enemy].aura_dura(mod_key::BURNING) <= ZERO_DUR {
            return;
        }
        if !matches!(element, Element::Dendro | Element::Pyro) {
            return;
        }
        c2_make_buff(sim, idx, &[Element::Pyro, Element::Dendro]);
    });
}

fn c4_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    sim.add_attack_mod(
        idx,
        "durin-c4",
        -1,
        true,
        Box::new(|_, _, info, _, _| {
            if info.attack_tag != tag::ELEMENTAL_BURST {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = 0.4;
            Some(st)
        }),
    );
}

fn c6_def_ignore(sim: &Sim, idx: usize, is_white: bool) -> f64 {
    if sim.chars[idx].cons < 6 {
        return 0.0;
    }
    if is_white {
        0.3
    } else {
        0.7
    }
}

fn c6_white_cb(sim: &Sim, idx: usize) -> Vec<AttackCallback> {
    if sim.chars[idx].cons < 6 {
        return Vec::new();
    }
    vec![Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if let Some(ei) = sim.enemies.iter().position(|e| e.key == cb.target_key) {
            sim.add_enemy_def_mod(ei, "durin-c6", -0.3, 6 * 60, true);
        }
    }))]
}

fn make_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 18, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("durin", 4.0, Element::Pyro, delay);
    }))
}

fn skill_recast_white(sim: &mut Sim, idx: usize) -> ActionInfo {
    let te = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Confirmation of Purity",
        tag::ELEMENTAL_ART,
        Element::Pyro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLWHITE[te];

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.2)), 4.5);
            sim.queue_attack(ai, ap, 0, 0, vec![make_particle_cb(idx)]);
        }),
        SKILL_WHITE_HITMARK,
    );

    sim.delete_mod(idx, SKILL_WINDOW_KEY);
    sim.delete_mod(idx, BLACK_KEY);
    sim.add_status(idx, WHITE_KEY, 30 * 60, true);

    if !sim.mod_active(idx, ENERGY_ICD_KEY) {
        sim.add_energy(idx, "durin-skill", T::SKILLENERGY[te]);
        sim.add_status(idx, ENERGY_ICD_KEY, 6 * 60, true);
    }

    ActionInfo::abil(
        SKILL_RECAST_WHITE_FRAMES,
        SKILL_RECAST_WHITE_FRAMES[DASH],
        AnimState::Skill,
    )
}

fn skill_recast_black(sim: &mut Sim, idx: usize) -> ActionInfo {
    let te = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Denial of Darkness",
        tag::ELEMENTAL_ART,
        Element::Pyro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DURIN_SKILL;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;

    // Go's three queued hits share one attack info, so all of them land with the last multiplier.
    ai.mult = T::SKILLBLACK[2][te];
    for hitmark in SKILL_BLACK_HITMARKS {
        let hit_ai = ai.clone();
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -3.0)), 3.0, 7.0);
                sim.queue_attack(hit_ai, ap, 0, 0, vec![make_particle_cb(idx)]);
            }),
            hitmark,
        );
    }

    sim.delete_mod(idx, SKILL_WINDOW_KEY);
    sim.delete_mod(idx, WHITE_KEY);
    sim.add_status(idx, BLACK_KEY, 30 * 60, true);

    if !sim.mod_active(idx, ENERGY_ICD_KEY) {
        sim.add_energy(idx, "durin-skill", T::SKILLENERGY[te]);
        sim.add_status(idx, ENERGY_ICD_KEY, 6 * 60, true);
    }

    ActionInfo::abil(
        SKILL_RECAST_BLACK_FRAMES,
        SKILL_RECAST_BLACK_FRAMES[JUMP],
        AnimState::Skill,
    )
}

fn burst_white(sim: &mut Sim, idx: usize) -> ActionInfo {
    let tq = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "As the Light Shifts",
        tag::ELEMENTAL_BURST,
        Element::Pyro,
    );
    ai.icd_tag = icd_tag::DURIN_BURST_TORNADO;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.ignore_def_percent = c6_def_ignore(sim, idx, true);

    let ap = sim.pat_circle_on_primary(6.5);
    for (i, mult_row) in T::BURSTWHITEINITIAL.iter().enumerate() {
        ai.mult = mult_row[tq];
        let hm = BURST_INIT_HITMARKS[i];
        sim.queue_attack(ai.clone(), ap.clone(), hm, hm, c6_white_cb(sim, idx));
    }

    let src = sim.f;
    sim.set_var(idx, VAR_BURST_SRC, src as f64);
    sim.delete_mod(idx, BURST_KEY_BLACK);

    for i in 0..BURST_TICKS_WHITE {
        let delay = (BURST_FIRST_TICK_DELAY_WHITE + BURST_INTERVAL_WHITE * (i as f64)).ceil() as i32;
        sim.add_task(
            Box::new(move |sim| {
                if sim.ivar(idx, VAR_BURST_SRC) != src {
                    return;
                }
                let tq = char_talent(sim, idx, 2);
                let mut dot_ai = AttackInfo::new(
                    idx,
                    "Dragon of White Flame",
                    tag::ELEMENTAL_BURST,
                    Element::Pyro,
                );
                dot_ai.icd_tag = icd_tag::DURIN_BURST_WHITE;
                dot_ai.icd_group = icd_group::DURIN_BURST_WHITE;
                dot_ai.strike_type = StrikeType::Default;
                dot_ai.durability = 25.0;
                dot_ai.mult = T::BURSTWHITEDOT[tq] * a4_dmg(sim, idx);
                dot_ai.ignore_def_percent = c6_def_ignore(sim, idx, true);
                let ap = sim.pat_circle_on_primary(3.5);
                let cbs = c6_white_cb(sim, idx);
                sim.queue_attack(dot_ai, ap, 0, 0, cbs);
            }),
            delay,
        );
    }

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            a1_on_burst(sim, idx, true);
            a4_on_burst(sim, idx);
            c1_on_burst(sim, idx, true);
            sim.add_status(idx, BURST_KEY_WHITE, BURST_DURATION, false);
        }),
        BURST_INIT_HITMARKS[0],
    );

    sim.set_cd(idx, Action::Burst, BURST_CD);
    sim.consume_energy(idx, 10);

    ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst)
}

fn burst_black(sim: &mut Sim, idx: usize, travel: i32) -> ActionInfo {
    let tq = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "As the Stars Smolder",
        tag::ELEMENTAL_BURST,
        Element::Pyro,
    );
    ai.icd_tag = icd_tag::DURIN_BURST_TORNADO;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.ignore_def_percent = c6_def_ignore(sim, idx, false);

    let ap = sim.pat_circle_on_primary(6.5);
    for (i, mult_row) in T::BURSTBLACKINITIAL.iter().enumerate() {
        ai.mult = mult_row[tq];
        let hm = BURST_INIT_HITMARKS[i];
        sim.queue_attack(ai.clone(), ap.clone(), hm, hm, Vec::new());
    }

    let src = sim.f;
    sim.set_var(idx, VAR_BURST_SRC, src as f64);
    sim.delete_mod(idx, BURST_KEY_WHITE);

    for i in 0..BURST_TICKS_BLACK {
        let delay = (BURST_FIRST_TICK_DELAY_BLACK + BURST_INTERVAL_BLACK * (i as f64)).ceil() as i32;
        sim.add_task(
            Box::new(move |sim| {
                if sim.ivar(idx, VAR_BURST_SRC) != src {
                    return;
                }
                let tq = char_talent(sim, idx, 2);
                let mut dot_ai = AttackInfo::new(
                    idx,
                    "Dragon of Dark Decay",
                    tag::ELEMENTAL_BURST,
                    Element::Pyro,
                );
                dot_ai.icd_tag = icd_tag::DURIN_BURST_BLACK;
                dot_ai.icd_group = icd_group::DURIN_BURST_BLACK;
                dot_ai.strike_type = StrikeType::Default;
                dot_ai.durability = 25.0;
                dot_ai.mult = T::BURSTBLACKDOT[tq] * a4_dmg(sim, idx);
                dot_ai.ignore_def_percent = c6_def_ignore(sim, idx, false);
                let ap = sim.pat_circle_on_primary(1.5);
                sim.queue_attack(dot_ai, ap, 0, travel, Vec::new());
            }),
            delay,
        );
    }

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            a1_on_burst(sim, idx, false);
            a4_on_burst(sim, idx);
            c1_on_burst(sim, idx, false);
            sim.add_status(idx, BURST_KEY_BLACK, BURST_DURATION, false);
        }),
        BURST_INIT_HITMARKS[0],
    );

    sim.set_cd(idx, Action::Burst, BURST_CD);
    sim.consume_energy(idx, 10);

    ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst)
}

impl CharacterKit for DurinKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hex = sim.chars[idx].params.get("hexerei").copied().unwrap_or(1);
        sim.chars[idx].is_hexerei = hex != 0;

        a1_init(sim, idx);
        c1_init(sim, idx);
        c2_init(sim, idx);
        c4_init(sim, idx);
        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("a4-stacks") => Some(Ok(sim.ivar(idx, VAR_A4_STACKS) as f64)),
            _ => None,
        }
    }

    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _p: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, SKILL_WINDOW_KEY) {
            return Some((true, Failure::NoFailure));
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
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                if sim.mod_active(idx, SKILL_WINDOW_KEY) {
                    return Ok(skill_recast_black(sim, idx));
                }
                let n = sim.chars[idx].normal_counter as usize;
                let ta = char_talent(sim, idx, 0);
                for (i, mult_row) in T::ATTACK[n].iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = mult_row[ta];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG_HALT_FRAME[n][i] * 60.0;
                    ai.can_be_defense_halted = false;

                    let ap = match n {
                        0 => sim.pat_circle_on_player(Some(Point::new(0.0, 0.3)), 2.15),
                        1 => sim.pat_circle_on_player(Some(Point::new(0.0, 0.6)), 2.15),
                        2 => sim.pat_circle_on_player(Some(Point::new(-0.2, 0.4)), 2.4),
                        _ => sim.pat_box_on_player(Some(Point::new(-0.2, -0.6)), 3.3, 4.8),
                    };
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, Vec::new());
                        }),
                        ATTACK_HITMARKS[n][i],
                    );
                }

                let last_hm = ATTACK_HITMARKS[n][ATTACK_HITMARKS[n].len() - 1];
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last_hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let ta = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[ta];

                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.8)), 2.5);
                sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());

                Ok(ActionInfo::abil(
                    CHARGE_FRAMES,
                    CHARGE_HITMARK,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                if sim.mod_active(idx, SKILL_WINDOW_KEY) {
                    return Ok(skill_recast_white(sim, idx));
                }
                sim.add_status(idx, SKILL_WINDOW_KEY, SKILL_WINDOW_DUR, true);
                sim.set_cd(idx, Action::Skill, 12 * 60);

                Ok(ActionInfo::abil(
                    SKILL_FRAMES,
                    SKILL_FRAMES[BURST],
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                if sim.mod_active(idx, BLACK_KEY) {
                    let travel = params.get("travel").copied().unwrap_or(9);
                    return Ok(burst_black(sim, idx, travel));
                }
                Ok(burst_white(sim, idx))
            }
            other => make_ability(other),
        }
    }
}
