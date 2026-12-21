mod batch1;
mod batch10;
mod batch11;
mod batch12;
mod batch13;
mod batch14;
mod batch15;
mod batch16;
mod batch2;
mod batch3;
mod batch4;
mod batch5;
mod batch6;
mod batch7;
mod batch8;
mod batch9;
use std::collections::HashMap;

use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

pub fn init_weapon(
    sim: &mut Sim,
    idx: usize,
    key: &str,
    refine: i32,
    params: &HashMap<String, i32>,
) {
    let r = refine as f64;
    match key {
        "engulfinglightning" => {
            let atk = 0.21 + 0.07 * r;
            let max_bonus = 0.7 + 0.1 * r;
            let amount: StatFn = Box::new(move |sim, ci| {
                let er = (sim.non_extra_stat(ci, ER) - 1.0).max(0.0);
                let mut st = new_stats();
                st[ATKP] = (atk * er).min(max_bonus);
                Some(st)
            });
            let preview: StatFn = Box::new(move |sim, ci| {
                let er = (sim.non_extra_stat(ci, ER) - 1.0).max(0.0);
                let mut st = new_stats();
                st[ATKP] = (atk * er).min(max_bonus);
                Some(st)
            });
            sim.add_stat_mod(
                idx,
                "engulfing-lightning",
                -1,
                false,
                ATKP,
                false,
                amount,
                Some(preview),
            );
            let er_val = 0.25 + 0.05 * r;
            let sub_key = format!("engulfing-{}", sim.chars[idx].key);
            sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[ER] = er_val;
                    Some(st)
                });
                sim.add_stat_mod(idx, "engulfing-er", 720, true, ER, false, amount, None);
            });
        }
        "sacrificialsword" | "sacrificialfragments" => {
            let prob = 0.3 + r * 0.1;
            let cd = if refine >= 4 {
                (19 - (refine - 4) * 3) * 60
            } else {
                (34 - refine * 4) * 60
            };
            let sub_key = format!("sac-{}", sim.chars[idx].key);
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let (actor, attack_tag, dmg) = match ev {
                    Event::EnemyDamage {
                        actor,
                        attack_tag,
                        dmg,
                        ..
                    } => (*actor, *attack_tag, *dmg),
                    _ => return,
                };
                if actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                if attack_tag != tag::ELEMENTAL_ART {
                    return;
                }
                if sim.mod_active(idx, "sacrificial-cd") {
                    return;
                }
                if sim.cooldown(idx, Action::Skill) == 0 {
                    return;
                }
                if dmg == 0.0 {
                    return;
                }
                if sim.rng.float64() < prob {
                    sim.reset_action_cooldown(idx, Action::Skill);
                    sim.add_status(idx, "sacrificial-cd", cd, true);
                    if sim.debug {
                        sim.log_new("weapon", idx as i32, "sacrificial proc'd");
                    }
                }
            });
        }
        "skywardblade" => {
            let crit = 0.03 + r * 0.01;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[CR] = crit;
                Some(st)
            });
            sim.add_stat_mod(
                idx,
                "skyward-blade-crit",
                -1,
                false,
                NO_STAT,
                false,
                amount,
                None,
            );
            let sub_key = format!("skyward-blade-{}", sim.chars[idx].key);
            sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ATK_SPD] = 0.1;
                    Some(st)
                });
                sim.add_stat_mod(
                    idx,
                    "skyward-blade",
                    720,
                    true,
                    NO_STAT,
                    false,
                    amount,
                    None,
                );
            });
            let dmgper = 0.15 + 0.05 * r;
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let (enemy_key, actor, attack_tag, dmg) = match ev {
                    Event::EnemyDamage {
                        enemy_key,
                        actor,
                        attack_tag,
                        dmg,
                        ..
                    } => (*enemy_key, *actor, *attack_tag, *dmg),
                    _ => return,
                };
                if actor != idx {
                    return;
                }
                if attack_tag != tag::NORMAL && attack_tag != tag::EXTRA {
                    return;
                }
                if !sim.mod_active(idx, "skyward-blade") {
                    return;
                }
                if dmg == 0.0 {
                    return;
                }
                let mut ai = AttackInfo::new(
                    idx,
                    "Skyward Blade Proc",
                    tag::WEAPON_SKILL,
                    Element::Physical,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 100.0;
                ai.mult = dmgper;
                let pat = AttackPattern::single_target(enemy_key);
                sim.queue_attack(ai, pat, 0, 1, Vec::new());
            });
        }
        "thecatch" => {
            let dmgp = 0.12 + 0.04 * r;
            let cr = 0.045 + 0.015 * r;
            let amount: AttackFn = Box::new(move |_sim, _ci, info, _key, _is_enemy| {
                if info.attack_tag == tag::ELEMENTAL_BURST {
                    let mut st = new_stats();
                    st[DMG_P] = dmgp;
                    st[CR] = cr;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "the-catch", -1, false, amount);
        }
        "favoniussword" => {
            let prob = 0.50 + r * 0.1;
            let cd = 810 - refine * 90;
            let sub_key = format!("favo-{}", sim.chars[idx].key);
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage {
                    actor, dmg, crit, ..
                } = ev
                else {
                    return;
                };
                if *dmg == 0.0 || !*crit || *actor != idx || sim.active != idx {
                    return;
                }
                if sim.mod_active(idx, "favonius-cd") {
                    return;
                }
                if sim.rng.float64() > prob {
                    return;
                }
                let src = format!("favonius-{}", sim.chars[idx].key);
                let delay = sim.chars[idx].particle_delay;
                sim.queue_particle(&src, 3.0, Element::NoElement, delay);
                sim.add_status(idx, "favonius-cd", cd, true);
            });
        }
        "athousandblazingsuns" => {
            use std::cell::Cell;
            use std::rc::Rc;
            let key_base = sim.chars[idx].key.clone();
            let atkp = 0.21 + 0.07 * r;
            let cdp = 0.15 + 0.05 * r;
            let extended = Rc::new(Cell::new(0i32));
            let tick_src = Rc::new(Cell::new(-1i32));

            let ext_c1 = extended.clone();
            let trigger_fn = move |sim: &mut Sim, ext: &Rc<Cell<i32>>| {
                if sim.active != idx || sim.mod_active(idx, "athousandblazingsuns-buff-icd") {
                    return;
                }
                sim.add_status(idx, "athousandblazingsuns-buff-icd", 10 * 60, true);
                ext.set(0);
                let amt: StatFn = Box::new(move |s, ci| {
                    let mut st = new_stats();
                    let mult = if s.ns_has_blessing(ci) { 1.75 } else { 1.0 };
                    st[ATKP] = atkp * mult;
                    st[CD] = cdp * mult;
                    Some(st)
                });
                sim.add_stat_mod(
                    idx,
                    "athousandblazingsuns-buff",
                    6 * 60,
                    true,
                    NO_STAT,
                    false,
                    amt,
                    None,
                );
            };
            let ext_c2 = extended.clone();
            sim.subscribe(
                EV_SKILL,
                &format!("{key_base}-athousandblazingsuns-skill"),
                move |sim, _ev| {
                    trigger_fn(sim, &ext_c1);
                },
            );
            sim.subscribe(
                EV_BURST,
                &format!("{key_base}-athousandblazingsuns-burst"),
                move |sim, _ev| {
                    trigger_fn(sim, &ext_c2);
                },
            );

            let ext_d = extended.clone();
            sim.subscribe(
                EV_ENEMY_DAMAGE,
                &format!("{key_base}-athousandblazingsuns-damage"),
                move |sim, ev| {
                    let Event::EnemyDamage {
                        actor,
                        attack_tag,
                        element,
                        ..
                    } = ev
                    else {
                        return;
                    };
                    if sim.active != idx || *actor != idx {
                        return;
                    }
                    if *attack_tag != tag::NORMAL && *attack_tag != tag::EXTRA {
                        return;
                    }
                    if matches!(element, Element::Physical | Element::NoElement) {
                        return;
                    }
                    if ext_d.get() >= 3 || !sim.mod_active(idx, "athousandblazingsuns-buff") {
                        return;
                    }
                    if sim.mod_active(idx, "athousandblazingsuns-extend-icd") {
                        return;
                    }
                    ext_d.set(ext_d.get() + 1);
                    sim.add_status(idx, "athousandblazingsuns-extend-icd", 60, true);
                    sim.extend_mod(idx, "athousandblazingsuns-buff", 2 * 60);
                },
            );

            let ts = tick_src.clone();
            fn schedule_ext(sim: &mut Sim, idx: usize, src: i32, ts: Rc<Cell<i32>>) {
                if ts.get() != src {
                    return;
                }
                if sim.ns_has_blessing(idx) {
                    if !sim.extend_mod(idx, "athousandblazingsuns-buff", 18) {
                        return;
                    }
                }
                let ts2 = ts.clone();
                sim.add_task(Box::new(move |s| schedule_ext(s, idx, src, ts2)), 18);
            }
            sim.subscribe(
                EV_CHARACTER_SWAP,
                &format!("thousand-blazing-suns-{key_base}-swap"),
                move |sim, ev| {
                    let Event::CharacterSwap { prev, next } = ev else {
                        return;
                    };
                    if *prev == idx && sim.mod_active(idx, "athousandblazingsuns-buff") {
                        let src = sim.f;
                        ts.set(src);
                        schedule_ext(sim, idx, src, ts.clone());
                    } else if *next == idx {
                        ts.set(-1);
                    }
                },
            );
        }
        // every other passive lives in one of the batch modules
        key => {
            let owned = batch1::init(sim, idx, key, refine, params)
                || batch2::init(sim, idx, key, refine, params)
                || batch3::init(sim, idx, key, refine, params)
                || batch4::init(sim, idx, key, refine, params)
                || batch5::init(sim, idx, key, refine, params)
                || batch6::init(sim, idx, key, refine, params)
                || batch7::init(sim, idx, key, refine, params)
                || batch8::init(sim, idx, key, refine, params)
                || batch9::init(sim, idx, key, refine, params)
                || batch10::init(sim, idx, key, refine, params)
                || batch11::init(sim, idx, key, refine, params)
                || batch12::init(sim, idx, key, refine, params)
                || batch13::init(sim, idx, key, refine, params)
                || batch14::init(sim, idx, key, refine, params)
                || batch15::init(sim, idx, key, refine, params)
                || batch16::init(sim, idx, key, refine, params);
            let _ = owned;
        }
    }
}
