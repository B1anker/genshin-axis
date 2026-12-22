//! Weapon passives, batch 3.
//!
//! Weapons: amosbow balladofthefjords deathmatch dodocotales earthshaker etherlightspindlelute exaiphanesblade flowingpurity frostbearer ironsting lithicblade lithicspear silvershowerheartstrings songofbrokenpines thunderingpulse
//!
//! Shared family code (Go `engine/internal/weapons/common/<name>.go`): Lithic.
//!
//! `init` returns whether `key` belongs to this batch; stat-stick weapons without a
//! passive (Go `common.NewNoEffect()`) have no entry.
use std::collections::HashMap;

use axis_core::action::*;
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
    match key {
        "amosbow" => init_amosbow(sim, idx, refine),
        "balladofthefjords" => init_balladofthefjords(sim, idx, refine),
        "deathmatch" => init_deathmatch(sim, idx, refine),
        "dodocotales" => init_dodoco(sim, idx, refine),
        "earthshaker" => init_earthshaker(sim, idx, refine),
        "etherlightspindlelute" => init_etherlightspindlelute(sim, idx, refine),
        "exaiphanesblade" => init_exaiphanesblade(sim, idx, refine, params),
        "flowingpurity" => init_flowingpurity(sim, idx, refine),
        "frostbearer" => init_frostbearer(sim, idx, refine),
        "ironsting" => init_ironsting(sim, idx, refine),
        "lithicblade" | "lithicspear" => init_lithic(sim, idx, refine),
        "silvershowerheartstrings" => init_heartstrings(sim, idx, refine),
        "songofbrokenpines" => init_pines(sim, idx, refine),
        "thunderingpulse" => init_thunderingpulse(sim, idx, refine),
        _ => return false,
    }
    true
}

// Go engine/internal/weapons/bow/amos/amos.go
fn init_amosbow(sim: &mut Sim, idx: usize, refine: i32) {
    let r = refine as f64;
    let dmgpers = 0.06 + 0.02 * r;
    let flat = 0.09 + 0.03 * r;
    // Go's Amount reads `atk.Snapshot.SourceFrame`; the Rust attack-mod callback does not
    // see the snapshot, so this hook (runs at the top of `apply_attack`, before attack mods
    // are evaluated for the same attack) stashes it.
    let sub_key = format!("amosbow-src-{}", sim.chars[idx].key);
    sim.subscribe_apply_attack(&sub_key, move |sim, _enemy, ae| {
        if ae.info.actor_index == idx {
            sim.set_var(idx, "amosbow-snapshot-frame", ae.snapshot.source_frame as f64);
        }
    });
    let amount: AttackFn = Box::new(move |sim, _ci, info, _key, _is_enemy| {
        if info.attack_tag != tag::NORMAL && info.attack_tag != tag::EXTRA {
            return None;
        }
        let travel = (sim.f as f64 - sim.var(idx, "amosbow-snapshot-frame")) / 60.0;
        let stacks = (travel / 0.1) as i32;
        let mut st = new_stats();
        st[DMG_P] = flat + dmgpers * stacks.min(5) as f64;
        Some(st)
    });
    sim.add_attack_mod(idx, "amos", -1, false, amount);
}

// Go engine/internal/weapons/spear/balladofthefjords/balladofthefjords.go (Init)
fn init_balladofthefjords(sim: &mut Sim, idx: usize, refine: i32) {
    let mut party_ele_types: Vec<Element> = Vec::new();
    for c in &sim.chars {
        if !party_ele_types.contains(&c.element) {
            party_ele_types.push(c.element);
        }
    }
    if party_ele_types.len() < 3 {
        return;
    }
    let em = 90.0 + 30.0 * refine as f64;
    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[EM] = em;
        Some(st)
    });
    sim.add_stat_mod(idx, "balladofthefjords", -1, false, EM, false, amount, None);
}

