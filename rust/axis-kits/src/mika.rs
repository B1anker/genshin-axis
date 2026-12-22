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

const NORMAL_HIT_NUM: usize = 5;
const ATTACK_HITMARKS: [&[i32]; NORMAL_HIT_NUM] = [&[20], &[14], &[16], &[15, 24], &[30]];
const ATTACK_HITLAG: [&[f64]; NORMAL_HIT_NUM] =
    [&[0.02], &[0.02], &[0.02], &[0.0, 0.0], &[0.04]];
const ATTACK_DEF_HALT: [&[bool]; NORMAL_HIT_NUM] =
    [&[false], &[true], &[false], &[true, true], &[true]];
const ATTACK_HITBOXES: [&[&[f64]]; NORMAL_HIT_NUM] = [
    &[&[1.8, 2.5]],
    &[&[1.6]],
    &[&[2.5, 2.5]],
    &[&[4.0], &[4.0]],
    &[&[1.5, 5.0]],
];
const ATTACK_OFFSETS: [f64; NORMAL_HIT_NUM] = [0.0, 0.2, 0.5, -0.3, 1.0];
const ATTACK_FAN_ANGLES: [f64; NORMAL_HIT_NUM] = [360.0, 360.0, 360.0, 45.0, 360.0];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; NORMAL_HIT_NUM] = {
    let mut t = [[0; FRAMES_LEN]; NORMAL_HIT_NUM];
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

const CHARGE_HITMARK: i32 = 26;

const SKILL_PRESS_CD_START: i32 = 16;
const SKILL_PRESS_HITMARK: i32 = 17;
const SKILL_PRESS_TRAVEL: i32 = 1;

const SKILL_HOLD_CD_START: i32 = 11;
const SKILL_HOLD_HITMARK: i32 = 12;
const SKILL_HOLD_TRAVEL: i32 = 3;
const RIMESTAR_SHARD_TRAVEL: i32 = 46;

const SKILL_BUFF_KEY: &str = "soulwind";
const SKILL_BUFF_DURATION: i32 = 12 * 60;

const INITIAL_HEAL_DELAY: i32 = 51;
const HEAL_KEY: &str = "eagleplume";
const HEAL_ICD_KEY: &str = "eagleplume-icd";

const A1_STACKS: &str = "detector-stacks";
const A1_BUFF: &str = "detector-buff";

fn dynamic_normal_attack_info(
    idx: usize,
    table: &'static [[i32; FRAMES_LEN]],
    row: usize,
    hitmark: i32,
) -> ActionInfo {
    ActionInfo {
        frames: Frames::Dynamic(Rc::new(move |sim, next| {
            atk_spd_adjust(table[row][next.index()], sim.stat(idx, ATK_SPD))
        })),
        animation_length: table[row][INVALID],
        can_queue_after: hitmark,
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        paused_char: None,
    }
}

fn add_detector_stack(sim: &mut Sim, idx: usize) {
    let mut stacks = *sim.chars[idx].tags.get(A1_STACKS).unwrap_or(&0);
    let max_stacks = sim.ivar(idx, "max_detector_stacks");
    if stacks < max_stacks {
        stacks += 1;
        if sim.debug {
            let eidx = sim.log_new("character", idx as i32, "add detector stack");
            sim.log_w(eidx, "stacks", stacks);
            sim.log_w(eidx, "maxstacks", max_stacks);
        }
    }
    sim.chars[idx].tags.insert(A1_STACKS.to_string(), stacks);
}

fn make_particle_cb(idx: usize) -> AttackCallback {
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

fn make_c2_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].cons < 2 || sim.chars[idx].ascension < 1 {
        return None;
    }
    let done = Rc::new(Cell::new(false));
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if done.get() {
            return;
        }
        add_detector_stack(sim, idx);
        done.set(true);
    })))
}

fn make_rimestar_shards_cb(idx: usize) -> AttackCallback {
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

        let area = sim.pat_circle_on_player(None, 10.0);
        let candidates: Vec<i32> = sim
            .enemies_within_area(&area)
            .into_iter()
            .filter_map(|e| {
                let key = sim.enemies[e].key;
                if key != cb.target_key {
                    Some(key)
                } else {
                    None
                }
            })
            .collect();

        if candidates.is_empty() {
            return;
        }

        // Match Go's rand.Perm(len(candidates)) taking up to 3 unique targets.
        let n = candidates.len();
        let mut perm = vec![0usize; n];
        for i in 0..n {
            let j = sim.rng.intn((i + 1) as i32) as usize;
            perm[i] = perm[j];
            perm[j] = i;
        }
        let count = n.min(3);
        let has_a1 = sim.chars[idx].ascension >= 1;

        for &pi in &perm[..count] {
            let target_key = candidates[pi];
            let mut shard_cbs = Vec::new();
            if has_a1 {
                let shard_done = Rc::new(Cell::new(false));
                shard_cbs.push(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || shard_done.get() {
                        return;
                    }
                    shard_done.set(true);
                    add_detector_stack(sim, idx);
                })) as AttackCallback);
            }
            sim.queue_attack(
                ai.clone(),
                AttackPattern::single_target(target_key),
                0,
                RIMESTAR_SHARD_TRAVEL,
                shard_cbs,
            );
        }
    }))
}

