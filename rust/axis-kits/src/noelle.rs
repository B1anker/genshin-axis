use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::mechanics::{shield_type, Shield};
use axis_core::sim::*;
use axis_data::talents::noelle as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct NoelleKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(27, 54);
    t[0][ATTACK] = 38;
    t[0][CHARGE] = 41;
    t[1] = init_normal_cancel_slice(24, 66);
    t[1][ATTACK] = 46;
    t[1][CHARGE] = 48;
    t[2] = init_normal_cancel_slice(19, 72);
    t[2][ATTACK] = 31;
    t[2][CHARGE] = 40;
    t[3] = init_normal_cancel_slice(41, 112);
    t[3][ATTACK] = 106;
    t[3][CHARGE] = 109;
    t
};
const ATTACK_HITMARKS: [i32; 4] = [27, 24, 19, 41];
const ATTACK_POISE: [[f64; 4]; 2] = [
    [105.8, 98.1, 115.34, 151.68],
    [132.25, 122.82, 143.865, 189.75],
];
const ATTACK_HITLAG: [f64; 4] = [0.10, 0.10, 0.09, 0.15];
// [burst][hit] with the second box component only used by N4
const ATTACK_HITBOXES: [[[f64; 2]; 4]; 2] = [
    [[2.0, 0.0], [2.0, 0.0], [2.0, 0.0], [2.0, 3.0]],
    [[5.2, 0.0], [5.2, 0.0], [5.2, 0.0], [3.3, 6.2]],
];
const ATTACK_OFFSETS: [f64; 4] = [1.0, 1.0, 1.0, -1.0];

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
const CHARGE_HITMARKS: [i32; 2] = [23, 26];
const CHARGE_POISE: [f64; 2] = [60.0, 120.0];
const CHARGE_HITLAG: [f64; 2] = [0.03, 0.15];
const CHARGE_HITBOXES: [[f64; 2]; 2] = [[3.0, 3.5], [5.0, 5.5]];
const CHARGE_OFFSETS: [f64; 2] = [0.3, 0.0];
const CHARGE_FINAL_DELAY: [i32; 1] = [13]; // spin -> final transition

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(78);
    t[ATTACK] = 12;
    t[CHARGE] = 13;
    t[SKILL] = 14;
    t[BURST] = 14;
    t[DASH] = 11;
    t[JUMP] = 11;
    t[WALK] = 43;
    t
};
const SKILL_HITMARK: i32 = 14;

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
const BURST_START: i32 = 80;
const BURST_KEY: &str = "noelle-burst";

const A1_ICD_KEY: &str = "noelle-a1-icd";

// A1: when the active character's HP falls below 30%, shield them for 400% of
// Noelle's DEF for 20s (once every 60s).
fn setup_a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.subscribe(EV_PLAYER_HP_DRAIN, "noelle-a1", move |sim, ev| {
        let Event::PlayerHpDrain { amount, .. } = ev else {
            return;
        };
        if *amount <= 0.0 {
            return;
        }
        if sim.mod_active(idx, A1_ICD_KEY) {
            return;
        }
        let active = sim.active;
        if sim.chars[active].hp_ratio >= 0.3 {
            return;
        }
        sim.add_status(idx, A1_ICD_KEY, 3600, false);
        let mut ai = AttackInfo::new(idx, "Devotion (A1)", tag::NONE, Element::NoElement);
        let snap = sim.make_snapshot(idx, &mut ai);
        sim.add_shield(Shield {
            owner: idx,
            target: active as i32,
            name: "Devotion (Shield)".to_string(),
            src: sim.f,
            typ: shield_type::NOELLE_A1,
            ele: Element::Cryo,
            hp: stats_total_def(&snap.stats) * 4.0,
            expires: sim.f + 1200,
            on_overwrite: None,
        });
    });
}

