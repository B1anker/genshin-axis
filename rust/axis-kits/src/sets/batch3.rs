//! Artifact set passives, batch 3.
//!
//! Sets: bloodstainedchivalry retracingbolide deepwoodmemories epochaladvent martialartist nighttimewhispersintheechoingwoods nymphsdream paleflame tenacityofthemillelith
//!
//! `init` returns whether `key` belongs to this batch (`count` is the number of pieces,
//! `params` the set's `+params=[...]` from the character line).
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::combat::{new_stats, tag, AttackInfo};
use axis_core::events::{
    Event, EV_ACTION_EXEC, EV_BURST, EV_CHARACTER_SWAP, EV_ENEMY_DAMAGE, EV_ENEMY_HIT,
    EV_SHIELD_BREAK, EV_SHIELDED, EV_SKILL, EV_TARGET_DIED,
};
use axis_core::mechanics::{construct_type, shield_type};
use axis_core::sim::{AttackFn, Sim, StatFn};
use axis_gcsl::attr::{
    Action, Element, ATKP, CR, DMG_P, DENDRO_P, GEO_P, HPP, HYDRO_P, NO_STAT, PHY_P,
};

pub fn init(
    sim: &mut Sim,
    idx: usize,
    key: &str,
    count: i32,
    params: &HashMap<String, i32>,
) -> bool {
    let _ = params;
    match key {
        "bloodstainedchivalry" => bloodstained(sim, idx, count),
        "retracingbolide" => bolide(sim, idx, count),
        "deepwoodmemories" => deepwood(sim, idx, count),
        "epochaladvent" => epochal(sim, idx, count),
        "martialartist" => martialartist(sim, idx, count),
        "nighttimewhispersintheechoingwoods" => nighttimewhispers(sim, idx, count),
        "nymphsdream" => nymphs(sim, idx, count),
        "paleflame" => paleflame(sim, idx, count),
        "tenacityofthemillelith" => tenacity(sim, idx, count),
        _ => return false,
    }
    true
}

/// Go `attacks.AttackTag.IsStellar()` (Go pkg/core/attacks/attack.go:92), not in the Rust tag
/// module yet.
fn tag_is_stellar(t: i32) -> bool {
    matches!(
        t,
        tag::REACTION_STELLAR_SWIRL | tag::DIRECT_STELLAR_CONDUCT | tag::DIRECT_STELLAR_SWIRL
    )
}

fn bloodstained(sim: &mut Sim, idx: usize, count: i32) {
    // 2 Piece: Physical DMG Bonus +25%
    if count >= 2 {
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[PHY_P] = 0.25;
            Some(st)
        });
        sim.add_stat_mod(idx, "bloodstained-2pc", -1, false, PHY_P, false, amount, None);
    }
    if count < 4 {
        return;
    }
    // 4 Piece: After defeating an opponent, increases Charged Attack DMG by 50%, and reduces
    // its Stamina cost to 0 for 10s.
    // Core gap: Go's OnTargetDied passes the killing `*info.AttackEvent`
    // (pkg/enemy/attack.go:289) but the Rust core emits only the enemy index, so the killing
    // actor is recovered from an OnEnemyHit tracker (the hit fires before the damage task that
    // kills). A death with no tracked hit this frame mirrors Go's KillEnemy path
    // (pkg/core/combat/enemy.go:33), which emits an empty AttackEvent (ActorIndex 0).
    let last_hit: Rc<RefCell<HashMap<usize, (usize, i32)>>> = Rc::new(RefCell::new(HashMap::new()));
    let tracker = last_hit.clone();
    let hit_key = format!("bloodstained-4pc-hit-{}", sim.chars[idx].key);
    sim.subscribe(EV_ENEMY_HIT, &hit_key, move |sim, ev| {
        if let Event::EnemyHit { enemy, actor, .. } = ev {
            tracker.borrow_mut().insert(*enemy, (*actor, sim.f));
        }
    });
    let sub_key = format!("bloodstained-4pc-{}", sim.chars[idx].key);
    sim.subscribe(EV_TARGET_DIED, &sub_key, move |sim, ev| {
        let Event::TargetDied { enemy } = ev else {
            return;
        };
        let actor = match last_hit.borrow().get(enemy) {
            Some((a, f)) if *f == sim.f => *a,
            _ => 0,
        };
        // don't proc if someone else defeated the enemy
        if actor != idx {
            return;
        }
        // don't proc if off-field
        if sim.active != idx {
            return;
        }
        // charged attack dmg% part
        let amount: AttackFn = Box::new(|_sim, _ci, info: &AttackInfo, _key, _is_enemy| {
            if info.attack_tag != tag::EXTRA {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = 0.50;
            Some(st)
        });
        sim.add_attack_mod(idx, "bloodstained-4pc-dmg%", 600, true, amount);
        // charged attack stamina part
        sim.add_stam_percent_mod("bloodstained-4pc-stamina", 600, Box::new(|a: Action| {
            if a == Action::Charge {
                (-1.0, false)
            } else {
                (0.0, false)
            }
        }));
    });
}

