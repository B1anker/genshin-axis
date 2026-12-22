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

const PARTICLE_ICD_KEY: &str = "durin-particle-icd";
const SKILL_WINDOW_KEY: &str = "durin-essential-transformation";
const SKILL_WINDOW_DUR: i32 = 6 * 60;
const SKILL_WHITE_HITMARK: i32 = 35;
const WHITE_KEY: &str = "confirmation-of-purity";
const BLACK_KEY: &str = "denial-of-darkness";
const ENERGY_ICD_KEY: &str = "durin-skill-energy-icd";

const SKILL_BLACK_HITMARKS: [i32; 3] = [32, 37, 42];

const BURST_KEY_WHITE: &str = "durin-burst-white";
const BURST_KEY_BLACK: &str = "durin-burst-black";
const BURST_INIT_HITMARK: [i32; 3] = [97, 121, 154];
const BURST_TICKS_WHITE: i32 = 20;
const BURST_TICKS_BLACK: i32 = 16;
const BURST_INTERVAL_WHITE: f64 = 58.8;
const BURST_INTERVAL_BLACK: f64 = 73.6;
const BURST_FIRST_TICK_DELAY_WHITE: f64 = 154.0 + 60.0 - BURST_INTERVAL_WHITE;
const BURST_FIRST_TICK_DELAY_BLACK: f64 = 154.0 + 95.0 - BURST_INTERVAL_BLACK;
const BURST_CD: i32 = 18 * 60;
const BURST_DURATION: i32 = (20.5 * 60.0) as i32; // starts on burstInitHitmark[0]

const A1_BLACK_KEY: &str = "durin-a1-black";
const C1_KEY: &str = "durin-c1";
const C4_KEY: &str = "durin-c4";
const C6_KEY: &str = "durin-c6";

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(11, 29);
    t[0][ATTACK] = 19;
    t[0][CHARGE] = 21;
    t[1] = init_normal_cancel_slice(9, 30);
    t[1][ATTACK] = 14;
    t[1][CHARGE] = 21;
    t[2] = init_normal_cancel_slice(37, 55);
    t[2][ATTACK] = 48;
    t[2][CHARGE] = 43;
    t[3] = init_normal_cancel_slice(38, 66);
    t[3][WALK] = 65;
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[11], &[9], &[14, 37], &[38]];
const ATTACK_HITLAG: [&[f64]; 4] = [&[0.02], &[0.03], &[0.0, 0.03], &[0.05]];
const ATTACK_HITBOXES: [&[f64]; 4] = [&[2.15], &[2.15], &[2.4, 2.4], &[3.3, 4.8]];
const ATTACK_OFFSETS: [&[f64]; 4] = [&[0.0, 0.3], &[0.0, 0.6], &[-0.2, 0.4], &[-0.2, -0.6]];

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

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(58);
    t[ATTACK] = 53;
    t[SKILL] = 52;
    t[BURST] = 52;
    t[DASH] = 17;
    t[JUMP] = 17;
    t[SWAP] = 51;
    t
};
const CHARGE_HITMARK: i32 = 17;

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
        sim.queue_particle("durin", 4.0, Element::Pyro, delay);
    }))
}

fn total_atk(sim: &Sim, idx: usize) -> f64 {
    stats_total_atk(&sim.snapshot_stats(idx))
}

/// Go `Player.GetHexereiCount`: team members with their Hexerei mode on.
fn hex_count(sim: &Sim) -> i32 {
    sim.chars
        .iter()
        .filter(|c| crate::hexerei_enabled(&c.key, &c.params))
        .count() as i32
}

/// Go `hexereiA1Bonus`: 1.75 in Hexerei mode with 2+ Hexerei team members.
fn hexerei_a1_bonus(sim: &Sim, idx: usize) -> f64 {
    if !crate::hexerei_enabled("durin", &sim.chars[idx].params) {
        return 1.0;
    }
    if hex_count(sim) < 2 {
        return 1.0;
    }
    1.75
}

/// Go `c4c1ConsumeMult`: C4 gives C1 stacks a 30% chance not to be consumed.
fn c4c1_consume_mult(sim: &mut Sim, idx: usize) -> i32 {
    if sim.chars[idx].cons < 4 {
        return 1;
    }
    if sim.rng.float64() < 0.3 {
        return 0;
    }
    1
}