fn apply_buffs(sim: &mut Sim, idx: usize) {
    sim.chars[idx].tags.insert(A1_STACKS.to_string(), 0);
    skill_buff(sim, idx);
    if sim.chars[idx].ascension >= 4 {
        sim.set_var(idx, "a4_stack", 0.0);
    }
}

fn skill_buff(sim: &mut Sim, idx: usize) {
    let spd_val = T::ATKSPDBUFF[char_talent(sim, idx, 1)];
    let has_a1 = sim.chars[idx].ascension >= 1;
    let has_c6 = sim.chars[idx].cons >= 6;

    for ci in 0..sim.chars.len() {
        let spd_amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[ATK_SPD] = spd_val;
            Some(st)
        });
        sim.add_stat_mod(
            ci,
            SKILL_BUFF_KEY,
            SKILL_BUFF_DURATION,
            true,
            ATK_SPD,
            false,
            spd_amount,
            None,
        );

        if has_a1 {
            let a1_amount: StatFn = Box::new(move |sim, char_idx| {
                if sim.active != char_idx {
                    return None;
                }
                let stacks = *sim.chars[idx].tags.get(A1_STACKS).unwrap_or(&0);
                let mut st = new_stats();
                st[PHY_P] = 0.1 * stacks as f64;
                Some(st)
            });
            sim.add_stat_mod(
                ci,
                A1_BUFF,
                SKILL_BUFF_DURATION,
                true,
                PHY_P,
                false,
                a1_amount,
                None,
            );
        }

        if has_c6 {
            sim.add_attack_mod(
                ci,
                "mika-c6",
                SKILL_BUFF_DURATION,
                true,
                Box::new(move |sim, char_idx, ai, _, _| {
                    if sim.active != char_idx || ai.element != Element::Physical {
                        return None;
                    }
                    let mut st = new_stats();
                    st[CD] = 0.6;
                    Some(st)
                }),
            );
        }
    }
}

fn skill_press(sim: &mut Sim, idx: usize) -> ActionInfo {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Flowfrost Arrow", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Spear;
    ai.durability = 25.0;
    ai.mult = T::SKILLPRESS[talent];
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;

    let mut cbs = vec![make_particle_cb(idx)];
    if sim.chars[idx].ascension >= 1 {
        let gen = Rc::new(Cell::new(false));
        cbs.push(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
            if !cb.target_is_enemy {
                return;
            }
            if !gen.get() {
                gen.set(true);
                return;
            }
            add_detector_stack(sim, idx);
        })));
    }
    if let Some(c2) = make_c2_cb(sim, idx) {
        cbs.push(c2);
    }

    let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.4)), 2.5, 10.0);
    sim.queue_attack(
        ai,
        ap,
        SKILL_PRESS_HITMARK,
        SKILL_PRESS_HITMARK + SKILL_PRESS_TRAVEL,
        cbs,
    );

    sim.queue_char_task(
        idx,
        Box::new(move |sim| apply_buffs(sim, idx)),
        SKILL_PRESS_CD_START,
    );
    sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, SKILL_PRESS_CD_START);

    let mut fr = init_abil_slice(39);
    fr[DASH] = 34;
    fr[JUMP] = 35;
    fr[WALK] = 19;
    fr[SWAP] = 37;
    ActionInfo::abil(fr, fr[WALK], AnimState::Skill)
}

fn skill_hold(sim: &mut Sim, idx: usize) -> ActionInfo {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Rimestar Flare", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = T::SKILLHOLD[talent];

    let mut cbs = vec![make_particle_cb(idx), make_rimestar_shards_cb(idx)];
    if let Some(c2) = make_c2_cb(sim, idx) {
        cbs.push(c2);
    }

    let ap = AttackPattern::single_target(sim.primary_target_key());
    sim.queue_attack(
        ai,
        ap,
        SKILL_HOLD_HITMARK,
        SKILL_HOLD_HITMARK + SKILL_HOLD_TRAVEL,
        cbs,
    );

    sim.queue_char_task(
        idx,
        Box::new(move |sim| apply_buffs(sim, idx)),
        SKILL_HOLD_CD_START + 1,
    );
    sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, SKILL_HOLD_CD_START + 1);

    let mut fr = init_abil_slice(46);
    fr[ATTACK] = 38;
    fr[BURST] = 37;
    fr[DASH] = 30;
    fr[JUMP] = 30;
    fr[WALK] = 30;
    ActionInfo::abil(fr, fr[DASH], AnimState::Skill)
}