// Go engine/internal/weapons/spear/deathmatch/deathmatch.go
fn deathmatch_check(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "deathmatch-src") != src {
        return;
    }
    if sim.active == idx {
        let pat = sim.pat_circle_on_player(None, 8.0);
        let enemies = sim.enemies_within_area(&pat);
        let change = if enemies.len() >= 2 { 1.0 } else { 0.0 };
        // apply changes in 0.8s
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                if sim.active != idx {
                    return;
                }
                sim.set_var(idx, "deathmatch-use-multiple", change);
            }),
            48,
        );
        // only check for enemies while the char is active
        sim.queue_char_task(idx, Box::new(move |sim| deathmatch_check(sim, idx, src)), 60);
    }
}

fn init_deathmatch(sim: &mut Sim, idx: usize, refine: i32) {
    let r = refine as f64;
    // start checking for enemies in 1s
    let src = sim.f;
    sim.set_var(idx, "deathmatch-src", src as f64);
    sim.queue_char_task(idx, Box::new(move |sim| deathmatch_check(sim, idx, src)), 60);
    // need to requeue enemy checks once swapping back to the char
    let sub_key = format!("deathmatch-{}", sim.chars[idx].key);
    sim.subscribe(EV_CHARACTER_SWAP, &sub_key, move |sim, _ev| {
        if sim.active == idx {
            let src = sim.f;
            sim.set_var(idx, "deathmatch-src", src as f64);
            sim.queue_char_task(idx, Box::new(move |sim| deathmatch_check(sim, idx, src)), 60);
        }
    });
    let amount: StatFn = Box::new(move |sim, _ci| {
        if sim.ivar(idx, "deathmatch-use-multiple") != 0 {
            let mut st = new_stats();
            st[ATKP] = 0.12 + 0.04 * r;
            st[DEFP] = 0.12 + 0.04 * r;
            Some(st)
        } else {
            let mut st = new_stats();
            st[ATKP] = 0.18 + 0.06 * r;
            Some(st)
        }
    });
    sim.add_stat_mod(idx, "deathmatch", -1, false, NO_STAT, false, amount, None);
}

// Go engine/internal/weapons/catalyst/dodoco/dodoco.go
fn init_dodoco(sim: &mut Sim, idx: usize, refine: i32) {
    let r = refine as f64;
    let ca = 0.12 + r * 0.04;
    let atk = 0.06 + r * 0.02;
    let sub_key = format!("dodoco-{}", sim.chars[idx].key);
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let (actor, attack_tag) = match ev {
            Event::EnemyDamage {
                actor, attack_tag, ..
            } => (*actor, *attack_tag),
            _ => return,
        };
        if actor != idx {
            return;
        }
        if sim.active != idx {
            return;
        }
        if attack_tag == tag::NORMAL {
            let amount: AttackFn = Box::new(move |_, _, info, _, _| {
                if info.attack_tag != tag::EXTRA {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = ca;
                Some(st)
            });
            sim.add_attack_mod(idx, "dodoco-ca", 360, true, amount);
        } else if attack_tag == tag::EXTRA {
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[ATKP] = atk;
                Some(st)
            });
            sim.add_stat_mod(idx, "dodoco-atk", 360, true, NO_STAT, false, amount, None);
        }
    });
}

// Go engine/internal/weapons/claymore/earthshaker/earthshaker.go
fn earthshaker_buff(sim: &mut Sim, idx: usize, amt: f64) {
    let amount: AttackFn = Box::new(move |_, _, info, _, _| {
        if info.attack_tag != tag::ELEMENTAL_ART && info.attack_tag != tag::ELEMENTAL_ART_HOLD {
            return None;
        }
        let mut st = new_stats();
        st[DMG_P] = amt;
        Some(st)
    });
    sim.add_attack_mod(idx, "earth-shaker", 8 * 60, true, amount);
}

