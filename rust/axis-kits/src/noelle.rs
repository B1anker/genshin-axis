use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::noelle as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct NoelleKit;

const BURST_START: i32 = 80;
const BURST_BUFF_KEY: &str = "noelle-burst";

const ATTACK_HITMARKS: [i32; 4] = [27, 24, 19, 41];
const ATTACK_POISE_DMG: [[f64; 4]; 2] = [
    [105.8, 98.1, 115.34, 151.68],
    [132.25, 122.82, 143.865, 189.75],
];
const ATTACK_HITLAG: [f64; 4] = [0.10, 0.10, 0.09, 0.15];
const ATTACK_HITBOXES_CIRCLE: [[f64; 3]; 2] = [[2.0, 2.0, 2.0], [5.2, 5.2, 5.2]];
const ATTACK_HITBOXES_BOX: [[f64; 2]; 2] = [[2.0, 3.0], [3.3, 6.2]];
const ATTACK_OFFSETS: [f64; 4] = [1.0, 1.0, 1.0, -1.0];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 54);
    t[0][ATTACK] = 38;
    t[0][CHARGE] = 41;
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 66);
    t[1][ATTACK] = 46;
    t[1][CHARGE] = 48;
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 72);
    t[2][ATTACK] = 31;
    t[2][CHARGE] = 40;
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 112);
    t[3][ATTACK] = 106;
    t[3][CHARGE] = 109;
    t
};

const CHARGE_HIT_NUM: usize = 1;
const CHARGE_HITMARKS: [i32; 2] = [23, 26]; // last index is windup->final
const CHARGE_POISE_DMG: [f64; 2] = [60.0, 120.0];
const CHARGE_HITLAG: [f64; 2] = [0.03, 0.15];
const CHARGE_HITBOXES: [[f64; 2]; 2] = [[3.0, 3.5], [5.0, 5.5]];
const CHARGE_OFFSETS: [f64; 2] = [0.3, 0.0];
const CHARGE_FINAL_DELAY: [i32; 1] = [39 - 26];

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(108);
    t[ATTACK] = 106;
    t[SKILL] = 63;
    t[BURST] = 63;
    t[DASH] = 0;
    t[JUMP] = 0;
    t[SWAP] = 0;
    t[WALK] = 103;
    t
};

const SKILL_HITMARK: i32 = 14;
const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(78);
    t[ATTACK] = 12;
    t[CHARGE] = 13;
    t[SKILL] = 14; // uses burst frames
    t[BURST] = 14;
    t[DASH] = 11;
    t[JUMP] = 11;
    t[WALK] = 43;
    t
};

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(121);
    t[ATTACK] = 83;
    t[CHARGE] = 82;
    t[SKILL] = 82;
    t[DASH] = 81;
    t[JUMP] = 81;
    t[WALK] = 90;
    t
};

const LOW_PLUNGE_HITMARK: i32 = 39;
const HIGH_PLUNGE_HITMARK: i32 = 42;
const COLLISION_HITMARK: i32 = LOW_PLUNGE_HITMARK - 6;
const LOW_PLUNGE_POISE_DMG: f64 = 150.0;
const LOW_PLUNGE_RADIUS: f64 = 3.0;
const HIGH_PLUNGE_POISE_DMG: f64 = 200.0;
const HIGH_PLUNGE_RADIUS: f64 = 5.0;

const LOW_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(80);
    t[ATTACK] = 51;
    t[CHARGE] = 51;
    t[SKILL] = 51;
    t[BURST] = 50;
    t[DASH] = LOW_PLUNGE_HITMARK;
    t[SWAP] = 62;
    t
};

const HIGH_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(82);
    t[ATTACK] = 53;
    t[CHARGE] = 52;
    t[SKILL] = 52;
    t[BURST] = 52;
    t[DASH] = HIGH_PLUNGE_HITMARK;
    t[WALK] = 81;
    t[SWAP] = 64;
    t
};

fn reset_ca_state(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "ca_counter", 0.0);
    sim.set_var(idx, "ca_start_f", 0.0);
    sim.set_var(idx, "ca_ended", 0.0);
    sim.set_var(idx, "ca_error", 0.0);
}

