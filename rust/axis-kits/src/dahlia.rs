use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::dahlia as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct DahliaKit;

const NORMAL_HIT_NUM: usize = 4;
const ATTACK_HITMARKS: [&[i32]; NORMAL_HIT_NUM] = [&[15], &[13], &[14, 15], &[21]];
const ATTACK_HITLAG: [&[f64]; NORMAL_HIT_NUM] = [&[0.03], &[0.03], &[0.06, 0.06], &[0.09]];
const ATTACK_HITBOXES: [&[f64]; NORMAL_HIT_NUM] = [&[1.5], &[1.7], &[1.7, 1.5], &[2.2]];
const ATTACK_OFFSETS: [&[f64]; NORMAL_HIT_NUM] = [&[0.5], &[0.5], &[0.3, 0.4], &[0.6]];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; NORMAL_HIT_NUM] = {
    let mut t = [[0; FRAMES_LEN]; NORMAL_HIT_NUM];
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

const CHARGE_HITMARKS: [i32; 2] = [10, 10];
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(67);
    f[SKILL] = 42;
    f[BURST] = 42;
    f[DASH] = 10;
    f[JUMP] = 10;
    f[SWAP] = 42;
    f
};

const SKILL_HITMARKS: [i32; 2] = [27, 28];
const SKILL_CD_STARTS: [i32; 2] = [23, 21];
const PARTICLE_ICD_KEY: &str = "dahlia-particle-icd";

const SKILL_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    // Tap E (tE)
    t[0] = init_abil_slice(53);
    t[0][ATTACK] = 32;
    t[0][BURST] = 33;
    t[0][SKILL] = 36;
    t[0][DASH] = 31;
    t[0][JUMP] = 29;
    t[0][SWAP] = 31;
    // Hold E (hE)
    t[1] = init_abil_slice(55);
    t[1][ATTACK] = 35;
    t[1][BURST] = 35;
    t[1][SKILL] = 37;
    t[1][DASH] = 33;
    t[1][JUMP] = 32;
    t[1][SWAP] = 33;
    t
};

const BURST_HITMARK: i32 = 30;
const BURST_SHIELD_INITIAL: i32 = 31;
const BURST_SHIELD_AFTER_BENISON_STACK: i32 = 31;
const BURST_SHIELD_REGENERATED: i32 = 26;
const BURST_ENERGY_DRAIN: i32 = 8;
const BURST_CD_START: i32 = 0;

const BENISON_MAX_GENERATE: i32 = 4;

const BURST_FAVONIAN_FAVOR: &str = "dahlia-favonian-favor";
const BURST_BENISON_STACKS_KEY: &str = "dahlia-benison-stacks";
const NORMAL_ATTACK_STACK_ICD: &str = "dahlia-na-stack-icd";

const ON_FROZEN_REACTION: &str = "dahlia-a1-onfrozen";
const BENISON_STACK_GEN_ICD: &str = "dahlia-a1-benison-stack-icd";
const ATTACK_SPEED_KEY: &str = "dahlia-a4-atk-speed";

const C1_KEY: &str = "dahlia-c1";
const C2_KEY: &str = "dahlia-c2";

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(55);
    f[ATTACK] = 53;
    f[SKILL] = 52;
    f[DASH] = 51;
    f[JUMP] = 51;
    f[SWAP] = 52;
    f
};

const VAR_BENISON_LIMIT: &str = "dahlia_benison_limit";
const VAR_BENISON_STACKS: &str = "dahlia_benison_stacks";
const VAR_NA_COUNT: &str = "dahlia_na_count";
const VAR_ATK_SPD_BUFF: &str = "dahlia_atk_spd_buff";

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

fn has_shield(sim: &Sim) -> bool {
    sim.shield_of_type(shield_type::DAHLIA_BURST).is_some()
}

fn shield_hp(sim: &Sim, idx: usize) -> f64 {
    let talent = char_talent(sim, idx, 2);
    T::BURSTSHIELDPP[talent] * sim.char_max_hp(idx) + T::BURSTSHIELDFLAT[talent]
}

fn gen_shield(sim: &mut Sim, idx: usize) {
    let hp = shield_hp(sim, idx);
    sim.add_typed_shield(Shield {
        key: "Radiant Psalter (Shield)".to_string(),
        target: -1,
        owner: idx,
        typ: shield_type::DAHLIA_BURST,
        hp,
        // QueueCharTask in Burst handles expiry because it is hitlag-affected.
        expiry: -1,
        ele: Element::Hydro,
        em_bonus: 0.0,
    });
}

fn remove_shield(sim: &mut Sim) {
    let exp = sim.f + 1;
    if let Some(s) = sim.shields.iter_mut().find(|s| s.typ == shield_type::DAHLIA_BURST) {
        s.expiry = exp;
    }
}

fn apply_c2(sim: &mut Sim, idx: usize, shield_active: Rc<Cell<bool>>) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    sim.add_shield_bonus_mod(
        C2_KEY,
        12 * 60,
        Box::new(move || {
            if shield_active.get() {
                (0.25, false)
            } else {
                (0.0, false)
            }
        }),
    );
}