// A4: every 4 normal/charged hits reduces Breastplate's CD by 1s.
fn a4_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let count = sim.ivar(idx, "noelle-a4-count") + 1;
        if count == 4 {
            sim.set_var(idx, "noelle-a4-count", 0.0);
            if sim.cooldown(idx, Action::Skill) > 0 {
                sim.reduce_action_cooldown(idx, Action::Skill, 60);
            }
        } else {
            sim.set_var(idx, "noelle-a4-count", count as f64);
        }
    }))
}

// C2: +15% DMG on charged attacks and 20% cheaper charged attacks.
fn setup_c2(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    let amount: AttackFn = Box::new(move |_, _, info: &AttackInfo, _, _| {
        if info.attack_tag == tag::EXTRA {
            let mut st = new_stats();
            st[DMG_P] = 0.15;
            return Some(st);
        }
        None
    });
    sim.add_attack_mod(idx, "noelle-c2-dmg", -1, false, amount);
    sim.add_stam_percent_mod("noelle-c2-stam", -1, Box::new(move |a: Action| {
        if a == Action::Charge {
            (-0.20, false)
        } else {
            (0.0, false)
        }
    }));
}

// Heals on Breastplate/Burst hits while the Breastplate shield is up; 50% chance
// (100% with C1 during burst) scaled by the attack snapshot's DEF.
fn skill_heal_cb(idx: usize) -> AttackCallback {
    let healed = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || healed.get() {
            return;
        }
        if sim.shield_of_type(shield_type::NOELLE_SKILL).is_none() {
            return;
        }
        let prob = if sim.chars[idx].cons >= 1 && sim.mod_active(idx, BURST_KEY) {
            1.0
        } else {
            T::HEALCHANCE[char_talent(sim, idx, 1)]
        };
        if sim.rng.float64() < prob {
            healed.set(true);
            let stats = sim.trace_stats_collect(idx).0;
            let talent = char_talent(sim, idx, 1);
            let heal = T::SHIELDHEAL[talent] * stats_total_def(&stats) + T::SHIELDHEALFLAT[talent];
            sim.heal_all(idx, "Breastplate (Attack)", heal, stats[HEAL]);
        }
    }))
}

// C4: Breastplate explodes for 400% ATK Geo DMG when it is overwritten by a
// recast or when it expires naturally (Go noelleShield.OnOverwrite/OnExpire;
// the damage-triggered break has no enemy-to-player damage in this engine).
fn explode_shield(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "noelle-shield-timer", 0.0);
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

fn total_def_non_extra(sim: &Sim, idx: usize) -> f64 {
    sim.non_extra_stat(idx, BASE_DEF) * (1.0 + sim.non_extra_stat(idx, DEFP)) + sim.non_extra_stat(idx, DEF)
}

// The burst Geo infusion lasts exactly as long as the burst stat mod; both the
// mod and this char task shift with hitlag, so they stay in sync.
fn schedule_infusion_expiry(sim: &mut Sim, idx: usize, delay: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            if sim.mod_active(idx, BURST_KEY) {
                let remaining = sim.chars[idx].status_duration(BURST_KEY, sim.f);
                schedule_infusion_expiry(sim, idx, remaining);
            } else {
                sim.infusions[idx] = None;
            }
        }),
        delay,
    );
}

