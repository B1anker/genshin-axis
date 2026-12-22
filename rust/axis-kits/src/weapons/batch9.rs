//! Weapon passives, batch 9.
//!
//! Weapons: astralvulturescrimsonplumage blackmarrowlantern bloodsoakedruins emeraldorb festeringdesire hakushinring harangeppakufutsu masterkey messenger primordialjadewingedspear redhornstonethresher royalbow royalgreatsword royalgrimoire royallongsword royalspear starsealededict surfsup
//!
//! Shared family code (Go `engine/internal/weapons/common/<name>.go`): Royal.
//!
//! `init` returns whether `key` belongs to this batch; stat-stick weapons without a
//! passive (Go `common.NewNoEffect()`) have no entry.
use std::cell::Cell;
use std::rc::Rc;

use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

/// Go `event.ReactionEventStartDelim+1 .. ReactionEventEndDelim-1` minus the four
/// events this engine has no counterpart for (OnHyperbloom, OnBurgeon,
/// OnStellarConduct, OnStellarSwirl).
const REACTION_EVENTS: [usize; 23] = [
    EV_OVERLOAD,
    EV_SUPERCONDUCT,
    EV_MELT,
    EV_VAPORIZE,
    EV_FROZEN,
    EV_ELECTROCHARGED,
    EV_SWIRL_HYDRO,
    EV_SWIRL_CRYO,
    EV_SWIRL_ELECTRO,
    EV_SWIRL_PYRO,
    EV_CRYSTALLIZE_HYDRO,
    EV_CRYSTALLIZE_CRYO,
    EV_CRYSTALLIZE_ELECTRO,
    EV_CRYSTALLIZE_PYRO,
    EV_AGGRAVATE,
    EV_SPREAD,
    EV_QUICKEN,
    EV_BLOOM,
    EV_BURNING,
    EV_LUNAR_CHARGED,
    EV_LUNAR_BLOOM,
    EV_LUNAR_CRYSTALLIZE,
    EV_SHATTER,
];

pub fn init(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    key: &str,
    refine: i32,
    params: &std::collections::HashMap<String, i32>,
) -> bool {
    match key {
        "royalbow" | "royalgreatsword" | "royalgrimoire" | "royallongsword" | "royalspear" => {
            let _ = params;
            royal(sim, idx, refine);
            true
        }
        "festeringdesire" => {
            let _ = params;
            festering_desire(sim, idx, refine);
            true
        }
        "primordialjadewingedspear" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            primordial_jade_winged_spear(sim, idx, refine, &ck);
            true
        }
        "redhornstonethresher" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            redhorn_stone_thresher(sim, idx, refine, &ck);
            true
        }
        "masterkey" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            master_key(sim, idx, refine, &ck);
            true
        }
        "messenger" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            messenger(sim, idx, refine, &ck);
            true
        }
        "emeraldorb" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            emerald_orb(sim, idx, refine, &ck);
            true
        }
        "hakushinring" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            hakushin_ring(sim, idx, refine, &ck);
            true
        }
        "harangeppakufutsu" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            haran_geppaku_futsu(sim, idx, refine, &ck);
            true
        }
        "blackmarrowlantern" => {
            let _ = params;
            blackmarrow_lantern(sim, idx, refine);
            true
        }
        "bloodsoakedruins" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            bloodsoaked_ruins(sim, idx, refine, &ck);
            true
        }
        "astralvulturescrimsonplumage" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            astral_vultures_crimson_plumage(sim, idx, refine, &ck);
            true
        }
        "starsealededict" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            starsealed_edict(sim, idx, refine, &ck);
            true
        }
        "surfsup" => {
            let _ = params;
            let ck = sim.chars[idx].key.clone();
            surfs_up(sim, idx, refine, &ck);
            true
        }
        _ => false,
    }
}