fn try_regen_shield(sim: &mut Sim, idx: usize, delay: i32, shield_active: Rc<Cell<bool>>) {
    let stacks = sim.ivar(idx, VAR_BENISON_STACKS);
    if stacks <= 0 {
        return;
    }
    if sim.mod_duration(idx, BURST_FAVONIAN_FAVOR) < delay {
        return;
    }
    sim.add_task(
        Box::new(move |sim| {
            let cur = sim.ivar(idx, VAR_BENISON_STACKS);
            sim.set_var(idx, VAR_BENISON_STACKS, (cur - 1) as f64);
            gen_shield(sim, idx);
            apply_c2(sim, idx, shield_active);
        }),
        delay,
    );
}

fn add_benison_stack(
    sim: &mut Sim,
    idx: usize,
    stacks: i32,
    char_idx: usize,
    shield_active: Rc<Cell<bool>>,
) {
    let limit = sim.ivar(idx, VAR_BENISON_LIMIT);
    if limit <= 0 {
        return;
    }
    let added = stacks.min(limit);
    let new_limit = limit - added;
    let new_stacks = sim.ivar(idx, VAR_BENISON_STACKS) + added;
    sim.set_var(idx, VAR_BENISON_LIMIT, new_limit as f64);
    sim.set_var(idx, VAR_BENISON_STACKS, new_stacks as f64);

    if sim.chars[idx].cons >= 1 {
        sim.add_energy(idx, C1_KEY, 2.5 * added as f64);
    }

    if sim.debug {
        let eidx = sim.log_new(
            "shield",
            char_idx as i32,
            format!("{added} {BURST_BENISON_STACKS_KEY} added"),
        );
        sim.log_w(eidx, "benison_stacks_remaining", new_stacks);
        sim.log_w(eidx, "benison_stacks_generated", BENISON_MAX_GENERATE - new_limit);
    }

    if !has_shield(sim) {
        try_regen_shield(sim, idx, BURST_SHIELD_AFTER_BENISON_STACK, shield_active);
    }
}

fn add_attack_speed_buff(sim: &mut Sim, idx: usize, target: usize) {
    let amount: StatFn = Box::new(move |sim, _| {
        if !sim.mod_active(idx, BURST_FAVONIAN_FAVOR) {
            return None;
        }
        if sim.anim_state != AnimState::NormalAttack {
            return None;
        }
        let mut st = new_stats();
        st[ATK_SPD] = sim.var(idx, VAR_ATK_SPD_BUFF);
        Some(st)
    });
    sim.add_stat_mod(target, ATTACK_SPEED_KEY, -1, false, ATK_SPD, false, amount, None);
}

fn update_speed_buff(sim: &mut Sim, idx: usize, src: usize) {
    if sim.active != src {
        return;
    }
    let c6 = if sim.chars[idx].cons >= 6 { 0.1 } else { 0.0 };
    let spd = (sim.char_max_hp(idx) * 0.001 * 0.005).min(0.2) + c6;
    sim.set_var(idx, VAR_ATK_SPD_BUFF, spd);
    sim.queue_char_task(
        src,
        Box::new(move |sim| update_speed_buff(sim, idx, src)),
        (0.5 * 60.0) as i32,
    );
}

