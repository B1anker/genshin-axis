use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::eula as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct EulaKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(30, 34);
    t[1] = init_normal_cancel_slice(19, 36);
    t[2] = init_normal_cancel_slice(42, 56);
    t[3] = init_normal_cancel_slice(17, 44);
    t[4] = init_normal_cancel_slice(56, 105);
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[30], &[19], &[25, 42], &[17], &[29, 56]];
const ATTACK_POISE: [f64; 5] = [101.2, 105.8, 65.55, 129.95, 68.21];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.09], &[0.12], &[0.0, 0.09], &[0.09], &[0.0, 0.12]];
const ATTACK_DEF_HALT: [&[bool]; 5] =
    [&[true], &[true], &[false, true], &[true], &[false, true]];
const ATTACK_HITBOXES: [&[f64]; 5] = [&[2.0], &[2.0], &[2.0], &[2.0], &[2.0, 3.0]];
const ATTACK_OFFSETS: [f64; 5] = [0.5, 0.5, 0.5, 0.0, 0.0];
const ATTACK_FANS: [f64; 5] = [270.0, 270.0, 360.0, 270.0, 360.0];

const SKILL_PRESS_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(48);
    t[ATTACK] = 31;
    t[BURST] = 31;
    t[DASH] = 29;
    t[JUMP] = 30;
    t[SWAP] = 29;
    t
};
const SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(100);
    t[ATTACK] = 77;
    t[BURST] = 77;
    t[DASH] = 75;
    t[JUMP] = 75;
    t[WALK] = 75;
    t
};
const SKILL_PRESS_HITMARK: i32 = 20;
const SKILL_HOLD_HITMARK: i32 = 49;
const ICEWHIRL_HITMARKS: [i32; 2] = [79, 92];
const A1_HITMARK: i32 = 108;

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(123);
    t[ATTACK] = 120;
    t[DASH] = 122;
    t[JUMP] = 121;
    t[WALK] = 117;
    t[SWAP] = 120;
    t
};
const BURST_HITMARK: i32 = 100;
const LIGHTFALL_HITMARK: i32 = 35;
const BURST_INITIAL_ABIL: &str = "Glacial Illumination (Initial)";
const BURST_LIGHTFALL_ABIL: &str = "Glacial Illumination (Lightfall)";

const BURST_KEY: &str = "eula-q";
const BURST_STACK_ICD_KEY: &str = "eula-q-stack-icd";
const GRIMHEART_ICD: &str = "eula-grimheart-icd";
const GRIMHEART_DURATION: &str = "eula-grimheart-duration";
const PRESS_PARTICLE_ICD_KEY: &str = "eula-press-particle-icd";
const HOLD_PARTICLE_ICD_KEY: &str = "eula-hold-particle-icd";

fn burst_stack_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.active != idx {
            return;
        }
        if sim.core_status_duration(BURST_KEY) == 0 {
            return;
        }
        if cb.damage == 0.0 {
            return;
        }
        if sim.mod_active(idx, BURST_STACK_ICD_KEY) {
            return;
        }
        sim.add_status(idx, BURST_STACK_ICD_KEY, (0.1 * 60.0) as i32, false);
        let count = sim.ivar(idx, "eula-burst-counter") + 1;
        sim.set_var(idx, "eula-burst-counter", count as f64);
        // C6: 50% chance to gain an additional stack
        if sim.chars[idx].cons == 6 && sim.rng.float64() < 0.5 {
            sim.set_var(idx, "eula-burst-counter", (count + 1) as f64);
        }
    }))
}

fn grimheart_stacks(sim: &mut Sim, idx: usize) -> i32 {
    if !sim.mod_active(idx, GRIMHEART_DURATION) {
        sim.set_var(idx, "eula-grimheart-stacks", 0.0);
        return 0;
    }
    let mut stacks = sim.ivar(idx, "eula-grimheart-stacks");
    if stacks > 2 {
        stacks = 2;
        sim.set_var(idx, "eula-grimheart-stacks", stacks as f64);
    }
    stacks
}

fn add_grimheart_stack(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, GRIMHEART_DURATION) {
        sim.set_var(idx, "eula-grimheart-stacks", 0.0);
    }
    let stacks = sim.ivar(idx, "eula-grimheart-stacks");
    if stacks < 2 {
        sim.set_var(idx, "eula-grimheart-stacks", (stacks + 1) as f64);
    }
    // refresh grimheart duration regardless
    sim.add_status(idx, GRIMHEART_DURATION, 1080, true);
}

fn press_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PRESS_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PRESS_PARTICLE_ICD_KEY, (0.3 * 60.0) as i32, true);
        let mut count = 1.0;
        if sim.rng.float64() < 0.5 {
            count = 2.0;
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("eula", count, Element::Cryo, delay);
    }))
}