fn init_earthshaker(sim: &mut Sim, idx: usize, refine: i32) {
    let amt = 0.12 + refine as f64 * 0.04;
    let char_key = sim.chars[idx].key.clone();
    // Go's handlers skip non-enemy targets (`args[0].(*enemy.Enemy)`); the Rust reaction
    // events only ever reference enemies, so that check is vacuous here.
    for (ev, name) in [
        (EV_OVERLOAD, "overload"),
        (EV_VAPORIZE, "vaporize"),
        (EV_MELT, "melt"),
        (EV_SWIRL_PYRO, "pyro-swirl"),
        (EV_CRYSTALLIZE_PYRO, "pyro-crystallize"),
        (EV_BURNING, "burning"),
    ] {
        let sub_key = format!("earth-shaker-{}-{}", name, char_key);
        sim.subscribe(ev, &sub_key, move |sim, _ev| {
            earthshaker_buff(sim, idx, amt);
        });
    }
    // Go subscribes to event.OnBurgeon; the Rust core emits burgeons only as
    // Event::Reaction { reaction: "burgeon" } (damage.rs), so match on that.
    let sub_key = format!("earth-shaker-burgeon-{}", char_key);
    sim.subscribe(EV_REACTION, &sub_key, move |sim, ev| {
        if let Event::Reaction { reaction, .. } = ev {
            if reaction == "burgeon" {
                earthshaker_buff(sim, idx, amt);
            }
        }
    });
}

// Go engine/internal/weapons/catalyst/etherlightspindlelute/etherlightspindlelute.go
fn init_etherlightspindlelute(sim: &mut Sim, idx: usize, refine: i32) {
    let em = 75.0 + 25.0 * refine as f64;
    let sub_key = format!("etherlight-{}", sim.chars[idx].key);
    sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
        if sim.active != idx {
            return;
        }
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[EM] = em;
            Some(st)
        });
        sim.add_stat_mod(idx, "etherlight", 20 * 60, true, EM, false, amount, None);
    });
}

// Go engine/internal/weapons/sword/exaiphanesblade/exaiphanesblade.go
fn init_exaiphanesblade(sim: &mut Sim, idx: usize, refine: i32, params: &HashMap<String, i32>) {
    match sim.chars[idx].key.as_str() {
        "aetheranemo" | "aethergeo" | "aetherelectro" | "aetherdendro" | "aetherhydro"
        | "aetherpyro" | "aethercryo" | "lumineanemo" | "luminegeo" | "lumineelectro"
        | "luminedendro" | "luminehydro" | "luminepyro" | "luminecryo" => {}
        _ => return,
    }

    let r = refine as f64;
    let mut energy = 3.0;
    let mut atkp = 0.12 + r * 0.04;
    if refine >= 3 {
        energy = 5.0;
        atkp = r * 0.08;
    }

    let sub_key = format!("exaiphanes-blade-on-hit-{}", sim.chars[idx].key);
    sim.subscribe(EV_ENEMY_HIT, &sub_key, move |sim, ev| {
        let Event::EnemyHit { actor, .. } = ev else {
            return;
        };
        if *actor != idx {
            return;
        }
        if sim.mod_active(idx, "exaiphanes-blade-on-hit-icd") {
            return;
        }
        sim.add_status(idx, "exaiphanes-blade-on-hit-icd", 5 * 60, true);
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[ATKP] = atkp;
            Some(st)
        });
        sim.add_stat_mod(idx, "exaiphanes-blade-atk", 8 * 60, true, ATKP, false, amount, None);
        sim.add_energy(idx, "exaiphanes-blade", energy);
    });

    if refine < 2 {
        return;
    }

    let ele = params.get("elements").copied().unwrap_or(7).clamp(1, 7);
    let cdv = ele as f64 * 0.06;
    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[CD] = cdv;
        Some(st)
    });
    sim.add_stat_mod(idx, "exaiphanes-blade-cd", -1, false, CD, false, amount, None);
}