impl CharacterKit for DahliaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let shield_active = Rc::new(Cell::new(false));

        // Track Dahlia's burst shield presence for C2 shield bonus mod and regen on break.
        let sa_add = shield_active.clone();
        sim.subscribe(EV_SHIELDED, "dahlia-shield-track-add", move |_sim, ev| {
            if let Event::Shielded { typ, .. } = ev {
                if *typ == shield_type::DAHLIA_BURST {
                    sa_add.set(true);
                }
            }
        });
        let sa_brk = shield_active.clone();
        sim.subscribe(EV_SHIELD_BREAK, "dahlia-shield-track-break", move |sim, ev| {
            if let Event::ShieldBreak { typ } = ev {
                if *typ == shield_type::DAHLIA_BURST {
                    sa_brk.set(false);
                    try_regen_shield(sim, idx, BURST_SHIELD_REGENERATED, sa_brk.clone());
                }
            }
        });

        // setupBurst: add Benison stack when 4 hits from NAs occur.
        let sa_na = shield_active.clone();
        sim.subscribe(EV_ENEMY_HIT, BURST_BENISON_STACKS_KEY, move |sim, ev| {
            if !sim.mod_active(idx, BURST_FAVONIAN_FAVOR) {
                return;
            }
            let (actor, attack_tag) = match ev {
                Event::EnemyHit { actor, attack_tag, .. } => (*actor, *attack_tag),
                _ => return,
            };
            if sim.active != actor {
                return;
            }
            if attack_tag != tag::NORMAL {
                return;
            }
            if sim.mod_active(idx, NORMAL_ATTACK_STACK_ICD) {
                return;
            }
            if sim.ivar(idx, VAR_BENISON_LIMIT) == 0 {
                return;
            }
            let count = sim.ivar(idx, VAR_NA_COUNT) + 1;
            if count == 4 {
                add_benison_stack(sim, idx, 1, actor, sa_na.clone());
                sim.set_var(idx, VAR_NA_COUNT, 0.0);
            } else {
                sim.set_var(idx, VAR_NA_COUNT, count as f64);
            }
            sim.add_status(idx, NORMAL_ATTACK_STACK_ICD, (0.05 * 60.0) as i32, true);
        });

        // A1: Frozen reactions grant 2 Benison stacks (8s ICD).
        if sim.chars[idx].ascension >= 1 {
            let sa_a1 = shield_active.clone();
            sim.subscribe(EV_FROZEN, ON_FROZEN_REACTION, move |sim, ev| {
                if !sim.mod_active(idx, BURST_FAVONIAN_FAVOR) {
                    return;
                }
                let actor = match ev {
                    Event::Frozen { actor, .. } => *actor,
                    _ => return,
                };
                if !sim.mod_active(idx, BENISON_STACK_GEN_ICD) {
                    sim.add_status(idx, BENISON_STACK_GEN_ICD, 8 * 60, true);
                    add_benison_stack(sim, idx, 2, actor, sa_a1.clone());
                }
            });
        }

        if sim.chars[idx].cons >= 6 {
            sim.subscribe(EV_HP_DRAIN, "dahlia-c6", move |sim, event| {
                let Event::HpDrain { target, amount, .. } = *event else { return };
                if amount <= 0.0 || target != sim.active || sim.chars[target].hp_ratio > 0.0
                    || !sim.mod_active(idx, BURST_FAVONIAN_FAVOR) || sim.mod_active(idx, "dahlia-c6-icd")
                {
                    return;
                }
                sim.set_hp_ratio(target, 1.0);
                sim.add_status(idx, "dahlia-c6-icd", 15 * 60 * 60, true);
            });
        }

        // A4: Swaps update Attack Speed buff and provide a new 0.5s timer for the on-fielder.
        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_CHARACTER_SWAP, ATTACK_SPEED_KEY, move |sim, ev| {
                if !sim.mod_active(idx, BURST_FAVONIAN_FAVOR) {
                    return;
                }
                let (prev, next) = match ev {
                    Event::CharacterSwap { prev, next } => (*prev, *next),
                    _ => return,
                };
                if sim.mod_active(prev, ATTACK_SPEED_KEY) {
                    sim.delete_mod(prev, ATTACK_SPEED_KEY);
                }
                if !sim.mod_active(next, ATTACK_SPEED_KEY) {
                    add_attack_speed_buff(sim, idx, next);
                }
                update_speed_buff(sim, idx, next);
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
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[n][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.can_be_defense_halted = true;

                    let ap = sim.pat_circle_on_player(
                        Some(Point::new(0.0, ATTACK_OFFSETS[n][i])),
                        ATTACK_HITBOXES[n][i],
                    );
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
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Charge {i}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::CHARGE[i][talent];

                    let ap = sim.pat_circle_on_player(None, 2.2);
                    sim.queue_attack(ai, ap, CHARGE_HITMARKS[i], CHARGE_HITMARKS[i], Vec::new());
                }

                Ok(ActionInfo::abil(
                    CHARGE_FRAMES,
                    CHARGE_HITMARKS[CHARGE_HITMARKS.len() - 1],
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                let hold = if params.get("short_hold").copied().unwrap_or(0) != 0 {
                    1
                } else {
                    0
                };
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    "Immersive Ordinance",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                );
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

                Ok(ActionInfo::abil(
                    SKILL_FRAMES[hold],
                    SKILL_FRAMES[hold][JUMP],
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                sim.set_var(idx, VAR_BENISON_LIMIT, BENISON_MAX_GENERATE as f64);
                sim.set_var(idx, VAR_BENISON_STACKS, 0.0);
                sim.set_var(idx, VAR_NA_COUNT, 0.0);

                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "Radiant Psalter",
                    tag::ELEMENTAL_BURST,
                    Element::Hydro,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::BURST[talent];

                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.8)), 5.5);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());

                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, BURST_CD_START);
                sim.consume_energy(idx, BURST_ENERGY_DRAIN);

                sim.add_task(
                    Box::new(move |sim| {
                        let c4_bonus = if sim.chars[idx].cons >= 4 { 3 * 60 } else { 0 };
                        let fav_dur = 12 * 60 + c4_bonus;

                        sim.add_status(idx, BURST_FAVONIAN_FAVOR, fav_dur, true);
                        sim.queue_char_task(
                            idx,
                            Box::new(|sim| remove_shield(sim)),
                            fav_dur,
                        );

                        gen_shield(sim, idx);

                        if sim.chars[idx].ascension >= 4 {
                            let active = sim.active;
                            update_speed_buff(sim, idx, active);
                        }
                    }),
                    BURST_SHIELD_INITIAL,
                );

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[DASH],
                    AnimState::Burst,
                ))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
