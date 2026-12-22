use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::prune as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct PruneKit;

const PARTICLE_ICD_KEY: &str = "prune-particle-icd";
const SKILL_RECAST_WINDOW_KEY: &str = "prune-skill-recast-window";
const SKILL_SWIRL_CHECK_ICD_KEY: &str = "prune-skill-swirl-check-icd";
const BURST_KEY: &str = "prune-burst";
const A1_SWIRL_CHECK_ICD_KEY: &str = "prune-a1-swirl-check-icd";
const A4_KEY: &str = "prune-tolling-rally";

const C1_ICD_KEY: &str = "prune-c1-icd";
const C2_KEY: &str = "prune-c2";
const C4_ICD_KEY: &str = "prune-c4-icd";
const C6_SELF_BUFF_KEY: &str = "prune-c6-self-buff";
const C6_WINDOW_KEY: &str = "prune-c6-window";
const C6_ACTIVE_BUFF_KEY: &str = "prune-c6-active-buff";

const HEX_SELF_BUFF_KEY: &str = "prune-hex-self-buff";
const HEX_TEAM_BUFF_KEY: &str = "prune-hex-team-buff";

const SKILL_INITIAL_ABIL: &str = "Ring-A-Ding-Ding! Hexhunter Chime DMG";
const BURST_DOT_ABIL: &str = "Witchlure Bell";

const VAR_SKILL_CONVERT_ELE: &str = "prune_skill_convert_ele";
const VAR_BURST_SRC: &str = "prune_burst_src";
const VAR_A4_DMGP: &str = "prune_a4_dmgp";
const VAR_C2_ATKP: &str = "prune_c2_atkp";
const VAR_C6_TICK_SRC: &str = "prune_c6_tick_src";

const ATTACK_HITMARKS: [i32; 3] = [19, 24, 42];
const ATTACK_POISE_DMG: [f64; 3] = [54.7, 54.3, 76.5];
const ATTACK_OFFSET_Y: [f64; 3] = [0.5, 0.5, 0.85];
const ATTACK_RADIUS: [f64; 3] = [1.6, 1.6, 2.3];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 47);
    t[0][ATTACK] = 23;
    t[0][WALK] = 43;

    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 54);
    t[1][ATTACK] = 49;
    t[1][CHARGE] = 50;

    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 84);
    t[2][ATTACK] = 63;
    t
};

const CHARGE_HITMARK: i32 = 46;
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(116);
    t[ATTACK] = 96;
    t[CHARGE] = 97;
    t[SKILL] = 97;
    t[BURST] = 97;
    t[DASH] = CHARGE_HITMARK;
    t[JUMP] = CHARGE_HITMARK;
    t[SWAP] = 95;
    t
};

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(59);
    t[ATTACK] = 56;
    t[SKILL] = 41;
    t[BURST] = 28;
    t[DASH] = 28;
    t[JUMP] = 29;
    t[WALK] = 44;
    t[SWAP] = 27;
    t
};

const SKILL_CONVERT_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(82);
    t[ATTACK] = 65;
    t[CHARGE] = 76;
    t[SKILL] = 69;
    t[BURST] = 67;
    t[DASH] = 67;
    t[JUMP] = 66;
    t[SWAP] = 65;
    t
};

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(82);
    t[ATTACK] = 73;
    t[SKILL] = 72;
    t[DASH] = 74;
    t[JUMP] = 73;
    t[WALK] = 73;
    t[SWAP] = 71;
    t
};

fn ele_to_code(ele: Element) -> i32 {
    match ele {
        Element::Cryo => 1,
        Element::Electro => 2,
        Element::Hydro => 3,
        Element::Pyro => 4,
        _ => 0,
    }
}

fn code_to_ele(code: i32) -> Element {
    match code {
        1 => Element::Cryo,
        2 => Element::Electro,
        3 => Element::Hydro,
        4 => Element::Pyro,
        _ => Element::NoElement,
    }
}

fn swirl_reaction_element(reaction: &str) -> Option<Element> {
    match reaction {
        "swirl-cryo" | "stellar-swirl" => Some(Element::Cryo),
        "swirl-electro" => Some(Element::Electro),
        "swirl-hydro" => Some(Element::Hydro),
        "swirl-pyro" => Some(Element::Pyro),
        _ => None,
    }
}

