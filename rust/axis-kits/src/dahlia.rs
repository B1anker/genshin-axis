use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::mechanics::{shield_type, Shield};
use axis_core::sim::*;
use axis_data::talents::dahlia as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct DahliaKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(15, 32);
    t[0][ATTACK] = 21;
    t[0][CHARGE] = 21;
    t[1] = init_normal_cancel_slice(13, 34);
    t[1][ATTACK] = 21;
    t[1][CHARGE] = 21;
    t[2] = init_normal_cancel_slice(15, 47);
    t[2][ATTACK] = 39;
    t[2][CHARGE] = 39;
    t[3] = init_normal_cancel_slice(21, 71);
    t[3][WALK] = 62;
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[15], &[13], &[14, 15], &[21]];
const ATTACK_HITLAG: [&[f64]; 4] = [&[0.03], &[0.03], &[0.06, 0.06], &[0.09]];
const ATTACK_HITBOXES: [&[f64]; 4] = [&[1.5], &[1.7], &[1.7, 1.5], &[2.2]];
const ATTACK_OFFSETS: [&[f64]; 4] = [&[0.5], &[0.5], &[0.3, 0.4], &[0.6]];

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(67);
    t[SKILL] = 42;
    t[BURST] = 42;
    t[DASH] = 10;
    t[JUMP] = 10;
    t[SWAP] = 42;
    t
};
const CHARGE_HITMARKS: [i32; 2] = [10, 10];

const SKILL_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(53);
    t[0][ATTACK] = 32;
    t[0][BURST] = 33;
    t[0][SKILL] = 36;
    t[0][DASH] = 31;
    t[0][JUMP] = 29;
    t[0][SWAP] = 31;
    t[1] = init_abil_slice(55);
    t[1][ATTACK] = 35;
    t[1][BURST] = 35;
    t[1][SKILL] = 37;
    t[1][DASH] = 33;
    t[1][JUMP] = 32;
    t[1][SWAP] = 33;
    t
};
const SKILL_HITMARKS: [i32; 2] = [27, 28];
const SKILL_CD_STARTS: [i32; 2] = [23, 21];
const PARTICLE_ICD_KEY: &str = "dahlia-particle-icd";

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(55);
    t[ATTACK] = 53;
    t[SKILL] = 52;
    t[DASH] = 51;
    t[JUMP] = 51;
    t[SWAP] = 52;
    t
};
const BURST_HITMARK: i32 = 30;
const BURST_SHIELD_INITIAL: i32 = 31;
const BURST_SHIELD_AFTER_BENISON_STACK: i32 = 31;
// Go regenerates a broken shield after 26f (shield.go OnDamage); the Rust core never
// calls shields_on_damage, so that path cannot be hooked (see final report).
const BENISON_MAX_GENERATE: i32 = 4;

const BURST_FAVONIAN_FAVOR: &str = "dahlia-favonian-favor";
const BENISON_STACKS_KEY: &str = "dahlia-benison-stacks";
const BENISON_LIMIT_KEY: &str = "dahlia-benison-limit";
const NA_COUNT_KEY: &str = "dahlia-na-count";
const NORMAL_ATTACK_STACK_ICD: &str = "dahlia-na-stack-icd";
const BENISON_STACK_GENERATION_ICD: &str = "dahlia-a1-benison-stack-icd";
const ATTACK_SPEED_KEY: &str = "dahlia-a4-atk-speed";
const C6_ICD: &str = "dahlia-c6-icd";

fn has_shield(sim: &Sim) -> bool {
    sim.shield_of_type(shield_type::DAHLIA_BURST).is_some()
}

fn shield_hp(sim: &Sim, idx: usize) -> f64 {
    let talent = char_talent(sim, idx, 2);
    T::BURSTSHIELDPP[talent] * sim.char_max_hp(idx) + T::BURSTSHIELDFLAT[talent]
}

fn gen_shield(sim: &mut Sim, idx: usize) {
    sim.add_shield(Shield {
        owner: idx,
        target: -1,
        name: "Radiant Psalter (Shield)".to_string(),
        src: sim.f,
        typ: shield_type::DAHLIA_BURST,
        ele: Element::Hydro,
        hp: shield_hp(sim, idx),
        expires: -1, // the queued remove task handles expiry (hitlag affected)
        on_overwrite: None,
    });
}

fn remove_shield(sim: &mut Sim) {
    if let Some(s) = sim.shields.iter_mut().find(|s| s.typ == shield_type::DAHLIA_BURST) {
        s.expires = sim.f + 1; // +1f to be sure
    }
}