impl CharacterKit for MikaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let mut max_detector_stacks = 3;
        let mut heal_icd = (2.5 * 60.0) as i32;

        // Burst Eagleplume on-hit heal
        sim.subscribe(EV_ENEMY_DAMAGE, "mika-eagleplume", move |sim, ev| {
            if !sim.mod_active(idx, HEAL_KEY) {
                return;
            }
            let (actor, attack_tag) = match ev {
                Event::EnemyDamage {
                    actor, attack_tag, ..
                } => (*actor, *attack_tag),
                _ => return,
            };
            if attack_tag != tag::NORMAL {
                return;
            }
            if sim.mod_active(actor, HEAL_ICD_KEY) {
                return;
            }
            let icd = sim.ivar(idx, "heal_icd");
            sim.add_status(actor, HEAL_ICD_KEY, icd, true);

            let talent = char_talent(sim, idx, 2);
            let heal = T::BURSTHEALF[talent] + T::BURSTHEALP[talent] * sim.char_max_hp(idx);
            let bonus = sim.stat(idx, HEAL);
            sim.heal(idx, actor, "Eagleplume", heal, bonus);

            if sim.chars[idx].cons >= 4 {
                let c4 = sim.ivar(idx, "c4_count");
                if c4 > 0 {
                    sim.add_energy(idx, "mika-c4", 3.0);
                    sim.set_var(idx, "c4_count", (c4 - 1) as f64);
                }
            }
        });

        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_ENEMY_DAMAGE, "mika-a4", move |sim, ev| {
                if sim.ivar(idx, "a4_stack") != 0 {
                    return;
                }
                let (actor, crit) = match ev {
                    Event::EnemyDamage { actor, crit, .. } => (*actor, *crit),
                    _ => return,
                };
                if actor != sim.active {
                    return;
                }
                if !sim.mod_active(actor, SKILL_BUFF_KEY) || !sim.mod_active(idx, HEAL_KEY) {
                    return;
                }
                if !crit {
                    return;
                }
                add_detector_stack(sim, idx);
                sim.set_var(idx, "a4_stack", 1.0);
            });
            max_detector_stacks += 1;
        }

        if sim.chars[idx].cons >= 1 {
            let spd = T::ATKSPDBUFF[char_talent(sim, idx, 1)];
            heal_icd = (heal_icd as f64 * (1.0 - spd)) as i32;
        }

        if sim.chars[idx].cons >= 6 {
            max_detector_stacks += 1;
        }

        sim.set_var(idx, "max_detector_stacks", max_detector_stacks as f64);
        sim.set_var(idx, "heal_icd", heal_icd as f64);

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
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = if n == 2 || n == 3 {
                        StrikeType::Spear
                    } else {
                        StrikeType::Slash
                    };
                    ai.durability = 25.0;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[n][i];
                    ai.mult = T::ATTACK[n][i][talent];

                    let ap = match n {
                        0 | 2 | 4 => sim.pat_box_on_player(
                            Some(Point::new(0.0, ATTACK_OFFSETS[n])),
                            ATTACK_HITBOXES[n][i][0],
                            ATTACK_HITBOXES[n][i][1],
                        ),
                        _ => sim.pat_circle_fan_on_player(
                            Some(Point::new(0.0, ATTACK_OFFSETS[n])),
                            ATTACK_HITBOXES[n][i][0],
                            ATTACK_FAN_ANGLES[n],
                        ),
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
                let info = dynamic_normal_attack_info(idx, &ATTACK_FRAMES, n, last);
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
                ai.mult = T::CHARGE[talent];
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;

                let ap = sim.pat_circle_player_to_primary(0.8);
                sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());

                let mut fr = init_abil_slice(66);
                fr[ATTACK] = 63;
                fr[SKILL] = 62;
                fr[BURST] = 62;
                fr[DASH] = CHARGE_HITMARK;
                fr[JUMP] = CHARGE_HITMARK;
                fr[SWAP] = 61;
                Ok(ActionInfo::abil(fr, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                if params.get("hold").copied().unwrap_or(0) != 0 {
                    Ok(skill_hold(sim, idx))
                } else {
                    Ok(skill_press(sim, idx))
                }
            }
            Action::Burst => {
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let talent = char_talent(sim, idx, 2);
                        let heal = T::BURSTHEALFIRSTF[talent]
                            + T::BURSTHEALFIRSTP[talent] * sim.char_max_hp(idx);
                        let bonus = sim.stat(idx, HEAL);
                        sim.heal_party(idx, "Skyfeather Song", heal, bonus);

                        if sim.chars[idx].cons >= 4 {
                            sim.set_var(idx, "c4_count", 5.0);
                        }
                        sim.add_status(idx, HEAL_KEY, 15 * 60, false);
                    }),
                    INITIAL_HEAL_DELAY,
                );

                sim.set_cd(idx, Action::Burst, 18 * 60);
                sim.consume_energy(idx, 6);

                let mut fr = init_abil_slice(61);
                fr[SKILL] = 60;
                fr[JUMP] = 60;
                fr[SWAP] = 59;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