fn hold_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, HOLD_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, HOLD_PARTICLE_ICD_KEY, (0.5 * 60.0) as i32, true);
        let mut count = 2.0;
        if sim.rng.float64() < 0.5 {
            count = 3.0;
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("eula", count, Element::Cryo, delay);
    }))
}

fn grimheart_stack_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, GRIMHEART_ICD) {
            return;
        }
        sim.add_status(idx, GRIMHEART_ICD, 18, true);
        add_grimheart_stack(sim, idx);
    }))
}

fn trigger_burst(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 2);
    let mut counter = sim.ivar(idx, "eula-burst-counter");
    if counter > 30 {
        counter = 30;
        sim.set_var(idx, "eula-burst-counter", counter as f64);
    }
    let mut ai = AttackInfo::new(idx, BURST_LIGHTFALL_ABIL, tag::ELEMENTAL_BURST, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 400.0;
    ai.durability = 50.0;
    ai.mult = T::BURSTEXPLODEBASE[talent] + T::BURSTEXPLODESTACK[talent] * counter as f64;
    sim.queue_attack(ai, sim.pat_circle_on_player(None, 6.5), LIGHTFALL_HITMARK, LIGHTFALL_HITMARK, Vec::new());
    sim.delete_core_status(BURST_KEY);
    sim.set_var(idx, "eula-burst-counter", 0.0);
}

fn eula_a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let stacks = sim.ivar(idx, "eula-grimheart-stacks");
    if stacks < 2 {
        sim.set_var(idx, "eula-grimheart-stacks", (stacks + 1) as f64);
    }
    sim.reset_action_cooldown(idx, Action::Skill);
}

fn eula_hold_skill(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let lvl = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Icetide Vortex (Hold)", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 150.0;
    ai.durability = 25.0;
    ai.hitlag_halt_frames = 0.12 * 60.0;
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;
    ai.mult = T::SKILLHOLD[lvl];
    let cbs = vec![hold_particle_cb(idx), burst_stack_cb(idx)];
    sim.queue_attack(ai, sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 5.5), SKILL_HOLD_HITMARK, SKILL_HOLD_HITMARK, cbs);

    let v = grimheart_stacks(sim, idx);

    // shred
    let shred: Option<AttackCallback> = if v > 0 {
        let res_red = T::RESRED[lvl];
        Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
            if !cb.target_is_enemy {
                return;
            }
            let e = (cb.target_key - 1).max(0) as usize;
            let dur = 7 * v * 60;
            sim.add_enemy_resist_mod(e, "eula-icewhirl-shred-cryo", Element::Cryo, -res_red, dur, true);
            sim.add_enemy_resist_mod(e, "eula-icewhirl-shred-phys", Element::Physical, -res_red, dur, true);
        })))
    } else {
        None
    };

    for i in 0..v as usize {
        // multiple brand hits
        let mut icewhirl_ai = AttackInfo::new(idx, "Icetide Vortex (Icewhirl)", tag::ELEMENTAL_ART, Element::Cryo);
        icewhirl_ai.icd_tag = icd_tag::ELEMENTAL_ART;
        icewhirl_ai.icd_group = icd_group::DEFAULT;
        icewhirl_ai.strike_type = StrikeType::Default;
        icewhirl_ai.durability = 25.0;
        icewhirl_ai.mult = T::ICEWHIRL[lvl];
        let mut cbs: Vec<AttackCallback> = Vec::new();
        if let Some(cb) = &shred {
            cbs.push(cb.clone());
        }
        cbs.push(burst_stack_cb(idx));
        let pat = sim.pat_circle_on_player(None, 3.5);
        if i == 0 {
            // per shizuka first swirl is not affected by hitlag?
            sim.queue_attack(icewhirl_ai, pat, ICEWHIRL_HITMARKS[i], ICEWHIRL_HITMARKS[i], cbs);
        } else {
            // spacing it out for stacks
            sim.queue_char_task(
                idx,
                Box::new(move |sim| {
                    sim.queue_attack(icewhirl_ai, pat, 0, 0, cbs);
                }),
                ICEWHIRL_HITMARKS[i],
            );
        }
    }
    if v == 2 {
        eula_a1(sim, idx);
    }

    // C1: consuming Grimheart grants +30% Physical DMG
    if sim.chars[idx].cons >= 1 && v > 0 {
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[PHY_P] = 0.3;
            Some(st)
        });
        let dur = (6 * v + 6) * 60;
        sim.add_stat_mod(idx, "eula-c1", dur, true, PHY_P, false, amount, None);
    }

    sim.set_var(idx, "eula-grimheart-stacks", 0.0);
    sim.delete_mod(idx, GRIMHEART_DURATION);
    let cd = if sim.chars[idx].cons >= 2 { 4 } else { 10 };
    sim.set_cd_with_delay(idx, Action::Skill, cd * 60, 46);

    Ok(ActionInfo::abil(SKILL_HOLD_FRAMES, SKILL_HOLD_FRAMES[DASH], AnimState::Skill))
}

