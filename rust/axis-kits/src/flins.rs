use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::reaction::{LC_KEY, LUNAR_CHARGE_ENABLE_KEY};
use axis_core::sim::*;
use axis_core::trace::BurstState;
use axis_data::talents::flins as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct FlinsKit;

const ATTACK_HITMARKS: [&[i32]; 5] = [&[11], &[11], &[16], &[20, 29], &[29]];
const ATTACK_HALT: [&[f64]; 5] = [&[0.02], &[0.02], &[0.03], &[0.0, 0.0], &[0.06]];
const ATTACK_DEF_HALT: [&[bool]; 5] = [&[true], &[true], &[true], &[false, false], &[true]];
const ATTACK_OFFSETS: [&[(f64, f64)]; 5] = [
    &[(0.0, -0.5)],
    &[(0.3, -1.6)],
    &[(0.0, 0.8)],
    &[(0.0, 1.2), (0.0, 1.2)],
    &[(0.0, 0.6)],
];

const CHARGE_HITMARK: i32 = 28;
const SKILL_HITMARK: i32 = 19;
const SPEAR_STORM_HITMARK: i32 = 23;
const BURST_HITMARK_INITIAL: i32 = 93;
const BURST_HITMARK_MID: [i32; 4] = [17, 26, 35, 44];
const BURST_HITMARK_FINAL: i32 = 71;
const SYMPHONY_HITMARK: i32 = 44;
const SYMPHONY_EXTRA_HITMARK: i32 = 62;

const PARTICLE_ICD_KEY: &str = "flins-particle-icd";
const SKILL_KEY: &str = "manifest-flame";
const SPEAR_STORM_CD_KEY: &str = "spearstorm-cd";
const THUNDEROUS_SYMPHONY_KEY: &str = "thunderous-symphony";
const A1_KEY: &str = "flins-a1";
const A4_KEY: &str = "flins-a4";
const LC_BONUS_KEY: &str = "flins-lc-bonus";
const C1_KEY: &str = "flins-c1";
const C1_ICD_KEY: &str = "flins-c1-icd";
const C2_KEY: &str = "flins-c2";
const C4_KEY: &str = "flins-c4";
const C6_KEY: &str = "flins-c6";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut a = [[0; FRAMES_LEN]; 5];
    a[0] = init_normal_cancel_slice(11, 31);
    a[0][Action::Attack as usize] = 14;
    a[0][Action::Charge as usize] = 25;
    a[1] = init_normal_cancel_slice(11, 31);
    a[1][Action::Attack as usize] = 16;
    a[1][Action::Charge as usize] = 27;
    a[2] = init_normal_cancel_slice(16, 45);
    a[2][Action::Attack as usize] = 23;
    a[2][Action::Charge as usize] = 25;
    a[3] = init_normal_cancel_slice(29, 67);
    a[3][Action::Attack as usize] = 40;
    a[4] = init_normal_cancel_slice(29, 68);
    a[4][Action::Walk as usize] = 58;
    a
};

static CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(60);
    a[Action::Skill as usize] = CHARGE_HITMARK;
    a[Action::Burst as usize] = CHARGE_HITMARK;
    a[Action::Dash as usize] = CHARGE_HITMARK;
    a[Action::Jump as usize] = CHARGE_HITMARK;
    a[Action::Walk as usize] = 52;
    a[Action::Swap as usize] = 43;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(44);
    a[Action::Attack as usize] = 19;
    a[Action::Skill as usize] = 22;
    a[Action::Burst as usize] = 19;
    a[Action::Dash as usize] = 17;
    a[Action::Jump as usize] = 18;
    a[Action::Swap as usize] = 17;
    a
};

static SPEAR_STORM_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(42);
    a[Action::Attack as usize] = 28;
    a[Action::Burst as usize] = 28;
    a[Action::Dash as usize] = 26;
    a[Action::Jump as usize] = 26;
    a[Action::Walk as usize] = 32;
    a
};

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(130);
    a[Action::Attack as usize] = 102;
    a[Action::Skill as usize] = 103;
    a[Action::Dash as usize] = 103;
    a[Action::Jump as usize] = 103;
    a[Action::Walk as usize] = 130;
    a[Action::Swap as usize] = 91;
    a
};

static SYMPHONY_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(81);
    a[Action::Attack as usize] = 53;
    a[Action::Skill as usize] = 53;
    a[Action::Dash as usize] = 51;
    a[Action::Jump as usize] = 50;
    a[Action::Walk as usize] = 58;
    a
};

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 120, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("flins", 1.0, Element::Electro, delay);
    }))
}

