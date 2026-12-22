use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::sucrose as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct SucroseKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(17, 28);
    t[0][ATTACK] = 17;
    t[0][CHARGE] = 20;
    t[1] = init_normal_cancel_slice(18, 38);
    t[1][ATTACK] = 26;
    t[1][CHARGE] = 18;
    t[2] = init_normal_cancel_slice(28, 46);
    t[2][ATTACK] = 33;
    t[2][CHARGE] = 28;
    t[3] = init_normal_cancel_slice(28, 65);
    t[3][ATTACK] = 51;
    t[3][CHARGE] = 54;
    t
};
const ATTACK_HITMARKS: [i32; 4] = [17, 18, 28, 28];
const ATTACK_RADIUS: [f64; 4] = [1.0, 1.0, 1.0, 2.0];

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(68);
    t[ATTACK] = 57;
    t[CHARGE] = 56;
    t[SKILL] = 56;
    t[BURST] = 57;
    t[DASH] = 11;
    t[JUMP] = 11;
    t[SWAP] = 56;
    t
};

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(65);
    t[ATTACK] = 49;
    t[CHARGE] = 48;
    t[SKILL] = 48;
    t[DASH] = 47;
    t[JUMP] = 47;
    t[SWAP] = 47;
    t
};

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, "sucrose-particle-icd") {
            return;
        }
        sim.add_status(idx, "sucrose-particle-icd", 24, false);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("sucrose", 4.0, Element::Anemo, delay);
    }))
}

fn sucrose_a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let em = sim.non_extra_stat(idx, EM) * 0.20;
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[EM] = em;
            Some(st)
        });
        sim.add_stat_mod(ci, "sucrose-a4", 480, true, EM, true, amount, None);
    }
}

fn skill_a4_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        sucrose_a4(sim, idx);
    }))
}

fn burst_a4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        sucrose_a4(sim, idx);
    }))
}

fn absorb_check_at(sim: &Sim, pat: &AttackPattern) -> Element {
    for ele in [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo] {
        for e in 0..sim.enemies.len() {
            if !sim.attack_will_land_enemy(e, pat) {
                continue;
            }
            let en = &sim.enemies[e];
            // Go AuraContains counts Burning as Pyro and Frozen as Cryo.
            // shortcut: gadgets/player auras are not checked because the core exposes neither.
            let hit = en.has_aura(ele)
                || (ele == Element::Pyro && en.aura_dura(mod_key::BURNING) > ZERO_DUR)
                || (ele == Element::Cryo && en.aura_dura(mod_key::FROZEN) > ZERO_DUR);
            if hit {
                return ele;
            }
        }
    }
    Element::NoElement
}

fn c4_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let count = sim.ivar(idx, "sucrose-c4-count") + 1;
        if count < 7 {
            sim.set_var(idx, "sucrose-c4-count", count as f64);
            return;
        }
        sim.set_var(idx, "sucrose-c4-count", 0.0);
        let cd_reduction = 60 * ((sim.rng.float64() * 6.0 + 1.0) as i32);
        sim.reduce_action_cooldown(idx, Action::Skill, cd_reduction);
    }))
}

fn sucrose_c6(sim: &mut Sim, ele: Element) {
    let stat = ele.dmg_stat();
    if stat == NO_STAT {
        return;
    }
    for ci in 0..sim.chars.len() {
        let amount: StatFn = Box::new(move |sim, _| {
            let mut st = new_stats();
            st[stat] = 0.20;
            if sim.chars[ci].is_hexerei {
                st[stat] += 0.085714;
            }
            Some(st)
        });
        sim.add_stat_mod(ci, "sucrose-c6", 600, true, stat, false, amount, None);
    }
}