fn bolide(sim: &mut Sim, idx: usize, count: i32) {
    if count >= 2 {
        // shield bonus always active
        sim.add_shield_bonus_mod("bolide-2pc", -1, Box::new(|_sim| (0.35, false)));
    }
    if count >= 4 {
        let amount: AttackFn = Box::new(
            move |sim: &Sim, ci, info: &AttackInfo, _key, _is_enemy| {
                if info.attack_tag != tag::NORMAL && info.attack_tag != tag::EXTRA {
                    return None;
                }
                if !sim.character_is_shielded(ci, sim.active) {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 0.4;
                Some(st)
            },
        );
        sim.add_attack_mod(idx, "bolide-4pc", -1, false, amount);
    }
}

fn deepwood(sim: &mut Sim, idx: usize, count: i32) {
    // 2-Piece Bonus: Dendro DMG Bonus +15%.
    if count >= 2 {
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[DENDRO_P] = 0.15;
            Some(st)
        });
        sim.add_stat_mod(idx, "dm-2pc", -1, false, DENDRO_P, false, amount, None);
    }
    if count >= 4 {
        // 4-Piece Bonus: After Elemental Skills or Bursts hit opponents, the targets' Dendro
        // RES will be decreased by 30% for 8s. Works off-field (no active check).
        let sub_key = format!("dm-4pc-{}", sim.chars[idx].key);
        sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
            let Event::EnemyDamage {
                enemy,
                actor,
                attack_tag,
                ..
            } = ev
            else {
                return;
            };
            if *actor != idx {
                return;
            }
            if *attack_tag != tag::ELEMENTAL_ART
                && *attack_tag != tag::ELEMENTAL_ART_HOLD
                && *attack_tag != tag::ELEMENTAL_BURST
            {
                return;
            }
            sim.add_enemy_resist_mod(*enemy, "dm-4pc", Element::Dendro, -0.3, 8 * 60, true);
        });
    }
}

type EpochalSpark = Rc<Cell<i32>>;

fn epochal_gain(sim: &mut Sim, idx: usize, spark: &EpochalSpark, src: &EpochalSpark) {
    if sim.active != idx {
        return;
    }
    spark.set((spark.get() + 1).min(2));
    let src_f = sim.f;
    src.set(src_f);
    let sp = spark.clone();
    let sr = src.clone();
    sim.queue_char_task(
        idx,
        Box::new(move |sim| epochal_ticker(sim, idx, &sp, &sr, src_f)),
        3 * 60,
    );
}

fn epochal_ticker(sim: &mut Sim, idx: usize, spark: &EpochalSpark, src: &EpochalSpark, src_f: i32) {
    if sim.active != idx {
        return;
    }
    if src.get() != src_f {
        return;
    }
    spark.set(spark.get() - 1);
    if spark.get() > 0 {
        let sp = spark.clone();
        let sr = src.clone();
        sim.queue_char_task(
            idx,
            Box::new(move |sim| epochal_ticker(sim, idx, &sp, &sr, src_f)),
            3 * 60,
        );
    }
}