fn c2_make_atk_cb(sim: &mut Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].cons < 2 || !sim.mod_active(idx, C2_KEY) {
        return None;
    }
    sim.delete_mod(idx, C2_KEY);
    let done = Rc::new(Cell::new(false));
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if done.get() || !cb.target_is_enemy {
            return;
        }
        done.set(true);
        let e = (cb.target_key - 1).max(0) as usize;
        let mut ai = AttackInfo::new(idx, "The Devil's Wall (C2)", tag::DIRECT_LUNAR_CHARGED, Element::Electro);
        ai.mult = 0.5;
        ai.ignore_def_percent = 1.0;
        let pat = sim.pat_circle_on_enemy(e, 2.5);
        sim.queue_attack(ai, pat, 20, 20, Vec::new());
    })))
}

impl CharacterKit for FlinsKit {
    fn trace_burst(&self, sim: &Sim, idx: usize, burst: &mut BurstState) {
        if sim.mod_active(idx, THUNDEROUS_SYMPHONY_KEY) {
            burst.mode = "symphony";
            burst.need = 30.0;
        }
    }

    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // Exit field
        sim.subscribe(EV_CHARACTER_SWAP, "flins-exit", move |sim, ev| {
            let prev = match ev {
                Event::CharacterSwap { prev, .. } => *prev,
                _ => return,
            };
            if prev != idx || !sim.mod_active(idx, SKILL_KEY) {
                return;
            }
            sim.delete_mod(idx, SKILL_KEY);
            sim.delete_mod(idx, SPEAR_STORM_CD_KEY);
            sim.delete_mod(idx, THUNDEROUS_SYMPHONY_KEY);
        });

        // A1
        if sim.chars[idx].ascension >= 1 {
            sim.add_react_bonus_mod(
                idx,
                A1_KEY,
                -1,
                false,
                Box::new(|sim, _, ai| {
                    if sim.get_moonsign_level() < 2 {
                        return 0.0;
                    }
                    if matches!(ai.attack_tag, tag::DIRECT_LUNAR_CHARGED | tag::REACTION_LUNAR_CHARGE) {
                        0.2
                    } else {
                        0.0
                    }
                }),
            );
        }

        // A4
        if sim.chars[idx].ascension >= 4 {
            let (scale, max_buff) = if sim.chars[idx].cons >= 4 { (0.1, 220.0) } else { (0.08, 160.0) };
            sim.add_stat_mod(
                idx,
                A4_KEY,
                -1,
                false,
                EM,
                true,
                Box::new(move |sim, ci| {
                    let mut m = new_stats();
                    m[EM] = (total_atk_non_extra(sim, ci) * scale).min(max_buff);
                    Some(m)
                }),
                None,
            );
        }

