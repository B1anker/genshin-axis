//! Artifact set passives, batch 4.
//!
//! Sets: berserker disenchantmentindeepshadow longnightsoath maidenbeloved oceanhuedclam scarletproof unfinishedreverie vermillionhereafter wandererstroupe
//!
//! `init` returns whether `key` belongs to this batch (`count` is the number of pieces,
//! `params` the set's `+params=[...]` from the character line).
use std::cell::{Cell, RefCell};
use std::rc::Rc;

use axis_core::combat::{self, mod_key, new_stats, tag, AttackInfo};
use axis_core::events::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

pub fn init(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    key: &str,
    count: i32,
    params: &std::collections::HashMap<String, i32>,
) -> bool {
    let _ = params;
    match key {
        "berserker" => {
            // 2 Piece: CRIT Rate +12%
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[CR] = 0.12;
                    Some(st)
                });
                sim.add_stat_mod(idx, "berserker-2pc", -1, false, CR, false, amount, None);
            }
            // 4 Piece: When HP is below 70%, CRIT Rate increases by an additional 24%.
            if count >= 4 {
                let amount: AttackFn = Box::new(|sim, ci, _info, _key, _is_enemy| {
                    if sim.chars[ci].hp_ratio > 0.7 {
                        return None;
                    }
                    let mut st = new_stats();
                    st[CR] = 0.24;
                    Some(st)
                });
                sim.add_attack_mod(idx, "berserker-4pc", -1, false, amount);
            }
        }
        "disenchantmentindeepshadow" => {
            if count < 2 {
                return true;
            }
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[ATKP] = 0.18;
                Some(st)
            });
            sim.add_stat_mod(idx, "disenchantment-2pc", -1, false, ATKP, false, amount, None);
            if count < 4 {
                return true;
            }
            // Go also returns 0.4 for AttackTagDirectStellarConduct here (Go
            // disenchantmentindeepshadow.go:52-54). That branch is left out: stellar
            // conduct cannot occur in this build, and Go's panel stream traces react
            // bonus mods for that tag while the Rust panel hardcodes stellar-conduct
            // to 0, so having the arm would fail the gate on players[].reactions.
            let amount: ReactFn = Box::new(|_sim, _ci, info| {
                if info.attack_tag == tag::SUPERCONDUCT_DAMAGE {
                    0.8
                } else {
                    0.0
                }
            });
            sim.add_react_bonus_mod(idx, "disenchantment-4pc-dmg", -1, false, amount);
            let amount: AttackFn = Box::new(|sim, _ci, _info, target_key, is_enemy| {
                if !is_enemy {
                    return None;
                }
                let e = (target_key - 1) as usize;
                if sim.enemy_status_is_active(e, "superconduct-phys-shred")
                    || sim.enemy_status_is_active(e, "polestar-field-phys-shred")
                {
                    let mut st = new_stats();
                    st[CR] = 0.16;
                    return Some(st);
                }
                None
            });
            sim.add_attack_mod(idx, "disenchantment-4pc-cr", -1, false, amount);
            let sub_key = format!("disenchantment-4pc-superconduct-{}", sim.chars[idx].key);
            sim.subscribe_special_contrib(&sub_key, move |sim, enemy, ae| {
                if ae.info.actor_index != idx {
                    return;
                }
                if sim.enemy_status_is_active(enemy, "superconduct-phys-shred")
                    || sim.enemy_status_is_active(enemy, "polestar-field-phys-shred")
                {
                    ae.snapshot.stats[CR] += 0.16;
                }
            });
        }
        "longnightsoath" => {
            if count >= 2 {
                let amount: AttackFn = Box::new(|_sim, _ci, info, _key, _is_enemy| {
                    if info.attack_tag != tag::PLUNGE {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = 0.25;
                    Some(st)
                });
                sim.add_attack_mod(idx, "longnightsoath-2pc", -1, false, amount);
            }
            if count >= 4 {
                // Go stacks.NewMultipleRefreshNoRemove(5): five slots, each holding the
                // frame of its last add plus a unique id for identity; a queued task
                // clears a slot only if that particular add is still in it.
                let slots: Rc<RefCell<Vec<Option<(i32, u32)>>>> =
                    Rc::new(RefCell::new(vec![None; 5]));
                let next_id: Rc<Cell<u32>> = Rc::new(Cell::new(0));
                let slots_for_mod = Rc::clone(&slots);
                let sub_key = format!("longnightsoath-4pc-{}", sim.chars[idx].key);
                sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                    let Event::EnemyDamage { actor, attack_tag, .. } = ev else {
                        return;
                    };
                    if *actor != idx || sim.active != idx {
                        return;
                    }
                    let (icd_status, stack_count) = match *attack_tag {
                        tag::PLUNGE => ("longnightsoath-icd-plunge", 1),
                        tag::EXTRA => ("longnightsoath-icd-charge", 2),
                        tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD => {
                            ("longnightsoath-icd-skill", 2)
                        }
                        _ => return,
                    };
                    if sim.mod_active(idx, icd_status) {
                        return;
                    }
                    sim.add_status(idx, icd_status, 60, true);
                    for _ in 0..stack_count {
                        let id = next_id.get();
                        next_id.set(id + 1);
                        let pair = (sim.f, id);
                        let at = {
                            let mut arr = slots.borrow_mut();
                            let mut at = 0;
                            for i in 0..arr.len() {
                                if arr[i].is_none() {
                                    at = i;
                                    break;
                                }
                                if arr[i].unwrap().0 < arr[at].unwrap().0 {
                                    at = i;
                                }
                            }
                            arr[at] = Some(pair);
                            at
                        };
                        let slots2 = Rc::clone(&slots);
                        sim.queue_char_task(
                            idx,
                            Box::new(move |_sim| {
                                let mut arr = slots2.borrow_mut();
                                if arr[at] == Some(pair) {
                                    arr[at] = None;
                                }
                            }),
                            6 * 60,
                        );
                    }
                });
                let amount: AttackFn = Box::new(move |_sim, _ci, info, _key, _is_enemy| {
                    if info.attack_tag != tag::PLUNGE {
                        return None;
                    }
                    let n = slots_for_mod.borrow().iter().filter(|s| s.is_some()).count();
                    let mut st = new_stats();
                    st[DMG_P] = 0.15 * n as f64;
                    Some(st)
                });
                sim.add_attack_mod(idx, "longnightsoath-4pc", -1, false, amount);
            }
        }
        "maidenbeloved" => {
            // 2 piece: Character Healing Effectiveness +15%
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[HEAL] = 0.15;
                    Some(st)
                });
                sim.add_stat_mod(idx, "maiden-2pc", -1, false, HEAL, false, amount, None);
            }
            // 4 piece: Using an Elemental Skill or Burst increases healing received by
            // all party members by 20% for 10s.
            if count >= 4 {
                let sub_key = format!("maiden-4pc-{}", sim.chars[idx].key);
                for ev_id in [EV_BURST, EV_SKILL] {
                    sim.subscribe(ev_id, &sub_key, move |sim, _ev| {
                        if sim.active != idx {
                            return;
                        }
                        // Applies to all characters, so no filters needed
                        for x in 0..sim.chars.len() {
                            let amount: Box<dyn Fn(&Sim, usize) -> f64> = Box::new(|_, _| 0.2);
                            sim.add_heal_bonus_mod(x, "maiden-4pc", 600, true, amount);
                        }
                    });
                }
            }
        }
        "oceanhuedclam" => {
            // Go seeds this in Set.Init; build_sim reaches set init at the same point,
            // and nothing reads the flag before the sim starts.
            sim.custom_flags.insert("OHCActiveChar".to_string(), -1.0);
            // 2-Piece Bonus: Healing Bonus +15%
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[HEAL] = 0.15;
                    Some(st)
                });
                sim.add_stat_mod(idx, "ohc-2pc", -1, false, HEAL, false, amount, None);
            }
            if count >= 4 {
                let stacks: Rc<RefCell<f64>> = Rc::new(RefCell::new(0.0));
                let bubble_icd_expiry: Rc<Cell<i32>> = Rc::new(Cell::new(0));
                let sub_key = format!("ohc-4pc-heal-accumulation-{}", sim.chars[idx].key);
                sim.subscribe(EV_HEAL, &sub_key, move |sim, ev| {
                    let Event::Heal { caller, amount, .. } = ev else {
                        return;
                    };
                    if *caller != idx {
                        return;
                    }
                    // OHC must either be inactive or this equipped character has to have
                    // an OHC bubble active
                    let active = sim.custom_flags.get("OHCActiveChar").copied().unwrap_or(0.0);
                    if active != -1.0 && active != idx as f64 {
                        return;
                    }
                    let mut total = stacks.borrow_mut();
                    *total += *amount;
                    if *total >= 30000.0 {
                        *total = 30000.0;
                    }
                    // Activate bubble if this character's bubble is off CD, and add the
                    // bubble pop task
                    if bubble_icd_expiry.get() < sim.f {
                        bubble_icd_expiry.set(sim.f + 210);
                        sim.custom_flags.insert("OHCActiveChar".to_string(), idx as f64);
                        let stacks2 = Rc::clone(&stacks);
                        sim.add_task(
                            Box::new(move |sim| {
                                let healed = *stacks2.borrow();
                                let mut ai =
                                    AttackInfo::new(idx, "Sea-Dyed Foam", tag::NONE_STAT, Element::Physical);
                                ai.ignore_def_percent = 1.0;
                                ai.flat_dmg = ai.trace_scale(
                                    sim.tracing,
                                    "ohc-4pc",
                                    "skill",
                                    idx,
                                    "heal",
                                    healed,
                                    0.9,
                                    None,
                                );
                                // snapshot -1 since we don't need stats
                                let pat = sim.pat_circle_on_player(None, 6.0);
                                sim.queue_attack(ai, pat, -1, 1, Vec::new());
                                // Reset
                                sim.custom_flags.insert("OHCActiveChar".to_string(), -1.0);
                                *stacks2.borrow_mut() = 0.0;
                            }),
                            3 * 60,
                        );
                    }
                });
            }
        }
        "scarletproof" => {
            if count < 2 {
                return true;
            }
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[ATKP] = 0.18;
                Some(st)
            });
            sim.add_stat_mod(idx, "scarletproof-2pc", -1, false, ATKP, false, amount, None);
            // 4pc: Go registers a CR stat mod and a stellar-swirl react bonus mod from an
            // event.OnStellarSwirl subscriber. Stellar swirl requires the Polestar-field
            // kits (odette, sandrone, ...), which are not in this tree, and this core has
            // no stellar swirl event, so the subscriber can never fire here. Left out
            // entirely (Go scarletproof.go:49-83): registering the mods eagerly would
            // show up in the compared statMods stream and diverge from Go for every
            // fixture this build can express.
        }
        "unfinishedreverie" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ATKP] = 0.18;
                    Some(st)
                });
                sim.add_stat_mod(idx, "unfinishedreverie-2pc", -1, false, ATKP, false, amount, None);
            }
            if count >= 4 {
                let last_f = Rc::new(Cell::new(-1));
                let stacks = Rc::new(Cell::new(5));
                let icd_f = Rc::new(Cell::new(-1));
                enemy_check_task(sim, idx, Rc::clone(&last_f), Rc::clone(&stacks), Rc::clone(&icd_f));
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[DMG_P] = 0.1 * (stacks.get() as f64);
                    Some(st)
                });
                sim.add_stat_mod(idx, "unfinishedreverie-4pc", -1, false, NO_STAT, false, amount, None);
            }
        }
        "vermillionhereafter" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ATKP] = 0.18;
                    Some(st)
                });
                sim.add_stat_mod(idx, "verm-2pc", -1, false, ATKP, false, amount, None);
            }
            if count < 4 {
                return true;
            }
            let stacks = Rc::new(Cell::new(0));
            let stacks_for_drain = Rc::clone(&stacks);
            let stacks_for_swap = Rc::clone(&stacks);
            let sub_key = format!("verm-4pc-{}", sim.chars[idx].key);
            sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                stacks.set(0);
                let stacks_for_amount = Rc::clone(&stacks);
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[ATKP] = 0.08 + (stacks_for_amount.get() as f64) * 0.1;
                    Some(st)
                });
                sim.add_stat_mod(idx, "verm-4pc", 16 * 60, true, ATKP, false, amount, None);
            });
            sim.subscribe(EV_PLAYER_HP_DRAIN, "Stack-on-hurt", move |sim, ev| {
                let Event::PlayerHpDrain { amount, .. } = ev else {
                    return;
                };
                if *amount <= 0.0 {
                    return;
                }
                if !sim.mod_active(idx, "verm-4pc") {
                    return;
                }
                if sim.mod_active(idx, "verm-4pc-icd") {
                    return;
                }
                if stacks_for_drain.get() == 4 {
                    return;
                }
                stacks_for_drain.set(stacks_for_drain.get() + 1);
                sim.add_status(idx, "verm-4pc-icd", 48, true);
            });
            sim.subscribe(EV_CHARACTER_SWAP, "char-exit", move |sim, _ev| {
                sim.delete_mod(idx, "verm-4pc");
                stacks_for_swap.set(0); // resets stacks to 0 when the character swaps
            });
        }
        "wandererstroupe" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[EM] = 80.0;
                    Some(st)
                });
                sim.add_stat_mod(idx, "wt-2pc", -1, false, EM, false, amount, None);
            }
            if count >= 4 {
                // Go Set.Init checks s.char.Weapon.Class. Set init runs before core
                // initialize_team fills chars[].weapon_class here, so read the equipped
                // weapon's class from the data tables instead.
                let wkey = sim.chars[idx].weapon_key.clone();
                let cls = axis_data::weapon(&wkey).map(|w| w.class).unwrap_or("");
                if cls == "WEAPON_CATALYST" || cls == "WEAPON_BOW" {
                    let amount: AttackFn = Box::new(|_sim, _ci, info, _key, _is_enemy| {
                        if info.attack_tag != tag::EXTRA {
                            return None;
                        }
                        let mut st = new_stats();
                        st[DMG_P] = 0.35;
                        Some(st)
                    });
                    sim.add_attack_mod(idx, "wt-4pc", -1, false, amount);
                }
            }
        }
        _ => return false,
    }
    true
}