fn epochal(sim: &mut Sim, idx: usize, count: i32) {
    if count < 2 {
        return;
    }
    // 2pc: ATKP +18%
    let amount: StatFn = Box::new(|_, _| {
        let mut st = new_stats();
        st[ATKP] = 0.18;
        Some(st)
    });
    sim.add_stat_mod(idx, "epochal-2pc", -1, false, ATKP, false, amount, None);
    if count < 4 {
        return;
    }
    let spark: EpochalSpark = Rc::new(Cell::new(0));
    let src: EpochalSpark = Rc::new(Cell::new(0));
    let spark_mod = spark.clone();
    let amount: AttackFn = Box::new(
        move |_sim, _ci, info: &AttackInfo, _key, _is_enemy| {
            if info.element != Element::Cryo {
                return None;
            }
            if spark_mod.get() == 0 {
                return None;
            }
            let mut st = new_stats();
            st[CR] = if tag_is_stellar(info.attack_tag) { 0.4 } else { 0.2 };
            Some(st)
        },
    );
    sim.add_attack_mod(idx, "epochal-4pc", -1, false, amount);

    let key_base = format!("epochal-4pc-{}", sim.chars[idx].key);
    {
        let spark = spark.clone();
        let src = src.clone();
        sim.subscribe(EV_SKILL, &key_base, move |sim, _ev| {
            epochal_gain(sim, idx, &spark, &src);
        });
    }
    {
        let spark = spark.clone();
        let src = src.clone();
        sim.subscribe(EV_BURST, &key_base, move |sim, _ev| {
            epochal_gain(sim, idx, &spark, &src);
        });
    }
    {
        let spark = spark.clone();
        let src = src.clone();
        sim.subscribe(EV_ACTION_EXEC, &key_base, move |sim, ev| {
            let Event::ActionExec { action, .. } = ev else {
                return;
            };
            if *action != Action::Attack {
                return;
            }
            epochal_gain(sim, idx, &spark, &src);
        });
    }
    {
        let spark = spark.clone();
        let src = src.clone();
        sim.subscribe(EV_CHARACTER_SWAP, &key_base, move |sim, ev| {
            let Event::CharacterSwap { next, .. } = ev else {
                return;
            };
            if *next != idx {
                return;
            }
            if spark.get() == 0 {
                return;
            }
            let src_f = sim.f;
            src.set(src_f);
            let sp = spark.clone();
            let sr = src.clone();
            sim.queue_char_task(
                idx,
                Box::new(move |sim| epochal_ticker(sim, idx, &sp, &sr, src_f)),
                3 * 60,
            );
        });
    }
}

fn martialartist(sim: &mut Sim, idx: usize, count: i32) {
    // 2 Piece: Increases Normal Attack and Charged Attack DMG by 15%.
    if count >= 2 {
        let amount: AttackFn = Box::new(
            |_sim, _ci, info: &AttackInfo, _key, _is_enemy| {
                if info.attack_tag != tag::NORMAL && info.attack_tag != tag::EXTRA {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 0.15;
                Some(st)
            },
        );
        sim.add_attack_mod(idx, "martialartist-2pc", -1, false, amount);
    }
    // 4 Piece: After using Elemental Skill, increases Normal Attack and Charged Attack DMG by
    // 25% for 8s.
    if count >= 4 {
        let sub_key = format!("martialartist-4pc-{}", sim.chars[idx].key);
        sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
            // don't proc if someone else used a skill
            if sim.active != idx {
                return;
            }
            let amount: AttackFn = Box::new(
                |_sim, _ci, info: &AttackInfo, _key, _is_enemy| {
                    if info.attack_tag != tag::NORMAL && info.attack_tag != tag::EXTRA {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = 0.25;
                    Some(st)
                },
            );
            sim.add_attack_mod(idx, "martialartist-4pc", 480, true, amount);
        });
    }
}

type WhisperCells = (Rc<Cell<i32>>, Rc<Cell<i32>>);