fn a4_dmg(sim: &mut Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 4 {
        return 1.0;
    }
    let stacks = sim.ivar(idx, "durin_a4_stacks");
    if stacks <= 0 {
        return 1.0;
    }
    if !sim.mod_active(idx, BURST_KEY_WHITE) && !sim.mod_active(idx, BURST_KEY_BLACK) {
        return 1.0;
    }
    sim.set_var(idx, "durin_a4_stacks", (stacks - 1) as f64);
    let bonus = (total_atk(sim, idx) / 100.0 * 0.03).min(0.75);
    1.0 + bonus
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

fn grant_skill_energy(sim: &mut Sim, idx: usize) {
    if sim.mod_active(idx, ENERGY_ICD_KEY) {
        return;
    }
    let talent = char_talent(sim, idx, 1);
    sim.add_energy(idx, "durin-skill", T::SKILLENERGY[talent]);
    sim.add_status(idx, ENERGY_ICD_KEY, 6 * 60, true);
}

fn skill_recast_white(sim: &mut Sim, idx: usize) -> ActionInfo {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Confirmation of Purity", tag::ELEMENTAL_ART, Element::Pyro);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLWHITE[talent];
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.2)), 4.5);
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
        }),
        SKILL_WHITE_HITMARK,
    );
    sim.delete_mod(idx, SKILL_WINDOW_KEY);
    sim.delete_mod(idx, BLACK_KEY);

    sim.add_status(idx, WHITE_KEY, 30 * 60, true);
    grant_skill_energy(sim, idx);

    ActionInfo::abil(SKILL_RECAST_WHITE_FRAMES, SKILL_RECAST_WHITE_FRAMES[DASH], AnimState::Skill)
}

fn skill_recast_black(sim: &mut Sim, idx: usize) -> ActionInfo {
    let talent = char_talent(sim, idx, 1);
    for (i, mult) in T::SKILLBLACK.iter().enumerate() {
        let mut ai = AttackInfo::new(idx, "Denial of Darkness", tag::ELEMENTAL_ART, Element::Pyro);
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.icd_group = icd_group::DURIN_SKILL;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = mult[talent];
        let hm = SKILL_BLACK_HITMARKS[i];
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -3.0)), 3.0, 7.0);
                sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
            }),
            hm,
        );
    }
    sim.delete_mod(idx, SKILL_WINDOW_KEY);
    sim.delete_mod(idx, WHITE_KEY);

    sim.add_status(idx, BLACK_KEY, 30 * 60, true);
    grant_skill_energy(sim, idx);

    ActionInfo::abil(SKILL_RECAST_BLACK_FRAMES, SKILL_RECAST_BLACK_FRAMES[JUMP], AnimState::Skill)
}

fn a1_on_burst(sim: &mut Sim, idx: usize, is_white: bool) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    if is_white {
        sim.delete_mod(idx, A1_BLACK_KEY);
        return;
    }
    let amount: ReactFn = Box::new(move |sim, _ci, info| {
        if info.amped {
            0.40 * hexerei_a1_bonus(sim, idx)
        } else {
            0.0
        }
    });
    sim.add_react_bonus_mod(idx, A1_BLACK_KEY, BURST_DURATION, true, amount);
}

fn a4_on_burst(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    sim.set_var(idx, "durin_a4_stacks", 10.0);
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

fn burst_white(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 2);
    let c6_cb: Option<AttackCallback> = if sim.chars[idx].cons >= 6 {
        Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
            if !cb.target_is_enemy {
                return;
            }
            let e = (cb.target_key - 1).max(0) as usize;
            sim.add_enemy_def_mod(e, C6_KEY, -0.3, 6 * 60, true);
        })))
    } else {
        None
    };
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
    let primary = sim.primary_enemy_idx();
    let ap = sim.pat_circle_on_enemy(primary, 6.5);
    for (i, mult) in T::BURSTWHITEINITIAL.iter().enumerate() {
        ai.mult = mult[talent];
        let hm = BURST_INIT_HITMARK[i];
        let cbs = c6_cb.iter().cloned().collect();
        sim.queue_attack(ai.clone(), ap.clone(), hm, hm, cbs);
    }

    let src = sim.f;
    sim.set_var(idx, "durin_burst_src", src as f64);
    sim.delete_mod(idx, BURST_KEY_BLACK);
    for i in 0..BURST_TICKS_WHITE {
        let delay = (BURST_FIRST_TICK_DELAY_WHITE + BURST_INTERVAL_WHITE * i as f64).ceil() as i32;
        sim.add_task(Box::new(move |sim| burst_tick_white(sim, idx, src)), delay);
    }

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            a1_on_burst(sim, idx, true);
            a4_on_burst(sim, idx);
            c1_on_burst(sim, idx, true);
            sim.add_status(idx, BURST_KEY_WHITE, BURST_DURATION, false);
        }),
        BURST_INIT_HITMARK[0],
    );

    sim.set_cd(idx, Action::Burst, BURST_CD);
    sim.consume_energy(idx, 10);

    Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
}