// Go engine/internal/weapons/catalyst/flowingpurity/flowingpurity.go
fn init_flowingpurity(sim: &mut Sim, idx: usize, refine: i32) {
    let r = refine as f64;
    let eledmg = 0.06 + r * 0.02;
    let duration = 15 * 60;
    let icd = 10 * 60;
    let hp = 0.24;
    let bond_percentage = 0.015 + r * 0.005;
    let bond_dmgp_cap = 0.09 + r * 0.03;
    sim.set_var(idx, "flowingpurity-bond-dmgp", 0.0);

    let sub_key = format!("flowingpurity-eledmg{}", sim.chars[idx].key);
    sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
        if sim.active != idx {
            return;
        }
        if sim.mod_active(idx, "flowingpurity-icd") {
            return;
        }
        sim.add_status(idx, "flowingpurity-icd", icd, true);
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            let mut i = PYRO_P;
            while i <= DENDRO_P {
                st[i] = eledmg;
                i += 1;
            }
            Some(st)
        });
        sim.add_stat_mod(
            idx,
            "flowingpurity-eledmg-boost",
            duration,
            true,
            NO_STAT,
            false,
            amount,
            None,
        );
        if !sim.mod_active(idx, "flowingpurity-bond") {
            sim.set_var(idx, "flowingpurity-debt", 0.0);
        }
        sim.add_status(idx, "flowingpurity-bond", -1, true);
        // Go `char.ModifyHPDebtByRatio(hp)`; the Rust core has no debt API, so adjust
        // `sim.chars[idx].hp_debt` directly (Go hp.go:51 clamps to [0, 2*maxHP]).
        let max_hp = sim.char_max_hp(idx);
        let debt_add = hp * max_hp;
        sim.chars[idx].hp_debt = (sim.chars[idx].hp_debt + debt_add).clamp(0.0, max_hp * 2.0);
        let debt = sim.var(idx, "flowingpurity-debt") + sim.chars[idx].hp_debt;
        sim.set_var(idx, "flowingpurity-debt", debt);
        let mut bond_dmgp = (debt / 1000.0) * bond_percentage;
        if bond_dmgp > bond_dmgp_cap {
            bond_dmgp = bond_dmgp_cap;
        }
        sim.set_var(idx, "flowingpurity-bond-dmgp", bond_dmgp);
    });

    let sub_key = format!("flowingpurity-bondeledmg{}", sim.chars[idx].key);
    sim.subscribe(EV_HEAL, &sub_key, move |sim, ev| {
        let Event::Heal { target, .. } = ev else {
            return;
        };
        if *target != idx {
            return;
        }
        if sim.chars[idx].hp_debt > 0.0 {
            return;
        }
        if !sim.mod_active(idx, "flowingpurity-bond") {
            return;
        }
        sim.delete_mod(idx, "flowingpurity-bond");
        let bond_dmgp = sim.var(idx, "flowingpurity-bond-dmgp");
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            let mut i = PYRO_P;
            while i <= DENDRO_P {
                st[i] = bond_dmgp;
                i += 1;
            }
            Some(st)
        });
        sim.add_stat_mod(
            idx,
            "flowingpurity-bond-eledmg-boost",
            duration,
            true,
            NO_STAT,
            false,
            amount,
            None,
        );
    });
}

// Go engine/internal/weapons/catalyst/frostbearer/frostbearer.go
fn init_frostbearer(sim: &mut Sim, idx: usize, refine: i32) {
    let r = refine as f64;
    let atk = 0.65 + r * 0.15;
    let atkc = 1.6 + r * 0.4;
    let prob = 0.5 + r * 0.1;
    let sub_key = format!("frostbearer-{}", sim.chars[idx].key);
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let (enemy, actor, attack_tag) = match ev {
            Event::EnemyDamage {
                enemy,
                actor,
                attack_tag,
                ..
            } => (*enemy, *actor, *attack_tag),
            _ => return,
        };
        if actor != idx {
            return;
        }
        if sim.active != idx {
            return;
        }
        if sim.mod_active(idx, "frostbearer-icd") {
            return;
        }
        if attack_tag != tag::NORMAL && attack_tag != tag::EXTRA {
            return;
        }
        if sim.rng.float64() < prob {
            sim.add_status(idx, "frostbearer-icd", 600, true);
            let mut ai = AttackInfo::new(idx, "Frostbearer Proc", tag::WEAPON_SKILL, Element::Physical);
            ai.icd_tag = icd_tag::NONE;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Default;
            ai.durability = 100.0;
            ai.mult = atk;
            if sim.enemies[enemy].has_aura(Element::Cryo) || sim.enemies[enemy].has_aura(Element::Frozen) {
                ai.mult = atkc;
            }
            let pat = sim.pat_circle_on_enemy(enemy, 3.0);
            sim.queue_attack(ai, pat, 0, 1, Vec::new());
        }
    });
}