/// The triggering attack's actor for every event in Go's reaction-event range.
fn reaction_actor(ev: &Event) -> Option<usize> {
    match ev {
        Event::Overload { actor, .. }
        | Event::Superconduct { actor, .. }
        | Event::Melt { actor, .. }
        | Event::Vaporize { actor, .. }
        | Event::Frozen { actor, .. }
        | Event::ElectroCharged { actor, .. }
        | Event::Swirl { actor, .. }
        | Event::Crystallize { actor, .. }
        | Event::Catalyze { actor, .. }
        | Event::Quicken { actor, .. }
        | Event::Bloom { actor, .. }
        | Event::Burning { actor, .. }
        | Event::LunarCharged { actor, .. }
        | Event::LunarBloom { actor, .. }
        | Event::LunarCrystallize { actor, .. }
        | Event::Shatter { actor, .. } => Some(*actor),
        _ => None,
    }
}

/// Go `engine/internal/weapons/sword/festering/festering.go`.
fn festering_desire(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32) {
    let r = refine as f64;
    let (cr, dmgp) = (0.045 + 0.015 * r, 0.12 + 0.04 * r);
    let amount: AttackFn = Box::new(move |_, _, info, _, _| {
        if info.attack_tag == tag::ELEMENTAL_ART || info.attack_tag == tag::ELEMENTAL_ART_HOLD {
            let mut st = new_stats();
            st[CR] = cr;
            st[DMG_P] = dmgp;
            Some(st)
        } else {
            None
        }
    });
    sim.add_attack_mod(idx, "festering", -1, false, amount);
}

/// Go `engine/internal/weapons/spear/primordial/primordial.go`.
fn primordial_jade_winged_spear(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    refine: i32,
    char_key: &str,
) {
    let r = refine as f64;
    let per_stack = 0.025 + 0.007 * r;
    let dmg_at_max = 0.09 + 0.03 * r;
    let stacks = Rc::new(Cell::new(0i32));
    let s = stacks.clone();
    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[ATKP] = s.get() as f64 * per_stack;
        if s.get() == 7 {
            st[DMG_P] = dmg_at_max;
        }
        Some(st)
    });
    sim.add_stat_mod(idx, "primordial", 6 * 60, true, NO_STAT, false, amount, None);

    let sub_key = format!("primordial-{}", char_key);
    let s = stacks;
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let Event::EnemyDamage { actor, .. } = ev else {
            return;
        };
        if *actor != idx || sim.active != idx {
            return;
        }
        // check if spear is on icd
        if sim.mod_active(idx, "primordial-jade-spear-icd") {
            return;
        }
        // check if buff expired; if so reset the stacks
        if !sim.mod_active(idx, "primordial") {
            s.set(0);
        }
        // every 0.3s
        sim.add_status(idx, "primordial-jade-spear-icd", 18, true);
        if s.get() < 7 {
            s.set(s.get() + 1);
        }
        // refresh mod
        let v = s.get() as f64;
        let sc = s.clone();
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[ATKP] = v * per_stack;
            if sc.get() == 7 {
                st[DMG_P] = dmg_at_max;
            }
            Some(st)
        });
        sim.add_stat_mod(idx, "primordial", 6 * 60, true, NO_STAT, false, amount, None);
    });
}

/// Go `engine/internal/weapons/claymore/redhorn/redhorn.go`.
fn redhorn_stone_thresher(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32, char_key: &str) {
    let def_boost = 0.21 + 0.07 * refine as f64;
    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[DEFP] = def_boost;
        Some(st)
    });
    sim.add_stat_mod(
        idx,
        "redhorn-stonethrasher-def-boost",
        -1,
        false,
        NO_STAT,
        false,
        amount,
        None,
    );

    let naca_boost = 0.3 + 0.1 * refine as f64;
    let sub_key = format!("redhorn-{}", char_key);
    sim.subscribe_enemy_hit(&sub_key, move |sim, _e, atk| {
        if atk.info.actor_index != idx {
            return;
        }
        if atk.info.attack_tag != tag::NORMAL && atk.info.attack_tag != tag::EXTRA {
            return;
        }
        let base_dmg_add = crate::common::total_def(sim, idx) * naca_boost;
        atk.info.flat_dmg += base_dmg_add;
        if sim.debug {
            let e = sim.log_new("pre_damage_mods", idx as i32, "Redhorn proc dmg add");
            sim.log_w(e, "base_added_dmg", base_dmg_add);
        }
    });
}