fn burst_tick_white(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "durin_burst_src") != src {
        return;
    }
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Dragon of White Flame", tag::ELEMENTAL_BURST, Element::Pyro);
    ai.icd_tag = icd_tag::DURIN_BURST_WHITE;
    ai.icd_group = icd_group::DURIN_BURST_WHITE;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURSTWHITEDOT[talent] * a4_dmg(sim, idx);
    ai.ignore_def_percent = c6_def_ignore(sim, idx, true);
    let primary = sim.primary_enemy_idx();
    let ap = sim.pat_circle_on_enemy(primary, 3.5);
    let mut cbs: Vec<AttackCallback> = Vec::new();
    if sim.chars[idx].cons >= 6 {
        cbs.push(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
            if !cb.target_is_enemy {
                return;
            }
            let e = (cb.target_key - 1).max(0) as usize;
            sim.add_enemy_def_mod(e, C6_KEY, -0.3, 6 * 60, true);
        })));
    }
    sim.queue_attack(ai, ap, 0, 0, cbs);
}

fn burst_black(sim: &mut Sim, idx: usize, travel: i32) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 2);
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
    let primary = sim.primary_enemy_idx();
    let ap = sim.pat_circle_on_enemy(primary, 6.5);
    for (i, mult) in T::BURSTBLACKINITIAL.iter().enumerate() {
        ai.mult = mult[talent];
        let hm = BURST_INIT_HITMARK[i];
        sim.queue_attack(ai.clone(), ap.clone(), hm, hm, Vec::new());
    }

    let src = sim.f;
    sim.set_var(idx, "durin_burst_src", src as f64);
    sim.delete_mod(idx, BURST_KEY_WHITE);
    for i in 0..BURST_TICKS_BLACK {
        let delay = (BURST_FIRST_TICK_DELAY_BLACK + BURST_INTERVAL_BLACK * i as f64).ceil() as i32;
        sim.add_task(Box::new(move |sim| burst_tick_black(sim, idx, src, travel)), delay);
    }

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            a1_on_burst(sim, idx, false);
            a4_on_burst(sim, idx);
            c1_on_burst(sim, idx, false);
            sim.add_status(idx, BURST_KEY_BLACK, BURST_DURATION, false);
        }),
        BURST_INIT_HITMARK[0],
    );

    sim.set_cd(idx, Action::Burst, BURST_CD);
    sim.consume_energy(idx, 10);
    Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
}

fn burst_tick_black(sim: &mut Sim, idx: usize, src: i32, travel: i32) {
    if sim.ivar(idx, "durin_burst_src") != src {
        return;
    }
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Dragon of Dark Decay", tag::ELEMENTAL_BURST, Element::Pyro);
    ai.icd_tag = icd_tag::DURIN_BURST_BLACK;
    ai.icd_group = icd_group::DURIN_BURST_BLACK;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURSTBLACKDOT[talent] * a4_dmg(sim, idx);
    ai.ignore_def_percent = c6_def_ignore(sim, idx, false);
    let primary = sim.primary_enemy_idx();
    let ap = sim.pat_circle_on_enemy(primary, 1.5);
    sim.queue_attack(ai, ap, 0, travel, Vec::new());
}