// Go engine/internal/weapons/sword/ironsting/ironsting.go
fn init_ironsting(sim: &mut Sim, idx: usize, refine: i32) {
    let dmgbuff = 0.045 + 0.015 * refine as f64;
    let sub_key = format!("ironsting-{}", sim.chars[idx].key);
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let (actor, element) = match ev {
            Event::EnemyDamage { actor, element, .. } => (*actor, *element),
            _ => return,
        };
        if sim.active != idx {
            return;
        }
        if actor != idx {
            return;
        }
        if element == Element::Physical {
            return;
        }
        if sim.mod_active(idx, "ironsting-icd") {
            return;
        }
        sim.add_status(idx, "ironsting-icd", 60, true);
        if !sim.mod_active(idx, "ironsting") {
            sim.set_var(idx, "ironsting-stacks", 0.0);
        }
        if sim.ivar(idx, "ironsting-stacks") < 2 {
            sim.set_var(idx, "ironsting-stacks", (sim.ivar(idx, "ironsting-stacks") + 1) as f64);
        }
        let stacks = sim.ivar(idx, "ironsting-stacks");
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[DMG_P] = dmgbuff * stacks as f64;
            Some(st)
        });
        sim.add_stat_mod(idx, "ironsting", 360, true, NO_STAT, false, amount, None);
    });
}

// Go engine/internal/weapons/common/lithic.go (NewLithic). Go counts the stacks in an
// OnInitialize handler; the Rust prototype takes its initial character_details snapshot
// before Initialize fires, so the count is computed live instead (zones are static, the
// result is identical at every evaluation point including Go's post-Initialize snapshot).
fn lithic_stacks(sim: &Sim) -> i32 {
    let mut count = 0;
    for c in &sim.chars {
        if c.zone == "ASSOC_TYPE_LIYUE" || c.zone == "ASSOC_TYPE_NODKRAI_ZIBAI" {
            count += 1;
        }
    }
    count
}

fn init_lithic(sim: &mut Sim, idx: usize, refine: i32) {
    let r = refine as f64;
    let amount: StatFn = Box::new(move |sim, _| {
        let stacks = lithic_stacks(sim);
        let mut st = new_stats();
        st[CR] = (0.02 + r * 0.01) * stacks as f64;
        st[ATKP] = (0.06 + r * 0.01) * stacks as f64;
        Some(st)
    });
    sim.add_stat_mod(idx, "lithic", -1, false, NO_STAT, false, amount, None);
}

// Go engine/internal/weapons/bow/heartstrings/heartstrings.go
fn heartstrings_stacks(sim: &Sim, idx: usize) -> i32 {
    let mut count = 0;
    if sim.mod_active(idx, "heartstrings-skill") {
        count += 1;
    }
    if sim.mod_active(idx, "heartstrings-bond") {
        count += 1;
    }
    if sim.mod_active(idx, "heartstrings-healing") {
        count += 1;
    }
    count
}