/// Go `engine/internal/weapons/claymore/masterkey/masterkey.go`.
fn master_key(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32, char_key: &str) {
    let em_buff = 45.0 + 15.0 * refine as f64;
    let sub_key = format!("masterkey-{}", char_key);
    for &ev in REACTION_EVENTS.iter() {
        sim.subscribe(ev, &sub_key, move |sim, ev| {
            let Some(actor) = reaction_actor(ev) else {
                return;
            };
            if actor != idx {
                return;
            }
            let amount: StatFn = Box::new(move |s, _| {
                let mut st = new_stats();
                st[EM] = if s.get_moonsign_level() >= 2 {
                    em_buff * 2.0
                } else {
                    em_buff
                };
                Some(st)
            });
            sim.add_stat_mod(idx, "masterkey-em", 12 * 60, true, EM, false, amount, None);
        });
    }
}

/// Go `engine/internal/weapons/bow/messenger/messenger.go`.
///
/// Core gap: the Rust `Event::EnemyDamage` carries no `hit_weak_point` (Go
/// messenger.go reads `atk.Info.HitWeakPoint` on OnEnemyDamage), so the flag is
/// recorded from the last applied attack via `subscribe_apply_attack`.
fn messenger(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32, char_key: &str) {
    let dmg = 0.75 + refine as f64 * 0.25;
    let last_wp = Rc::new(Cell::new((0usize, false)));
    let wp = last_wp.clone();
    sim.subscribe_apply_attack("messenger-wp", move |_, _, atk| {
        wp.set((atk.info.actor_index, atk.info.hit_weak_point));
    });

    let sub_key = format!("messenger-{}", char_key);
    let wp = last_wp;
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let Event::EnemyDamage { enemy_key, actor, .. } = ev else {
            return;
        };
        // don't proc if dmg not from weapon holder
        if *actor != idx {
            return;
        }
        // don't proc if off-field
        if sim.active != idx {
            return;
        }
        // don't proc if not hitting weakspot
        let (wp_actor, weak) = wp.get();
        if wp_actor != *actor || !weak {
            return;
        }
        // don't proc if on icd
        if sim.mod_active(idx, "messenger-icd") {
            return;
        }
        // set icd
        sim.add_status(idx, "messenger-icd", 10 * 60, true); // 10s icd

        // queue single target proc
        let mut ai = AttackInfo::new(idx, "Messenger Proc", tag::NONE, Element::Physical);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Pierce;
        ai.durability = 100.0;
        ai.mult = dmg;
        ai.hit_weak_point = true; // ensure crit by marking it as hitting weakspot
        let pat = AttackPattern::single_target(*enemy_key);
        sim.queue_attack(ai, pat, 0, 1, Vec::new());
    });
}

/// Go `engine/internal/weapons/catalyst/emeraldorb/emeraldorb.go`.
fn emerald_orb(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32, char_key: &str) {
    let atkp = 0.15 + refine as f64 * 0.05;
    let sub_key = format!("emeraldorb-{}", char_key);
    for ev in [
        EV_VAPORIZE,
        EV_ELECTROCHARGED,
        EV_LUNAR_CHARGED,
        EV_FROZEN,
        EV_SWIRL_HYDRO,
        EV_BLOOM,
        EV_LUNAR_BLOOM,
    ] {
        sim.subscribe(ev, &sub_key, move |sim, ev| {
            let Some(actor) = reaction_actor(ev) else {
                return;
            };
            // don't proc if dmg not from weapon holder
            if actor != idx {
                return;
            }
            // don't proc if off-field
            if sim.active != idx {
                return;
            }
            // add buff
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[ATKP] = atkp;
                Some(st)
            });
            sim.add_stat_mod(idx, "emeraldorb", 720, true, NO_STAT, false, amount, None);
        });
    }
}

