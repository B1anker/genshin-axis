//! Artifact set passives, batch 1.
//!
//! Sets: adaycarvedfromrisingwinds aubadeofmorningstarandmoon celestialgift defenderswill theexile gildeddreams gladiatorsfinale nightoftheskysunveiling resolutionofsojourner
//!
//! `init` returns whether `key` belongs to this batch (`count` is the number of pieces,
//! `params` the set's `+params=[...]` from the character line).
use std::collections::HashMap;

use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

/// Go `player.GetHexereiCount()`: party members with their Hexerei mode on.
fn hexerei_count(sim: &Sim) -> i32 {
    let mut count = 0;
    for i in 0..sim.chars.len() {
        if crate::hexerei_enabled(&sim.chars[i].key, &sim.chars[i].params) {
            count += 1;
        }
    }
    count
}

pub fn init(
    sim: &mut Sim,
    idx: usize,
    key: &str,
    count: i32,
    _params: &HashMap<String, i32>,
) -> bool {
    match key {
        "adaycarvedfromrisingwinds" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ATKP] = 0.18;
                    Some(st)
                });
                sim.add_stat_mod(
                    idx,
                    "a-day-carved-from-rising-winds-2pc",
                    -1,
                    false,
                    ATKP,
                    false,
                    amount,
                    None,
                );
            }
            if count >= 4 {
                let sub_key = format!("a-day-carved-from-rising-winds-4pc-{}", sim.chars[idx].key);
                sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                    let Event::EnemyDamage {
                        actor, attack_tag, ..
                    } = ev
                    else {
                        return;
                    };
                    if *actor != idx {
                        return;
                    }
                    match *attack_tag {
                        tag::NORMAL
                        | tag::EXTRA
                        | tag::ELEMENTAL_ART
                        | tag::ELEMENTAL_ART_HOLD
                        | tag::ELEMENTAL_BURST => {}
                        _ => return,
                    }
                    let amount: StatFn = Box::new(|_, _| {
                        let mut st = new_stats();
                        st[ATKP] = 0.25;
                        Some(st)
                    });
                    sim.add_stat_mod(
                        idx,
                        "blessing-of-pastoral-winds",
                        6 * 60,
                        true,
                        ATKP,
                        false,
                        amount,
                        None,
                    );
                    if !crate::hexerei_enabled(&sim.chars[idx].key, &sim.chars[idx].params) {
                        return;
                    }
                    let amount: StatFn = Box::new(|_, _| {
                        let mut st = new_stats();
                        st[CR] = 0.2;
                        Some(st)
                    });
                    sim.add_stat_mod(
                        idx,
                        "resolve-of-pastoral-winds",
                        6 * 60,
                        true,
                        CR,
                        false,
                        amount,
                        None,
                    );
                });
            }
        }
        "aubadeofmorningstarandmoon" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[EM] = 80.0;
                    Some(st)
                });
                sim.add_stat_mod(idx, "aubade-2pc", -1, false, EM, false, amount, None);
            }
            if count >= 4 {
                // Go reads the Moonsign level in set Init, after all characters were added;
                // set init in Rust runs at the same point, so the level is correct here too.
                let mut buff = 0.2;
                if sim.get_moonsign_level() >= 2 {
                    buff += 0.4;
                }
                let sub_key = format!("aubade-4pc-{}", sim.chars[idx].key);
                sim.subscribe(EV_CHARACTER_SWAP, &sub_key, move |sim, ev| {
                    let Event::CharacterSwap { prev, next } = ev else {
                        return;
                    };
                    if *prev == idx {
                        sim.delete_mod(idx, "aubade-4pc-onfield");
                    } else if *next == idx {
                        sim.add_status(idx, "aubade-4pc-onfield", 3 * 60, true);
                    }
                });
                let amount: ReactFn = Box::new(move |sim, ci, ai| {
                    if sim.active == ci && !sim.mod_active(ci, "aubade-4pc-onfield") {
                        return 0.0;
                    }
                    if tag::is_lunar(ai.attack_tag) {
                        buff
                    } else {
                        0.0
                    }
                });
                sim.add_react_bonus_mod(idx, "aubade-4pc-dmg", -1, false, amount);
            }
        }
        "celestialgift" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ER] = 0.2;
                    Some(st)
                });
                sim.add_stat_mod(idx, "celestialgift-2pc", -1, false, ER, false, amount, None);
            }
            if count >= 4 && crate::hexerei_enabled(&sim.chars[idx].key, &sim.chars[idx].params) {
                let buff_strength = if hexerei_count(sim) >= 2 { 0.4 } else { 0.2 };
                let sub_key = format!("celestialgift-4pc-holder-{}", sim.chars[idx].key);
                sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
                    if sim.active != idx {
                        return;
                    }
                    // we always refresh the duration of the active char buff
                    sim.add_status(idx, "celestialgift-4pc-active", 20 * 60, true);
                    let elem = sim.chars[idx].element;
                    // don't refresh the elem buff if another party member of the same
                    // element already has the 4pc holder buff active
                    let mut same_ele_holder = false;
                    for i in 0..sim.chars.len() {
                        if i != idx
                            && sim.chars[i].element == elem
                            && sim.mod_active(i, "celestialgift-4pc-holder")
                        {
                            same_ele_holder = true;
                            break;
                        }
                    }
                    if same_ele_holder {
                        return;
                    }
                    sim.add_status(idx, "celestialgift-4pc-holder", 20 * 60, true);
                    let stat = elem.dmg_stat();
                    for i in 0..sim.chars.len() {
                        let key = format!("celestialgift-4pc-holder-{}", elem.name());
                        let amount: StatFn = Box::new(move |_, _| {
                            let mut st = new_stats();
                            st[stat] = buff_strength;
                            Some(st)
                        });
                        sim.add_stat_mod(i, &key, 20 * 60, true, stat, false, amount, None);
                    }
                    // the holder is on field and applying a buff of their own element,
                    // so the active char buff must not stack with it
                    for i in 0..sim.chars.len() {
                        sim.delete_mod(i, "celestialgift-4pc-active-buff");
                    }
                });
                if hexerei_count(sim) >= 2 {
                    // same for every holder, so we allow it to be overwritten
                    sim.subscribe(
                        EV_CHARACTER_SWAP,
                        "celestialgift-4pc-active",
                        move |sim, _ev| {
                            for i in 0..sim.chars.len() {
                                sim.delete_mod(i, "celestialgift-4pc-active-buff");
                            }
                            let mut remaining = 0;
                            for i in 0..sim.chars.len() {
                                remaining =
                                    remaining.max(sim.mod_duration(i, "celestialgift-4pc-active"));
                            }
                            if remaining == 0 {
                                return;
                            }
                            let elem = sim.chars[sim.active].element;
                            let mut holder_active_of_ele = false;
                            for i in 0..sim.chars.len() {
                                if sim.chars[i].element == elem
                                    && sim.mod_active(i, "celestialgift-4pc-holder")
                                {
                                    holder_active_of_ele = true;
                                    break;
                                }
                            }
                            if holder_active_of_ele {
                                return;
                            }
                            let stat = elem.dmg_stat();
                            for i in 0..sim.chars.len() {
                                let amount: StatFn = Box::new(move |sim, _| {
                                    let mut active = false;
                                    for c in 0..sim.chars.len() {
                                        if sim.mod_active(c, "celestialgift-4pc-active") {
                                            active = true;
                                            break;
                                        }
                                    }
                                    if !active {
                                        return None;
                                    }
                                    let mut st = new_stats();
                                    st[stat] = buff_strength;
                                    Some(st)
                                });
                                sim.add_stat_mod(
                                    i,
                                    "celestialgift-4pc-active-buff",
                                    remaining,
                                    true,
                                    stat,
                                    false,
                                    amount,
                                    None,
                                );
                            }
                        },
                    );
                }
            }
        }
        "defenderswill" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[DEFP] = 0.30;
                    Some(st)
                });
                sim.add_stat_mod(idx, "defenderswill-2pc", -1, false, DEFP, false, amount, None);
            }
            // Go does not implement the 4pc (per-element RES) either; it only logs.
        }
        "theexile" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ER] = 0.2;
                    Some(st)
                });
                sim.add_stat_mod(idx, "exile-2pc", -1, false, ER, false, amount, None);
            }
            if count >= 4 {
                let sub_key = format!("exile-4pc-{}", sim.chars[idx].key);
                sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
                    if sim.active != idx {
                        return;
                    }
                    // if exile is still ticking on at least one char then reject the new buff
                    for i in 0..sim.chars.len() {
                        if sim.mod_active(i, "exile-4pc") {
                            return;
                        }
                    }
                    for x in 0..sim.chars.len() {
                        if x == idx {
                            continue;
                        }
                        sim.add_status(x, "exile-4pc", 360, true);
                        // 3 ticks, affected by hitlag
                        let mut delay = 120;
                        while delay <= 360 {
                            sim.queue_char_task(
                                x,
                                Box::new(move |sim| {
                                    sim.add_energy(x, "exile-4pc", 2.0);
                                }),
                                delay,
                            );
                            delay += 120;
                        }
                    }
                });
            }
        }
        "gildeddreams" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[EM] = 80.0;
                    Some(st)
                });
                sim.add_stat_mod(idx, "gd-2pc", -1, false, EM, false, amount, None);
            }
            if count >= 4 {
                let ele = sim.chars[idx].element;
                let mut em_count = 0;
                let mut atk_count = 0;
                for i in 0..sim.chars.len() {
                    if i == idx {
                        continue;
                    }
                    if sim.chars[i].element != ele {
                        em_count += 1;
                    } else {
                        atk_count += 1;
                    }
                }
                em_count = em_count.min(3);
                atk_count = atk_count.min(3);
                let em = 50.0 * em_count as f64;
                let atk = 0.14 * atk_count as f64;
                let sub_key = format!("gd-4pc-{}", sim.chars[idx].key);
                sim.subscribe(EV_REACTION, &sub_key, move |sim, ev| {
                    let Event::Reaction { actor, .. } = ev else {
                        return;
                    };
                    if *actor != idx {
                        return;
                    }
                    if sim.mod_active(idx, "gd-4pc-icd") {
                        return;
                    }
                    sim.add_status(idx, "gd-4pc-icd", 8 * 60, true);
                    let amount: StatFn = Box::new(move |_, _| {
                        let mut st = new_stats();
                        st[EM] = em;
                        st[ATKP] = atk;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "gd-4pc", 8 * 60, true, NO_STAT, false, amount, None);
                });
            }
        }
        "gladiatorsfinale" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ATKP] = 0.18;
                    Some(st)
                });
                sim.add_stat_mod(idx, "glad-2pc", -1, false, ATKP, false, amount, None);
            }
            if count >= 4 {
                if matches!(
                    sim.chars[idx].weapon_class,
                    WeaponClass::Spear | WeaponClass::Sword | WeaponClass::Claymore
                ) {
                    let amount: AttackFn = Box::new(|_, _, info, _, _| {
                        if info.attack_tag != tag::NORMAL {
                            return None;
                        }
                        let mut st = new_stats();
                        st[DMG_P] = 0.35;
                        Some(st)
                    });
                    sim.add_attack_mod(idx, "glad-4pc", -1, false, amount);
                }
            }
        }
        "nightoftheskysunveiling" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[EM] = 80.0;
                    Some(st)
                });
                sim.add_stat_mod(idx, "skys-unveiling-2pc", -1, false, EM, false, amount, None);
            }
            if count >= 4 {
                let cr = match sim.get_moonsign_level() {
                    0 => 0.0,
                    1 => 0.15,
                    _ => 0.3,
                };
                let sub_key = format!("skys-unveiling-4pc-lc-{}", sim.chars[idx].key);
                for &ev_id in &[EV_LUNAR_CHARGED, EV_LUNAR_BLOOM, EV_LUNAR_CRYSTALLIZE] {
                    sim.subscribe(ev_id, &sub_key, move |sim, _ev| {
                        if sim.active != idx {
                            return;
                        }
                        let amount: StatFn = Box::new(move |_, _| {
                            let mut st = new_stats();
                            st[CR] = cr;
                            Some(st)
                        });
                        sim.add_stat_mod(
                            idx,
                            "gleaming-moon-intent-cr",
                            4 * 60,
                            false,
                            CR,
                            false,
                            amount,
                            None,
                        );
                    });
                }
                for i in 0..sim.chars.len() {
                    let amount: ReactFn = Box::new(move |sim, _ci, ai| {
                        if !tag::is_lunar(ai.attack_tag) {
                            return 0.0;
                        }
                        for c in 0..sim.chars.len() {
                            if sim.mod_active(c, "gleaming-moon-intent-cr") {
                                return 0.1;
                            }
                        }
                        0.0
                    });
                    sim.add_react_bonus_mod(i, "gleaming-moon-intent-reaction", -1, false, amount);
                }
            }
        }
        "resolutionofsojourner" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ATKP] = 0.18;
                    Some(st)
                });
                sim.add_stat_mod(idx, "sojourner-2pc", -1, false, ATKP, false, amount, None);
            }
            if count >= 4 {
                let amount: AttackFn = Box::new(|_, _, info, _, _| {
                    if info.attack_tag != tag::EXTRA {
                        return None;
                    }
                    let mut st = new_stats();
                    st[CR] = 0.3;
                    Some(st)
                });
                sim.add_attack_mod(idx, "sojourner-4pc", -1, false, amount);
            }
        }
        _ => return false,
    }
    true
}
