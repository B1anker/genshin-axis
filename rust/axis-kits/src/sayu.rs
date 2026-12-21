use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::sayu as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct SayuKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(23, 36);
    t[1] = init_normal_cancel_slice(29, 48);
    t[2] = init_normal_cancel_slice(26, 52);
    t[3] = init_normal_cancel_slice(35, 71);
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[23], &[29], &[14, 26], &[35]];

fn particle_cb(idx: usize, roll: bool) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        let key = if roll {
            "sayu-roll-particle-icd"
        } else {
            "sayu-kick-particle-icd"
        };
        if !cb.target_is_enemy || sim.mod_active(idx, key) {
            return;
        }
        sim.add_status(idx, key, if roll { 180 } else { 30 }, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle(
            if roll { "sayu-roll" } else { "sayu-kick" },
            if roll { 1.0 } else { 2.0 },
            Element::Anemo,
            delay,
        );
    }))
}

fn absorbed_element(sim: &Sim, idx: usize) -> Element {
    match sim.ivar(idx, "sayu_absorb") {
        1 => Element::Pyro,
        2 => Element::Hydro,
        3 => Element::Electro,
        4 => Element::Cryo,
        _ => Element::NoElement,
    }
}

fn absorb_cb(idx: usize, kick: bool) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        let ele = absorbed_element(sim, idx);
        if !cb.target_is_enemy || ele == Element::NoElement || sim.f > sim.ivar(idx, "sayu_e_end") {
            return;
        }
        let talent = char_talent(sim, idx, 1);
        let mult = if kick {
            T::SKILLABSORBEND[talent]
        } else {
            T::SKILLABSORB[talent]
        };
        let mut ai = attack_info(
            idx,
            if kick {
                "Fuufuu Whirlwind Elemental (Elemental Kick Hold)"
            } else {
                "Fuufuu Windwheel Elemental (Elemental DoT Hold)"
            },
            if kick {
                tag::ELEMENTAL_ART
            } else {
                tag::ELEMENTAL_ART_HOLD
            },
            ele,
            mult,
        );
        ai.icd_tag = icd_tag::NONE;
        let enemy = (cb.target_key - 1).max(0) as usize;
        let ap = sim.pat_circle_on_enemy(enemy, 0.1);
        sim.queue_attack(ai, ap, 1, 1, Vec::new());
    }))
}

fn skill_kick(sim: &mut Sim, idx: usize, hitmark: i32, hold: bool, particle_delay: i32) {
    let talent = char_talent(sim, idx, 1);
    let mut ai = attack_info(
        idx,
        if hold {
            "Fuufuu Whirlwind (Kick Hold)"
        } else {
            "Fuufuu Whirlwind (Kick Press)"
        },
        tag::ELEMENTAL_ART,
        Element::Anemo,
        if hold {
            T::SKILLHOLDEND[talent]
        } else {
            T::SKILLPRESSEND[talent]
        },
    );
    ai.icd_tag = icd_tag::NONE;
    ai.hitlag_halt_frames = 1.2;
    ai.hitlag_factor = 0.05;
    let snap = snap_for(sim, idx, &mut ai);
    let ap = sim.pat_circle_on_player(None, if hold { 3.0 } else { 2.5 });
    let mut callbacks = vec![particle_cb(idx, false)];
    if hold {
        callbacks.push(absorb_cb(idx, true));
    }
    sim.queue_attack_with_snap(ai, snap, ap, hitmark, callbacks);
    sim.set_cd_with_delay(
        idx,
        Action::Skill,
        if hold { 372 } else { 360 },
        particle_delay,
    );
}