/// Go `engine/internal/weapons/catalyst/hakushin/hakushin.go`.
///
/// Go's OnStellarConduct and OnHyperbloom subscriptions have no Rust counterpart
/// (no stellar conduct / hyperbloom events in this engine) and are not ported.
fn hakushin_ring(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32, char_key: &str) {
    let sub_key = format!("hakushin-ring-{}", char_key);
    let pairs: [(usize, Element, &'static str); 8] = [
        (EV_CRYSTALLIZE_ELECTRO, Element::Geo, "hr-crystallize"),
        (EV_SWIRL_ELECTRO, Element::Anemo, "hr-swirl"),
        (EV_ELECTROCHARGED, Element::Hydro, "hr-ec"),
        (EV_LUNAR_CHARGED, Element::Hydro, "hr-lc"),
        (EV_OVERLOAD, Element::Pyro, "hr-ol"),
        (EV_SUPERCONDUCT, Element::Cryo, "hr-sc"),
        (EV_QUICKEN, Element::Dendro, "hr-quick"),
        (EV_AGGRAVATE, Element::Dendro, "hr-agg"),
    ];
    for (ev, other_ele, trigger) in pairs {
        sim.subscribe(ev, &sub_key, move |sim, ev| {
            hakushin_proc(sim, idx, refine, ev, other_ele, trigger);
        });
    }
}

fn hakushin_proc(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    refine: i32,
    ev: &Event,
    other_ele: Element,
    trigger: &'static str,
) {
    let Some(actor) = reaction_actor(ev) else {
        return;
    };
    if sim.active != idx {
        return;
    }
    if actor != idx {
        return;
    }

    let dmg = 0.075 + refine as f64 * 0.025;
    let mut icd_eles: Vec<Element> = Vec::new();
    for i in 0..sim.chars.len() {
        let char_ele = sim.chars[i].element;
        if char_ele != Element::Electro && char_ele != other_ele {
            continue;
        }
        // set icd after loop
        let icd_key = format!("hakushin-{}-icd", char_ele.name());
        if sim.mod_active(idx, &icd_key) {
            continue;
        }
        if !icd_eles.contains(&char_ele) {
            icd_eles.push(char_ele);
        }

        let stat = char_ele.dmg_stat();
        let buff_key = format!("hakushin-{}-buff", char_ele.name());
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[stat] = dmg;
            Some(st)
        });
        sim.add_stat_mod(i, &buff_key, 6 * 60, true, stat, false, amount, None);
    }

    for ele in icd_eles.iter() {
        let icd_key = format!("hakushin-{}-icd", ele.name());
        sim.add_status(idx, &icd_key, 60, true);
    }
    if sim.debug && !icd_eles.is_empty() {
        let e = sim.log_new("weapon", idx as i32, "hakushin proc'd");
        sim.log_w(e, "trigger", trigger.to_string());
        sim.log_w(e, "expiring (without hitlag)", sim.f + 6 * 60);
    }
}

/// Go `engine/internal/weapons/sword/haran/haran.go`.
fn haran_geppaku_futsu(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32, _char_key: &str) {
    let base = 0.09 + refine as f64 * 0.03;
    let mut m_haran = new_stats();
    m_haran[PYRO_P] = base;
    m_haran[HYDRO_P] = base;
    m_haran[CRYO_P] = base;
    m_haran[ELECTRO_P] = base;
    m_haran[ANEMO_P] = base;
    m_haran[GEO_P] = base;
    m_haran[DENDRO_P] = base;
    let amount: StatFn = Box::new(move |_, _| Some(m_haran));
    sim.add_stat_mod(idx, "haran-ele-bonus", -1, false, NO_STAT, false, amount, None);

    let stacks = Rc::new(Cell::new(0i32));
    let sub_key = format!("wavespike-{}", sim.chars[idx].key);
    let s = stacks.clone();
    sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
        if sim.active != idx {
            // once every 0.3s
            if sim.mod_active(idx, "haran-icd") {
                return;
            }
            // add stacks
            let v = (s.get() + 1).min(2); // max 2 stacks
            s.set(v);
            if sim.debug {
                let e = sim.log_new("weapon", idx as i32, "Haran gained a wavespike stack");
                sim.log_w(e, "stack", v);
            }
            sim.add_status(idx, "haran-icd", 18, true);
        } else if s.get() > 0 {
            let consumed = s.get();
            let dmgp = (0.15 + refine as f64 * 0.05) * consumed as f64;
            let amount: AttackFn = Box::new(move |_, _, info, _, _| {
                if info.attack_tag != tag::NORMAL {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = dmgp;
                Some(st)
            });
            sim.add_attack_mod(idx, "ripping-upheaval", 480, true, amount);
            s.set(0);
        }
    });
}