fn heartstrings_update(sim: &mut Sim, idx: usize) {
    let stacks = heartstrings_stacks(sim, idx);
    if sim.debug {
        let e = sim.log_new("weapon", idx as i32, "heartstrings update stacks");
        sim.log_w(e, "stacks", stacks);
        sim.log_w(e, "bol-stack", sim.mod_active(idx, "heartstrings-bond"));
        sim.log_w(e, "skill-stack", sim.mod_active(idx, "heartstrings-skill"));
        sim.log_w(e, "heal-stack", sim.mod_active(idx, "heartstrings-healing"));
    }
    if sim.ivar(idx, "heartstrings-prev-stacks") == 3 && stacks < 3 {
        // Elemental Burst CRIT Rate effect will be canceled 4s after falling under 3 stacks.
        sim.add_status(idx, "heartstrings-cr-cancel", 4 * 60, true);
    }
    sim.set_var(idx, "heartstrings-prev-stacks", stacks as f64);
}

fn heartstrings_add_stack(sim: &mut Sim, idx: usize, name: &'static str, duration: i32) {
    sim.add_status(idx, name, duration, true);
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            if !sim.mod_active(idx, name) {
                heartstrings_update(sim, idx);
            }
        }),
        duration + 1,
    );
    heartstrings_update(sim, idx);
}

fn init_heartstrings(sim: &mut Sim, idx: usize, refine: i32) {
    let r = refine as f64;
    sim.set_var(idx, "heartstrings-prev-stacks", 0.0);

    let hp_stack = 0.09 + r * 0.03;
    let hp_max_stack = 0.03 + r * 0.01;
    let amount: StatFn = Box::new(move |sim, ci| {
        let stacks = heartstrings_stacks(sim, ci) as f64;
        let mut st = new_stats();
        st[HPP] = hp_stack * stacks;
        if stacks >= 3.0 {
            st[HPP] += hp_max_stack;
        }
        Some(st)
    });
    sim.add_stat_mod(idx, "heartstrings", -1, false, HPP, false, amount, None);

    // Using skill
    let sub_key = format!("heartstrings-skill-{}", sim.chars[idx].key);
    sim.subscribe(EV_SKILL, &sub_key, move |sim, _ev| {
        if sim.active != idx {
            return;
        }
        heartstrings_add_stack(sim, idx, "heartstrings-skill", 25 * 60);
    });
    // Gaining Bond. Go subscribes to event.OnHPDebt (holder index, amount <= 0); the Rust
    // core has no OnHPDebt event. Go emits it from ModifyHPDebtByAmount on every heal with
    // amount = prevDebt - newDebt, which is 0 whenever the holder has no debt, so the stack
    // is granted on every heal of a debt-less holder. Only the flowingpurity debt path
    // (catalyst holder) can create debt in this prototype, never on a bow holder, so
    // "post-heal debt == 0" reproduces Go's amount <= 0 check exactly here.
    let sub_key = format!("heartstrings-debt-{}", sim.chars[idx].key);
    sim.subscribe(EV_HEAL, &sub_key, move |sim, ev| {
        let Event::Heal { target, .. } = ev else {
            return;
        };
        if *target != idx {
            return;
        }
        if sim.chars[idx].hp_debt > 0.0 {
            return;
        }
        heartstrings_add_stack(sim, idx, "heartstrings-bond", 25 * 60);
    });
    // Healing
    let sub_key = format!("heartstrings-heal-{}", sim.chars[idx].key);
    sim.subscribe(EV_HEAL, &sub_key, move |sim, ev| {
        let Event::Heal { caller, .. } = ev else {
            return;
        };
        if *caller != idx {
            return;
        }
        heartstrings_add_stack(sim, idx, "heartstrings-healing", 20 * 60);
    });
    // Burst CR buff if 3 stacks
    let mcr = 0.21 + r * 0.07;
    let amount: AttackFn = Box::new(move |sim, ci, info, _, _| {
        if info.attack_tag != tag::ELEMENTAL_BURST {
            return None;
        }
        if heartstrings_stacks(sim, ci) < 3 && !sim.mod_active(ci, "heartstrings-cr-cancel") {
            return None;
        }
        let mut st = new_stats();
        st[CR] = mcr;
        Some(st)
    });
    sim.add_attack_mod(idx, "heartstrings-cr", -1, false, amount);
}