fn eula_a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Icetide (Lightfall)", tag::ELEMENTAL_BURST, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 180.0;
    ai.durability = 25.0;
    ai.mult = T::BURSTEXPLODEBASE[talent] * 0.5;
    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 6.5);
    let delay = A1_HITMARK - (SKILL_HOLD_HITMARK + 1);
    // executed after hold e hitlag starts so it is not affected by hitlag afterwards
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            sim.queue_attack(ai, pat, delay, delay, vec![burst_stack_cb(idx)]);
        }),
        SKILL_HOLD_HITMARK + 1,
    );
}

impl CharacterKit for EulaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // burst triggers when eula leaves the field
        sim.subscribe(EV_CHARACTER_SWAP, "eula-exit", move |sim, _ev| {
            if sim.core_status_duration(BURST_KEY) > 0 {
                trigger_burst(sim, idx);
            }
        });
        // C4: +25% DMG against enemies below 50% HP with the burst initial hit (damage mode only)
        if sim.chars[idx].cons >= 4 && sim.flags.damage_mode {
            let amount: AttackFn = Box::new(move |sim, _ci, info: &AttackInfo, target_key, is_enemy| {
                if info.abil != BURST_INITIAL_ABIL {
                    return None;
                }
                if !is_enemy {
                    return None;
                }
                let e = (target_key - 1).max(0) as usize;
                if sim.enemies[e].hp / sim.enemies[e].max_hp >= 0.5 {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 0.25;
                Some(st)
            });
            sim.add_attack_mod(idx, "eula-c4", -1, false, amount);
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
                let talent = char_talent(sim, idx, 0);
                let hitmarks = ATTACK_HITMARKS[n];
                for (i, mult) in T::AUTO[n].iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = ATTACK_POISE[n];
                    ai.durability = 25.0;
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[n][i];
                    ai.mult = mult[talent];
                    let off = Some(Point::new(0.0, ATTACK_OFFSETS[n]));
                    let ap = if n == 4 {
                        sim.pat_box_on_player(off, ATTACK_HITBOXES[n][0], ATTACK_HITBOXES[n][1])
                    } else {
                        sim.pat_circle_fan_on_player(off, ATTACK_HITBOXES[n][0], ATTACK_FANS[n])
                    };
                    let hm = hitmarks[i];
                    let cb = burst_stack_cb(idx);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, vec![cb]);
                        }),
                        hm,
                    );
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hitmarks[hitmarks.len() - 1]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                if params.get("hold").copied().unwrap_or(0) != 0 {
                    return eula_hold_skill(sim, idx);
                }
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Icetide Vortex", tag::ELEMENTAL_ART, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 120.0;
                ai.durability = 25.0;
                ai.hitlag_halt_frames = 0.09 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.mult = T::SKILLPRESS[talent];
                let cbs = vec![grimheart_stack_cb(idx), press_particle_cb(idx), burst_stack_cb(idx)];
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 3.5);
                sim.queue_attack(ai, ap, SKILL_PRESS_HITMARK, SKILL_PRESS_HITMARK, cbs);
                sim.set_cd_with_delay(idx, Action::Skill, 60 * 4, 16);
                Ok(ActionInfo::abil(SKILL_PRESS_FRAMES, SKILL_PRESS_FRAMES[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                // C6 starts with 5 stacks
                let start = if sim.chars[idx].cons >= 6 { 5 } else { 0 };
                sim.set_var(idx, "eula-burst-counter", start as f64);

                let mut ai = AttackInfo::new(idx, BURST_INITIAL_ABIL, tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 0.0;
                ai.durability = 50.0;
                ai.mult = T::BURSTINITIAL[talent];
                let ap = sim.pat_circle_on_player(None, 8.0);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());
                eula_a4(sim, idx);

                // lightfall sword lights up ~9.5s from cast; deployable, not affected by hitlag
                let status_dur = 600 - LIGHTFALL_HITMARK - BURST_FRAMES[WALK] + 1;
                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_core_status(BURST_KEY, status_dur);
                    }),
                    BURST_FRAMES[WALK],
                );
                // lightfall hitmark is 600f from cast
                sim.add_task(
                    Box::new(move |sim| {
                        if sim.core_status_duration(BURST_KEY) > 0 {
                            trigger_burst(sim, idx);
                        }
                    }),
                    600 - LIGHTFALL_HITMARK,
                );

                // energy does not deplete until after animation
                sim.consume_energy(idx, 107);
                sim.set_cd_with_delay(idx, Action::Burst, 20 * 60, 97);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[WALK], AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge => {
                Err(format!("{} can only be used while airborne", if action == Action::LowPlunge { "low_plunge" } else { "high_plunge" }))
            }
            other => make_ability(other),
        }
    }
}