fn subscribe_a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let reactions: [(usize, &[Element]); 4] = [
        (EV_OVERLOAD, &[Element::Electro, Element::Pyro]),
        (EV_SWIRL_PYRO, &[Element::Anemo, Element::Pyro]),
        (EV_CRYSTALLIZE_PYRO, &[Element::Geo, Element::Pyro]),
        (EV_BURNING, &[Element::Dendro, Element::Pyro]),
    ];
    for (evt, elements) in reactions {
        sim.subscribe(evt, &format!("durin-a1-hook-{evt}"), move |sim, ev| {
            let enemy = match ev {
                Event::Overload { enemy, .. }
                | Event::Swirl { enemy, .. }
                | Event::Crystallize { enemy, .. }
                | Event::Burning { enemy, .. } => *enemy,
                _ => return,
            };
            if !sim.mod_active(idx, BURST_KEY_WHITE) {
                return;
            }
            let shred = -0.20 * hexerei_a1_bonus(sim, idx);
            for ele in elements {
                sim.add_enemy_resist_mod(enemy, &format!("durin-a1-{}", ele.name()), *ele, shred, 6 * 60, true);
            }
        });
    }

    sim.subscribe(EV_ENEMY_DAMAGE, "durin-a1-hook-on-dmg", move |sim, ev| {
        let Event::EnemyDamage { enemy, element, .. } = ev else {
            return;
        };
        if sim.enemies[*enemy].aura_dura(mod_key::BURNING) <= ZERO_DUR {
            return;
        }
        match element {
            Element::Dendro | Element::Pyro => {}
            _ => return,
        }
        if !sim.mod_active(idx, BURST_KEY_WHITE) {
            return;
        }
        let shred = -0.20 * hexerei_a1_bonus(sim, idx);
        for ele in [Element::Dendro, Element::Pyro] {
            sim.add_enemy_resist_mod(*enemy, &format!("durin-a1-{}", ele.name()), ele, shred, 6 * 60, true);
        }
    });
}

fn subscribe_c2(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    let reactions: [(usize, &[Element]); 6] = [
        (EV_OVERLOAD, &[Element::Electro, Element::Pyro]),
        (EV_SWIRL_PYRO, &[Element::Anemo, Element::Pyro]),
        (EV_CRYSTALLIZE_PYRO, &[Element::Geo, Element::Pyro]),
        (EV_BURNING, &[Element::Dendro, Element::Pyro]),
        (EV_VAPORIZE, &[Element::Hydro, Element::Pyro]),
        (EV_MELT, &[Element::Cryo, Element::Pyro]),
    ];
    for (evt, elements) in reactions {
        sim.subscribe(evt, &format!("durin-c2-hook-{evt}"), move |sim, ev| {
            match ev {
                Event::Overload { .. }
                | Event::Swirl { .. }
                | Event::Crystallize { .. }
                | Event::Burning { .. }
                | Event::Vaporize { .. }
                | Event::Melt { .. } => {}
                _ => return,
            }
            if !sim.mod_active(idx, BURST_KEY_WHITE) && !sim.mod_active(idx, BURST_KEY_BLACK) {
                return;
            }
            c2_make_buff(sim, idx, elements);
        });
    }

    sim.subscribe(EV_ENEMY_DAMAGE, "durin-c2-hook-on-dmg", move |sim, ev| {
        let Event::EnemyDamage { enemy, element, .. } = ev else {
            return;
        };
        if sim.enemies[*enemy].aura_dura(mod_key::BURNING) <= ZERO_DUR {
            return;
        }
        match element {
            Element::Dendro | Element::Pyro => {}
            _ => return,
        }
        if !sim.mod_active(idx, BURST_KEY_WHITE) && !sim.mod_active(idx, BURST_KEY_BLACK) {
            return;
        }
        c2_make_buff(sim, idx, &[Element::Pyro, Element::Dendro]);
    });
}

fn c2_make_buff(sim: &mut Sim, _idx: usize, elements: &[Element]) {
    for elem in elements {
        let stat = elem.dmg_stat();
        if stat == NO_STAT {
            continue;
        }
        for ci in 0..sim.chars.len() {
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[stat] = 0.5;
                Some(st)
            });
            sim.add_stat_mod(ci, &format!("durin-c2-{}", elem.name()), 6 * 60, true, stat, false, amount, None);
        }
    }
}