        // Lunar-Charged enable & base damage
        sim.custom_flags.insert(LUNAR_CHARGE_ENABLE_KEY.to_string(), 1.0);
        sim.subscribe_enemy_hit(LC_BONUS_KEY, move |sim, _e, atk| {
            if atk.info.attack_tag != tag::DIRECT_LUNAR_CHARGED {
                return;
            }
            let val = total_atk(sim, idx);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "atk", val, 100.0, 0.007, 0.14);
        });
        sim.subscribe_special_contrib("flins-lc-bonus-lc-atk", move |sim, _e, atk| {
            if atk.info.attack_tag != tag::REACTION_LUNAR_CHARGE {
                return;
            }
            let val = total_atk(sim, idx);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "atk", val, 100.0, 0.007, 0.14);
        });

        // C1
        if sim.chars[idx].cons >= 1 {
            sim.subscribe(EV_LUNAR_CHARGED, C1_KEY, move |sim, _ev| {
                if sim.mod_active(idx, C1_ICD_KEY) {
                    return;
                }
                sim.add_energy(idx, C1_KEY, 8.0);
                sim.add_status(idx, C1_ICD_KEY, 330, true);
            });
        }

        // C2 gleam
        if sim.chars[idx].cons >= 2 && sim.get_moonsign_level() >= 2 {
            sim.subscribe(EV_ENEMY_DAMAGE, "flins-c2-gleam", move |sim, ev| {
                if sim.active != idx {
                    return;
                }
                let (e, actor, ele) = match ev {
                    Event::EnemyDamage { enemy, actor, element, .. } => (*enemy, *actor, *element),
                    _ => return,
                };
                if actor != idx || ele != Element::Electro {
                    return;
                }
                sim.add_enemy_resist_mod(e, C2_KEY, Element::Electro, -0.25, 420, true);
            });
        }

        // C4
        if sim.chars[idx].cons >= 4 {
            let mut m = new_stats();
            m[ATKP] = 0.2;
            sim.add_stat_mod(idx, C4_KEY, -1, false, ATKP, false, Box::new(move |_, _| Some(m)), None);
        }

        // C6
        if sim.chars[idx].cons >= 6 {
            let gleam = sim.get_moonsign_level() >= 2;
            let flins_e = if gleam { 0.45 } else { 0.35 };
            let other_e = if gleam { 0.1 } else { 0.0 };
            sim.subscribe_apply_attack(C6_KEY, move |sim, _e, atk| {
                if atk.info.attack_tag != tag::DIRECT_LUNAR_CHARGED {
                    return;
                }
                if atk.info.actor_index == idx {
                    atk.info.elevation += flins_e;
                } else if sim.get_moonsign_level() >= 2 {
                    atk.info.elevation += other_e;
                }
            });
            sim.subscribe_special_contrib("flins-c6-lc-atk", move |sim, _e, atk| {
                if atk.info.attack_tag != tag::REACTION_LUNAR_CHARGE {
                    return;
                }
                if atk.info.actor_index == idx {
                    atk.info.elevation += flins_e;
                } else if sim.get_moonsign_level() >= 2 {
                    atk.info.elevation += other_e;
                }
            });
        }
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if sim.mod_active(idx, SKILL_KEY) && action == Action::Skill {
            if sim.mod_active(idx, SPEAR_STORM_CD_KEY) {
                return Some((false, Failure::SkillCD));
            }
            return Some((true, Failure::NoFailure));
        }
        if sim.mod_active(idx, THUNDEROUS_SYMPHONY_KEY) && action == Action::Burst {
            if !sim.flags.ignore_burst_energy && sim.chars[idx].energy < 30.0 {
                return Some((false, Failure::InsufficientEnergy));
            }
            return Some((true, Failure::NoFailure));
        }
        None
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
                let in_skill = sim.mod_active(idx, SKILL_KEY);
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = if in_skill { char_talent(sim, idx, 1) } else { char_talent(sim, idx, 0) };
                let table = if in_skill { T::SKILLATTACK[nc] } else { T::ATTACK[nc] };
                for (i, row) in table.iter().enumerate() {
                    let abil = if in_skill {
                        format!("Normal {nc} (Skill)")
                    } else {
                        format!("Normal {nc}")
                    };
                    let ele = if in_skill { Element::Electro } else { Element::Physical };
                    let mut ai = AttackInfo::new(idx, &abil, tag::NORMAL, ele);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = if nc <= 1 { StrikeType::Spear } else { StrikeType::Slash };
                    ai.durability = 25.0;
                    ai.mult = row[talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    ai.ignore_infusion = in_skill;
                    let (ox, oy) = ATTACK_OFFSETS[nc][i];
                    let off = Some(Point::new(ox, oy));
                    let pat = match nc {
                        0 => sim.pat_box_on_player(off, 1.3, 3.2),
                        1 => sim.pat_box_on_player(off, 2.0, 3.8),
                        _ => sim.pat_circle_on_player(off, 2.8),
                    };
                    let mut cbs = Vec::new();
                    if in_skill {
                        cbs.push(particle_cb(idx));
                        if let Some(c2) = c2_make_atk_cb(sim, idx) {
                            cbs.push(c2);
                        }
                    }
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.queue_attack(ai, pat, 0, 0, cbs)),
                        ATTACK_HITMARKS[nc][i],
                    );
                }
                let hitmark = *ATTACK_HITMARKS[nc].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let in_skill = sim.mod_active(idx, SKILL_KEY);
                let talent = char_talent(sim, idx, 0);
                let ele = if in_skill { Element::Electro } else { Element::Physical };
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, ele);
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = if in_skill { T::SKILLCHARGE[talent] } else { T::CHARGE[talent] };
                ai.ignore_infusion = in_skill;
                let pat = pat_box_player_to_primary(sim, None, 4.0, 6.0);
                sim.queue_attack(ai, pat, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                if sim.mod_active(idx, SKILL_KEY) {
                    let talent = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(idx, "Northland Spearstorm", tag::ELEMENTAL_ART, Element::Electro);
                    ai.durability = 25.0;
                    ai.mult = T::SKILLDMG[talent];
                    let pat = sim.pat_box_on_player(None, 4.0, 6.0);
                    sim.queue_attack(ai, pat, SPEAR_STORM_HITMARK, SPEAR_STORM_HITMARK, Vec::new());
                    let cd = if sim.chars[idx].cons >= 1 { 240 } else { 360 };
                    sim.add_status(idx, SPEAR_STORM_CD_KEY, cd, false);
                    if sim.debug {
                        let exp = sim.f + cd;
                        let eidx = sim.log_new("cooldown", idx as i32, "skill cooldown triggered");
                        sim.log_w(eidx, "type", "skill");
                        sim.log_w(eidx, "expiry", exp);
                        sim.log_w(eidx, "original_cd", exp);
                        sim.add_task(
                            Box::new(move |sim: &mut Sim| {
                                let eidx = sim.log_new("cooldown", idx as i32, "skill cooldown ready");
                                sim.log_w(eidx, "type", "skill");
                            }),
                            cd,
                        );
                    }
                    sim.add_status(idx, THUNDEROUS_SYMPHONY_KEY, 360, true);
                    if sim.chars[idx].cons >= 2 {
                        sim.add_status(idx, C2_KEY, 360, true);
                    }
                    return Ok(ActionInfo::abil(
                        SPEAR_STORM_FRAMES,
                        SPEAR_STORM_FRAMES[Action::Dash as usize],
                        AnimState::Skill,
                    ));
                }
                let ai = AttackInfo::new(idx, "Arcane Light (0 dmg)", tag::NONE, Element::Electro);
                let pat = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai, pat, SKILL_HITMARK, SKILL_HITMARK, Vec::new());
                sim.add_status(idx, SKILL_KEY, 600 + SKILL_HITMARK, true);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| sim.delete_mod(idx, SPEAR_STORM_CD_KEY)),
                    600 + SKILL_HITMARK,
                );
                sim.set_cd_with_delay(idx, Action::Skill, 960, SKILL_HITMARK);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[Action::Dash as usize], AnimState::Skill))
            }
            Action::Burst => {
                if sim.mod_active(idx, THUNDEROUS_SYMPHONY_KEY) {
                    let talent = char_talent(sim, idx, 2);
                    let mut ai = AttackInfo::new(idx, "Thunderous Symphony", tag::DIRECT_LUNAR_CHARGED, Element::Electro);
                    ai.ignore_def_percent = 1.0;
                    ai.mult = T::SYMPHONY[talent];
                    let pat = sim.pat_circle_on_player(None, 7.0);
                    sim.queue_attack(ai.clone(), pat.clone(), SYMPHONY_HITMARK, SYMPHONY_HITMARK, Vec::new());
                    if sim.get_moonsign_level() >= 2 && sim.status_duration(LC_KEY) > 0 {
                        ai.mult = T::SYMPHONYEXTRA[talent];
                        sim.queue_attack(ai, pat, SYMPHONY_HITMARK, SYMPHONY_EXTRA_HITMARK, Vec::new());
                    }
                    sim.consume_energy_partial(idx, 3, 30.0);
                    sim.delete_mod(idx, THUNDEROUS_SYMPHONY_KEY);
                    return Ok(ActionInfo::abil(
                        SYMPHONY_FRAMES,
                        SYMPHONY_FRAMES[Action::Jump as usize],
                        AnimState::Burst,
                    ));
                }
                let talent = char_talent(sim, idx, 2);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim: &mut Sim| {
                        let mut ai = AttackInfo::new(idx, "Cometh the Night (Initial)", tag::ELEMENTAL_BURST, Element::Electro);
                        ai.durability = 25.0;
                        ai.mult = T::BURSTINIT[talent];
                        let ap = sim.pat_circle_on_player(None, 7.0);
                        sim.queue_attack(ai, ap.clone(), 0, 0, Vec::new());

                        let mut mid = AttackInfo::new(idx, "Cometh the Night (Mid)", tag::DIRECT_LUNAR_CHARGED, Element::Electro);
                        mid.ignore_def_percent = 1.0;
                        mid.mult = T::BURSTMID[talent];
                        let mid_hits = if sim.get_moonsign_level() >= 2 { 4 } else { 2 };
                        for i in 0..mid_hits {
                            sim.queue_attack(mid.clone(), ap.clone(), 0, BURST_HITMARK_MID[i], Vec::new());
                        }
                        mid.abil = "Cometh the Night (Final)".to_string();
                        mid.mult = T::BURSTFINAL[talent];
                        sim.queue_attack(mid, ap, 0, BURST_HITMARK_FINAL, Vec::new());
                    }),
                    BURST_HITMARK_INITIAL,
                );
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 4);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[Action::Swap as usize], AnimState::Burst))
            }
            _ => make_ability(action),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
}
