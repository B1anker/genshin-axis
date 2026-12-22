//! Weapon passives, batch 16.
//!
//! Weapons: angelosheptades bladeofatonement everlastingmoonglow ferrousshadow footprintoftherainbow frostbreath hymnofthemaelstrom luxurioussealord prototypecrescent rangegauge reliquaryoftruth sequenceofsolitude waveridingwhirl
//!
//! `init` returns whether `key` belongs to this batch; stat-stick weapons without a
//! passive (Go `common.NewNoEffect()`) have no entry.
use std::cell::Cell;
use std::rc::Rc;

use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

pub fn init(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    key: &str,
    refine: i32,
    params: &std::collections::HashMap<String, i32>,
) -> bool {
    let _ = params;
    let r = refine as f64;
    let holder_key = sim.chars[idx].key.clone();
    match key {
        "angelosheptades" => {
            let atkp = 0.09 + r * 0.03;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[ATKP] = atkp;
                Some(st)
            });
            sim.add_stat_mod(idx, "angelos-heptades-atk", -1, false, ATKP, false, amount, None);
            let buff_src = Rc::new(Cell::new(-1i32));
            let buff_amt = Rc::new(Cell::new(0.0f64));
            for ci in 0..sim.chars.len() {
                let ba = buff_amt.clone();
                let amount: AttackFn = Box::new(move |sim, ci, _info, _tk, _ie| {
                    if !sim.mod_active(idx, "angelos-heptades-buff") {
                        return None;
                    }
                    let mut dmgp = ba.get();
                    if ci != sim.active {
                        if !crate::hexerei_enabled(&sim.chars[ci].key, &sim.chars[ci].params) {
                            return None;
                        }
                        dmgp *= 0.5;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = dmgp;
                    Some(st)
                });
                sim.add_attack_mod(ci, "pathfinders-light", -1, false, amount);
            }
            let energy_amount = 13.0 + r;
            let sub_key = format!("angelos-heptades-shielded-{holder_key}");
            let bs = buff_src.clone();
            let ba = buff_amt.clone();
            sim.subscribe(EV_SHIELDED, &sub_key, move |sim, ev| {
                let Event::Shielded { typ, .. } = ev else { return };
                // Go checks `shd.ShieldOwner() != char.Index()`; the Rust event carries
                // only the shield type, so look the fresh shield up by type.
                let owned = sim.shield_of_type(*typ).map(|s| s.owner == idx).unwrap_or(false);
                if !owned {
                    return;
                }
                let src = sim.f;
                bs.set(src);
                sim.add_status(idx, "angelos-heptades-buff", 20 * 60, true);
                angelos_update_buff(sim, idx, r, src, &bs, &ba);
                if sim.mod_active(idx, "angelos-heptades-energy-icd") {
                    return;
                }
                sim.add_status(idx, "angelos-heptades-energy-icd", 14 * 60, true);
                sim.add_energy(idx, "angelos-heptades-energy", energy_amount);
            });
            true
        }
        "bladeofatonement" => {
            let em_buff = 48.0 + r * 16.0;
            let sub_key = format!("blade-of-atonement-on-reaction-{holder_key}");
            for ev in [
                EV_OVERLOAD, EV_SUPERCONDUCT, EV_MELT, EV_VAPORIZE, EV_FROZEN, EV_ELECTROCHARGED,
                EV_SWIRL_HYDRO, EV_SWIRL_CRYO, EV_SWIRL_ELECTRO, EV_SWIRL_PYRO,
                EV_CRYSTALLIZE_HYDRO, EV_CRYSTALLIZE_CRYO, EV_CRYSTALLIZE_ELECTRO, EV_CRYSTALLIZE_PYRO,
                EV_AGGRAVATE, EV_SPREAD, EV_QUICKEN, EV_BLOOM, EV_BURNING, EV_LUNAR_CHARGED,
                EV_LUNAR_BLOOM, EV_LUNAR_CRYSTALLIZE, EV_SHATTER,
            ] {
                blade_on_reaction(sim, ev, idx, em_buff, &sub_key);
            }
            // Go also subscribes OnStellarConduct / OnStellarSwirl (ATK% branch); the Rust
            // core has no stellar-swirl events yet, so that branch stays unported.
            true
        }
        "everlastingmoonglow" => {
            let mheal = 0.075 + r * 0.025;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[HEAL] = mheal;
                Some(st)
            });
            sim.add_stat_mod(idx, "moonglow-heal-bonus", -1, false, NO_STAT, false, amount, None);
            let nabuff = 0.005 + r * 0.005;
            let sub_key = format!("moonglow-nabuff-{holder_key}");
            sim.subscribe_enemy_hit(&sub_key, move |sim, _enemy, ae| {
                if ae.info.actor_index != idx {
                    return;
                }
                if ae.info.attack_tag != tag::NORMAL {
                    return;
                }
                ae.info.flat_dmg += sim.char_max_hp(idx) * nabuff;
            });
            let sub_key = format!("moonglow-onburst-{holder_key}");
            sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                sim.add_status(idx, "moonglow-postburst", 720, true);
            });
            let sub_key = format!("moonglow-energy-{holder_key}");
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage { actor, attack_tag, .. } = ev else { return };
                if *actor != idx {
                    return;
                }
                if *attack_tag != tag::NORMAL {
                    return;
                }
                if !sim.mod_active(idx, "moonglow-postburst") || sim.mod_active(idx, "moonglow-energy-icd") {
                    return;
                }
                sim.add_energy(idx, "moonglow", 0.6);
                sim.add_status(idx, "moonglow-energy-icd", 6, true);
            });
            true
        }
        "ferrousshadow" => {
            let dmgp = 0.25 + r * 0.05;
            let hp_check = 0.65 + r * 0.05;
            let amount: AttackFn = Box::new(move |sim, ci, info, _tk, _ie| {
                if info.attack_tag != tag::EXTRA {
                    return None;
                }
                if sim.chars[ci].hp_ratio > hp_check {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = dmgp;
                Some(st)
            });
            sim.add_attack_mod(idx, "ferrousshadow", -1, false, amount);
            true
        }
        "footprintoftherainbow" => {
            let mdef = 0.12 + r * 0.04;
            let sub_key = format!("footprint-{holder_key}");
            sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[DEFP] = mdef;
                    Some(st)
                });
                sim.add_stat_mod(idx, "footprint-def", 15 * 60, true, DEFP, false, amount, None);
            });
            true
        }
        "frostbreath" => {
            let atkp = 0.15 + r * 0.05;
            let energy = 4.5 + r * 1.5;
            let sub_key = format!("frostbreath-on-hydro-or-cryo-reaction-{holder_key}");
            for ev in [
                EV_MELT, EV_FROZEN, EV_SHATTER, EV_SUPERCONDUCT, EV_SWIRL_CRYO, EV_SWIRL_HYDRO,
                EV_CRYSTALLIZE_CRYO, EV_CRYSTALLIZE_HYDRO, EV_VAPORIZE, EV_ELECTROCHARGED,
                EV_BLOOM, EV_LUNAR_CHARGED, EV_LUNAR_BLOOM, EV_LUNAR_CRYSTALLIZE,
            ] {
                frost_on_reaction(sim, ev, idx, atkp, energy, &sub_key);
            }
            // Go also subscribes OnStellarConduct / OnStellarSwirl; no Rust events yet.
            true
        }
        "hymnofthemaelstrom" => {
            let stacks = Rc::new(Cell::new(0i32));
            let atkp_scaling = (0.003 + r * 0.001) / 1000.0;
            let max_atkp_per_stack = 0.06 + r * 0.02;
            for ci in 0..sim.chars.len() {
                let st_c = stacks.clone();
                let amount: StatFn = Box::new(move |sim, ci| {
                    if sim.active != ci {
                        return None;
                    }
                    if !sim.mod_active(idx, "maelstrom-buff") {
                        return None;
                    }
                    let scaling_hp = (sim.char_max_hp(idx) - 40000.0).max(0.0);
                    let mut atkp = (atkp_scaling * scaling_hp).min(max_atkp_per_stack) * st_c.get() as f64;
                    if sim.mod_active(idx, "maelstrom-bonus") {
                        atkp *= 1.75;
                    }
                    let mut st = new_stats();
                    st[ATKP] = atkp;
                    Some(st)
                });
                sim.add_stat_mod(ci, "maelstrom-atkp-bonus", -1, false, ATKP, false, amount, None);
            }
            let mheal = 0.03 + r * 0.01;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[HEAL] = mheal;
                Some(st)
            });
            sim.add_stat_mod(idx, "maelstrom-heal-bonus", -1, false, NO_STAT, false, amount, None);
            let mhpp = 0.03 + r * 0.01;
            let sub_key = format!("maelstrom-heal-{holder_key}");
            let st_c = stacks.clone();
            sim.subscribe(EV_HEAL, &sub_key, move |sim, ev| {
                let Event::Heal { caller, .. } = ev else { return };
                if *caller != idx {
                    return;
                }
                if !sim.mod_active(idx, "maelstrom-buff") {
                    st_c.set(0);
                }
                if st_c.get() < 3 {
                    st_c.set(st_c.get() + 1);
                }
                let st_q = st_c.clone();
                let amount: StatFn = Box::new(move |sim, _| {
                    let mut val = mhpp * st_q.get() as f64;
                    if sim.mod_active(idx, "maelstrom-bonus") {
                        val *= 1.75;
                    }
                    let mut st = new_stats();
                    st[HPP] = val;
                    Some(st)
                });
                sim.add_stat_mod(idx, "maelstrom-buff", 10 * 60, true, HPP, false, amount, None);
            });
            let sub_key = format!("maelstrom-bonus-hook-{holder_key}");
            sim.subscribe(EV_FROZEN, &sub_key, move |sim, _ev| {
                sim.add_status(idx, "maelstrom-bonus", 5 * 60, true);
            });
            // Go also subscribes OnStellarSwirl to the same bonus hook; no Rust event yet.
            true
        }
        "luxurioussealord" => {
            let burst_dmg = 0.09 + r * 0.03;
            let amount: AttackFn = Box::new(move |_sim, _ci, info, _tk, _ie| {
                if info.attack_tag == tag::ELEMENTAL_BURST {
                    let mut st = new_stats();
                    st[DMG_P] = burst_dmg;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "luxurious-sea-lord", -1, false, amount);
            let tuna = 0.75 + r * 0.25;
            let sub_key = format!("sealord-{holder_key}");
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage { enemy, actor, attack_tag, .. } = ev else { return };
                if *actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                if sim.mod_active(idx, "sealord-icd") {
                    return;
                }
                if *attack_tag != tag::ELEMENTAL_BURST {
                    return;
                }
                sim.add_status(idx, "sealord-icd", 900, true);
                let mut ai = AttackInfo::new(idx, "Luxurious Sea-Lord Proc", tag::WEAPON_SKILL, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 100.0;
                ai.mult = tuna;
                let pat = sim.pat_circle_on_enemy(*enemy, 3.0);
                sim.queue_attack(ai, pat, 0, 1, Vec::new());
            });
            true
        }
        "prototypecrescent" => {
            let atkp = 0.27 + r * 0.09;
            // Go reads atk.Info.HitWeakPoint on OnEnemyDamage, but Event::EnemyDamage does
            // not carry the weak-point flag; stash it from the enemy-hit hook instead (the
            // hook and the damage task run back-to-back for the same hit and frame).
            let stash = Rc::new(Cell::new((0i32, usize::MAX, false)));
            let sub_key = format!("prototype-crescent-{holder_key}");
            let st_hook = stash.clone();
            sim.subscribe_enemy_hit(&sub_key, move |sim, enemy, ae| {
                st_hook.set((sim.f, enemy, ae.info.actor_index == idx && ae.info.hit_weak_point));
            });
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage { enemy, .. } = ev else { return };
                let (hf, he, hw) = stash.get();
                if hf != sim.f || he != *enemy || !hw {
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
                sim.add_stat_mod(idx, "prototype-crescent", 60 * 10, true, NO_STAT, false, amount, None);
            });
            true
        }
        "rangegauge" => {
            let stacks = Rc::new(Cell::new(0i32));
            let sub_key = format!("range-gauge-heal-{holder_key}");
            let st_c = stacks.clone();
            sim.subscribe(EV_HEAL, &sub_key, move |sim, ev| {
                let Event::Heal { caller, target, amount, .. } = ev else { return };
                if *caller != idx && *target != idx {
                    return;
                }
                if *amount <= 0.0 {
                    return;
                }
                if !sim.mod_active(idx, "range-gauge-symbol") {
                    st_c.set(0);
                }
                if st_c.get() < 3 {
                    st_c.set(st_c.get() + 1);
                }
                sim.add_status(idx, "range-gauge-symbol", 30 * 60, true);
            });
            let base_ele = 0.055 + 0.015 * r;
            let atk = 0.02 + 0.01 * r;
            let sub_key = format!("range-gauge-struggle-{holder_key}");
            sim.subscribe(EV_BURST, &sub_key, rangegauge_struggle_fn(idx, stacks.clone(), atk, base_ele));
            sim.subscribe(EV_SKILL, &sub_key, rangegauge_struggle_fn(idx, stacks, atk, base_ele));
            true
        }
        "reliquaryoftruth" => {
            let cr = 0.06 + 0.02 * r;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[CR] = cr;
                Some(st)
            });
            sim.add_stat_mod(idx, "reliquary-cr", -1, false, NO_STAT, false, amount, None);
            let em_buff = 60.0 + 20.0 * r;
            let sub_key = format!("reliquary-secretoflies-{holder_key}");
            sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                let amount: StatFn = Box::new(move |sim, _| {
                    let mut val = em_buff;
                    if sim.mod_active(idx, "reliquary-moonoftruth") {
                        val = em_buff * 1.5;
                    }
                    let mut st = new_stats();
                    st[EM] = val;
                    Some(st)
                });
                sim.add_stat_mod(idx, "reliquary-secretoflies", 12 * 60, true, EM, false, amount, None);
            });
            let cd_buff = 0.18 + 0.06 * r;
            let sub_key = format!("reliquary-moonoftruth-{holder_key}");
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage { actor, attack_tag, .. } = ev else { return };
                if *actor != idx {
                    return;
                }
                if *attack_tag != tag::DIRECT_LUNAR_BLOOM {
                    return;
                }
                let amount: StatFn = Box::new(move |sim, _| {
                    let mut val = cd_buff;
                    if sim.mod_active(idx, "reliquary-secretoflies") {
                        val = cd_buff * 1.5;
                    }
                    let mut st = new_stats();
                    st[CD] = val;
                    Some(st)
                });
                sim.add_stat_mod(idx, "reliquary-moonoftruth", 4 * 60, true, CD, false, amount, None);
            });
            true
        }
        "sequenceofsolitude" => {
            let hp = 0.3 + r * 0.1;
            let sub_key = format!("solitude-{holder_key}");
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage { enemy, actor, .. } = ev else { return };
                if *actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                if sim.mod_active(idx, "sequence-of-solitude-icd") {
                    return;
                }
                sim.add_status(idx, "sequence-of-solitude-icd", 15 * 60, true);
                let mut ai = AttackInfo::new(idx, "Sequence of Solitude Proc", tag::WEAPON_SKILL, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 100.0;
                ai.flat_dmg = sim.char_max_hp(idx) * hp;
                let pat = sim.pat_circle_on_enemy(*enemy, 3.0);
                sim.queue_attack(ai, pat, 0, 1, Vec::new());
            });
            true
        }
        "waveridingwhirl" => {
            let m = Rc::new(Cell::new(0.0f64));
            let sub_key = format!("waveridingwhirl-{holder_key}");
            let m_init = m.clone();
            sim.subscribe(EV_INITIALIZE, &sub_key, move |sim, _ev| {
                let mut stacks = 0;
                for c in &sim.chars {
                    if c.element == Element::Hydro {
                        stacks += 1;
                    }
                }
                m_init.set((0.15 + 0.05 * r) + (0.09 + 0.03 * r) * (2.min(stacks) as f64));
            });
            let sub_key = format!("waveridingwhirl-skill-{holder_key}");
            sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                if sim.mod_active(idx, "waveridingwhirl-icd") {
                    return;
                }
                sim.add_status(idx, "waveridingwhirl-icd", 15 * 60, true);
                let m_v = m.get();
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[HPP] = m_v;
                    Some(st)
                });
                sim.add_stat_mod(idx, "waveridingwhirl-buff", 10 * 60, true, HPP, false, amount, None);
            });
            true
        }
        _ => false,
    }
}