fn windup_frames(sim: &Sim, idx: usize) -> i32 {
    let mut windup = 56;
    match sim.anim_state {
        AnimState::NormalAttack => {
            if sim.chars[idx].normal_counter == 3 {
                windup -= 11;
            }
        }
        AnimState::ChargeAttack => {
            windup -= 15;
            if sim.ivar(idx, "ca_start_f") != 0 {
                windup = 0;
            }
        }
        AnimState::PlungeAttack => {
            windup -= 9;
        }
        AnimState::Dash => {
            windup -= 12;
        }
        _ => {}
    }
    windup
}

fn ca_stamina_task(sim: &mut Sim, idx: usize, src: i32) {
    const TICK_INTERVAL: f64 = 0.3;
    let delay = (60.0 * TICK_INTERVAL) as i32;
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            if src != sim.ivar(idx, "ca_start_f") || sim.ivar(idx, "ca_ended") != 0 {
                return;
            }
            if sim.stam == 0.0 {
                sim.set_var(idx, "ca_ended", 1.0);
                return;
            }
            let r = sim.stam_percent(Action::Charge);
            sim.use_stam((40.0 * r) * TICK_INTERVAL, Action::Charge);
            ca_stamina_task(sim, idx, src);
        }),
        delay,
    );
}

fn apply_burst_infusion_if_active(sim: &Sim, idx: usize, ai: &mut AttackInfo, delay: i32) {
    if sim.mod_duration(idx, BURST_BUFF_KEY) > delay {
        ai.element = Element::Geo;
        ai.ignore_infusion = true;
    }
}

fn skill_heal_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if done.get() {
            return;
        }
        if sim.shield_of_type(shield_type::NOELLE_SKILL).is_some() {
            let te = char_talent(sim, idx, 1);
            let prob = if sim.chars[idx].cons >= 1 && sim.mod_active(idx, BURST_BUFF_KEY) {
                1.0
            } else {
                T::HEALCHANCE[te]
            };
            if sim.rng.float64() < prob {
                let def = total_def(sim, idx);
                let heal = T::SHIELDHEAL[te] * def + T::SHIELDHEALFLAT[te];
                let bonus = sim.stat(idx, HEAL);
                sim.heal_party(idx, "Breastplate (Attack)", heal, bonus);
                done.set(true);
            }
        }
    }))
}

fn make_a4_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].ascension < 4 {
        return None;
    }
    let done = Rc::new(Cell::new(false));
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if done.get() {
            return;
        }
        done.set(true);

        let cnt = sim.ivar(idx, "a4_counter") + 1;
        if cnt == 4 {
            sim.set_var(idx, "a4_counter", 0.0);
            if sim.cooldown(idx, Action::Skill) > 0 {
                sim.reduce_action_cooldown(idx, Action::Skill, 60);
            }
        } else {
            sim.set_var(idx, "a4_counter", cnt as f64);
        }
    })))
}

fn explode_shield(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "shield_timer", 0.0);
    let mut ai = AttackInfo::new(idx, "Breastplate (C4)", tag::ELEMENTAL_ART, Element::Geo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 100.0;
    ai.durability = 50.0;
    ai.mult = 4.0;
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = 0.15 * 60.0;
    ai.can_be_defense_halted = true;

    let ap = sim.pat_circle_on_player(None, 4.0);
    sim.queue_attack(ai, ap, 0, 0, Vec::new());
}

