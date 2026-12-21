use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::mika as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct MikaKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(20, 35);
    t[0][ATTACK] = 23;
    t[0][CHARGE] = 28;
    t[1] = init_normal_cancel_slice(14, 28);
    t[1][ATTACK] = 19;
    t[1][CHARGE] = 19;
    t[2] = init_normal_cancel_slice(16, 41);
    t[2][ATTACK] = 34;
    t[2][CHARGE] = 39;
    t[3] = init_normal_cancel_slice(24, 48);
    t[3][ATTACK] = 32;
    t[3][CHARGE] = 40;
    t[4] = init_normal_cancel_slice(30, 71);
    t[4][WALK] = 63;
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[20], &[14], &[16], &[15, 24], &[30]];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.02], &[0.02], &[0.02], &[0.0, 0.0], &[0.04]];
const ATTACK_DEF_HALT: [&[bool]; 5] = [&[false], &[true], &[false], &[true, true], &[true]];
const ATTACK_HITBOXES: [&[[f64; 2]]; 5] = [
    &[[1.8, 2.5]],
    &[[1.6, 0.0]],
    &[[2.5, 2.5]],
    &[[4.0, 0.0], [4.0, 0.0]],
    &[[1.5, 5.0]],
];
const ATTACK_OFFSETS: [f64; 5] = [0.0, 0.2, 0.5, -0.3, 1.0];
const ATTACK_FAN_ANGLES: [f64; 5] = [360.0, 360.0, 360.0, 45.0, 360.0];

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(66);
    t[ATTACK] = 63;
    t[SKILL] = 62;
    t[BURST] = 62;
    t[DASH] = 26;
    t[JUMP] = 26;
    t[SWAP] = 61;
    t
};
const CHARGE_HITMARK: i32 = 26;

const SKILL_PRESS_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(39);
    t[DASH] = 34;
    t[JUMP] = 35;
    t[WALK] = 19;
    t[SWAP] = 37;
    t
};
const SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(46);
    t[ATTACK] = 38;
    t[BURST] = 37;
    t[DASH] = 30;
    t[JUMP] = 30;
    t[WALK] = 30;
    t
};
const SKILL_PRESS_CD_START: i32 = 16;
const SKILL_PRESS_HITMARK: i32 = 17;
const SKILL_PRESS_TRAVEL: i32 = 1;
const SKILL_HOLD_CD_START: i32 = 11;
const SKILL_HOLD_HITMARK: i32 = 12;
const SKILL_HOLD_TRAVEL: i32 = 3;
const RIMESTAR_SHARD_TRAVEL: i32 = 46;
const SKILL_BUFF_KEY: &str = "soulwind";
const A1_STACKS_KEY: &str = "detector-stacks";
const A1_BUFF_KEY: &str = "detector-buff";
const SKILL_BUFF_DURATION: i32 = 12 * 60;

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(61);
    t[SKILL] = 60;
    t[JUMP] = 60;
    t[SWAP] = 59;
    t
};
const INITIAL_HEAL: i32 = 51;
const HEAL_KEY: &str = "eagleplume";
const HEAL_ICD_KEY: &str = "eagleplume-icd";

// Detector stacks are kept on Mika's tag; max stacks and the Eagleplume heal ICD are
// fixed at Init time (C1 shortens the heal ICD, A4/C6 raise the stack cap).
fn add_detector_stack(sim: &mut Sim, idx: usize) {
    let max = sim.ivar(idx, "mika-max-stacks");
    let mut stacks = *sim.chars[idx].tags.get(A1_STACKS_KEY).unwrap_or(&0);
    if stacks < max {
        stacks += 1;
    }
    sim.chars[idx].tags.insert(A1_STACKS_KEY.to_string(), stacks);
}

fn skill_buff(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 1);
    let atk_spd = T::ATKSPDBUFF[talent];
    for ci in 0..sim.chars.len() {
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[ATK_SPD] = atk_spd;
            Some(st)
        });
        sim.add_stat_mod(ci, SKILL_BUFF_KEY, SKILL_BUFF_DURATION, true, ATK_SPD, false, amount, None);

        if sim.chars[idx].ascension >= 1 {
            // A1: Detector grants 10% Physical DMG per stack while that character is on field.
            let amount: StatFn = Box::new(move |sim, ci| {
                if sim.active != ci {
                    return None;
                }
                let stacks = *sim.chars[idx].tags.get(A1_STACKS_KEY).unwrap_or(&0);
                let mut st = new_stats();
                st[PHY_P] = 0.1 * stacks as f64;
                Some(st)
            });
            sim.add_stat_mod(ci, A1_BUFF_KEY, SKILL_BUFF_DURATION, true, PHY_P, false, amount, None);
        }

        if sim.chars[idx].cons >= 6 {
            let amount: AttackFn = Box::new(|sim, ci, info: &AttackInfo, _, _| {
                if sim.active != ci || info.element != Element::Physical {
                    return None;
                }
                let mut st = new_stats();
                st[CD] = 0.6;
                Some(st)
            });
            sim.add_attack_mod(ci, "mika-c6", SKILL_BUFF_DURATION, true, amount);
        }
    }
}