fn ca_windup(sim: &Sim, idx: usize, start_f: i32) -> i32 {
    let mut windup = 56;
    match sim.anim_state {
        AnimState::NormalAttack => {
            if sim.chars[idx].normal_counter == 3 {
                windup -= 11;
            }
        }
        AnimState::ChargeAttack => {
            windup -= 15;
            if start_f != 0 {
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

// Charged attack stamina drain: 40 * stam-mult * 0.3 every 18 frames while the
// spin is up.
fn ca_stamina_task(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            if src != sim.ivar(idx, "noelle-ca-start") || sim.ivar(idx, "noelle-ca-ended") == 1 {
                return;
            }
            if sim.stam == 0.0 {
                sim.set_var(idx, "noelle-ca-ended", 1.0);
                return;
            }
            let mut r = 1.0 + sim.stam_percent_mod(Action::Charge);
            if r < 0.0 {
                r = 0.0;
            }
            sim.use_stam(40.0 * r * 0.3, Action::Charge);
            ca_stamina_task(sim, idx, src);
        }),
        18,
    );
}

fn queue_charge_attack(sim: &mut Sim, idx: usize, hit_index: usize) {
    let mut burst_index = 0;
    if sim.mod_active(idx, BURST_KEY) {
        burst_index = 1;
    }
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "", tag::EXTRA, Element::Physical);
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = CHARGE_POISE[hit_index];
    ai.durability = 25.0;
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = CHARGE_HITLAG[hit_index] * 60.0;
    ai.can_be_defense_halted = true;
    if hit_index != 1 {
        ai.abil = "Charge Attack".to_string();
        ai.mult = T::CHARGE[talent];
    } else {
        ai.abil = "Charge Attack (Finisher)".to_string();
        ai.mult = T::CHARGEFINAL[talent];
    }
    if burst_index != 0 {
        ai.icd_tag = icd_tag::NONE;
    }
    let ap = sim.pat_circle_on_player(
        Some(Point::new(0.0, CHARGE_OFFSETS[hit_index])),
        CHARGE_HITBOXES[burst_index][hit_index],
    );
    let mut cbs = vec![skill_heal_cb(idx)];
    if sim.chars[idx].ascension >= 4 {
        cbs.push(a4_cb(idx));
    }
    sim.queue_attack(ai, ap, 0, 0, cbs);
}