// C2: consuming Benison stacks to summon a shield grants 25% shield strength for 12s
// to the protected character.
fn dahlia_c2(sim: &mut Sim) {
    sim.add_shield_bonus_mod(
        "dahlia-c2",
        12 * 60,
        // shield strength only applies while the Dahlia shield is up (cons.go hasShield)
        Box::new(|sim: &Sim| (if has_shield(sim) { 0.25 } else { 0.0 }, false)),
    );
}

fn try_regen_shield(sim: &mut Sim, idx: usize, delay: i32) {
    if sim.ivar(idx, BENISON_STACKS_KEY) <= 0 {
        return;
    }
    if sim.mod_duration(idx, BURST_FAVONIAN_FAVOR) < delay {
        return;
    }
    sim.add_task(
        Box::new(move |sim| {
            let stacks = sim.ivar(idx, BENISON_STACKS_KEY) - 1;
            sim.set_var(idx, BENISON_STACKS_KEY, stacks as f64);
            gen_shield(sim, idx);
            dahlia_c2(sim);
        }),
        delay,
    );
}

fn add_benison_stack(sim: &mut Sim, idx: usize, stacks: i32) {
    let mut limit = sim.ivar(idx, BENISON_LIMIT_KEY);
    if limit <= 0 {
        return;
    }
    let stacks = stacks.min(limit);
    limit -= stacks;
    let current = sim.ivar(idx, BENISON_STACKS_KEY) + stacks;
    sim.set_var(idx, BENISON_LIMIT_KEY, limit as f64);
    sim.set_var(idx, BENISON_STACKS_KEY, current as f64);

    // C1: 2.5 Energy per stack gained
    if sim.chars[idx].cons >= 1 {
        sim.add_energy(idx, "dahlia-c1", 2.5 * stacks as f64);
    }

    // if the shield is already gone but new stacks got generated, create one
    if !has_shield(sim) {
        try_regen_shield(sim, idx, BURST_SHIELD_AFTER_BENISON_STACK);
    }
}

fn update_speed_buff_timer(sim: &mut Sim, idx: usize, src: usize) {
    // The A4 buff value itself is computed dynamically by the stat mod below; this
    // mirrors Go's 0.5s refresh loop by re-queueing it on the on-fielder.
    if sim.active != src {
        return;
    }
    sim.queue_char_task(src, Box::new(move |sim| update_speed_buff_timer(sim, idx, src)), 30);
}

fn add_attack_speed_buff(sim: &mut Sim, idx: usize, ci: usize) {
    let mut atk_spd = (sim.char_max_hp(idx) * 0.001 * 0.005).min(0.2);
    if sim.chars[idx].cons >= 6 {
        atk_spd += 0.1;
    }
    let amount: StatFn = Box::new(move |sim, _| {
        if !sim.mod_active(idx, BURST_FAVONIAN_FAVOR) {
            return None;
        }
        if sim.anim_state != AnimState::NormalAttack {
            return None;
        }
        let mut st = new_stats();
        st[ATK_SPD] = atk_spd;
        Some(st)
    });
    sim.add_stat_mod(ci, ATTACK_SPEED_KEY, -1, false, ATK_SPD, false, amount, None);
}

fn setup_burst(sim: &mut Sim, idx: usize) {
    // Benison stack generation: 4 normal-attack hits from the active char grant 1 stack.
    sim.subscribe(EV_ENEMY_HIT, BENISON_STACKS_KEY, move |sim, ev| {
        let Event::EnemyHit { actor, attack_tag, .. } = ev else {
            return;
        };
        if !sim.mod_active(idx, BURST_FAVONIAN_FAVOR) {
            return;
        }
        if sim.active != *actor {
            return;
        }
        if *attack_tag != tag::NORMAL {
            return;
        }
        if sim.mod_active(idx, NORMAL_ATTACK_STACK_ICD) {
            return;
        }
        if sim.ivar(idx, BENISON_LIMIT_KEY) == 0 {
            return;
        }
        let count = sim.ivar(idx, NA_COUNT_KEY) + 1;
        if count == 4 {
            add_benison_stack(sim, idx, 1);
            sim.set_var(idx, NA_COUNT_KEY, 0.0);
        } else {
            sim.set_var(idx, NA_COUNT_KEY, count as f64);
        }
        sim.add_status(idx, NORMAL_ATTACK_STACK_ICD, (0.05 * 60.0) as i32, true);
    });
}

fn setup_a1(sim: &mut Sim, idx: usize) {
    // A1: Frozen reactions while Favonian Favor is active grant 2 stacks, once per 8s.
    // The triggering attack's actor only feeds Go's log line, so it is not needed here.
    sim.subscribe(EV_FROZEN, "dahlia-a1-onfrozen", move |sim, ev| {
        let Event::Frozen { .. } = ev else {
            return;
        };
        if !sim.mod_active(idx, BURST_FAVONIAN_FAVOR) {
            return;
        }
        if !sim.mod_active(idx, BENISON_STACK_GENERATION_ICD) {
            sim.add_status(idx, BENISON_STACK_GENERATION_ICD, 8 * 60, true);
            add_benison_stack(sim, idx, 2);
        }
    });
}