/// Go `w.updateBuff`: recompute Pathfinder's Light every 0.5s while the shield-time
/// snapshot is current and the holder buff is active (catalyst/angelosheptades.go:83).
fn angelos_update_buff(
    sim: &mut Sim,
    holder: usize,
    r: f64,
    src: i32,
    buff_src: &Rc<Cell<i32>>,
    buff_amt: &Rc<Cell<f64>>,
) {
    if buff_src.get() != src {
        return;
    }
    if !sim.mod_active(holder, "angelos-heptades-buff") {
        buff_amt.set(0.0);
        return;
    }
    let buff = 0.07 + r * 0.03;
    let buff_cap = 0.18 + r * 0.08;
    let base_atk = sim.non_extra_stat(holder, BASE_ATK);
    let atkp = sim.non_extra_stat(holder, ATKP);
    let atk_flat = sim.non_extra_stat(holder, ATK);
    let total_atk = base_atk * (1.0 + atkp) + atk_flat;
    buff_amt.set((total_atk / 1000.0 * buff).min(buff_cap));
    let bs = buff_src.clone();
    let ba = buff_amt.clone();
    sim.add_task(Box::new(move |sim| angelos_update_buff(sim, holder, r, src, &bs, &ba)), 30);
}

/// The `actor` carried by every Rust reaction event (Go reaction events pass the
/// triggering AttackEvent as args[1] and handlers read `atk.Info.ActorIndex`).
fn reaction_actor(ev: &Event) -> Option<usize> {
    match ev {
        Event::Overload { actor, .. }
        | Event::Superconduct { actor, .. }
        | Event::Melt { actor, .. }
        | Event::Vaporize { actor, .. }
        | Event::Frozen { actor, .. }
        | Event::ElectroCharged { actor, .. }
        | Event::Quicken { actor, .. }
        | Event::Bloom { actor, .. }
        | Event::LunarCharged { actor, .. }
        | Event::LunarBloom { actor, .. }
        | Event::LunarCrystallize { actor, .. }
        | Event::Swirl { actor, .. }
        | Event::Crystallize { actor, .. }
        | Event::Catalyze { actor, .. }
        | Event::Shatter { actor, .. }
        | Event::Burning { actor, .. } => Some(*actor),
        _ => None,
    }
}