impl CharacterKit for NoelleKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        setup_a1(sim, idx);
        setup_c2(sim, idx);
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
                let counter = sim.chars[idx].normal_counter;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.durability = 25.0;
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
                ai.can_be_defense_halted = true;
                ai.mult = T::ATTACK[n][talent];
                let heal_cb = skill_heal_cb(idx);
                let has_a4 = sim.chars[idx].ascension >= 4;
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let mut burst_index = 0;
                        if sim.mod_active(idx, BURST_KEY) {
                            burst_index = 1;
                            if counter == 2 {
                                // burst N3 has different hitlag
                                ai.hitlag_halt_frames = 0.1 * 60.0;
                            }
                            ai.icd_tag = icd_tag::NONE;
                        }
                        ai.poise_dmg = ATTACK_POISE[burst_index][counter as usize];
                        let off = Some(Point::new(0.0, ATTACK_OFFSETS[counter as usize]));
                        let ap = if counter == 3 {
                            sim.pat_box_on_player(
                                off,
                                ATTACK_HITBOXES[burst_index][3][0],
                                ATTACK_HITBOXES[burst_index][3][1],
                            )
                        } else {
                            sim.pat_circle_on_player(off, ATTACK_HITBOXES[burst_index][counter as usize][0])
                        };
                        let mut cbs = vec![heal_cb];
                        if has_a4 {
                            cbs.push(a4_cb(idx));
                        }
                        sim.queue_attack(ai, ap, 0, 0, cbs);
                    }),
                    ATTACK_HITMARKS[n],
                );
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, ATTACK_HITMARKS[n]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                // spin/finisher state machine (Go ChargeState)
                if !matches!(sim.anim_state, AnimState::ChargeAttack) {
                    sim.set_var(idx, "noelle-ca-start", 0.0);
                    sim.set_var(idx, "noelle-ca-ended", 0.0);
                    sim.set_var(idx, "noelle-ca-error", 0.0);
                }
                if sim.ivar(idx, "noelle-ca-error") == 1 {
                    return Err("use of delays between charge attack hits is invalid".to_string());
                }
                let start_f = sim.ivar(idx, "noelle-ca-start");
                let ended = sim.ivar(idx, "noelle-ca-ended") == 1;
                let is_final = ended || params.get("final").copied().unwrap_or(0) != 0;
                let hit_index = if is_final { 1 } else { 0 };
                let windup = ca_windup(sim, idx, start_f);
                let mut spin = 0;
                let mut trans = 0;
                let mut hitmark = CHARGE_HITMARKS[hit_index];
                if start_f != 0 && is_final {
                    // spin(prev) -> final(explicit)
                    trans = CHARGE_FINAL_DELAY[0];
                } else if !is_final {
                    // spin(this) -> final(implicit)
                    trans = CHARGE_FINAL_DELAY[0];
                }
                if is_final {
                    hitmark += trans;
                } else {
                    spin = hitmark;
                }
                let final_start = windup + spin + trans;

                let atk_spd = sim.stat(idx, ATK_SPD);
                let mut fr = [0i32; FRAMES_LEN];
                for i in 0..FRAMES_LEN {
                    let mut f = CHARGE_FRAMES[i];
                    if f == 0 {
                        // spin/final -> dash/jump/swap
                        f = hitmark;
                    } else if !is_final && i == CHARGE {
                        // spin -> spin/final
                        f = hitmark;
                    } else {
                        // spin -> final -> x, final -> x
                        f += spin + trans;
                    }
                    fr[i] = windup + atk_spd_adjust(f, atk_spd);
                }

                let mut info = ActionInfo {
                    frames: Frames::Abil(fr),
                    animation_length: windup + spin + trans + CHARGE_FRAMES[INVALID],
                    can_queue_after: windup + hitmark,
                    state: AnimState::ChargeAttack,
                    queued: Vec::new(),
                    on_removed: None,
                    paused_char: None,
                };
                info.on_removed(move |sim, next| {
                    if next != AnimState::ChargeAttack {
                        sim.set_var(idx, "noelle-ca-start", 0.0);
                        sim.set_var(idx, "noelle-ca-ended", 0.0);
                        sim.set_var(idx, "noelle-ca-error", 0.0);
                    }
                });
                info.queue_action(info.can_queue_after + 1, move |sim| {
                    sim.set_var(idx, "noelle-ca-error", if is_final { 0.0 } else { 1.0 });
                });
                if start_f == 0 && !is_final {
                    let src = sim.f;
                    sim.set_var(idx, "noelle-ca-start", src as f64);
                    if params.get("no_limit").copied().unwrap_or(0) == 0 {
                        sim.add_task(
                            Box::new(move |sim| {
                                if sim.ivar(idx, "noelle-ca-start") == src {
                                    sim.set_var(idx, "noelle-ca-ended", 1.0);
                                }
                            }),
                            60 * 5,
                        );
                    }
                    info.queue_action(windup, move |sim| ca_stamina_task(sim, idx, src));
                }
                info.queue_action(windup + hitmark, move |sim| {
                    sim.add_task(Box::new(move |sim| queue_charge_attack(sim, idx, hit_index)), 0);
                });
                info.queue_action(final_start, move |sim| {
                    sim.set_var(idx, "noelle-ca-start", 0.0);
                    sim.set_var(idx, "noelle-ca-ended", 0.0);
                    sim.set_var(idx, "noelle-ca-error", 0.0);
                });
                if !is_final {
                    info.queue_action(final_start + CHARGE_HITMARKS[1], move |sim| {
                        sim.add_task(Box::new(move |sim| queue_charge_attack(sim, idx, 1)), 0);
                    });
                }
                Ok(info)
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Breastplate", tag::ELEMENTAL_ART, Element::Geo);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0;
                ai.durability = 50.0;
                ai.mult = T::SHIELDDMG[talent];
                ai.use_def = true;
                ai.can_be_defense_halted = true;
                let snap = snap_for(sim, idx, &mut ai);

                // add shield first; C4 explodes the old Breastplate on overwrite
                let def_factor = stats_total_def(&snap.stats);
                let shield_hp = T::SHIELDFLAT[talent] + T::SHIELDDEF[talent] * def_factor;
                let on_overwrite = if sim.chars[idx].cons >= 4 {
                    Some(Box::new(move |sim: &mut Sim| explode_shield(sim, idx)) as Box<dyn FnOnce(&mut Sim)>)
                } else {
                    None
                };
                sim.add_shield(Shield {
                    owner: idx,
                    target: -1,
                    name: "Noelle Skill".to_string(),
                    src: sim.f,
                    typ: shield_type::NOELLE_SKILL,
                    ele: Element::Geo,
                    hp: shield_hp,
                    expires: sim.f + 720,
                    on_overwrite,
                });

                sim.set_var(idx, "noelle-shield-timer", (sim.f + 720) as f64);
                sim.set_var(idx, "noelle-a4-count", 0.0);

                // initial E hit can proc her heal
                let heal_cb = skill_heal_cb(idx);
                let ai_hit = ai.clone();
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let ap = sim.pat_circle_on_player(None, 2.0);
                        sim.queue_attack(ai_hit, ap, 0, 0, vec![heal_cb]);
                    }),
                    SKILL_HITMARK,
                );

                if sim.chars[idx].cons >= 4 {
                    sim.add_task(
                        Box::new(move |sim| {
                            if sim.ivar(idx, "noelle-shield-timer") == sim.f {
                                explode_shield(sim, idx);
                            }
                        }),
                        720,
                    );
                }

                sim.set_cd_with_delay(idx, Action::Skill, 24 * 60, 6);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[DASH], AnimState::Skill))
            }
            Action::Burst => {
                // DEF -> ATK conversion stat mod (geo infusion handled via a synced infusion)
                let talent = char_talent(sim, idx, 2);
                let mult = T::DEFCONV[talent] + if sim.chars[idx].cons >= 6 { 0.5 } else { 0.0 };
                let def = total_def_non_extra(sim, idx);
                let atk_added = mult * def;
                let mut dur = 900 + BURST_START;
                if sim.chars[idx].cons >= 6 {
                    let mut ext = params.get("extend").copied().unwrap_or(10);
                    if ext < 0 {
                        ext = 0;
                    }
                    if ext > 10 {
                        ext = 10;
                    }
                    dur += ext * 60;
                }
                let atk_added_c = atk_added;
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[ATK] = atk_added_c;
                    Some(st)
                });
                sim.add_stat_mod(idx, BURST_KEY, dur, true, ATK, true, amount, None);

                // Go implements the Geo infusion as a snapshot modification for
                // normal/plunge/charged attacks while the burst mod is active.
                sim.add_weapon_infuse(
                    idx,
                    "noelle-burst-infusion",
                    Element::Geo,
                    -1,
                    false,
                    &[tag::NORMAL, tag::PLUNGE, tag::EXTRA],
                );
                schedule_infusion_expiry(sim, idx, dur);

                // Burst part
                let mut ai = AttackInfo::new(idx, "Sweeping Time (Burst)", tag::ELEMENTAL_BURST, Element::Geo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 150.0;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = 0.15 * 60.0;
                ai.can_be_defense_halted = true;

                let heal_cb = skill_heal_cb(idx);
                let ai_burst = ai.clone();
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let ap = sim.pat_circle_on_player(None, 6.5);
                        sim.queue_attack(ai_burst, ap, 0, 0, vec![heal_cb]);
                    }),
                    24,
                );

                // Skill part
                let mut ai_skill = ai;
                ai_skill.abil = "Sweeping Time (Skill)".to_string();
                ai_skill.mult = T::BURSTSKILL[talent];
                let heal_cb = skill_heal_cb(idx);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let ap = sim.pat_circle_on_player(None, 4.0);
                        sim.queue_attack(ai_skill, ap, 0, 0, vec![heal_cb]);
                    }),
                    65,
                );

                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 8);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[DASH], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