fn pat_circle_from_player_toward_primary(
    sim: &Sim,
    offset: Option<Point>,
    r: f64,
) -> AttackPattern {
    let ei = sim.primary_target();
    let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
    let center = match offset {
        Some(off) if off.x != 0.0 || off.y != 0.0 => calc_offset_point(sim.player_pos, off, dir),
        _ => sim.player_pos,
    };
    AttackPattern::new_circle(center, r, dir, 360.0)
}

fn make_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 18, false); // 0.3 * 60
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("prune", 5.0, Element::Anemo, delay);
    }))
}

fn make_a4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].ascension < 4 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        let atk = total_atk_non_extra(sim, idx);
        let dmg_p = ((atk - 2000.0).max(0.0) * 0.00025).min(0.5);
        sim.set_var(idx, VAR_A4_DMGP, dmg_p);

        let n = sim.chars.len();
        for ci in 0..n {
            if ci == idx {
                continue;
            }
            sim.add_attack_mod(
                ci,
                A4_KEY,
                5 * 60,
                true,
                Box::new(move |sim, _ci, ai, _key, _is_enemy| {
                    match ai.attack_tag {
                        tag::ELEMENTAL_BURST
                        | tag::ELEMENTAL_ART
                        | tag::ELEMENTAL_ART_HOLD
                        | tag::NORMAL
                        | tag::EXTRA
                        | tag::PLUNGE => {
                            let mut st = new_stats();
                            st[DMG_P] = sim.var(idx, VAR_A4_DMGP);
                            Some(st)
                        }
                        _ => None,
                    }
                }),
            );
        }
    }))
}

fn make_c1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 1 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, C1_ICD_KEY) {
            return;
        }
        sim.add_status(idx, C1_ICD_KEY, 108, false); // 1.8 * 60
        sim.add_energy(idx, "prune-c1", 2.0);
    }))
}

fn c2_on_burst(sim: &mut Sim, idx: usize, duration: i32) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    sim.set_var(idx, VAR_C2_ATKP, 0.10);
    sim.add_stat_mod(
        idx,
        C2_KEY,
        duration,
        true,
        ATKP,
        false,
        Box::new(move |sim, _| {
            let mut st = new_stats();
            st[ATKP] = sim.var(idx, VAR_C2_ATKP);
            Some(st)
        }),
        None,
    );
}

fn make_c2_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if !sim.mod_active(idx, BURST_KEY) {
            return;
        }
        let next = (sim.var(idx, VAR_C2_ATKP) + 0.05).min(0.40);
        sim.set_var(idx, VAR_C2_ATKP, next);
    }))
}

fn make_c4_ricochet_cb(
    idx: usize,
    ele: Element,
    attack_tag: i32,
    snap: Snapshot,
) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 4 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, C4_ICD_KEY) {
            return;
        }
        sim.add_status(idx, C4_ICD_KEY, 6, false);

        let Some(hit_ei) = sim.enemies.iter().position(|e| e.key == cb.target_key) else {
            return;
        };
        let search = sim.pat_circle_on_enemy(hit_ei, 8.0);
        let others: Vec<usize> = sim
            .enemies_within_area(&search)
            .into_iter()
            .filter(|&e| sim.enemies[e].key != cb.target_key)
            .collect();
        let target = if !others.is_empty() {
            let pick = sim.rng.intn(others.len() as i32) as usize;
            others[pick]
        } else {
            hit_ei
        };

        let mut ai = AttackInfo::new(
            idx,
            "Banehunter Oathhammer Ricochet (C4)",
            attack_tag,
            ele,
        );
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = 15.0;
        ai.durability = 0.0;
        ai.mult = 0.8;

        let ap = sim.pat_circle_on_enemy(target, 1.5);
        sim.queue_attack_with_snap(
            ai,
            snap.clone(),
            ap,
            63,
            vec![make_a4_cb(idx), make_c1_cb(idx), make_c2_cb(idx)],
        );
    }))
}

fn c6_tick(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, VAR_C6_TICK_SRC) != src {
        return;
    }
    let active = sim.active;
    let window_active = sim.mod_active(idx, C6_WINDOW_KEY);
    let n = sim.chars.len();
    for ci in 0..n {
        if ci == idx {
            sim.delete_mod(ci, C6_ACTIVE_BUFF_KEY);
            continue;
        }
        if ci == active && window_active && sim.mod_active(ci, A4_KEY) {
            sim.add_stat_mod(
                ci,
                C6_ACTIVE_BUFF_KEY,
                -1,
                false,
                ATK,
                false,
                Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ATK] = 350.0;
                    Some(st)
                }),
                None,
            );
            continue;
        }
        sim.delete_mod(ci, C6_ACTIVE_BUFF_KEY);
    }
    if !sim.mod_active(idx, C6_WINDOW_KEY) {
        return;
    }
    sim.add_task(Box::new(move |sim| c6_tick(sim, idx, src)), 30);
}

