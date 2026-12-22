//! Weapon passives, batch 15.
//!
//! Weapons: bloodtaintedgreatsword cloudforged compoundbow dragonspinespear flowerwreathedfeathers kitaincrossspear polarstar rightfulreward skywardspine slingshot swordofnarzissenkreuz thebell tomeoftheeternalflow
//!
//! `init` returns whether `key` belongs to this batch; stat-stick weapons without a
//! passive (Go `common.NewNoEffect()`) have no entry.
use std::cell::Cell;
use std::rc::Rc;

use axis_core::action::AnimState;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::mechanics::{shield_type, Shield};
use axis_core::sim::*;
use axis_gcsl::attr::*;

/// Go `flowerwreathedfeathers.clearBuff` (bow/flowerwreathedfeathers/flowerwreathedfeathers.go:109).
fn flower_wreathed_clear_buff(
    sim: &mut Sim,
    idx: usize,
    src: i32,
    leave_src: &Rc<Cell<i32>>,
    stacks: &Rc<Cell<i32>>,
) {
    if leave_src.get() != src {
        return;
    }
    if sim.active == idx && sim.anim_state == AnimState::Aim {
        return;
    }
    stacks.set(0);
    if sim.debug {
        let e = sim.log_new("weapon", idx as i32, "flower-wreathed feathers cleared");
        sim.log_w(e, "stacks", stacks.get());
    }
}

/// Go `eternalflow.onChangeHP` (catalyst/eternalflow/eternalflow.go:96).
fn eternalflow_change_hp(
    sim: &mut Sim,
    idx: usize,
    buff: f64,
    refine: i32,
    stacks: &Rc<Cell<i32>>,
) {
    if sim.mod_active(idx, "eternalflow-icd") {
        return;
    }
    if !sim.mod_active(idx, "eternalflow-buff") {
        stacks.set(0);
    }
    if stacks.get() < 3 {
        stacks.set(stacks.get() + 1);
    }
    sim.add_status(idx, "eternalflow-icd", 18, true);
    let st_c = stacks.clone();
    let amount: AttackFn = Box::new(move |_, _, info, _, _| {
        if info.attack_tag == tag::EXTRA {
            let mut st = new_stats();
            st[DMG_P] = buff * st_c.get() as f64;
            Some(st)
        } else {
            None
        }
    });
    sim.add_attack_mod(idx, "eternalflow-buff", 4 * 60, true, amount);

    if stacks.get() == 3 && !sim.mod_active(idx, "eternalflow-energy-icd") {
        sim.add_energy(idx, "eternalflow-energy", 7.0 + refine as f64);
        sim.add_status(idx, "eternalflow-energy-icd", 12 * 60, true);
    }
}

/// Seed for the holder's starting HP, replicating `setup.rs` (Go `core.go:178-188`):
/// start HP is applied after kit init, so `char_max_hp` already includes this
/// weapon's HPP mod here.
fn eternalflow_start_hp(sim: &Sim, idx: usize) -> f64 {
    let start_hp = *sim.chars[idx].params.get("start_hp").unwrap_or(&-1);
    let start_ratio = *sim.chars[idx].params.get("start_hp%").unwrap_or(&-1);
    let max_hp = sim.char_max_hp(idx);
    let ratio = if start_hp > 0 && start_ratio > 0 {
        let new_hp = (start_ratio as f64 / 100.0).clamp(0.0, 1.0).mul_add(max_hp, start_hp as f64);
        (new_hp / max_hp).clamp(0.0, 1.0)
    } else if start_hp > 0 {
        (start_hp as f64 / max_hp).clamp(0.0, 1.0)
    } else if start_ratio > 0 {
        (start_ratio as f64 / 100.0).clamp(0.0, 1.0)
    } else {
        1.0
    };
    max_hp * ratio
}