/// Go `engine/internal/weapons/catalyst/blackmarrowlantern/blackmarrowlantern.go`.
///
/// Bloom DMG is increased by 48%, and Lunar-Bloom DMG is increased by 12%.
/// Moonsign: Ascendant Gleam: Lunar-Bloom DMG is increased by an additional 12%.
fn blackmarrow_lantern(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32) {
    let buff = 0.09 + 0.03 * refine as f64;
    let amount: ReactFn = Box::new(move |s, _, ai| {
        match ai.attack_tag {
            tag::BLOOM => buff * 4.0,
            tag::DIRECT_LUNAR_BLOOM => {
                if s.get_moonsign_level() >= 2 {
                    buff * 2.0
                } else {
                    buff
                }
            }
            _ => 0.0,
        }
    });
    sim.add_react_bonus_mod(idx, "blackmarrow-lantern", -1, false, amount);
}

/// Go `engine/internal/weapons/spear/bloodsoakedruins/bloodsoakedruins.go`.
fn bloodsoaked_ruins(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32, char_key: &str) {
    let energy_restore = 11.0 + refine as f64;
    let lc_bonus = 0.24 + refine as f64 * 0.12;
    let crit_dmg = 0.21 + refine as f64 * 0.07;

    let sub_key = format!("bloodsoakedruins-burst-{}", char_key);
    sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
        if sim.active != idx {
            return;
        }
        let amount: ReactFn = Box::new(move |_, _, ai| {
            if ai.attack_tag != tag::REACTION_LUNAR_CHARGE
                && ai.attack_tag != tag::DIRECT_LUNAR_CHARGED
            {
                return 0.0;
            }
            lc_bonus
        });
        sim.add_react_bonus_mod(idx, "bloodsoakedruins-lc", 210, true, amount);
    });

    let sub_key = format!("bloodsoakedruins-lunarcharged-{}", char_key);
    sim.subscribe(EV_LUNAR_CHARGED, &sub_key, move |sim, ev| {
        let Event::LunarCharged { actor, .. } = ev else {
            return;
        };
        if sim.active != idx {
            return;
        }
        if *actor != idx {
            return;
        }
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[CD] = crit_dmg;
            Some(st)
        });
        sim.add_stat_mod(idx, "bloodsoakedruins-cd", 6 * 60, true, CD, false, amount, None);

        if sim.mod_active(idx, "bloodsoakedruins-energy-icd") {
            return;
        }
        sim.add_status(idx, "bloodsoakedruins-energy-icd", 14 * 60, true);
        sim.add_energy(idx, "bloodsoakedruins", energy_restore);
    });
}

/// Go `engine/internal/weapons/common/royal.go`.
fn royal(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32) {
    let stacks = Rc::new(Cell::new(0i32));
    let rate = 0.06 + refine as f64 * 0.02;
    let s = stacks.clone();
    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[CR] = s.get() as f64 * rate;
        Some(st)
    });
    sim.add_stat_mod(idx, "royal", -1, false, NO_STAT, false, amount, None);

    let sub_key = format!("royal-{}", sim.chars[idx].key);
    let s = stacks;
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let Event::EnemyDamage { actor, dmg, crit, .. } = ev else {
            return;
        };
        if *dmg == 0.0 || *actor != idx {
            return;
        }
        if *crit {
            s.set(0);
        } else if !sim.mod_active(idx, "royal-icd") {
            let v = (s.get() + 1).min(5);
            s.set(v);
            sim.add_status(idx, "royal-icd", 18, true);
            if sim.debug {
                let e = sim.log_new("weapon", idx as i32, "royal stacked");
                sim.log_w(e, "stacks", v);
            }
        }
    });
}