fn burst_tick(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, VAR_BURST_SRC) != src {
        return;
    }
    if !sim.mod_active(idx, BURST_KEY) {
        return;
    }

    let tq = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, BURST_DOT_ABIL, tag::ELEMENTAL_BURST, Element::Anemo);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURSTDOT[tq];

    let detection = sim.pat_circle_on_player(None, 10.0);
    let candidates = sim.enemies_within_area(&detection);
    let mut best: Option<(usize, f64)> = None;
    for e in candidates {
        let d = sim.player_pos.sub(sim.enemies[e].pos).mag_sq();
        if best.map(|(_, bd)| d < bd).unwrap_or(true) {
            best = Some((e, d));
        }
    }
    let Some((target, _)) = best else {
        return;
    };

    let ap = sim.pat_circle_on_enemy(target, 1.6);
    sim.queue_attack(ai, ap, 0, 0, vec![make_c2_cb(idx)]);
    sim.add_task(Box::new(move |sim| burst_tick(sim, idx, src)), 117);
}

fn skill_convert(sim: &mut Sim, idx: usize) -> ActionInfo {
    let ele = code_to_ele(sim.ivar(idx, VAR_SKILL_CONVERT_ELE));
    let te = char_talent(sim, idx, 1);

    let mut ai = AttackInfo::new(
        idx,
        "Clang Clang! Witch-tribution Comes! DMG",
        tag::ELEMENTAL_ART,
        ele,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 75.0;
    ai.durability = 25.0;
    ai.mult = T::SKILLCONVERT[te];
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = 0.05 * 60.0;
    ai.can_be_defense_halted = true;

    let cast_f = sim.f;
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.5)), 2.5);
    sim.add_task(
        Box::new(move |sim| {
            let snap = sim.make_snapshot(idx, &mut ai);
            let c4_cb = make_c4_ricochet_cb(idx, ele, tag::ELEMENTAL_ART, snap.clone());
            let ae = AttackEvent {
                info: ai,
                pattern: ap,
                snapshot: snap,
                source_frame: cast_f,
                callbacks: vec![make_a4_cb(idx), make_c1_cb(idx), make_c2_cb(idx), c4_cb],
                reacted: false,
                trace_reactions: Vec::new(),
                attack_sequence: 0,
                attack_id: 0,
                special_reaction: None,
            };
            sim.queue_dmg(ae, 0);
        }),
        30,
    );

    sim.delete_mod(idx, SKILL_RECAST_WINDOW_KEY);

    ActionInfo::abil(
        SKILL_CONVERT_FRAMES,
        SKILL_CONVERT_FRAMES[SWAP],
        AnimState::Skill,
    )
}