impl CharacterKit for DurinKit {
    // C1 (Go cons.go c1Init): OnEnemyHit hooks adding flat damage to pending attacks.
    fn on_team_enemy_hit(&mut self, sim: &mut Sim, owner: usize, actor: usize, atk: &mut AttackInfo, _enemy: usize) {
        // white hook: the active character's attacks (not durin's own) gain
        // 0.6 * durin ATK while white burst is up, consuming one stack of the
        // attacker's tag
        if matches!(
            atk.attack_tag,
            tag::ELEMENTAL_BURST
                | tag::ELEMENTAL_ART
                | tag::ELEMENTAL_ART_HOLD
                | tag::NORMAL
                | tag::EXTRA
                | tag::PLUNGE
        ) && actor != owner
            && sim.chars[actor].tags.get(C1_KEY).copied().unwrap_or(0) > 0
            && sim.mod_active(owner, BURST_KEY_WHITE)
            && actor == sim.active
        {
            let consume = c4c1_consume_mult(sim, owner);
            let left = sim.chars[actor].tags.get(C1_KEY).copied().unwrap_or(0) - consume;
            sim.chars[actor].tags.insert(C1_KEY.to_string(), left);
            atk.flat_dmg += 0.6 * total_atk(sim, owner);
        }
        // black hook: durin's own burst hits gain 1.5 * ATK while black burst is
        // up, consuming two stacks of durin's tag
        if atk.attack_tag == tag::ELEMENTAL_BURST
            && actor == owner
            && sim.chars[owner].tags.get(C1_KEY).copied().unwrap_or(0) != 0
            && sim.mod_active(owner, BURST_KEY_BLACK)
        {
            let consume = 2 * c4c1_consume_mult(sim, owner);
            let left = sim.chars[owner].tags.get(C1_KEY).copied().unwrap_or(0) - consume;
            sim.chars[owner].tags.insert(C1_KEY.to_string(), left);
            atk.flat_dmg += 1.5 * total_atk(sim, owner);
        }
    }

    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "durin_a4_stacks", 0.0);
        sim.set_var(idx, "durin_burst_src", -1.0);
        subscribe_a1(sim, idx);
        subscribe_c2(sim, idx);
        if sim.chars[idx].cons >= 4 {
            let amount: AttackFn = Box::new(|_sim, _ci, info: &AttackInfo, _target, _is_enemy| {
                if info.attack_tag != tag::ELEMENTAL_BURST {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 0.4;
                Some(st)
            });
            sim.add_attack_mod(idx, C4_KEY, -1, true, amount);
        }
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _params: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, SKILL_WINDOW_KEY) {
            return Some((true, Failure::NoFailure));
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields[0].as_str() {
            "a4-stacks" => Some(Ok(sim.var(idx, "durin_a4_stacks"))),
            _ => None,
        }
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
                let talent = char_talent(sim, idx, 0);
                for i in 0..T::ATTACK[n].len() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[n][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    let off = ATTACK_OFFSETS[n];
                    let row = ATTACK_HITBOXES[n];
                    let ap = if n == 3 {
                        sim.pat_box_on_player(Some(Point::new(off[0], off[1])), row[0], row[1])
                    } else {
                        sim.pat_circle_on_player(Some(Point::new(off[0], off[1])), row[i.min(row.len() - 1)])
                    };
                    let hm = ATTACK_HITMARKS[n][i];
                    sim.queue_char_task(idx, Box::new(move |sim| {
                        sim.queue_attack(ai, ap, 0, 0, Vec::new());
                    }), hm);
                }
                let last = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.8)), 2.5);
                sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                if sim.mod_active(idx, SKILL_WINDOW_KEY) {
                    return Ok(skill_recast_white(sim, idx));
                }
                sim.add_status(idx, SKILL_WINDOW_KEY, SKILL_WINDOW_DUR, true);
                sim.set_cd(idx, Action::Skill, 12 * 60);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[BURST], AnimState::Skill))
            }
            Action::Burst => {
                if sim.mod_active(idx, BLACK_KEY) {
                    let travel = *params.get("travel").unwrap_or(&9);
                    return burst_black(sim, idx, travel);
                }
                burst_white(sim, idx)
            }
            other => make_ability(other),
        }
    }
}