fn setup_a4(sim: &mut Sim, idx: usize) {
    // A4: on swap, move the ATK SPD buff to the swapped-in character.
    sim.subscribe(EV_CHARACTER_SWAP, ATTACK_SPEED_KEY, move |sim, ev| {
        let Event::CharacterSwap { prev, next } = ev else {
            return;
        };
        if !sim.mod_active(idx, BURST_FAVONIAN_FAVOR) {
            return;
        }
        let (prev, next) = (*prev, *next);
        if sim.mod_active(prev, ATTACK_SPEED_KEY) {
            sim.delete_mod(prev, ATTACK_SPEED_KEY);
        }
        if !sim.mod_active(next, ATTACK_SPEED_KEY) {
            add_attack_speed_buff(sim, idx, next);
        }
        update_speed_buff_timer(sim, idx, next);
    });
}

fn setup_c6(sim: &mut Sim, idx: usize) {
    // C6: if the active character falls while Favonian Favor is active, revive at 100% HP.
    sim.subscribe(EV_PLAYER_HP_DRAIN, "dahlia-c6", move |sim, ev| {
        let Event::PlayerHpDrain { amount, .. } = ev else {
            return;
        };
        if !sim.mod_active(idx, BURST_FAVONIAN_FAVOR) {
            return;
        }
        if *amount <= 0.0 {
            return;
        }
        if sim.mod_active(idx, C6_ICD) {
            return;
        }
        let active = sim.active;
        if sim.chars[active].hp_ratio <= 0.0 {
            sim.chars[active].hp_ratio = 1.0;
        }
        sim.add_status(idx, C6_ICD, 15 * 60 * 60, true);
    });
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, (0.5 * 60.0) as i32, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("dahlia", 3.0, Element::Hydro, delay);
    }))
}

fn burst_setup(sim: &mut Sim, idx: usize) {
    // Favonian Favor lasts exactly 15s (pre-hitlag); C4 adds 3 more seconds.
    let dur = 12 * 60 + if sim.chars[idx].cons >= 4 { 3 * 60 } else { 0 };
    sim.add_status(idx, BURST_FAVONIAN_FAVOR, dur, true);
    sim.queue_char_task(idx, Box::new(move |sim| remove_shield(sim)), dur);
    gen_shield(sim, idx);
    let active = sim.active;
    update_speed_buff_timer(sim, idx, active);
}

impl CharacterKit for DahliaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, BENISON_LIMIT_KEY, BENISON_MAX_GENERATE as f64);
        sim.set_var(idx, BENISON_STACKS_KEY, 0.0);
        sim.set_var(idx, NA_COUNT_KEY, 0.0);
        setup_burst(sim, idx);
        setup_a1(sim, idx);
        setup_a4(sim, idx);
        setup_c6(sim, idx);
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
                for i in 0..T::ATTACK[n].len() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = true;
                    ai.mult = T::ATTACK[n][i][talent];
                    let off = ATTACK_OFFSETS[n][i];
                    let r = ATTACK_HITBOXES[n][i];
                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, off)), r);
                    let hm = ATTACK_HITMARKS[n][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, Vec::new());
                        }),
                        hm,
                    );
                }
                let last = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                for i in 0..T::CHARGE.len() {
                    let mut ai = AttackInfo::new(idx, &format!("Charge {i}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::CHARGE[i][talent];
                    let ap = sim.pat_circle_on_player(None, 2.2);
                    sim.queue_attack(ai, ap, CHARGE_HITMARKS[i], CHARGE_HITMARKS[i], Vec::new());
                }
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARKS[1], AnimState::ChargeAttack))
            }
            Action::Skill => {
                let hold = (*params.get("short_hold").unwrap_or(&0) != 0) as usize;
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Immersive Ordinance", tag::ELEMENTAL_ART, Element::Hydro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                let ap = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(
                    ai,
                    ap,
                    SKILL_HITMARKS[hold],
                    SKILL_HITMARKS[hold],
                    vec![particle_cb(idx)],
                );
                sim.set_cd_with_delay(idx, Action::Skill, 9 * 60, SKILL_CD_STARTS[hold]);
                Ok(ActionInfo::abil(SKILL_FRAMES[hold], SKILL_FRAMES[hold][JUMP], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Radiant Psalter", tag::ELEMENTAL_BURST, Element::Hydro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::BURST[talent];
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.8)), 5.5);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());

                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, 0);
                sim.consume_energy(idx, 8);
                sim.add_task(Box::new(move |sim| burst_setup(sim, idx)), BURST_SHIELD_INITIAL);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[DASH], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