pub fn init(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    key: &str,
    refine: i32,
    params: &std::collections::HashMap<String, i32>,
) -> bool {
    let r = refine as f64;
    match key {
        // claymore/bloodtainted/bloodtainted.go: DMG +12/15/18/21/24% (here 9+3r)
        // against opponents affected by Pyro or Electro.
        "bloodtaintedgreatsword" => {
            let dmg = 0.09 + r * 0.03;
            let amount: AttackFn = Box::new(move |sim, _ci, _info, target_key, is_enemy| {
                if !is_enemy {
                    return None;
                }
                let e = (target_key - 1) as usize;
                if sim.enemies[e].has_aura(Element::Pyro) || sim.enemies[e].has_aura(Element::Electro) {
                    let mut st = new_stats();
                    st[DMG_P] = dmg;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "bloodtaintedgreatsword", -1, false, amount);
        }
        // bow/cloudforged/cloudforged.go: losing energy grants EM (30+10r per stack,
        // max 2 stacks) for 18s; the buff refreshes and stacks reset when inactive.
        "cloudforged" => {
            let em = 30.0 + 10.0 * r;
            let stacks = Rc::new(Cell::new(0i32));
            let st_c = stacks.clone();
            let sub_key = format!("cloudforged-{}", sim.chars[idx].key);
            sim.subscribe(EV_ENERGY_CHANGE, &sub_key, move |sim, ev| {
                let Event::EnergyChange { char_idx, amount, .. } = ev else {
                    return;
                };
                if *char_idx != idx || *amount >= 0.0 {
                    return;
                }
                if !sim.mod_active(idx, "cloudforged-em") {
                    st_c.set(0);
                }
                if st_c.get() < 2 {
                    st_c.set(st_c.get() + 1);
                }
                let s = st_c.get() as f64;
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[EM] = em * s;
                    Some(st)
                });
                sim.add_stat_mod(idx, "cloudforged-em", 18 * 60, true, EM, false, amount, None);
            });
        }
        // bow/compound/compound.go: Normal/Charged hits grant ATK +4/5/6/7/8% (here
        // 3+1r) and Normal ATK SPD +1.2/1.5/1.8/2.1/2.4% (here 0.9+0.3r) per stack
        // for 6s, max 4 stacks, once every 0.3s.
        "compoundbow" => {
            let inc_atk = 0.03 + r * 0.01;
            let inc_spd = 0.009 + r * 0.003;
            let stacks = Rc::new(Cell::new(0i32));
            let st_c = stacks.clone();
            let sub_key = format!("compoundbow-{}", sim.chars[idx].key);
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
                if *attack_tag != tag::NORMAL && *attack_tag != tag::EXTRA {
                    return;
                }
                if sim.mod_active(idx, "compoundbow-icd") {
                    return;
                }
                if !sim.mod_active(idx, "compoundbow-stacks") {
                    st_c.set(0);
                }
                if st_c.get() < 4 {
                    st_c.set(st_c.get() + 1);
                }
                let s = st_c.get() as f64;
                sim.add_status(idx, "compoundbow-icd", 18, true);
                sim.add_status(idx, "compoundbow-stacks", 360, true);
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[ATKP] = inc_atk * s;
                    st[ATK_SPD] = inc_spd * s;
                    Some(st)
                });
                sim.add_stat_mod(idx, "compoundbow", 360, true, NO_STAT, false, amount, None);
            });
        }
        // spear/dragonspine/dragonspine.go: Normal/Charged hits have a 50+10r%
        // chance to deal 65+15r% ATK (160+40r% against Cryo/Frozen) in a small AoE,
        // once every 10s.
        "dragonspinespear" => {
            let atk = 0.65 + r * 0.15;
            let atkc = 1.6 + r * 0.4;
            let prob = 0.5 + r * 0.1;
            let sub_key = format!("dragonspine-{}", sim.chars[idx].key);
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage { enemy, actor, attack_tag, .. } = ev else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                if sim.mod_active(idx, "dragonspine-spear-icd") {
                    return;
                }
                if *attack_tag != tag::NORMAL && *attack_tag != tag::EXTRA {
                    return;
                }
                if sim.rng.float64() >= prob {
                    return;
                }
                sim.add_status(idx, "dragonspine-spear-icd", 600, true);
                let frozen = sim.enemies[*enemy].aura_dura(mod_key::FROZEN) > ZERO_DUR;
                let mut mult = atk;
                if frozen || sim.enemies[*enemy].has_aura(Element::Cryo) {
                    mult = atkc;
                }
                let mut ai = AttackInfo::new(idx, "Dragonspine Proc", tag::WEAPON_SKILL, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 100.0;
                ai.mult = mult;
                let pat = sim.pat_circle_on_enemy(*enemy, 3.0);
                sim.queue_attack(ai, pat, 0, 1, Vec::new());
            });
        }
        // bow/flowerwreathedfeathers/flowerwreathedfeathers.go: Charged Attack DMG
        // +4.5+1.5r% per stack (max 6) from aimed shots (once every 0.5s); stacks
        // clear 10s after leaving aiming mode.
        "flowerwreathedfeathers" => {
            let buff = 0.045 + 0.015 * r;
            let stacks = Rc::new(Cell::new(0i32));
            let leave_src = Rc::new(Cell::new(-1i32));

            let st_c = stacks.clone();
            let amount: AttackFn = Box::new(move |_, _, info, _, _| {
                if info.attack_tag != tag::EXTRA {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = buff * st_c.get() as f64;
                Some(st)
            });
            sim.add_attack_mod(idx, "flowerwreathedfeathers", -1, false, amount);

            // Go subscribes to event.OnAimShoot (player/exec.go:194), which the
            // prototype does not emit; the aim action's Event::ActionExec fires on
            // the same frame instead (after the ability, before any hit lands).
            let st_c = stacks.clone();
            let lv_c = leave_src.clone();
            let sub_key = format!("flower-wreathed-aim-{}", sim.chars[idx].key);
            sim.subscribe(EV_ACTION_EXEC, &sub_key, move |sim, ev| {
                let Event::ActionExec { char_idx, action } = ev else {
                    return;
                };
                if *action != Action::Aim {
                    return;
                }
                if *char_idx != idx || sim.active != idx {
                    return;
                }
                if sim.mod_active(idx, "flowerwreathedfeathers-icd") {
                    return;
                }
                sim.add_status(idx, "flowerwreathedfeathers-icd", 30, true);
                lv_c.set(-1);
                if st_c.get() < 6 {
                    st_c.set(st_c.get() + 1);
                }
                if sim.debug {
                    let e = sim.log_new("weapon", idx as i32, "flower-wreathed feathers proc'd");
                    sim.log_w(e, "stacks", st_c.get());
                }
            });

            let st_c = stacks.clone();
            let lv_c = leave_src.clone();
            let sub_key = format!("flower-wreathed-state-{}", sim.chars[idx].key);
            sim.subscribe(EV_STATE_CHANGE, &sub_key, move |sim, ev| {
                let Event::StateChange { prev, next } = ev else {
                    return;
                };
                if sim.active != idx {
                    return;
                }
                if *prev != AnimState::Aim || *next == AnimState::Aim {
                    return;
                }
                if lv_c.get() != -1 {
                    return;
                }
                let src = sim.f;
                lv_c.set(src);
                let lv2 = lv_c.clone();
                let st2 = st_c.clone();
                sim.queue_char_task(idx, Box::new(move |sim| {
                    flower_wreathed_clear_buff(sim, idx, src, &lv2, &st2);
                }), 10 * 60);
            });

            let st_c = stacks.clone();
            let lv_c = leave_src.clone();
            let sub_key = format!("flower-wreathed-swap-{}", sim.chars[idx].key);
            sim.subscribe(EV_CHARACTER_SWAP, &sub_key, move |sim, ev| {
                let Event::CharacterSwap { prev, next: _ } = ev else {
                    return;
                };
                if *prev != idx {
                    return;
                }
                if lv_c.get() != -1 {
                    return;
                }
                let src = sim.f;
                lv_c.set(src);
                let lv2 = lv_c.clone();
                let st2 = st_c.clone();
                sim.queue_char_task(idx, Box::new(move |sim| {
                    flower_wreathed_clear_buff(sim, idx, src, &lv2, &st2);
                }), 10 * 60);
            });
        }
        // spear/kitain/kitain.go: Elemental Skill DMG +4.5+1.5r%; after a skill hit
        // the holder loses 3 Energy and regenerates 2.5+0.5r Energy at 2/4/6s, once
        // every 10s (works off-field).
        "kitaincrossspear" => {
            let base = 0.045 + r * 0.015;
            let amount: AttackFn = Box::new(move |_, _, info, _, _| {
                if info.attack_tag == tag::ELEMENTAL_ART || info.attack_tag == tag::ELEMENTAL_ART_HOLD {
                    let mut st = new_stats();
                    st[DMG_P] = base;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "kitain-skill-dmg-buff", -1, false, amount);

            let regen = 2.5 + r * 0.5;
            let sub_key = format!("kitain-{}", sim.chars[idx].key);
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
                if sim.mod_active(idx, "kitain-icd") {
                    return;
                }
                sim.add_status(idx, "kitain-icd", 600, true);
                sim.add_energy(idx, "kitain", -3.0);
                for i in [120, 240, 360] {
                    sim.queue_char_task(idx, Box::new(move |sim| {
                        sim.add_energy(idx, "kitain", regen);
                    }), i);
                }
            });
        }
        // bow/polarstar/polarstar.go: Skill and Burst DMG +9+3r%; Normal, Charged,
        // Skill and Burst hits each grant a 12s stack of Ashen Nightstar; ATK
        // +7.5+2.5r% per stack and +6+2r% more with all 4.
        "polarstar" => {
            let dmg = 0.09 + r * 0.03;
            let stack = 0.075 + r * 0.025;
            let max_bonus = 0.06 + r * 0.02;
            let amount: StatFn = Box::new(move |sim, ci| {
                let mut count = 0;
                if sim.mod_active(ci, "polar-star-normal") {
                    count += 1;
                }
                if sim.mod_active(ci, "polar-star-charged") {
                    count += 1;
                }
                if sim.mod_active(ci, "polar-star-skill") {
                    count += 1;
                }
                if sim.mod_active(ci, "polar-star-burst") {
                    count += 1;
                }
                let mut atkbonus = stack * count as f64;
                if count >= 4 {
                    atkbonus += max_bonus;
                }
                let mut st = new_stats();
                st[ATKP] = atkbonus;
                Some(st)
            });
            sim.add_stat_mod(idx, "polar-star-atk", -1, false, NO_STAT, false, amount, None);

            let sub_key = format!("polar-star-{}", sim.chars[idx].key);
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
                match *attack_tag {
                    tag::NORMAL => sim.add_status(idx, "polar-star-normal", 720, true),
                    tag::EXTRA => sim.add_status(idx, "polar-star-charged", 720, true),
                    tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD => {
                        sim.add_status(idx, "polar-star-skill", 720, true)
                    }
                    tag::ELEMENTAL_BURST => sim.add_status(idx, "polar-star-burst", 720, true),
                    _ => {}
                }
            });

            let dmg_amount: AttackFn = Box::new(move |_, _, info, _, _| {
                match info.attack_tag {
                    tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD | tag::ELEMENTAL_BURST => {
                        let mut st = new_stats();
                        st[DMG_P] = dmg;
                        Some(st)
                    }
                    _ => None,
                }
            });
            sim.add_attack_mod(idx, "polar-star-dmg", -1, false, dmg_amount);
        }
        // spear/rightfulreward/rightfulreward.go: when healed, restore 6+2r Energy,
        // once every 10s (works off-field).
        "rightfulreward" => {
            let refund = 6.0 + r * 2.0;
            let sub_key = format!("rightfulreward-{}", sim.chars[idx].key);
            sim.subscribe(EV_HEAL, &sub_key, move |sim, ev| {
                let Event::Heal { target, .. } = ev else {
                    return;
                };
                if *target != idx {
                    return;
                }
                if sim.mod_active(idx, "rightfulreward-icd") {
                    return;
                }
                sim.add_status(idx, "rightfulreward-icd", 10 * 60, true);
                sim.add_energy(idx, "rightfulreward", refund);
            });
        }
        // spear/skyward/skyward.go: CR +6+2r% and Normal ATK SPD +12%; Normal and
        // Charged hits have a 50% chance to deal 25+15r% ATK in a small AoE, once
        // every 2s.
        "skywardspine" => {
            let crit = 0.06 + r * 0.02;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[CR] = crit;
                st[ATK_SPD] = 0.12;
                Some(st)
            });
            sim.add_stat_mod(idx, "skyward spine", -1, false, NO_STAT, false, amount, None);

            let atk = 0.25 + 0.15 * r;
            let sub_key = format!("skyward-spine-{}", sim.chars[idx].key);
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage { enemy, actor, attack_tag, .. } = ev else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                if *attack_tag != tag::NORMAL && *attack_tag != tag::EXTRA {
                    return;
                }
                if sim.mod_active(idx, "skyward-spine-icd") {
                    return;
                }
                if sim.rng.float64() > 0.5 {
                    return;
                }
                let mut ai = AttackInfo::new(idx, "Skyward Spine Proc", tag::WEAPON_SKILL, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 100.0;
                ai.mult = atk;
                let pos = sim.enemies[*enemy].pos;
                let pat = AttackPattern::new_box(pos, 0.1, 0.1, default_direction());
                sim.queue_attack(ai, pat, 0, 1, Vec::new());
                sim.add_status(idx, "skyward-spine-icd", 120, true);
            });
        }
        // bow/slingshot/slingshot.go: Normal and Charged hits gain DMG +30+6r% if the
        // projectile was in flight for <=0.3s, -10% otherwise.
        "slingshot" => {
            let incr_dmg = 0.3 + r * 0.06;
            let decr_dmg = -0.10;
            // Go reads atk.Snapshot.SourceFrame inside the attack mod; the prototype's
            // attack mod callback only sees AttackInfo, so the snapshot frame is
            // stashed by an apply-attack hook right before the mods are evaluated
            // (damage.rs apply_attack: emit_apply_attack runs before apply_attack_mods).
            let travel_src = Rc::new(Cell::new(0i32));
            let ts = travel_src.clone();
            let hook_key = format!("slingshot-snap-{}", sim.chars[idx].key);
            sim.subscribe_apply_attack(&hook_key, move |_sim, _enemy, ae| {
                ts.set(ae.snapshot.source_frame);
            });
            let ts2 = travel_src.clone();
            let amount: AttackFn = Box::new(move |sim, _ci, info, _, _| {
                if info.attack_tag != tag::NORMAL && info.attack_tag != tag::EXTRA {
                    return None;
                }
                if sim.chars[info.actor_index].key == "tartaglia"
                    && info.strike_type == StrikeType::Slash
                {
                    return None;
                }
                if sim.chars[idx].key == "chasca" && info.additional_tags.contains(&tag::NIGHTSOUL) {
                    return None;
                }
                let travel = sim.f - ts2.get();
                let mut st = new_stats();
                st[DMG_P] = if travel > 18 { decr_dmg } else { incr_dmg };
                Some(st)
            });
            sim.add_attack_mod(idx, "slingshot", -1, false, amount);
        }
        // sword/swordofnarzissenkreuz/swordofnarzissenkreuz.go: Normal, Charged and
        // Plunging hits unleash a 120+40r% ATK energy blast in a small AoE, once
        // every 12s (0.1s hitmark); Arkhe is a weapon param, 0 = Pneuma, 1 = Ousia.
        "swordofnarzissenkreuz" => {
            let mut arkhe = params.get("arkhe").copied().unwrap_or(1);
            if arkhe < 0 {
                arkhe = 0;
            }
            if arkhe > 1 {
                arkhe = 1;
            }
            if sim.debug {
                let e = sim.log_new("weapon", idx as i32, "swordofnarzissenkreuz arkhe");
                sim.log_w(e, "arkhe", arkhe);
            }
            // Go: `if char.HasArkhe { return }` (swordofnarzissenkreuz.go:52). No
            // registered prototype kit has an Arkhe, so the branch is unreachable.
            let mult = 1.2 + r * 0.4;
            let sub_key = format!("swordofnarzissenkreuz-{}", sim.chars[idx].key);
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage { enemy, actor, attack_tag, .. } = ev else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                match *attack_tag {
                    tag::NORMAL | tag::EXTRA | tag::PLUNGE => {}
                    _ => return,
                }
                if sim.mod_active(idx, "swordofnarzissenkreuz-icd") {
                    return;
                }
                sim.add_status(idx, "swordofnarzissenkreuz-icd", 12 * 60, true);
                let mut ai = AttackInfo::new(idx, "Sword of Narzissenkreuz", tag::WEAPON_SKILL, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 100.0;
                ai.mult = mult;
                let e_idx = *enemy;
                sim.queue_char_task(idx, Box::new(move |sim| {
                    let pat = sim.pat_circle_on_enemy(e_idx, 3.0);
                    sim.queue_attack(ai, pat, 0, 0, Vec::new());
                }), 6);
            });
        }
        // claymore/bell/bell.go: taking DMG grants a 17+3r% Max HP shield for 10s,
        // once every 45s; while shielded the holder deals +9+3r% DMG.
        "thebell" => {
            let hp = 0.17 + r * 0.03;
            let sub_key = format!("bell-{}", sim.chars[idx].key);
            sim.subscribe(EV_PLAYER_HP_DRAIN, &sub_key, move |sim, ev| {
                let Event::PlayerHpDrain { amount, .. } = ev else {
                    return;
                };
                // Go also requires di.External (hurt-style drains); the prototype has
                // no enemy damage, so no drain source can be external in either engine.
                if *amount <= 0.0 {
                    return;
                }
                if sim.mod_active(idx, "bell-icd") {
                    return;
                }
                sim.add_status(idx, "bell-icd", 2700, true);
                sim.add_shield(Shield {
                    owner: idx,
                    target: idx as i32,
                    name: "Bell".to_string(),
                    src: sim.f,
                    typ: shield_type::BELL,
                    ele: Element::NoElement,
                    hp: hp * sim.char_max_hp(idx),
                    expires: sim.f + 600,
                    on_overwrite: None,
                });
            });

            let dmgp = 0.09 + r * 0.03;
            let amount: StatFn = Box::new(move |sim, ci| {
                if sim.character_is_shielded(ci, sim.active) {
                    let mut st = new_stats();
                    st[DMG_P] = dmgp;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_stat_mod(idx, "bell", -1, false, NO_STAT, false, amount, None);
        }
        // catalyst/eternalflow/eternalflow.go: HP +12+4r%; when current HP increases
        // or decreases, Charged Attack DMG +10+4r% per stack for 4s (max 3, once
        // every 0.3s); at 3 stacks restore 7+r Energy, once every 12s.
        "tomeoftheeternalflow" => {
            let hpp = 0.12 + r * 0.04;
            let hp_amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[HPP] = hpp;
                Some(st)
            });
            sim.add_stat_mod(idx, "eternalflow-hpp", -1, false, HPP, false, hp_amount, None);

            let buff = 0.10 + 0.04 * r;
            let stacks = Rc::new(Cell::new(0i32));
            // Go's OnHeal carries the overheal amount (heal.go:57: |amount-overheal|),
            // which Event::Heal does not; track the holder's HP so "healed while
            // already at full HP" (Go's skip condition) stays detectable. HP only
            // changes through heal and drain events, both updated here.
            let prev_hp = Rc::new(Cell::new(eternalflow_start_hp(sim, idx)));

            let ph = prev_hp.clone();
            let st_c = stacks.clone();
            let sub_key = format!("eternalflow-drain-{}", sim.chars[idx].key);
            sim.subscribe(EV_PLAYER_HP_DRAIN, &sub_key, move |sim, ev| {
                let Event::PlayerHpDrain { actor, amount, .. } = ev else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                ph.set(sim.current_hp(idx));
                if sim.active != idx {
                    return;
                }
                if *amount <= 0.0 {
                    return;
                }
                eternalflow_change_hp(sim, idx, buff, refine, &st_c);
            });

            let ph = prev_hp.clone();
            let st_c = stacks.clone();
            let sub_key = format!("eternalflow-heal-{}", sim.chars[idx].key);
            sim.subscribe(EV_HEAL, &sub_key, move |sim, ev| {
                let Event::Heal { target, amount, .. } = ev else {
                    return;
                };
                if *target != idx {
                    return;
                }
                let prev = ph.get();
                ph.set(sim.current_hp(idx));
                if sim.active != idx {
                    return;
                }
                if *amount <= 0.0 {
                    return;
                }
                // Go: skip when |amount - overheal| <= 1e-9, i.e. the holder was
                // already at full HP (overheal == amount); with hp debt out of the
                // picture the tracked pre-heal HP decides it exactly.
                if prev >= sim.char_max_hp(idx) - 1e-9 {
                    return;
                }
                eternalflow_change_hp(sim, idx, buff, refine, &st_c);
            });
        }
        _ => return false,
    }
    true
}