// Go engine/internal/weapons/claymore/pines/pines.go
fn init_pines(sim: &mut Sim, idx: usize, refine: i32) {
    let r = refine as f64;
    let atk = 0.12 + r * 0.04;
    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[ATKP] = atk;
        Some(st)
    });
    sim.add_stat_mod(idx, "pines-atk", -1, false, NO_STAT, false, amount, None);

    let unique = 0.09 + 0.03 * r;
    let shared = 0.15 + 0.05 * r;
    let buff_duration = 12 * 60;
    let icd = (0.3 * 60.0) as i32;
    let cd = 20 * 60;

    let sub_key = format!("pines-{}", sim.chars[idx].key);
    sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
        let (actor, attack_tag) = match ev {
            Event::EnemyDamage {
                actor, attack_tag, ..
            } => (*actor, *attack_tag),
            _ => return,
        };
        if actor != idx {
            return;
        }
        if sim.active != idx {
            return;
        }
        if attack_tag != tag::NORMAL && attack_tag != tag::EXTRA {
            return;
        }
        if sim.mod_active(idx, "songofbrokenpines-cooldown") {
            return;
        }
        if sim.mod_active(idx, "songofbrokenpines-icd") {
            return;
        }
        sim.add_status(idx, "songofbrokenpines-icd", icd, true);
        let stacks = sim.ivar(idx, "pines-stacks") + 1;
        if stacks == 4 {
            sim.set_var(idx, "pines-stacks", 0.0);
            sim.add_status(idx, "songofbrokenpines-cooldown", cd, true);
            for ci in 0..sim.chars.len() {
                let unique_amount: StatFn = Box::new(move |sim, _ci| {
                    if sim.anim_state != AnimState::NormalAttack {
                        return None;
                    }
                    let mut st = new_stats();
                    st[ATK_SPD] = unique;
                    Some(st)
                });
                sim.add_stat_mod(ci, "pines-proc", buff_duration, true, ATK_SPD, false, unique_amount, None);
                let shared_amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[ATKP] = shared;
                    Some(st)
                });
                sim.add_stat_mod(ci, "millennial-atk%", buff_duration, true, ATKP, false, shared_amount, None);
            }
        } else {
            sim.set_var(idx, "pines-stacks", stacks as f64);
        }
    });
}

// Go engine/internal/weapons/bow/thundering/thundering.go
fn init_thunderingpulse(sim: &mut Sim, idx: usize, refine: i32) {
    let r = refine as f64;
    let atkp = 0.15 + r * 0.05;
    let stack = 0.09 + r * 0.03;
    let max_bonus = 0.3 + r * 0.1;
    let key = format!("thundering-pulse-{}", sim.chars[idx].key);

    sim.subscribe(EV_ENEMY_DAMAGE, &key, move |sim, ev| {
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
        if attack_tag != tag::NORMAL {
            return;
        }
        if dmg == 0.0 {
            return;
        }
        sim.add_status(idx, "thundering-pulse-normal", 300, true);
    });
    sim.subscribe(EV_SKILL, &key, move |sim, _ev| {
        if sim.active != idx {
            return;
        }
        sim.add_status(idx, "thundering-pulse-skill", 600, true);
    });
    // Go returns one shared slice holding ATKP (set at init) plus DmgP (per attack).
    let amount: AttackFn = Box::new(move |sim, ci, info, _, _| {
        let mut st = new_stats();
        st[ATKP] = atkp;
        if info.attack_tag != tag::NORMAL {
            st[DMG_P] = 0.0;
            return Some(st);
        }
        let mut count = 0;
        if sim.chars[ci].energy < sim.chars[ci].energy_max {
            count += 1;
        }
        if sim.mod_active(ci, "thundering-pulse-normal") {
            count += 1;
        }
        if sim.mod_active(ci, "thundering-pulse-skill") {
            count += 1;
        }
        let mut dmg = count as f64 * stack;
        if count >= 3 {
            dmg = max_bonus;
        }
        st[DMG_P] = dmg;
        Some(st)
    });
    sim.add_attack_mod(idx, "thundering-pulse", -1, false, amount);
}