impl CharacterKit for SayuKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_ENEMY_DAMAGE, "sayu-a1", move |sim, ev| {
                let Event::EnemyDamage {
                    actor, attack_tag, ..
                } = ev
                else {
                    return;
                };
                if *actor != idx
                    || sim.active != idx
                    || sim.mod_active(idx, "sayu-a1-icd")
                    || !matches!(
                        *attack_tag,
                        tag::SWIRL_PYRO | tag::SWIRL_HYDRO | tag::SWIRL_ELECTRO | tag::SWIRL_CRYO
                    )
                {
                    return;
                }
                sim.add_status(idx, "sayu-a1-icd", 120, true);
                if sim.chars[idx].cons >= 4 {
                    sim.add_energy(idx, "sayu-c4", 1.2);
                }
                let src = 300.0 + sim.stat(idx, EM) * 1.2;
                let bonus = sim.stat(idx, HEAL);
                for ci in 0..sim.chars.len() {
                    sim.heal(idx, ci, "Someone More Capable", src, bonus);
                }
            });
        }
        if sim.chars[idx].cons >= 2 {
            sim.add_attack_mod(
                idx,
                "sayu-c2",
                -1,
                false,
                Box::new(|sim, ci, ai, _, _| {
                    if ai.actor_index != ci || ai.attack_tag != tag::ELEMENTAL_ART {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = sim.var(ci, "sayu_c2");
                    Some(st)
                }),
            );
        }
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
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                const HITLAG: [&[f64]; 4] = [&[6.0], &[6.0], &[0.0, 4.8], &[4.8]];
                const DEF_HALT: [&[bool]; 4] = [&[true], &[true], &[false, true], &[true]];
                const RADII: [f64; 4] = [2.5, 2.0, 2.5, 2.8];
                for i in 0..ATTACK_HITMARKS[n].len() {
                    let mut ai = attack_info(
                        idx,
                        format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                        T::ATTACK[n][i][t],
                    );
                    ai.strike_type = StrikeType::Blunt;
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = HITLAG[n][i];
                    ai.can_be_defense_halted = DEF_HALT[n][i];
                    let ap = sim.pat_circle_player_to_primary(RADII[n]);
                    let hm = ATTACK_HITMARKS[n][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, Vec::new())),
                        hm,
                    );
                }
                let last = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let short_hold = params.get("short_hold").copied().unwrap_or(0) != 0;
                let hold = if short_hold {
                    0
                } else {
                    params.get("hold").copied().unwrap_or(0).clamp(0, 600)
                };
                if !short_hold && hold == 0 {
                    sim.set_var(idx, "sayu_c2", 0.033);
                    let talent = char_talent(sim, idx, 1);
                    let mut dot = attack_info(
                        idx,
                        "Fuufuu Windwheel (DoT Press)",
                        tag::ELEMENTAL_ART_HOLD,
                        Element::Anemo,
                        T::SKILLPRESS[talent],
                    );
                    let snap = snap_for(sim, idx, &mut dot);
                    let ap = sim.pat_circle_on_player(None, 3.0);
                    sim.queue_attack_with_snap(dot, snap, ap, 7, Vec::new());
                    skill_kick(sim, idx, 25, false, 14);
                    let mut frames = simple_ability_frames(45, 42);
                    frames[ATTACK] = 44;
                    frames[BURST] = 43;
                    frames[DASH] = 44;
                    frames[SWAP] = 42;
                    return Ok(ActionInfo::abil(frames, 42, AnimState::Skill));
                }

                let duration = if short_hold { 0 } else { hold };
                let kick_hitmark = if short_hold { 48 } else { 67 + duration };
                sim.set_var(idx, "sayu_e_end", (sim.f + kick_hitmark) as f64);
                sim.set_var(idx, "sayu_c2", 0.0);
                sim.set_var(idx, "sayu_absorb", 0.0);
                // The Rust core has no player/gadget aura query; use the primary enemy's aura.
                let enemy = sim.primary_enemy_idx();
                for (code, ele) in [
                    (1.0, Element::Pyro),
                    (2.0, Element::Hydro),
                    (3.0, Element::Electro),
                    (4.0, Element::Cryo),
                ] {
                    if sim.enemies[enemy].has_aura(ele) {
                        sim.set_var(idx, "sayu_absorb", code);
                        break;
                    }
                }
                let talent = char_talent(sim, idx, 1);
                let tick_count = if short_hold { 1 } else { duration / 30 + 1 };
                for tick in 0..tick_count {
                    let delay = 18 + tick * 30;
                    let mut dot = attack_info(
                        idx,
                        "Fuufuu Windwheel (DoT Hold)",
                        tag::ELEMENTAL_ART_HOLD,
                        Element::Anemo,
                        T::SKILLPRESS[talent],
                    );
                    dot.hitlag_halt_frames = 0.6;
                    dot.hitlag_factor = 0.05;
                    let snap = snap_for(sim, idx, &mut dot);
                    sim.add_task(
                        Box::new(move |sim| {
                            let ap = sim.pat_circle_on_player(None, 3.0);
                            sim.queue_attack_with_snap(
                                dot,
                                snap,
                                ap,
                                0,
                                vec![particle_cb(idx, true), absorb_cb(idx, false)],
                            );
                            if sim.chars[idx].cons >= 2 {
                                let bonus = (sim.var(idx, "sayu_c2") + 0.033).min(0.66);
                                sim.set_var(idx, "sayu_c2", bonus);
                            }
                        }),
                        delay,
                    );
                }
                skill_kick(
                    sim,
                    idx,
                    kick_hitmark,
                    true,
                    if short_hold { 30 } else { 50 + duration },
                );
                if !short_hold {
                    // Long-hold cooldown grows by 0.5 frames per held frame.
                    let total_cd = 360 + duration / 2;
                    sim.set_cd_with_delay(idx, Action::Skill, total_cd, 50 + duration);
                }
                let animation = if short_hold { 89 } else { 109 + duration };
                let swap = if short_hold { 87 } else { 106 + duration };
                let mut frames = simple_ability_frames(animation, swap);
                frames[SWAP] = swap;
                if !short_hold {
                    frames[DASH] = 108 + duration;
                    frames[JUMP] = 108 + duration;
                }
                Ok(ActionInfo::abil(frames, swap, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut initial = attack_info(
                    idx,
                    "Yoohoo Art: Mujina Flurry",
                    tag::ELEMENTAL_BURST,
                    Element::Anemo,
                    T::BURST[talent],
                );
                initial.icd_tag = icd_tag::NONE;
                initial.hitlag_factor = 0.05;
                initial.hitlag_halt_frames = 1.2;
                let initial_snap = snap_for(sim, idx, &mut initial);
                let ap = sim.pat_circle_player_to_primary(4.5);
                sim.queue_attack_with_snap(initial, initial_snap.clone(), ap, 12, Vec::new());
                let atk = stats_total_atk(&initial_snap.stats);
                let initial_heal = T::INITHEALFLAT[talent] + atk * T::INITHEALPP[talent];
                let initial_bonus = initial_snap.stats[HEAL];
                for ci in 0..sim.chars.len() {
                    sim.heal(
                        idx,
                        ci,
                        "Yoohoo Art: Mujina Flurry",
                        initial_heal,
                        initial_bonus,
                    );
                }

                let mut tick_ai = attack_info(
                    idx,
                    "Muji-Muji Daruma",
                    tag::ELEMENTAL_BURST,
                    Element::Anemo,
                    T::BURSTSKILL[talent],
                );
                let tick_snap = snap_for(sim, idx, &mut tick_ai);
                let tick_atk = stats_total_atk(&tick_snap.stats);
                let mut tick_heal = T::BURSTHEALFLAT[talent] + tick_atk * T::BURSTHEALPP[talent];
                if sim.chars[idx].cons >= 6 {
                    tick_ai.flat_dmg += tick_atk * (tick_snap.stats[EM] * 0.002).min(4.0);
                    tick_heal += (tick_snap.stats[EM] * 3.0).min(6000.0);
                }
                let tick_bonus = tick_snap.stats[HEAL];
                let radius = if sim.chars[idx].ascension >= 4 {
                    3.5
                } else {
                    1.0
                };
                let tick_source = sim.f;
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        for hitmark in (125..665).step_by(90) {
                            let ai = tick_ai.clone();
                            let snap = tick_snap.clone();
                            sim.add_task(
                                Box::new(move |sim| {
                                    let active = sim.active;
                                    let c1 = sim.chars[idx].cons >= 1;
                                    let need_heal = sim.chars[active].hp_ratio <= 0.7 || c1;
                                    if !need_heal || c1 {
                                        let ap = sim.pat_circle_player_to_primary(radius);
                                        sim.queue_attack_with_snap_source(
                                            ai,
                                            snap,
                                            ap,
                                            0,
                                            Vec::new(),
                                            tick_source,
                                        );
                                    }
                                    if need_heal {
                                        sim.heal(idx, active, "Muji-Muji Daruma", tick_heal, tick_bonus);
                                    }
                                }),
                                hitmark,
                            );
                        }
                    }),
                    20,
                );
                sim.set_cd(idx, Action::Burst, 1200);
                sim.consume_energy(idx, 7);
                let mut frames = simple_ability_frames(65, 64);
                frames[DASH] = 64;
                frames[SWAP] = 64;
                Ok(ActionInfo::abil(frames, 64, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