fn hex_on_skill(sim: &mut Sim, idx: usize) {
    if !sim.chars[idx].is_hexerei || sim.get_hexerei_count() < 2 {
        return;
    }
    for ci in 0..sim.chars.len() {
        sim.add_attack_mod(
            ci,
            "sucrose-hexerei-skill",
            15 * 60,
            true,
            Box::new(|_, _, info, _, _| {
                if !matches!(
                    info.attack_tag,
                    tag::NORMAL
                        | tag::EXTRA
                        | tag::PLUNGE
                        | tag::ELEMENTAL_ART
                        | tag::ELEMENTAL_ART_HOLD
                        | tag::ELEMENTAL_BURST
                ) {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 0.0571428;
                Some(st)
            }),
        );
    }
}

fn hex_on_burst(sim: &mut Sim, idx: usize) {
    if !sim.chars[idx].is_hexerei || sim.get_hexerei_count() < 2 {
        return;
    }
    for ci in 0..sim.chars.len() {
        if !sim.chars[ci].is_hexerei {
            continue;
        }
        sim.add_attack_mod(
            ci,
            "sucrose-hexerei-burst",
            20 * 60,
            true,
            Box::new(|_, _, info, _, _| {
                if !matches!(
                    info.attack_tag,
                    tag::NORMAL
                        | tag::EXTRA
                        | tag::PLUNGE
                        | tag::ELEMENTAL_ART
                        | tag::ELEMENTAL_ART_HOLD
                        | tag::ELEMENTAL_BURST
                ) {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 0.0714285;
                Some(st)
            }),
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn schedule_absorb_check(
    sim: &mut Sim,
    idx: usize,
    absorb: Rc<Cell<Element>>,
    pat: AttackPattern,
    count: i32,
    maxcount: i32,
    delay: i32,
) {
    sim.add_task(
        Box::new(move |sim| {
            if count == maxcount {
                return;
            }
            let ele = absorb_check_at(sim, &pat);
            if ele != Element::NoElement {
                absorb.set(ele);
                if sim.chars[idx].cons >= 6 {
                    sucrose_c6(sim, ele);
                }
                return;
            }
            schedule_absorb_check(sim, idx, absorb, pat, count + 1, maxcount, 18);
        }),
        delay,
    );
}

// A1: triggering Swirl grants +50 EM for 8s to party members matching the swirled element.
// The core has no swirl event, so read the reaction entries appended for Sucrose during the
// Anemo application (deferred to the same frame so reactions have run).
// shortcut: no OnStellarSwirl and deferred by one task; upgrade when core emits swirl events.
fn setup_a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let seen = Rc::new(Cell::new(0usize));
    sim.subscribe(EV_ELEMENT_APPLIED, "sucrose-a1", move |sim, ev| {
        let Event::ElementApplied { actor, element, .. } = ev else {
            return;
        };
        if *actor != idx || *element != Element::Anemo {
            return;
        }
        let seen = seen.clone();
        sim.add_task(
            Box::new(move |sim| {
                let reactions: Vec<String> = match sim.stats.as_ref() {
                    Some(st) => {
                        let list = &st.chars[idx].reaction_events;
                        if list.len() <= seen.get() {
                            return;
                        }
                        let out = list[seen.get()..].iter().map(|e| e.reaction.clone()).collect();
                        seen.set(list.len());
                        out
                    }
                    None => return,
                };
                if sim.chars[idx].ascension < 1 {
                    return;
                }
                let f = sim.f;
                for rt in reactions {
                    let (ele, icd_key) = match rt.as_str() {
                        "swirl-pyro" => (Element::Pyro, "sucrose-a1-pyro-icd"),
                        "swirl-hydro" => (Element::Hydro, "sucrose-a1-hydro-icd"),
                        "swirl-electro" => (Element::Electro, "sucrose-a1-electro-icd"),
                        "swirl-cryo" => (Element::Cryo, "sucrose-a1-cryo-icd"),
                        // Go subscribes OnStellarSwirl with its own swirlfunc (own ICD).
                        "stellar-swirl" => (Element::Cryo, "sucrose-a1-stellar-icd"),
                        _ => continue,
                    };
                    if f < sim.ivar(idx, icd_key) {
                        continue;
                    }
                    sim.set_var(idx, icd_key, (f + 1) as f64);
                    for ci in 0..sim.chars.len() {
                        if sim.chars[ci].element != ele {
                            continue;
                        }
                        let amount: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[EM] = 50.0;
                            Some(st)
                        });
                        sim.add_stat_mod(ci, "sucrose-a1", 480, true, EM, false, amount, None);
                    }
                }
            }),
            0,
        );
    });
}

impl CharacterKit for SucroseKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hex = sim.chars[idx].params.get("hexerei").copied().unwrap_or(1);
        sim.chars[idx].is_hexerei = hex != 0;
        if sim.chars[idx].cons >= 1 {
            let cd = &mut sim.chars[idx].cooldowns[Action::Skill.index()];
            cd.additional = 1;
            cd.max_charges = 2;
            cd.charges = 2;
        }
        setup_a1(sim, idx);
        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Anemo);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];
                let ap = sim.pat_circle_player_to_primary(ATTACK_RADIUS[n]);
                let hm = ATTACK_HITMARKS[n];
                let cbs = if sim.chars[idx].cons >= 4 { vec![c4_cb(idx)] } else { Vec::new() };
                sim.queue_attack(ai, ap, hm, hm, cbs);
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let windup = if matches!(sim.anim_state, AnimState::NormalAttack | AnimState::ChargeAttack) {
                    15
                } else {
                    0
                };
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.2)), 3.2, 7.5);
                let cbs = if sim.chars[idx].cons >= 4 { vec![c4_cb(idx)] } else { Vec::new() };
                sim.queue_attack(ai, ap, 54 - windup, 54 - windup, cbs);
                let mut fr = init_abil_slice(71);
                fr[ATTACK] = 69;
                fr[CHARGE] = 66;
                fr[SKILL] = 60;
                fr[BURST] = 61;
                fr[DASH] = 54;
                fr[JUMP] = 54;
                fr[SWAP] = 54;
                if windup != 0 {
                    for v in fr.iter_mut() {
                        *v -= windup;
                    }
                }
                Ok(ActionInfo::abil(fr, 54 - windup, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    "Astable Anemohypostasis Creation-6308",
                    tag::ELEMENTAL_ART,
                    Element::Anemo,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 5.0)), 6.0);
                sim.queue_attack(ai, ap, 0, 42, vec![skill_a4_cb(idx), particle_cb(idx)]);
                sim.set_cd_with_delay(idx, Action::Skill, 900, 9);
                hex_on_skill(sim, idx);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let duration = if sim.chars[idx].cons >= 2 { 480 } else { 360 };
                sim.add_core_status("sucroseburst", duration);
                let mut ai = AttackInfo::new(
                    idx,
                    "Forbidden Creation-Isomer 75/Type II",
                    tag::ELEMENTAL_BURST,
                    Element::Anemo,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURSTDOT[talent];
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 5.0)), 8.0);
                let snap = sim.make_snapshot(idx, &mut ai);
                let mut ai_abs = AttackInfo::new(
                    idx,
                    "Forbidden Creation-Isomer 75/Type II (Absorb)",
                    tag::ELEMENTAL_BURST,
                    Element::NoElement,
                );
                ai_abs.icd_tag = icd_tag::NONE;
                ai_abs.icd_group = icd_group::DEFAULT;
                ai_abs.strike_type = StrikeType::Default;
                ai_abs.durability = 25.0;
                ai_abs.mult = T::BURSTABSORB[talent];
                let snap_abs = sim.make_snapshot(idx, &mut ai_abs);

                let absorb = Rc::new(Cell::new(Element::NoElement));
                let absorb_pat = sim.pat_box_on_player(Some(Point::new(0.0, 4.0)), 2.5, 2.5);
                schedule_absorb_check(
                    sim,
                    idx,
                    absorb.clone(),
                    absorb_pat,
                    0,
                    duration / 18,
                    136,
                );

                let a4 = burst_a4_cb(idx);
                let mut i = 137;
                while i <= duration + 5 {
                    sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), i, vec![a4.clone()]);
                    let absorb_c = absorb.clone();
                    let ai_abs_c = ai_abs.clone();
                    let snap_abs_c = snap_abs.clone();
                    let ap_c = ap.clone();
                    sim.add_task(
                        Box::new(move |sim| {
                            let ele = absorb_c.get();
                            if ele != Element::NoElement {
                                let mut a = ai_abs_c.clone();
                                a.element = ele;
                                sim.queue_attack_with_snap(a, snap_abs_c.clone(), ap_c.clone(), 0, Vec::new());
                            }
                        }),
                        i,
                    );
                    i += 113;
                }
                sim.set_cd_with_delay(idx, Action::Burst, 1200, 18);
                sim.consume_energy(idx, 21);
                hex_on_burst(sim, idx);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[DASH], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