fn nighttimewhispers_ticker(sim: &mut Sim, idx: usize, cells: &WhisperCells, src: i32) {
    let (ticker_src_f, last_f) = cells;
    if ticker_src_f.get() != src {
        return;
    }
    if sim.active != idx {
        return;
    }
    if !sim.mod_active(idx, "nighttimewhispers-4pc") {
        return;
    }
    let mut moondrift_nearby = false;
    for moondrift in sim.constructs_by_type(construct_type::LUNAR_CRYSTALLIZE) {
        if sim.player_pos.distance(moondrift.pos) < 20.0 {
            moondrift_nearby = true;
            break;
        }
    }
    if moondrift_nearby {
        sim.add_core_status("nighttimewhispers-4pc-moondrift", 60 * 2);
        last_f.set(sim.f + 60 * 2);
    } else if sim.core_status_duration("nighttimewhispers-4pc-moondrift") > 0 {
        sim.add_core_status("nighttimewhispers-4pc-moondrift", 60);
        last_f.set(sim.f + 60);
    }
    let cells = (ticker_src_f.clone(), last_f.clone());
    sim.add_task(
        Box::new(move |sim| nighttimewhispers_ticker(sim, idx, &cells, src)),
        60 * 2,
    );
}

fn nighttimewhispers(sim: &mut Sim, idx: usize, count: i32) {
    if count >= 2 {
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[ATKP] = 0.18;
            Some(st)
        });
        sim.add_stat_mod(idx, "nighttimewhispers-2pc", -1, false, ATKP, false, amount, None);
    }
    if count < 4 {
        return;
    }
    let cells: WhisperCells = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let key_base = format!("nighttimewhispers-4pc-{}", sim.chars[idx].key);
    {
        let cells = cells.clone();
        sim.subscribe(EV_SHIELDED, &key_base, move |sim, ev| {
            let Event::Shielded { typ, .. } = ev else {
                return;
            };
            if sim.active != idx {
                return;
            }
            if *typ == shield_type::CRYSTALLIZE {
                if let Some(shd) = sim.shield_of_type(shield_type::CRYSTALLIZE) {
                    cells.1.set(shd.expires);
                }
            }
        });
    }
    {
        let cells = cells.clone();
        sim.subscribe(EV_SHIELD_BREAK, &key_base, move |sim, ev| {
            let Event::ShieldBreak { typ } = ev else {
                return;
            };
            if *typ != shield_type::CRYSTALLIZE {
                return;
            }
            if sim.active != idx {
                return;
            }
            cells.1.set(sim.f + 60);
        });
    }
    {
        let cells = cells.clone();
        sim.subscribe(EV_CHARACTER_SWAP, &key_base, move |sim, ev| {
            let Event::CharacterSwap { prev, next } = ev else {
                return;
            };
            let moondrift_expiry = sim.f + sim.core_status_duration("nighttimewhispers-4pc-moondrift");
            let shd_expiry = match sim.shield_of_type(shield_type::CRYSTALLIZE) {
                Some(s) => s.expires,
                None => return,
            };
            match idx {
                x if x == *next => {
                    cells.0.set(sim.f);
                    nighttimewhispers_ticker(sim, idx, &cells, cells.0.get());
                    cells.1.set(shd_expiry.max(moondrift_expiry));
                }
                x if x == *prev => {
                    cells.1.set(sim.f + 60);
                }
                _ => {}
            }
        });
    }
    {
        let cells = cells.clone();
        sim.subscribe(EV_SKILL, &key_base, move |sim, _ev| {
            if sim.active != idx {
                return;
            }
            cells.0.set(sim.f);
            nighttimewhispers_ticker(sim, idx, &cells, cells.0.get());
            let last_f = cells.1.clone();
            let amount: StatFn = Box::new(move |sim, _| {
                let mut st = new_stats();
                st[GEO_P] = if sim.f <= last_f.get() { 0.2 * 2.5 } else { 0.20 };
                Some(st)
            });
            sim.add_stat_mod(idx, "nighttimewhispers-4pc", 10 * 60, true, GEO_P, false, amount, None);
        });
    }
}

