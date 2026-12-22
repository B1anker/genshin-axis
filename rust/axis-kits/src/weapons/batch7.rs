//! Weapon passives, batch 7.
//!
//! Weapons: ashgravendrinkinghorn crescentpike disasterandremorse dragonsbane fracturedhalo mountainbracingbolt portablepowersaw skyridersword staffofhoma staffofthescarletsands theflute theviridescenthunt vividnotions
//!
//! `init` returns whether `key` belongs to this batch; stat-stick weapons without a
//! passive (Go `common.NewNoEffect()`) have no entry.
use std::cell::Cell;
use std::rc::Rc;

use axis_core::action::AnimState;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

/// Go `player.GetHexereiCount()` (player.go:372): number of chars with Hexerei on.
fn hexerei_count(sim: &Sim) -> usize {
    (0..sim.chars.len())
        .filter(|i| crate::hexerei_enabled(&sim.chars[*i].key, &sim.chars[*i].params))
        .count()
}

/// Go `char.StatusExpiry(key)` (mods.go:205): expiry frame of the mod, 0 when missing.
fn status_expiry(sim: &Sim, idx: usize, key: &str) -> i32 {
    match sim.chars[idx].mods.iter().find(|m| m.key == key) {
        Some(m) => m.exp(),
        None => 0,
    }
}

/// fracturedhalo ATK buff, shared by the skill and burst hooks.
fn fracturedhalo_atkp(sim: &mut Sim, idx: usize, atkp: f64) {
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
        "fracturedhalo-atkp",
        20 * 60,
        true,
        NO_STAT,
        false,
        amount,
        None,
    );
}

/// powersaw Roused effect, shared by the skill and burst hooks (Go `buffFunc`).
fn powersaw_roused(sim: &mut Sim, idx: usize, stacks: &Rc<Cell<i32>>, em: f64, refund: f64) {
    // skip if no symbols (status not active implies symbols == 0)
    if !sim.mod_active(idx, "portable-power-saw-symbol") {
        return;
    }
    // skip if trigger on icd
    if sim.mod_active(idx, "portable-power-saw-icd") {
        return;
    }
    // check for active before deleting symbol
    if sim.active != idx {
        return;
    }
    // add icd
    sim.add_status(idx, "portable-power-saw-icd", 15 * 60, true);
    // consume symbols
    let count = stacks.get();
    sim.delete_mod(idx, "portable-power-saw-symbol");
    stacks.set(0);
    // add em buff
    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[EM] = em * count as f64;
        Some(st)
    });
    sim.add_stat_mod(idx, "portable-power-saw-em", 10 * 60, true, EM, false, amount, None);
    // regen energy after 2 secs
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            sim.add_energy(idx, "portable-power-saw-energy", refund * count as f64);
        }),
        2 * 60,
    );
}