/// Go `(*Set).enemyCheck` for unfinishedreverie 4pc: every 30 frames, note the frame
/// when a burning enemy was last seen within 8m of the player, then decay/gain one
/// stack (60f icd) and requeue.
fn enemy_check_task(
    sim: &mut Sim,
    idx: usize,
    last_f: Rc<Cell<i32>>,
    stacks: Rc<Cell<i32>>,
    icd_f: Rc<Cell<i32>>,
) {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let pat = sim.pat_circle_on_player(None, 8.0);
            let enemies = sim.enemies_within_area(&pat);
            for e in enemies {
                let burning = sim.enemies[e].aura_dura(mod_key::BURNING_FUEL) > combat::ZERO_DUR
                    && sim.enemies[e].aura_dura(mod_key::BURNING) > combat::ZERO_DUR;
                if burning {
                    last_f.set(sim.f);
                    break;
                }
            }
            let f = sim.f;
            if f - last_f.get() > 6 * 60 && f > icd_f.get() && stacks.get() > 0 {
                stacks.set(stacks.get() - 1);
                icd_f.set(f + 60);
            } else if f == last_f.get() && f > icd_f.get() && stacks.get() < 5 {
                stacks.set(stacks.get() + 1);
                icd_f.set(f + 60);
            }
            enemy_check_task(sim, idx, last_f, stacks, icd_f);
        }),
        30,
    );
}