fn apply_buffs(sim: &mut Sim, idx: usize) {
    sim.chars[idx].tags.insert(A1_STACKS_KEY.to_string(), 0);
    skill_buff(sim, idx);
    if sim.chars[idx].ascension >= 4 {
        sim.set_var(idx, "mika-a4-stack", 0.0);
    }
}

fn particle_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("mika", 4.0, Element::Cryo, delay);
    }))
}

// C2: the Flowfrost Arrow's first hit or a Rimestar Flare hit generates 1 Detector stack.
fn c2_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 || sim.chars[idx].ascension < 1 {
            return;
        }
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        add_detector_stack(sim, idx);
    }))
}

// A1: every opponent hit by the Flowfrost Arrow beyond the first generates 1 stack.
fn press_a1_cb(idx: usize) -> AttackCallback {
    let gen = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].ascension < 1 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if !gen.get() {
            gen.set(true);
            return;
        }
        add_detector_stack(sim, idx);
    }))
}

// A1: each Rimestar Shard hit generates 1 stack (once per shard).
fn shard_a1_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].ascension < 1 {
            return;
        }
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        add_detector_stack(sim, idx);
    }))
}

// Hold E: the Rimestar Flare explodes into up to 3 shards on other enemies nearby.
fn rimestar_shards_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let talent = char_talent(sim, idx, 1);
        let mut ai = AttackInfo::new(idx, "Rimestar Shard", tag::ELEMENTAL_ART, Element::Cryo);
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Pierce;
        ai.durability = 25.0;
        ai.mult = T::SKILLEXPLODE[talent];

        let hit_key = cb.target_key;
        let pat = sim.pat_circle_on_player(None, 10.0);
        let mut list = sim.enemies_within_area(&pat);
        list.retain(|&e| sim.enemies[e].key != hit_key);
        if list.is_empty() {
            return;
        }
        let indexes = sim.rng.perm(list.len());
        let count = list.len().min(3);
        for &pi in indexes.iter().take(count) {
            let e = list[pi];
            let key = sim.enemies[e].key;
            sim.queue_attack(ai.clone(), AttackPattern::single_target(key), 0, RIMESTAR_SHARD_TRAVEL, vec![shard_a1_cb(idx)]);
        }
    }))
}

fn initial_heal(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 2);
    let heal = T::BURSTHEALFIRSTF[talent] + T::BURSTHEALFIRSTP[talent] * sim.char_max_hp(idx);
    let bonus = sim.stat(idx, HEAL);
    sim.heal_all(idx, "Skyfeather Song", heal, bonus);
    if sim.chars[idx].cons >= 4 {
        sim.set_var(idx, "mika-c4-count", 5.0);
    }
    sim.add_status(idx, HEAL_KEY, 15 * 60, false);
}

fn setup_burst_heal(sim: &mut Sim, idx: usize) {
    sim.subscribe(EV_ENEMY_DAMAGE, "mika-eagleplume", move |sim, ev| {
        let Event::EnemyDamage { actor, attack_tag, .. } = ev else {
            return;
        };
        if !sim.mod_active(idx, HEAL_KEY) {
            return;
        }
        if *attack_tag != tag::NORMAL {
            return;
        }
        let actor = *actor;
        if sim.mod_active(actor, HEAL_ICD_KEY) {
            return;
        }
        let heal_icd = sim.ivar(idx, "mika-heal-icd");
        sim.add_status(actor, HEAL_ICD_KEY, heal_icd, true);

        let talent = char_talent(sim, idx, 2);
        let heal = T::BURSTHEALF[talent] + T::BURSTHEALP[talent] * sim.char_max_hp(idx);
        let bonus = sim.stat(idx, HEAL);
        sim.heal(idx, actor, "Eagleplume", heal, bonus);

        // C4: Eagleplume heals restore 3 Energy to Mika, up to 5 times per burst.
        if sim.chars[idx].cons >= 4 && sim.ivar(idx, "mika-c4-count") > 0 {
            sim.add_energy(idx, "mika-c4", 3.0);
            let n = sim.ivar(idx, "mika-c4-count") - 1;
            sim.set_var(idx, "mika-c4-count", n as f64);
        }
    });
}

