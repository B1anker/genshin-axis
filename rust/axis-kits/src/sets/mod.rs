mod batch1;
mod batch2;
mod batch3;
mod batch4;
mod batch5;
mod batch6;
use std::collections::HashMap;

use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

pub fn init_set(sim: &mut Sim, idx: usize, key: &str, count: i32, params: &HashMap<String, i32>) {
    match key {
        "emblemofseveredfate" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ER] = 0.20;
                    Some(st)
                });
                sim.add_stat_mod(idx, "emblem-2pc", -1, false, ER, false, amount, None);
            }
            if count >= 4 {
                let amount: AttackFn = Box::new(move |sim, ci, info, _key, _is_enemy| {
                    if info.attack_tag != tag::ELEMENTAL_BURST {
                        return None;
                    }
                    let er = sim.non_extra_stat(ci, ER);
                    let mut amt = 0.25 * er;
                    if amt > 0.75 {
                        amt = 0.75;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = amt;
                    Some(st)
                });
                sim.add_attack_mod(idx, "emblem-4pc", -1, false, amount);
            }
        }
        "noblesseoblige" => {
            if count >= 2 {
                let amount: AttackFn = Box::new(|_sim, _ci, info, _key, _is_enemy| {
                    if info.attack_tag != tag::ELEMENTAL_BURST {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = 0.20;
                    Some(st)
                });
                sim.add_attack_mod(idx, "nob-2pc", -1, false, amount);
            }
            if count >= 4 {
                let sub_key = format!("nob-4pc-{}", sim.chars[idx].key);
                sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
                    if sim.active != idx {
                        return;
                    }
                    for x in 0..sim.chars.len() {
                        let amount: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[ATKP] = 0.2;
                            Some(st)
                        });
                        sim.add_stat_mod(x, "nob-4pc", 720, true, ATKP, false, amount, None);
                    }
                });
            }
        }
        "obsidiancodex" => {
            if count >= 2 {
                let amount: StatFn = Box::new(move |sim, ci| {
                    if !sim.ns_has_blessing(ci) || sim.active != ci {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = 0.15;
                    Some(st)
                });
                sim.add_stat_mod(
                    idx,
                    "obsidiancodex-2pc",
                    -1,
                    false,
                    NO_STAT,
                    false,
                    amount,
                    None,
                );
            }
            if count >= 4 {
                let sub_key = format!("obsidiancodex-4pc-{}", sim.chars[idx].key);
                let consume = std::rc::Rc::new(std::cell::Cell::new(0.0f64));
                sim.subscribe(EV_NIGHTSOUL_CONSUME, &sub_key, move |sim, ev| {
                    let Event::NightsoulConsume { char_idx, amount } = ev else {
                        return;
                    };
                    if *char_idx != idx || sim.active != idx {
                        return;
                    }
                    if sim.mod_active(idx, "obsidiancodex-4pc-icd") {
                        return;
                    }
                    let total = consume.get() + *amount;
                    if total >= 1.0 {
                        consume.set(0.0);
                        sim.add_status(idx, "obsidiancodex-4pc-icd", 60, true);
                        let amt: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[CR] = 0.4;
                            Some(st)
                        });
                        sim.add_stat_mod(
                            idx,
                            "obsidiancodex-4pc",
                            6 * 60,
                            true,
                            NO_STAT,
                            false,
                            amt,
                            None,
                        );
                    } else {
                        consume.set(total);
                    }
                });
            }
        }
        "scrolloftheheroofcindercity" => {
            if count >= 2 {
                let sub_key = format!("scroll-2pc-{}", sim.chars[idx].key);
                sim.subscribe(EV_NIGHTSOUL_BURST, &sub_key, move |sim, _ev| {
                    sim.add_energy(idx, "scroll-2pc", 6.0);
                });
            }
            if count >= 4 {
                let char_ele = sim.chars[idx].element;
                let sub_key = format!("scroll-4pc-{}", sim.chars[idx].key);
                sim.subscribe(EV_REACTION, &sub_key, move |sim, ev| {
                    let Event::Reaction {
                        actor, reaction, ..
                    } = ev
                    else {
                        return;
                    };
                    if *actor != idx {
                        return;
                    }
                    let eles: &[Element] = match reaction.as_str() {
                        "overload" => &[Element::Electro, Element::Pyro],
                        "superconduct" => &[Element::Electro, Element::Cryo],
                        "melt" => &[Element::Pyro, Element::Cryo],
                        "vaporize" => &[Element::Pyro, Element::Hydro],
                        "freeze" => &[Element::Cryo, Element::Hydro],
                        "electrocharged" => &[Element::Electro, Element::Hydro],
                        "swirl-hydro" => &[Element::Anemo, Element::Hydro],
                        "swirl-cryo" => &[Element::Anemo, Element::Cryo],
                        "swirl-electro" => &[Element::Anemo, Element::Electro],
                        "swirl-pyro" => &[Element::Anemo, Element::Pyro],
                        "crystallize-hydro" => &[Element::Geo, Element::Hydro],
                        "crystallize-cryo" => &[Element::Geo, Element::Cryo],
                        "crystallize-electro" => &[Element::Geo, Element::Electro],
                        "crystallize-pyro" => &[Element::Geo, Element::Pyro],
                        "aggravate" | "quicken" => &[Element::Dendro, Element::Electro],
                        "spread" => &[Element::Dendro],
                        "bloom" => &[Element::Dendro, Element::Hydro],
                        "hyperbloom" => &[Element::Dendro, Element::Electro],
                        "burgeon" | "burning" => &[Element::Dendro, Element::Pyro],
                        _ => return,
                    };
                    if !eles.contains(&char_ele) {
                        return;
                    }
                    let has_ns = sim.ns_has_blessing(idx);
                    for other in 0..sim.chars.len() {
                        for &ele in eles {
                            let stat = ele.dmg_stat();
                            if stat == NO_STAT {
                                continue;
                            }
                            let key1 = format!("scroll-4pc-{}", ele.name());
                            let amt1: StatFn = Box::new(move |_, _| {
                                let mut st = new_stats();
                                st[stat] = 0.12;
                                Some(st)
                            });
                            sim.add_stat_mod_owned(
                                other,
                                idx,
                                &key1,
                                15 * 60,
                                true,
                                stat,
                                false,
                                amt1,
                                None,
                            );
                            if has_ns {
                                let key2 = format!("scroll-4pc-nightsoul-{}", ele.name());
                                let amt2: StatFn = Box::new(move |_, _| {
                                    let mut st = new_stats();
                                    st[stat] = 0.28;
                                    Some(st)
                                });
                                sim.add_stat_mod_owned(
                                    other,
                                    idx,
                                    &key2,
                                    20 * 60,
                                    true,
                                    stat,
                                    false,
                                    amt2,
                                    None,
                                );
                            }
                        }
                    }
                });
            }
        }
        key => {
            if !(batch1::init(sim, idx, key, count, params)
                || batch2::init(sim, idx, key, count, params)
                || batch3::init(sim, idx, key, count, params)
                || batch4::init(sim, idx, key, count, params)
                || batch5::init(sim, idx, key, count, params)
                || batch6::init(sim, idx, key, count, params))
            {
                // the catalog covers every set; an unported passive is a stat stick
            }
        }
    }
}