fn queue_charge_attack(sim: &mut Sim, idx: usize, hit_index: usize) {
    let burst_index = if sim.mod_active(idx, BURST_BUFF_KEY) { 1 } else { 0 };
    let talent = char_talent(sim, idx, 0);

    let (abil, mult) = if hit_index != CHARGE_HIT_NUM {
        ("Charge Attack", T::CHARGE[talent])
    } else {
        ("Charge Attack (Finisher)", T::CHARGEFINAL[talent])
    };
    let mut ai = AttackInfo::new(idx, abil, tag::EXTRA, Element::Physical);
    ai.icd_tag = if burst_index != 0 {
        icd_tag::NONE
    } else {
        icd_tag::NORMAL_ATTACK
    };
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = CHARGE_POISE_DMG[hit_index];
    ai.durability = 25.0;
    ai.mult = mult;
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = CHARGE_HITLAG[hit_index] * 60.0;
    ai.can_be_defense_halted = true;
    if burst_index != 0 {
        ai.element = Element::Geo;
        ai.ignore_infusion = true;
    }

    let ap = sim.pat_circle_on_player(
        Some(Point::new(0.0, CHARGE_OFFSETS[hit_index])),
        CHARGE_HITBOXES[burst_index][hit_index],
    );
    let mut cbs = vec![skill_heal_cb(idx)];
    if let Some(a4) = make_a4_cb(sim, idx) {
        cbs.push(a4);
    }
    sim.queue_attack(ai, ap, 0, 0, cbs);
}

fn plunge_collision(sim: &mut Sim, idx: usize, delay: i32) {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 0.0;
    ai.mult = T::COLLISION[talent];
    apply_burst_infusion_if_active(sim, idx, &mut ai, delay);

    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 1.0);
    sim.queue_attack(ai, ap, delay, delay, Vec::new());
}