fn setup_a4(sim: &mut Sim, idx: usize) {
    sim.subscribe(EV_ENEMY_DAMAGE, "mika-a4", move |sim, ev| {
        let Event::EnemyDamage { actor, crit, .. } = ev else {
            return;
        };
        if sim.ivar(idx, "mika-a4-stack") != 0 {
            return;
        }
        let actor = *actor;
        if actor != sim.active {
            return;
        }
        if !sim.chars[actor].has_mod_active(SKILL_BUFF_KEY, sim.f) || !sim.mod_active(idx, HEAL_KEY) {
            return;
        }
        if !*crit {
            return;
        }
        add_detector_stack(sim, idx);
        sim.set_var(idx, "mika-a4-stack", 1.0);
    });
}

impl CharacterKit for MikaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let mut max_stacks = 3;
        let mut heal_icd = (2.5 * 60.0) as i32;

        setup_burst_heal(sim, idx);
        if sim.chars[idx].ascension >= 4 {
            setup_a4(sim, idx);
            max_stacks += 1;
        }

        // C1: the Eagleplume heal interval shrinks by the Soulwind ATK SPD bonus.
        if sim.chars[idx].cons >= 1 {
            let talent = char_talent(sim, idx, 1);
            heal_icd = (heal_icd as f64 * (1.0 - T::ATKSPDBUFF[talent])) as i32;
        }

        if sim.chars[idx].cons >= 6 {
            max_stacks += 1;
        }

        sim.set_var(idx, "mika-max-stacks", max_stacks as f64);
        sim.set_var(idx, "mika-heal-icd", heal_icd as f64);
        sim.set_var(idx, "mika-a4-stack", 0.0);
        sim.set_var(idx, "mika-c4-count", 0.0);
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
                    ai.strike_type = if n == 2 || n == 3 { StrikeType::Spear } else { StrikeType::Slash };
                    ai.durability = 25.0;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[n][i];
                    ai.mult = T::ATTACK[n][i][talent];
                    let off = ATTACK_OFFSETS[n];
                    let hb = ATTACK_HITBOXES[n][i];
                    let ap = match n {
                        0 | 2 | 4 => sim.pat_box_on_player(Some(Point::new(0.0, off)), hb[0], hb[1]),
                        _ => sim.pat_circle_fan_on_player(Some(Point::new(0.0, off)), hb[0], ATTACK_FAN_ANGLES[n]),
                    };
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
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Spear;
                ai.durability = 25.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                ai.mult = T::CHARGE[talent];
                let ap = sim.pat_circle_player_to_primary(0.8);
                sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let hold = *params.get("hold").unwrap_or(&0) != 0;
                let talent = char_talent(sim, idx, 1);
                let particle = particle_cb(idx);
                let c2 = c2_cb(idx);
                if hold {
                    let mut ai = AttackInfo::new(idx, "Rimestar Flare", tag::ELEMENTAL_ART, Element::Cryo);
                    ai.icd_tag = icd_tag::ELEMENTAL_ART;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Pierce;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLHOLD[talent];
                    let key = sim.primary_target_key();
                    let ap = AttackPattern::single_target(key);
                    sim.queue_attack(
                        ai,
                        ap,
                        SKILL_HOLD_HITMARK,
                        SKILL_HOLD_HITMARK + SKILL_HOLD_TRAVEL,
                        vec![particle, rimestar_shards_cb(idx), c2],
                    );

                    sim.queue_char_task(idx, Box::new(move |sim| apply_buffs(sim, idx)), SKILL_HOLD_CD_START + 1);
                    sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, SKILL_HOLD_CD_START + 1);
                    Ok(ActionInfo::abil(SKILL_HOLD_FRAMES, SKILL_HOLD_FRAMES[DASH], AnimState::Skill))
                } else {
                    let mut ai = AttackInfo::new(idx, "Flowfrost Arrow", tag::ELEMENTAL_ART, Element::Cryo);
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Spear;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLPRESS[talent];
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = true;
                    let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.4)), 2.5, 10.0);
                    sim.queue_attack(
                        ai,
                        ap,
                        SKILL_PRESS_HITMARK,
                        SKILL_PRESS_HITMARK + SKILL_PRESS_TRAVEL,
                        vec![particle, press_a1_cb(idx), c2],
                    );

                    sim.queue_char_task(idx, Box::new(move |sim| apply_buffs(sim, idx)), SKILL_PRESS_CD_START);
                    sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, SKILL_PRESS_CD_START);
                    Ok(ActionInfo::abil(SKILL_PRESS_FRAMES, SKILL_PRESS_FRAMES[WALK], AnimState::Skill))
                }
            }
            Action::Burst => {
                sim.queue_char_task(idx, Box::new(move |sim| initial_heal(sim, idx)), INITIAL_HEAL);
                sim.set_cd(idx, Action::Burst, 18 * 60);
                sim.consume_energy(idx, 6);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