fn blade_on_reaction(sim: &mut Sim, ev: usize, idx: usize, em_buff: f64, sub_key: &str) {
    sim.subscribe(ev, sub_key, move |sim, ev| {
        let Some(actor) = reaction_actor(ev) else { return };
        if actor != idx {
            return;
        }
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[EM] = em_buff;
            Some(st)
        });
        sim.add_stat_mod(idx, "blade-of-atonement-em", 12 * 60, true, EM, false, amount, None);
    });
}

fn frost_on_reaction(sim: &mut Sim, ev: usize, idx: usize, atkp: f64, energy: f64, sub_key: &str) {
    sim.subscribe(ev, sub_key, move |sim, ev| {
        if sim.mod_active(idx, "frostbreath-buff-icd") {
            return;
        }
        let Some(actor) = reaction_actor(ev) else { return };
        if actor != idx {
            return;
        }
        sim.add_status(idx, "frostbreath-buff-icd", 16 * 60, true);
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[ATKP] = atkp;
            Some(st)
        });
        sim.add_stat_mod(idx, "frostbreath-atk", 15 * 60, true, ATKP, false, amount, None);
        for ci in 0..sim.chars.len() {
            if sim.mod_active(ci, "frostbreath-energy-icd") {
                continue;
            }
            sim.add_status(ci, "frostbreath-energy-icd", 18, true);
            sim.add_energy(ci, "frostbreath-energy", energy);
        }
    });
}

fn rangegauge_struggle_fn(
    idx: usize,
    stacks: Rc<Cell<i32>>,
    atk: f64,
    base_ele: f64,
) -> impl FnMut(&mut Sim, &Event) {
    move |sim, _ev| {
        if !sim.mod_active(idx, "range-gauge-symbol") {
            return;
        }
        if sim.mod_active(idx, "range-gauge-icd") {
            return;
        }
        if sim.active != idx {
            return;
        }
        sim.add_status(idx, "range-gauge-icd", 15 * 60, true);
        let count = stacks.get();
        sim.delete_mod(idx, "range-gauge-symbol");
        stacks.set(0);
        let atk_v = atk * count as f64;
        let ele_v = base_ele * count as f64;
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[ATKP] = atk_v;
            let mut s = PYRO_P;
            while s <= DENDRO_P {
                st[s] = ele_v;
                s += 1;
            }
            Some(st)
        });
        sim.add_stat_mod(idx, "range-gauge", 10 * 60, true, NO_STAT, false, amount, None);
    }
}