/// Go `engine/internal/weapons/bow/astralvulturescrimsonplumage/astralvulturescrimsonplumage.go`.
///
/// Go's OnStellarSwirl subscription has no Rust counterpart (no stellar swirl
/// event in this engine) and is not ported.
fn astral_vultures_crimson_plumage(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    refine: i32,
    char_key: &str,
) {
    let r = refine as f64;
    let atkp = 0.06 * r + 0.18;
    let sub_key = format!("astralvulturescrimsonplumage-swirl-{}", char_key);
    for ev in [EV_SWIRL_HYDRO, EV_SWIRL_CRYO, EV_SWIRL_ELECTRO, EV_SWIRL_PYRO] {
        sim.subscribe(ev, &sub_key, move |sim, ev| {
            let Some(actor) = reaction_actor(ev) else {
                return;
            };
            if actor != idx {
                return;
            }
            if sim.active != idx {
                return;
            }
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[ATKP] = atkp;
                Some(st)
            });
            sim.add_stat_mod(
                idx,
                "astralvulturescrimsonplumage-atkp",
                12 * 60,
                true,
                ATKP,
                false,
                amount,
                None,
            );
        });
    }

    // Init: per-element-count dmg bonus on charged attacks and bursts
    let mut counter = 0;
    for c in sim.chars.iter() {
        if c.element != sim.chars[idx].element {
            counter += 1;
        }
    }
    if counter == 0 {
        return;
    }
    let mut dmg = 0.025 * r + 0.075;
    if counter >= 2 {
        dmg *= 2.4;
    }
    let amount: AttackFn = Box::new(move |_, _, info, _, _| {
        let mult = match info.attack_tag {
            tag::EXTRA => dmg * 2.0,
            tag::ELEMENTAL_BURST => dmg,
            _ => return None,
        };
        let mut st = new_stats();
        st[DMG_P] = mult;
        Some(st)
    });
    sim.add_attack_mod(
        idx,
        "astralvulturescrimsonplumage-dmg",
        -1,
        false,
        amount,
    );
}

/// Go `engine/internal/weapons/catalyst/starsealed/starsealed.go`.
///
/// The `starsealed-ssc-cd` attack mod needs a stellar-conduct hit and the
/// holder's `polestar-field` status; neither is reachable in this engine
/// (no stellar conduct), so that branch can never fire here.
fn starsealed_edict(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32, char_key: &str) {
    use std::cell::Cell;
    let multiplier = 0.75 + 0.25 * refine as f64;
    let crit_dmg = 0.24 * multiplier;
    let skill_em = 48.0 * multiplier;
    let stack_em = 24.0 * multiplier;
    let stack_ssc_cd = 0.12 * multiplier;

    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[CD] = crit_dmg;
        Some(st)
    });
    sim.add_stat_mod(idx, "starsealed-cd", -1, false, NO_STAT, false, amount, None);

    let stacks = Rc::new(Cell::new(0i32));
    let sub_key = format!("starsealed-on-skill-{}", char_key);
    let s = stacks.clone();
    sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
        // don't proc if someone else used a skill
        if sim.active != idx {
            return;
        }
        // clear stacks
        s.set(0);
        // readds the buff if already active - refreshes it
        let sc = s.clone();
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[EM] = skill_em + stack_em * sc.get() as f64;
            Some(st)
        });
        sim.add_stat_mod(idx, "starsealed-em-buff", 20 * 60, true, NO_STAT, false, amount, None);
    });

    let sub_key = format!("starsealed-reaction-{}", char_key);
    for &ev in REACTION_EVENTS.iter() {
        let s = stacks.clone();
        sim.subscribe(ev, &sub_key, move |sim, ev| {
            if reaction_actor(ev).is_none() {
                return;
            }
            // no stacks if the buff is not active
            if !sim.mod_active(idx, "starsealed-em-buff") {
                return;
            }
            // adds stack on team reaction, max 3 stacks
            if s.get() < 3 {
                s.set(s.get() + 1);
            }
        });
    }

    // adds the stacking SSC crit dmg
    let s = stacks;
    let amount: AttackFn = Box::new(move |sim, _, info, _, _| {
        if !sim.mod_active(idx, "starsealed-em-buff") {
            return None;
        }
        if !sim.mod_active(idx, "polestar-field") {
            return None;
        }
        if info.attack_tag != tag::DIRECT_STELLAR_CONDUCT {
            return None;
        }
        if s.get() == 0 {
            return None;
        }
        let mut st = new_stats();
        st[CD] = stack_ssc_cd * s.get() as f64;
        Some(st)
    });
    sim.add_attack_mod(idx, "starsealed-ssc-cd", -1, true, amount);
}