impl CharacterKit for NoelleKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // A1 (Devotion): when active character's HP falls below 30% on HP drain,
        // create a shield equal to 400% of Noelle's DEF for 20s (60s CD).
        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_HP_DRAIN, "noelle-a1", move |sim, ev| {
                let Event::HpDrain { amount, .. } = ev else { return };
                if *amount <= 0.0 || sim.mod_active(idx, "noelle-a1-icd") {
                    return;
                }
                let active = sim.active;
                if sim.chars[active].hp_ratio >= 0.3 {
                    return;
                }
                sim.add_status(idx, "noelle-a1-icd", 3600, false);
                let mut ai = AttackInfo::new(idx, "Devotion (A1)", tag::NONE, Element::NoElement);
                let snap = sim.make_snapshot(idx, &mut ai);
                let def = snap.stats[BASE_DEF] * (1.0 + snap.stats[DEFP]) + snap.stats[DEF];
                let hp = def * 4.0;
                sim.add_shield(
                    idx,
                    shield_type::NOELLE_A1,
                    "Devotion (Shield)",
                    active as i32,
                    hp,
                    1200,
                    Element::Cryo,
                );
            });
        }

        // C2: Decreases stamina consumption of Charged Attacks by 20% and increases
        // Charged Attack DMG by 15%.
        if sim.chars[idx].cons >= 2 {
            sim.add_attack_mod(
                idx,
                "noelle-c2-dmg",
                -1,
                false,
                Box::new(|_sim, _ci, ai, _key, _is_enemy| {
                    if ai.attack_tag == tag::EXTRA {
                        let mut st = new_stats();
                        st[DMG_P] = 0.15;
                        Some(st)
                    } else {
                        None
                    }
                }),
            );
            sim.add_stam_percent_mod("noelle-c2-stam", -1, Box::new(|_, a| {
                if a == Action::Charge {
                    (-0.20, false)
                } else {
                    (0.0, false)
                }
            }));
        }

        // Clear Charge Attack state and cancel pending CA sub-actions on exiting ChargeAttackState.
        sim.subscribe(EV_STATE_CHANGE, "noelle-ca-state", move |sim, ev| {
            if let Event::StateChange { prev, next, .. } = ev {
                if *prev == AnimState::ChargeAttack && *next != AnimState::ChargeAttack {
                    reset_ca_state(sim, idx);
                    let seq = sim.ivar(idx, "ca_seq") + 1;
                    sim.set_var(idx, "ca_seq", seq as f64);
                }
            }
        });

        // C4: When Breastplate's duration expires or it is destroyed by DMG, explode for 400% ATK Geo DMG.
        if sim.chars[idx].cons >= 4 {
            sim.on_shield(shield_type::NOELLE_SKILL, move |sim, what| {
                if matches!(what, ShieldHook::Expire | ShieldHook::Damage { broke: true, .. })
                    && sim.ivar(idx, "shield_timer") > 0
                {
                    explode_shield(sim, idx);
                }
            });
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
                let counter = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hitmark = ATTACK_HITMARKS[counter];

                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Normal {counter}"),
                    tag::NORMAL,
                    Element::Physical,
                );
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[counter][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG[counter] * 60.0;
                ai.can_be_defense_halted = true;

                // Use char queue because of potential hitlag from C4.
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let burst_index = if sim.mod_active(idx, BURST_BUFF_KEY) {
                            if counter == 2 {
                                // q-n3 has different hitlag
                                ai.hitlag_halt_frames = 0.1 * 60.0;
                            }
                            ai.icd_tag = icd_tag::NONE;
                            ai.element = Element::Geo;
                            ai.ignore_infusion = true;
                            1
                        } else {
                            0
                        };
                        ai.poise_dmg = ATTACK_POISE_DMG[burst_index][counter];

                        let off = Some(Point::new(0.0, ATTACK_OFFSETS[counter]));
                        let ap = if counter == 3 {
                            let [w, h] = ATTACK_HITBOXES_BOX[burst_index];
                            sim.pat_box_on_player(off, w, h)
                        } else {
                            let r = ATTACK_HITBOXES_CIRCLE[burst_index][counter];
                            sim.pat_circle_on_player(off, r)
                        };

                        let mut cbs = vec![skill_heal_cb(idx)];
                        if let Some(a4) = make_a4_cb(sim, idx) {
                            cbs.push(a4);
                        }
                        sim.queue_attack(ai, ap, 0, 0, cbs);
                    }),
                    hitmark,
                );

                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, counter, hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                if sim.anim_state != AnimState::ChargeAttack {
                    reset_ca_state(sim, idx);
                }
                if sim.ivar(idx, "ca_error") != 0 {
                    return Err("use of delays between charge attack hits is invalid".into());
                }

                let seq = sim.ivar(idx, "ca_seq") + 1;
                sim.set_var(idx, "ca_seq", seq as f64);

                let ca_counter = sim.ivar(idx, "ca_counter") as usize;
                let ca_start_f = sim.ivar(idx, "ca_start_f");
                let ca_ended = sim.ivar(idx, "ca_ended") != 0;

                let mut final_hit = false;
                let mut hit_index = ca_counter;
                let windup = windup_frames(sim, idx);
                if ca_ended || params.get("final").copied().unwrap_or(0) != 0 {
                    final_hit = true;
                    hit_index = CHARGE_HIT_NUM;
                }
                let mut hitmark = CHARGE_HITMARKS[hit_index];

                let mut spin_frames = 0;
                let mut trans_frames = 0;
                if ca_start_f != 0 && final_hit {
                    // spin(prev) -> final(explicit)
                    let prev_idx = (ca_counter + CHARGE_HIT_NUM - 1) % CHARGE_HIT_NUM;
                    trans_frames = CHARGE_FINAL_DELAY[prev_idx];
                } else if !final_hit {
                    // spin(this) -> final(implicit)
                    trans_frames = CHARGE_FINAL_DELAY[hit_index];
                }

                if final_hit {
                    hitmark += trans_frames;
                } else {
                    spin_frames = hitmark;
                }

                let atk_spd = sim.stat(idx, ATK_SPD);
                let frames = Frames::Dynamic(Rc::new(move |_sim, next| {
                    let mut f = CHARGE_FRAMES[next.index()];
                    if f == 0 {
                        // spin/final -> dash/jump/swap
                        f = hitmark;
                    } else if !final_hit && next == Action::Charge {
                        // spin -> spin/final
                        f = hitmark;
                    } else {
                        // spin -> final -> x, final -> x
                        f += spin_frames + trans_frames;
                    }
                    windup + atk_spd_adjust(f, atk_spd)
                }));
                let can_queue_after = windup + hitmark;
                let anim_len = windup + spin_frames + trans_frames + CHARGE_FRAMES[INVALID];

                // Mark error if delayed past hitmark+1 without cancelling or chaining.
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        if sim.ivar(idx, "ca_seq") != seq {
                            return;
                        }
                        sim.set_var(idx, "ca_error", if !final_hit { 1.0 } else { 0.0 });
                    }),
                    can_queue_after + 1,
                );

                // Start a spin.
                if ca_start_f == 0 && !final_hit {
                    let src = sim.f;
                    sim.set_var(idx, "ca_start_f", src as f64);

                    if params.get("no_limit").copied().unwrap_or(0) == 0 {
                        sim.add_task(
                            Box::new(move |sim| {
                                if sim.ivar(idx, "ca_start_f") == src {
                                    sim.set_var(idx, "ca_ended", 1.0);
                                }
                            }),
                            60 * 5,
                        );
                    }

                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            if sim.ivar(idx, "ca_seq") != seq {
                                return;
                            }
                            ca_stamina_task(sim, idx, src);
                        }),
                        windup,
                    );
                }

                // Queue attack hit.
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        if sim.ivar(idx, "ca_seq") != seq {
                            return;
                        }
                        sim.add_task(
                            Box::new(move |sim| queue_charge_attack(sim, idx, hit_index)),
                            0,
                        );
                    }),
                    windup + hitmark,
                );

                // Queue cancellable tasks for when there is no explicit CAF.
                let final_start = windup + spin_frames + trans_frames;
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        if sim.ivar(idx, "ca_seq") != seq {
                            return;
                        }
                        reset_ca_state(sim, idx);
                    }),
                    final_start,
                );
                if !final_hit {
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            if sim.ivar(idx, "ca_seq") != seq {
                                return;
                            }
                            sim.add_task(
                                Box::new(move |sim| queue_charge_attack(sim, idx, CHARGE_HIT_NUM)),
                                0,
                            );
                        }),
                        final_start + CHARGE_HITMARKS[CHARGE_HIT_NUM],
                    );
                }

                sim.set_var(idx, "ca_counter", ((ca_counter + 1) % CHARGE_HIT_NUM) as f64);

                sim.next_segmented = ca_start_f != 0;
                Ok(ActionInfo {
                    frames,
                    animation_length: anim_len,
                    can_queue_after,
                    state: AnimState::ChargeAttack,
                    queued: Vec::new(),
                    paused_char: None,
                })
            }
            Action::Skill => {
                let te = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    "Breastplate",
                    tag::ELEMENTAL_ART,
                    Element::Geo,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0;
                ai.durability = 50.0;
                ai.mult = T::SHIELDDMG[te];
                ai.use_def = true;
                ai.can_be_defense_halted = true;

                let snap = sim.make_snapshot(idx, &mut ai);
                let def_factor = snap.stats[BASE_DEF] * (1.0 + snap.stats[DEFP]) + snap.stats[DEF];
                let shield_hp = T::SHIELDFLAT[te] + T::SHIELDDEF[te] * def_factor;

                // C4: OnOverwrite when re-casting Breastplate while an existing shield is active.
                if sim.chars[idx].cons >= 4 && sim.shield_of_type(shield_type::NOELLE_SKILL).is_some() {
                    explode_shield(sim, idx);
                }

                sim.add_typed_shield(Shield {
                    key: "Noelle Skill".into(),
                    target: -1,
                    owner: idx,
                    typ: shield_type::NOELLE_SKILL,
                    hp: shield_hp,
                    expiry: sim.f + 720,
                    ele: Element::Geo,
                    em_bonus: 0.0,
                });

                // Activate shield timer, on expiry explode (C4).
                sim.set_var(idx, "shield_timer", (sim.f + 720) as f64);
                sim.set_var(idx, "a4_counter", 0.0);

                // Initial E hit can proc her heal; use char queue in case of C4 hitlag.
                let cb = skill_heal_cb(idx);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let ap = sim.pat_circle_on_player(None, 2.0);
                        sim.queue_attack(ai, ap, 0, 0, vec![cb]);
                    }),
                    SKILL_HITMARK,
                );

                if sim.chars[idx].cons >= 4 {
                    sim.add_task(
                        Box::new(move |sim| {
                            if sim.ivar(idx, "shield_timer") == sim.f {
                                explode_shield(sim, idx);
                            }
                        }),
                        720,
                    );
                }

                sim.set_cd_with_delay(idx, Action::Skill, 24 * 60, 6);

                Ok(ActionInfo::abil(
                    SKILL_FRAMES,
                    SKILL_FRAMES[DASH],
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                // Fake snapshot to match Go's debug snapshot call before reading TotalDef(true).
                let mut ai_snap = AttackInfo::new(
                    idx,
                    "Sweeping Time (Stat Snapshot)",
                    tag::NONE,
                    Element::NoElement,
                );
                let _ = sim.make_snapshot(idx, &mut ai_snap);

                let burst_def_snapshot = total_def(sim, idx);
                let tq = char_talent(sim, idx, 2);
                let mut mult = T::DEFCONV[tq];
                if sim.chars[idx].cons >= 6 {
                    mult += 0.5;
                }
                let atk_bonus = mult * burst_def_snapshot;

                let mut dur = 900 + BURST_START;
                if sim.chars[idx].cons >= 6 {
                    let ext = params.get("extend").copied().unwrap_or(10).clamp(0, 10);
                    dur += ext * 60;
                }

                sim.add_stat_mod(
                    idx,
                    BURST_BUFF_KEY,
                    dur,
                    true,
                    ATK,
                    true,
                    Box::new(move |_, _| {
                        let mut st = new_stats();
                        st[ATK] = atk_bonus;
                        Some(st)
                    }),
                    None,
                );

                let mut ai = AttackInfo::new(
                    idx,
                    "Sweeping Time (Burst)",
                    tag::ELEMENTAL_BURST,
                    Element::Geo,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 150.0;
                ai.durability = 25.0;
                ai.mult = T::BURST[tq];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = 0.15 * 60.0;
                ai.can_be_defense_halted = true;

                // Burst part
                let ai_burst = ai.clone();
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let ap = sim.pat_circle_on_player(None, 6.5);
                        sim.queue_attack(ai_burst, ap, 0, 0, vec![skill_heal_cb(idx)]);
                    }),
                    24,
                );

                // Skill part
                let mut ai_skill = ai;
                ai_skill.abil = "Sweeping Time (Skill)".to_string();
                ai_skill.mult = T::BURSTSKILL[tq];
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let ap = sim.pat_circle_on_player(None, 4.0);
                        sim.queue_attack(ai_skill, ap, 0, 0, vec![skill_heal_cb(idx)]);
                    }),
                    65,
                );

                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 8);

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[DASH],
                    AnimState::Burst,
                ))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            Action::LowPlunge => {
                let airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if airborne == AirborneSource::Grounded {
                    return Err("low_plunge can only be used while airborne".into());
                }
                if params.get("collision").copied().unwrap_or(0) > 0 {
                    plunge_collision(sim, idx, COLLISION_HITMARK);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Low Plunge", tag::PLUNGE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = LOW_PLUNGE_POISE_DMG;
                ai.durability = 25.0;
                ai.mult = T::LOWPLUNGE[talent];
                apply_burst_infusion_if_active(sim, idx, &mut ai, LOW_PLUNGE_HITMARK);

                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), LOW_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, LOW_PLUNGE_HITMARK, LOW_PLUNGE_HITMARK, Vec::new());

                Ok(ActionInfo::abil(
                    LOW_PLUNGE_FRAMES,
                    LOW_PLUNGE_FRAMES[DASH],
                    AnimState::PlungeAttack,
                ))
            }
            Action::HighPlunge => {
                let airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if airborne == AirborneSource::Grounded {
                    return Err("high_plunge can only be used while airborne".into());
                }
                if params.get("collision").copied().unwrap_or(0) > 0 {
                    plunge_collision(sim, idx, COLLISION_HITMARK);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "High Plunge", tag::PLUNGE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = HIGH_PLUNGE_POISE_DMG;
                ai.durability = 25.0;
                ai.mult = T::HIGHPLUNGE[talent];
                apply_burst_infusion_if_active(sim, idx, &mut ai, HIGH_PLUNGE_HITMARK);

                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), HIGH_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, HIGH_PLUNGE_HITMARK, HIGH_PLUNGE_HITMARK, Vec::new());

                Ok(ActionInfo::abil(
                    HIGH_PLUNGE_FRAMES,
                    HIGH_PLUNGE_FRAMES[DASH],
                    AnimState::PlungeAttack,
                ))
            }
            other => make_ability(other),
        }
    }
}