impl CharacterKit for PruneKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hex = sim.chars[idx].params.get("hexerei").copied().unwrap_or(1);
        sim.chars[idx].is_hexerei = hex != 0;

        // Track the ability name of Prune's current enemy hit so EV_REACTION handlers
        // can distinguish initial Skill Swirls from Burst DoT (Witchlure Bell) Swirls.
        let last_hit_abil = Rc::new(RefCell::new(String::new()));
        let lha_w = last_hit_abil.clone();
        sim.events.subscribe_enemy_hit(
            "prune-track-abil",
            Rc::new(RefCell::new(move |_sim: &mut Sim, _enemy: usize, ae: &mut AttackEvent| {
                if ae.info.actor_index == idx {
                    *lha_w.borrow_mut() = ae.info.abil.clone();
                }
            })),
        );

        // Skill recast trigger on initial Skill Swirl.
        let lha_skill = last_hit_abil.clone();
        sim.subscribe(EV_REACTION, "prune-skill-swirl", move |sim, ev| {
            let Event::Reaction {
                actor, reaction, ..
            } = ev
            else {
                return;
            };
            if *actor != idx {
                return;
            }
            if lha_skill.borrow().as_str() != SKILL_INITIAL_ABIL {
                return;
            }
            let Some(ele) = swirl_reaction_element(reaction) else {
                return;
            };
            if sim.mod_active(idx, SKILL_SWIRL_CHECK_ICD_KEY) {
                return;
            }
            sim.add_status(idx, SKILL_SWIRL_CHECK_ICD_KEY, 12, false); // 0.2 * 60
            sim.set_var(idx, VAR_SKILL_CONVERT_ELE, ele_to_code(ele) as f64);
            sim.add_status(idx, SKILL_RECAST_WINDOW_KEY, 364, true);
        });

        // A1: Burst DoT (Witchlure Bell) Swirl triggers Banehunter Oathhammer (A1).
        if sim.chars[idx].ascension >= 1 {
            let lha_a1 = last_hit_abil;
            sim.subscribe(EV_REACTION, "prune-a1-swirl", move |sim, ev| {
                let Event::Reaction {
                    actor,
                    reaction,
                    target_key,
                } = ev
                else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if lha_a1.borrow().as_str() != BURST_DOT_ABIL {
                    return;
                }
                let Some(ele) = swirl_reaction_element(reaction) else {
                    return;
                };
                let Some(ei) = sim.enemies.iter().position(|e| e.key == *target_key) else {
                    return;
                };
                if sim.mod_active(idx, A1_SWIRL_CHECK_ICD_KEY) {
                    return;
                }
                sim.add_status(idx, A1_SWIRL_CHECK_ICD_KEY, 72, false); // 1.2 * 60

                let mut ai = AttackInfo::new(
                    idx,
                    "Banehunter Oathhammer (A1)",
                    tag::ELEMENTAL_BURST,
                    ele,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 20.0;
                ai.durability = 0.0;
                ai.mult = 1.5;

                let cast_f = sim.f;
                let ap = sim.pat_circle_on_enemy(ei, 2.3);
                sim.add_task(
                    Box::new(move |sim| {
                        let snap = sim.make_snapshot(idx, &mut ai);
                        let c4_cb =
                            make_c4_ricochet_cb(idx, ele, tag::ELEMENTAL_BURST, snap.clone());
                        let ae = AttackEvent {
                            info: ai,
                            pattern: ap,
                            snapshot: snap,
                            source_frame: cast_f,
                            callbacks: vec![make_a4_cb(idx), make_c1_cb(idx), c4_cb, make_c2_cb(idx)],
                            reacted: false,
                            trace_reactions: Vec::new(),
                            attack_sequence: 0,
                            attack_id: 0,
                            special_reaction: None,
                        };
                        sim.queue_dmg(ae, 0);
                    }),
                    45,
                );
            });
        }

        // Hexerei: Secret Rite.
        if sim.chars[idx].is_hexerei {
            sim.subscribe(EV_REACTION, "prune-hex", move |sim, ev| {
                if !sim.chars[idx].is_hexerei || sim.get_hexerei_count() < 2 {
                    return;
                }
                let Event::Reaction {
                    actor, reaction, ..
                } = ev
                else {
                    return;
                };
                let triggerer = *actor;
                if !sim.chars[triggerer].is_hexerei || !sim.mod_active(triggerer, A4_KEY) {
                    return;
                }
                sim.add_stat_mod(
                    idx,
                    HEX_SELF_BUFF_KEY,
                    5 * 60,
                    true,
                    ATKP,
                    false,
                    Box::new(|_, _| {
                        let mut st = new_stats();
                        st[ATKP] = 0.60;
                        Some(st)
                    }),
                    None,
                );
                let is_swirl = matches!(
                    reaction.as_str(),
                    "swirl-cryo" | "swirl-electro" | "swirl-hydro" | "swirl-pyro"
                );
                if !is_swirl {
                    return;
                }
                sim.add_stat_mod(
                    triggerer,
                    HEX_TEAM_BUFF_KEY,
                    5 * 60,
                    true,
                    ATKP,
                    false,
                    Box::new(|_, _| {
                        let mut st = new_stats();
                        st[ATKP] = 0.30;
                        Some(st)
                    }),
                    None,
                );
            });
        }

        // C6: reactions by characters with Tolling Rally grant +350 flat ATK to Prune and active ally with Tolling Rally.
        if sim.chars[idx].cons >= 6 {
            sim.subscribe(EV_REACTION, "prune-c6-buff", move |sim, ev| {
                let Event::Reaction { actor, .. } = ev else {
                    return;
                };
                if !sim.mod_active(*actor, A4_KEY) {
                    return;
                }
                sim.add_stat_mod(
                    idx,
                    C6_SELF_BUFF_KEY,
                    330, // (5 + 0.5) * 60
                    true,
                    ATK,
                    false,
                    Box::new(|_, _| {
                        let mut st = new_stats();
                        st[ATK] = 350.0;
                        Some(st)
                    }),
                    None,
                );
                sim.add_status(idx, C6_WINDOW_KEY, 330, true);
                let src = sim.ivar(idx, VAR_C6_TICK_SRC) + 1;
                sim.set_var(idx, VAR_C6_TICK_SRC, src as f64);
                c6_tick(sim, idx, src);
            });
        }

        Ok(())
    }

    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _p: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, SKILL_RECAST_WINDOW_KEY) {
            return Some((true, Failure::NoFailure));
        }
        None
    }

    fn next_queue_item_is_valid(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
    ) -> Option<Result<(), String>> {
        if action == Action::Charge && sim.chars[idx].normal_counter == 0 {
            return Some(Err("invalid charge action".to_string()));
        }
        None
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
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let ta = char_talent(sim, idx, 0);

                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Anemo,
                );
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE_DMG[n];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][ta];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = 0.03 * 60.0;
                ai.can_be_defense_halted = true;

                let ap = pat_circle_from_player_toward_primary(
                    sim,
                    Some(Point::new(0.0, ATTACK_OFFSET_Y[n])),
                    ATTACK_RADIUS[n],
                );
                let hitmark = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());

                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let windup = if matches!(sim.anim_state, AnimState::Idle | AnimState::Swap) {
                    0
                } else {
                    10
                };
                let ta = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 120.0;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[ta];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = 0.03 * 60.0;
                ai.can_be_defense_halted = true;

                let ap = sim.pat_box_on_player(None, 3.0, 3.5);
                let hm = CHARGE_HITMARK - windup;
                sim.queue_attack(ai, ap, hm, hm, Vec::new());

                Ok(ActionInfo {
                    frames: Frames::Dynamic(Rc::new(move |_sim, next| {
                        CHARGE_FRAMES[next.index()] - windup
                    })),
                    animation_length: CHARGE_FRAMES[INVALID],
                    can_queue_after: hm,
                    state: AnimState::ChargeAttack,
                    queued: Vec::new(),
                    paused_char: None,
                })
            }
            Action::Skill => {
                if sim.mod_active(idx, SKILL_RECAST_WINDOW_KEY) {
                    return Ok(skill_convert(sim, idx));
                }
                sim.set_var(idx, VAR_SKILL_CONVERT_ELE, 0.0);

                let te = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    SKILL_INITIAL_ABIL,
                    tag::ELEMENTAL_ART,
                    Element::Anemo,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILL[te];
                ai.hitlag_factor = 0.05;
                ai.hitlag_halt_frames = 0.02 * 60.0;

                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.4)), 2.5);
                sim.queue_attack(ai, ap, 26, 26, vec![make_particle_cb(idx)]);
                sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, 25);

                Ok(ActionInfo {
                    frames: Frames::Dynamic(Rc::new(move |sim, next| {
                        if next == Action::Skill && sim.mod_active(idx, SKILL_RECAST_WINDOW_KEY) {
                            return 28;
                        }
                        SKILL_FRAMES[next.index()]
                    })),
                    animation_length: SKILL_FRAMES[INVALID],
                    can_queue_after: SKILL_FRAMES[SWAP],
                    state: AnimState::Skill,
                    queued: Vec::new(),
                    paused_char: None,
                })
            }
            Action::Burst => {
                let bonus = if sim.chars[idx].cons >= 6 { 4 * 60 } else { 0 };
                let duration = 813 + bonus;

                let tq = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "The Bell Tolls! The Hunt Is On!",
                    tag::ELEMENTAL_BURST,
                    Element::Anemo,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[tq];

                let ap = sim.pat_circle_on_player(None, 6.5);
                sim.queue_attack(ai, ap, 34, 34, Vec::new());

                let burst_status_delay = 57;
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.add_status(idx, BURST_KEY, duration - burst_status_delay, false);
                        c2_on_burst(sim, idx, duration - burst_status_delay);
                    }),
                    burst_status_delay,
                );

                let src = sim.f;
                sim.set_var(idx, VAR_BURST_SRC, src as f64);
                sim.add_task(Box::new(move |sim| burst_tick(sim, idx, src)), 137);

                sim.set_cd(idx, Action::Burst, 18 * 60);
                sim.consume_energy(idx, 18);

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[SWAP],
                    AnimState::Burst,
                ))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