/// Go `engine/internal/weapons/catalyst/surfsup/surfsup.go`.
fn surfs_up(sim: &mut axis_core::sim::Sim, idx: usize, refine: i32, char_key: &str) {
    let dmg_per_stack = 0.09 + refine as f64 * 0.03;

    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[HPP] = 0.15 + refine as f64 * 0.05;
        Some(st)
    });
    sim.add_stat_mod(idx, "surfs-up-hp%", -1, false, HPP, false, amount, None);

    let stacks = Rc::new(Cell::new(0i32));
    let sub_key = format!("surfs-up-skill-{}", char_key);
    let s = stacks.clone();
    sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
        if sim.active != idx {
            return;
        }
        if sim.mod_active(idx, "surfs-up-icd") {
            return;
        }

        sim.add_status(idx, "surfs-up-icd", 15 * 60, true);
        s.set(4);

        let sc = s.clone();
        let amount: AttackFn = Box::new(move |_, _, info, _, _| {
            if info.attack_tag != tag::NORMAL {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = dmg_per_stack * (sc.get()).min(4) as f64;
            Some(st)
        });
        sim.add_attack_mod(idx, "surfs-up-buff", 14 * 60, true, amount);
    });

    // Gain stack on vape
    let sub_key = format!("surfs-up-vape-{}", char_key);
    let s = stacks.clone();
    sim.subscribe(EV_VAPORIZE, &sub_key, move |sim, ev| {
        let Some(actor) = reaction_actor(ev) else {
            return;
        };
        if actor != idx {
            return;
        }
        if sim.active != idx {
            return;
        }

        if !sim.mod_active(idx, "surfs-up-buff") {
            return;
        }
        if sim.mod_active(idx, "surfs-up-stack-gain-icd") {
            return;
        }

        if s.get() < 5 {
            // limit to 5 so it can carry over when NA hits
            s.set(s.get() + 1);
        }
        if s.get() == 5 {
            let sc = s.clone();
            sim.queue_char_task(
                idx,
                Box::new(move |_sim| sc.set(4)),
                30, // .5 * 60
            );
        }

        if sim.debug {
            let e = sim.log_new("weapon", idx as i32, "Surf's Up gained stack");
            let _ = e;
        }
        sim.add_status(idx, "surfs-up-stack-gain-icd", 90, true); // 1.5 * 60
    });

    // Lose stack on NA
    let sub_key = format!("surfs-up-dmg-{}", char_key);
    let s = stacks;
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let Event::EnemyDamage { actor, attack_tag, .. } = ev else {
            return;
        };
        if *actor != idx {
            return;
        }
        if *attack_tag != tag::NORMAL {
            return;
        }
        if sim.active != idx {
            return;
        }
        if !sim.mod_active(idx, "surfs-up-buff") {
            return;
        }
        if sim.mod_active(idx, "surfs-up-stack-loss-icd") {
            return;
        }
        if s.get() > 0 {
            s.set(s.get() - 1);
        }
        if sim.debug {
            let e = sim.log_new("weapon", idx as i32, "Surf's Up lost stack");
            let _ = e;
        }
        sim.add_status(idx, "surfs-up-stack-loss-icd", 90, true); // 1.5 * 60
    });
}