fn nymphs(sim: &mut Sim, idx: usize, count: i32) {
    if count >= 2 {
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[HYDRO_P] = 0.15;
            Some(st)
        });
        sim.add_stat_mod(idx, "nd-2pc", -1, false, HYDRO_P, false, amount, None);
    }
    if count < 4 {
        return;
    }
    let amount: StatFn = Box::new(|sim, ci| {
        let mut stacks = 0;
        for k in ["nd-normal", "nd-charged", "nd-plunge", "nd-skill", "nd-burst"] {
            if stacks < 3 && sim.mod_active(ci, k) {
                stacks += 1;
            }
        }
        let mut st = new_stats();
        if stacks > 0 {
            st[ATKP] = 0.09 * stacks as f64 - 0.02;
            st[HYDRO_P] = 0.04;
            if stacks > 1 {
                st[HYDRO_P] += 0.05;
            }
            if stacks > 2 {
                st[HYDRO_P] += 0.06;
            }
        }
        Some(st)
    });
    sim.add_stat_mod(idx, "nd-4pc", -1, false, NO_STAT, false, amount, None);

    let sub_key = format!("{}-nd-4pc", sim.chars[idx].key);
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let Event::EnemyDamage { actor, attack_tag, .. } = ev else {
            return;
        };
        if *actor != idx {
            return;
        }
        if sim.active != idx {
            return;
        }
        let key = match *attack_tag {
            t if t == tag::NORMAL => "nd-normal",
            t if t == tag::EXTRA => "nd-charged",
            t if t == tag::PLUNGE => "nd-plunge",
            t if t == tag::ELEMENTAL_ART || t == tag::ELEMENTAL_ART_HOLD => "nd-skill",
            t if t == tag::ELEMENTAL_BURST => "nd-burst",
            _ => return,
        };
        sim.add_status(idx, key, 480, true);
    });
}

fn paleflame(sim: &mut Sim, idx: usize, count: i32) {
    if count >= 2 {
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[PHY_P] = 0.25;
            Some(st)
        });
        sim.add_stat_mod(idx, "pf-2pc", -1, false, PHY_P, false, amount, None);
    }
    if count < 4 {
        return;
    }
    let stacks = Rc::new(Cell::new(0i32));
    let buff_phyp = Rc::new(Cell::new(0.0f64));
    let buff_atkp = Rc::new(Cell::new(0.0f64));
    let sub_key = format!("pf4-{}", sim.chars[idx].key);
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let Event::EnemyDamage { actor, attack_tag, .. } = ev else {
            return;
        };
        if *actor != idx {
            return;
        }
        if sim.active != idx {
            return;
        }
        if *attack_tag != tag::ELEMENTAL_ART && *attack_tag != tag::ELEMENTAL_ART_HOLD {
            return;
        }
        if sim.mod_active(idx, "pf-4pc-icd") {
            return;
        }
        // reset stacks if expired
        if !sim.mod_active(idx, "pf-4pc") {
            stacks.set(0);
        }
        stacks.set((stacks.get() + 1).min(2));
        buff_phyp.set(if stacks.get() == 2 { 0.25 } else { 0.0 });
        buff_atkp.set(0.09 * stacks.get() as f64);
        sim.add_status(idx, "pf-4pc-icd", 18, true);
        let phyp = buff_phyp.clone();
        let atkp = buff_atkp.clone();
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[PHY_P] = phyp.get();
            st[ATKP] = atkp.get();
            Some(st)
        });
        sim.add_stat_mod(idx, "pf-4pc", 420, true, NO_STAT, false, amount, None);
    });
}

fn tenacity(sim: &mut Sim, idx: usize, count: i32) {
    if count >= 2 {
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[HPP] = 0.20;
            Some(st)
        });
        sim.add_stat_mod(idx, "tom-2pc", -1, false, HPP, false, amount, None);
    }
    if count < 4 {
        return;
    }
    let sub_key = format!("tom4-{}", sim.chars[idx].key);
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let Event::EnemyDamage { actor, attack_tag, .. } = ev else {
            return;
        };
        if *actor != idx {
            return;
        }
        if *attack_tag != tag::ELEMENTAL_ART && *attack_tag != tag::ELEMENTAL_ART_HOLD {
            return;
        }
        if sim.mod_active(idx, "tom-4pc-icd") {
            return;
        }
        sim.add_status(idx, "tom-4pc-icd", 30, true);
        for this in 0..sim.chars.len() {
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[ATKP] = 0.2;
                Some(st)
            });
            sim.add_stat_mod(this, "tom-4pc", 180, true, ATKP, false, amount, None);
        }
        sim.add_shield_bonus_mod("tom-4pc", 180, Box::new(|_sim| (0.30, false)));
    });
}