/// physical weapon-proc attack info (ICDTagNone / Default group / durability 100).
fn weapon_proc_ai(idx: usize, abil: &str, mult: f64) -> AttackInfo {
    let mut ai = AttackInfo::new(idx, abil, tag::WEAPON_SKILL, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 100.0;
    ai.mult = mult;
    ai
}

pub fn init(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    key: &str,
    refine: i32,
    params: &std::collections::HashMap<String, i32>,
) -> bool {
    let _ = params;
    let r = refine as f64;
    let name = sim.chars[idx].key.clone();
    match key {
        "ashgravendrinkinghorn" => {
            let hp = 0.3 + 0.1 * r;
            let sub_key = format!("ashgraven-{}", name);
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage { enemy, actor, .. } = ev else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                if sim.mod_active(idx, "ash-graven-drinking-horn-icd") {
                    return;
                }
                sim.add_status(idx, "ash-graven-drinking-horn-icd", 15 * 60, true);
                let mut ai = weapon_proc_ai(idx, "Ash-Graven Drinking Horn Proc", 0.0);
                ai.flat_dmg = sim.char_max_hp(idx) * hp;
                let pat = sim.pat_circle_on_enemy(*enemy, 3.0);
                sim.queue_attack(ai, pat, 0, 1, Vec::new());
            });
        }
        "crescentpike" => {
            let atk = 0.15 + 0.05 * r;
            let buff_key = "crescent-pike-buff";
            let sub_key = format!("cp-{}", name);
            sim.subscribe(EV_PARTICLE_RECEIVED, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                if sim.debug {
                    let eidx = sim.log_new("weapon", idx as i32, "crescent pike active");
                    sim.log_w(eidx, "expiry (without hitlag)", sim.f + 300);
                }
                sim.add_status(idx, buff_key, 300, true);
            });
            let sub_key = format!("cpp-{}", name);
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage {
                    enemy_key,
                    actor,
                    attack_tag,
                    dmg,
                    ..
                } = ev
                else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if *attack_tag != tag::NORMAL && *attack_tag != tag::EXTRA {
                    return;
                }
                if *dmg == 0.0 {
                    return;
                }
                if !sim.mod_active(idx, buff_key) {
                    return;
                }
                let ai = weapon_proc_ai(idx, "Crescent Pike Proc", atk);
                let pat = AttackPattern::single_target(*enemy_key);
                sim.queue_attack(ai, pat, 0, 1, Vec::new());
            });
        }
        "disasterandremorse" => {
            let bonus = 0.40 + 0.10 * (r - 1.0);
            let sub_key = format!("disaster-remorse-{}", name);
            sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                if sim.mod_active(idx, "disaster-remorse-proc") {
                    return;
                }
                sim.add_status(idx, "disaster-remorse-proc", 18 * 60, true);
                sim.add_status(idx, "path-of-conflict", 17 * 60, true);
                let amount: AttackFn = Box::new(move |sim, _ci, info, _key, _is_enemy| {
                    match info.attack_tag {
                        t if t == tag::NORMAL || t == tag::EXTRA => {}
                        _ => return None,
                    }
                    let mut st = new_stats();
                    st[DMG_P] = if hexerei_count(sim) >= 2 {
                        bonus * 1.75
                    } else {
                        bonus
                    };
                    Some(st)
                });
                sim.add_attack_mod(idx, "unforgivable", 3 * 60, true, amount);
                let amount: AttackFn = Box::new(move |sim, _ci, info, _key, _is_enemy| {
                    match info.attack_tag {
                        t if t == tag::ELEMENTAL_ART
                            || t == tag::ELEMENTAL_ART_HOLD
                            || t == tag::ELEMENTAL_BURST => {}
                        _ => return None,
                    }
                    let mut st = new_stats();
                    st[DMG_P] = if hexerei_count(sim) >= 2 {
                        bonus * 1.75
                    } else {
                        bonus
                    };
                    Some(st)
                });
                sim.add_attack_mod(idx, "irreparable", 3 * 60, true, amount);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.delete_mod(idx, "unforgivable");
                        sim.delete_mod(idx, "irreparable");
                    }),
                    17 * 60,
                );
            });
            sim.subscribe(EV_ENEMY_HIT, &format!("{}-extend", sub_key), move |sim, ev| {
                let Event::EnemyHit { actor, attack_tag, .. } = ev else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if !sim.mod_active(idx, "path-of-conflict") {
                    return;
                }
                match *attack_tag {
                    t if t == tag::NORMAL || t == tag::EXTRA => {
                        if sim.mod_active(idx, "disaster-remorse-na-ca-icd") {
                            return;
                        }
                        sim.add_status(idx, "disaster-remorse-na-ca-icd", 6, true);
                        sim.extend_status(idx, "irreparable", 60);
                    }
                    t if t == tag::ELEMENTAL_ART
                        || t == tag::ELEMENTAL_ART_HOLD
                        || t == tag::ELEMENTAL_BURST =>
                    {
                        if sim.mod_active(idx, "disaster-remorse-skill-burst-icd") {
                            return;
                        }
                        sim.add_status(idx, "disaster-remorse-skill-burst-icd", 6, true);
                        sim.extend_status(idx, "unforgivable", 60);
                    }
                    _ => {}
                }
            });
            sim.subscribe(
                EV_CHARACTER_SWAP,
                &format!("{}-swap", sub_key),
                move |sim, ev| {
                    let Event::CharacterSwap { prev, .. } = ev else {
                        return;
                    };
                    if *prev != idx {
                        return;
                    }
                    sim.delete_mod(idx, "unforgivable");
                    sim.delete_mod(idx, "irreparable");
                    sim.delete_mod(idx, "path-of-conflict");
                },
            );
        }
        "dragonsbane" => {
            let dmg = 0.16 + 0.04 * r;
            let amount: AttackFn = Box::new(move |sim, _ci, _info, key, is_enemy| {
                if !is_enemy {
                    return None;
                }
                let e = (key - 1) as usize;
                if sim.enemies[e].has_aura(Element::Hydro) || sim.enemies[e].has_aura(Element::Pyro)
                {
                    let mut st = new_stats();
                    st[DMG_P] = dmg;
                    return Some(st);
                }
                None
            });
            sim.add_attack_mod(idx, "dragonbane", -1, false, amount);
        }
        "fracturedhalo" => {
            let lc_bonus = 0.30 + 0.10 * r;
            let atkp = 0.18 + 0.06 * r;
            let sub_burst = format!("fracturedhalo-burst-{}", name);
            let sub_skill = format!("fracturedhalo-skill-{}", name);
            sim.subscribe(EV_BURST, &sub_burst, move |sim, _ev| {
                fracturedhalo_atkp(sim, idx, atkp);
            });
            sim.subscribe(EV_SKILL, &sub_skill, move |sim, _ev| {
                fracturedhalo_atkp(sim, idx, atkp);
            });
            // TODO: How does buff from a different refine fractured halo work?
            let n = sim.chars.len();
            for i in 0..n {
                let amount: ReactFn = Box::new(move |sim, _ci, info| {
                    match info.attack_tag {
                        t if t == tag::DIRECT_LUNAR_CHARGED || t == tag::REACTION_LUNAR_CHARGE => {}
                        _ => return 0.0,
                    }
                    if !sim.mod_active(idx, "fracturedhalo-lc-buff") {
                        return 0.0;
                    }
                    lc_bonus
                });
                sim.add_react_bonus_mod(i, "fracturedhalo-lc-dmg", -1, false, amount);
            }
            sim.subscribe(
                EV_SHIELDED,
                &format!("fracturedhalo-shield-{}", name),
                move |sim, ev| {
                    let Event::Shielded { typ, target } = ev else {
                        return;
                    };
                    let owner = sim
                        .shields
                        .iter()
                        .find(|s| s.typ == *typ && s.target == *target)
                        .map(|s| s.owner);
                    if owner != Some(idx) {
                        return;
                    }
                    if !sim.mod_active(idx, "fracturedhalo-atkp") {
                        return;
                    }
                    sim.add_status(idx, "fracturedhalo-lc-buff", 20 * 60, true);
                },
            );
        }
        "mountainbracingbolt" => {
            let dmgp = 0.09 + 0.03 * r;
            let amount: AttackFn = Box::new(move |_sim, _ci, info, _key, _is_enemy| {
                if info.attack_tag != tag::ELEMENTAL_ART
                    && info.attack_tag != tag::ELEMENTAL_ART_HOLD
                {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = dmgp;
                Some(st)
            });
            sim.add_attack_mod(idx, "mountain-bracing-bolt-base", -1, false, amount);
            let sub_key = format!("mountain-bracing-bolt-{}", name);
            sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
                if sim.active == idx {
                    return;
                }
                let amount: AttackFn = Box::new(move |_sim, _ci, info, _key, _is_enemy| {
                    if info.attack_tag != tag::ELEMENTAL_ART
                        && info.attack_tag != tag::ELEMENTAL_ART_HOLD
                    {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = dmgp;
                    Some(st)
                });
                sim.add_attack_mod(idx, "mountain-bracing-bolt-other", 8 * 60, true, amount);
            });
        }
        "portablepowersaw" => {
            let stacks = Rc::new(Cell::new(0i32));
            // gain symbols
            let sub_key = format!("portable-power-saw-heal-{}", name);
            let st = stacks.clone();
            sim.subscribe(EV_HEAL, &sub_key, move |sim, ev| {
                let Event::Heal {
                    caller,
                    target,
                    amount,
                    ..
                } = ev
                else {
                    return;
                };
                // heal others and get healed including wielder
                if *caller != idx && *target != idx {
                    return;
                }
                if *amount <= 0.0 {
                    return;
                }
                if !sim.mod_active(idx, "portable-power-saw-symbol") {
                    st.set(0);
                }
                if st.get() < 3 {
                    st.set(st.get() + 1);
                }
                if sim.debug {
                    let eidx = sim.log_new("weapon", idx as i32, "portable-power-saw adding stack");
                    sim.log_w(eidx, "stacks", st.get());
                }
                sim.add_status(idx, "portable-power-saw-symbol", 30 * 60, true);
            });
            // consume symbols
            let em = 30.0 + 10.0 * r;
            let refund = 1.5 + 0.5 * r;
            let sub = format!("portable-power-saw-roused-{}", name);
            let st_burst = stacks.clone();
            let st_skill = stacks.clone();
            sim.subscribe(EV_BURST, &sub, move |sim, _ev| {
                powersaw_roused(sim, idx, &st_burst, em, refund);
            });
            sim.subscribe(EV_SKILL, &sub, move |sim, _ev| {
                powersaw_roused(sim, idx, &st_skill, em, refund);
            });
        }
        "skyridersword" => {
            let val = 0.09 + 0.03 * r;
            // TODO: this used to be on post. make sure nothing broke here
            let sub_key = format!("skyrider-sword-{}", name);
            sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[ATKP] = val;
                    Some(st)
                });
                sim.add_stat_mod(idx, "skyrider", 900, true, NO_STAT, false, amount, None);
            });
        }
        "staffofhoma" => {
            let hpp = 0.15 + 0.05 * r;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[HPP] = hpp;
                Some(st)
            });
            sim.add_stat_mod(idx, "homa-hp", -1, false, NO_STAT, false, amount, None);
            let atkp = 0.006 + 0.002 * r;
            let lowhp = 0.008 + 0.002 * r;
            let amount: StatFn = Box::new(move |sim, ci| {
                let maxhp = sim.char_max_hp(ci);
                let mut per = atkp;
                if sim.chars[ci].hp_ratio <= 0.5 {
                    per += lowhp;
                }
                let mut st = new_stats();
                st[ATK] = per * maxhp;
                Some(st)
            });
            sim.add_stat_mod(idx, "homa-atk-buff", -1, false, ATK, true, amount, None);
        }
        "staffofthescarletsands" => {
            let atk_buff = 0.39 + 0.13 * r;
            let atk_skill_buff = 0.21 + 0.07 * r;
            let amount: StatFn = Box::new(move |sim, ci| {
                let em = sim.non_extra_stat(ci, EM);
                let mut st = new_stats();
                st[ATK] = atk_buff * em;
                Some(st)
            });
            sim.add_stat_mod(idx, "scarletsands", -1, false, ATK, true, amount, None);
            let stacks = Rc::new(Cell::new(0i32));
            let icd_counter = Rc::new(Cell::new(0i32));
            let sub_key = format!("scarletsands-{}", name);
            let st = stacks.clone();
            let icd = icd_counter.clone();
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
                if sim.active != idx {
                    return;
                }
                if *attack_tag != tag::ELEMENTAL_ART && *attack_tag != tag::ELEMENTAL_ART_HOLD {
                    return;
                }
                if icd.get() >= 3 {
                    if sim.debug {
                        sim.log_new("weapon", idx as i32, "scarletsands did not gain stacks due to icd");
                    }
                    return;
                }
                icd.set(icd.get() + 1);
                let icd_task = icd.clone();
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        icd_task.set(icd_task.get() - 1);
                        if sim.debug {
                            let eidx =
                                sim.log_new("weapon", idx as i32, "scarletsands icd counter decreased");
                            sim.log_w(eidx, "counter", icd_task.get());
                        }
                    }),
                    18,
                );
                if sim.debug {
                    let eidx = sim.log_new("weapon", idx as i32, "scarletsands icd counter increased");
                    sim.log_w(eidx, "counter", icd.get());
                }
                // reset stacks if expired
                if !sim.mod_active(idx, "scarletsands-skill") {
                    st.set(0);
                }
                if st.get() < 3 {
                    st.set(st.get() + 1);
                }
                let cur = st.get();
                let amount: StatFn = Box::new(move |sim, ci| {
                    let em = sim.non_extra_stat(ci, EM);
                    let mut st = new_stats();
                    st[ATK] = atk_skill_buff * em * cur as f64;
                    Some(st)
                });
                sim.add_stat_mod(
                    idx,
                    "scarletsands-skill",
                    10 * 60,
                    true,
                    ATK,
                    true,
                    amount,
                    None,
                );
                if sim.debug {
                    let eidx = sim.log_new("weapon", idx as i32, "scarletsands adding stack");
                    sim.log_w(eidx, "stacks", st.get());
                }
            });
        }
        "theflute" => {
            let stacks = Rc::new(Cell::new(0i32));
            let sub_key = format!("flute-{}", name);
            let st = stacks.clone();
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
                if sim.active != idx {
                    return;
                }
                if *attack_tag != tag::NORMAL && *attack_tag != tag::EXTRA {
                    return;
                }
                if sim.mod_active(idx, "flute-icd") {
                    return;
                }
                sim.add_status(idx, "flute-icd", 30, true); // every 0.5s
                if !sim.mod_active(idx, "flute-stack-duration") {
                    st.set(0);
                }
                st.set(st.get() + 1);
                // stacks lasts 30s
                sim.add_status(idx, "flute-stack-duration", 1800, true);
                if st.get() == 5 {
                    // trigger dmg at 5 stacks
                    st.set(0);
                    sim.delete_mod(idx, "flute-stack-duration");
                    let ai = weapon_proc_ai(idx, "Flute Proc", 0.75 + 0.25 * r);
                    let pat = sim.pat_circle_on_enemy(*enemy, 4.0);
                    sim.queue_attack(ai, pat, 0, 1, Vec::new());
                }
            });
        }
        "theviridescenthunt" => {
            let icd_key = "viridescent-hunt-icd";
            let cd = 900 - refine * 60;
            let mult = 0.3 + 0.1 * r;
            let sub_key = format!("viridescent-{}", name);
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
                if sim.active != idx {
                    return;
                }
                // only proc on normal and charge attack
                match *attack_tag {
                    t if t == tag::NORMAL || t == tag::EXTRA => {}
                    _ => return,
                }
                if sim.mod_active(idx, icd_key) {
                    return;
                }
                if sim.rng.float64() > 0.5 {
                    return;
                }
                let mut i = 0;
                while i <= 240 {
                    let ai = weapon_proc_ai(idx, "Viridescent", mult);
                    let pat = sim.pat_circle_on_enemy(*enemy, 3.0);
                    sim.queue_attack(ai, pat, 0, i + 1, Vec::new());
                    i += 30;
                }
                sim.add_status(idx, icd_key, cd, true);
            });
        }
        "vividnotions" => {
            let atkp = 0.21 + 0.07 * r;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[ATKP] = atkp;
                Some(st)
            });
            sim.add_stat_mod(idx, "vividnotions-atk", -1, false, NO_STAT, false, amount, None);
            let plunge_cd = 0.21 + 0.07 * r;
            let skill_burst_cd = 0.3 + 0.1 * r;
            let amount: AttackFn = Box::new(move |sim, _ci, info, _key, _is_enemy| {
                if info.attack_tag != tag::PLUNGE {
                    return None;
                }
                let mut cd = 0.0;
                if sim.mod_active(idx, "dawns-first-hue") {
                    cd += plunge_cd;
                }
                if sim.mod_active(idx, "twilights-splendor") {
                    cd += skill_burst_cd;
                }
                let mut st = new_stats();
                st[CD] = cd;
                Some(st)
            });
            sim.add_attack_mod(idx, "vividnotions-cd", -1, false, amount);
            let sub_key = format!("vividnotions-plunge-{}", name);
            sim.subscribe(EV_STATE_CHANGE, &sub_key, move |sim, ev| {
                let Event::StateChange { next, .. } = ev else {
                    return;
                };
                if *next == AnimState::PlungeAttack {
                    sim.add_status(idx, "dawns-first-hue", 15 * 60, true);
                }
            });
            let sub_skill = format!("vividnotions-skill-{}", name);
            sim.subscribe(EV_SKILL, &sub_skill, move |sim, _ev| {
                sim.add_status(idx, "twilights-splendor", 15 * 60, true);
            });
            let sub_burst = format!("vividnotions-burst-{}", name);
            sim.subscribe(EV_BURST, &sub_burst, move |sim, _ev| {
                sim.add_status(idx, "twilights-splendor", 15 * 60, true);
            });
            let sub_key = format!("vividnotions-{}", name);
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let Event::EnemyDamage {
                    actor,
                    attack_tag,
                    durability,
                    ..
                } = ev
                else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if *attack_tag != tag::PLUNGE {
                    return;
                }
                if *durability == 0.0 {
                    return;
                }
                // TODO: hitlag affected?
                let plunge_f = status_expiry(sim, idx, "dawns-first-hue");
                let skill_burst_f = status_expiry(sim, idx, "twilights-splendor");
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        if plunge_f == status_expiry(sim, idx, "dawns-first-hue") {
                            sim.delete_mod(idx, "dawns-first-hue");
                        }
                        if skill_burst_f == status_expiry(sim, idx, "twilights-splendor") {
                            sim.delete_mod(idx, "twilights-splendor");
                        }
                    }),
                    6,
                );
            });
        }
        _ => return false,
    }
    true
}
