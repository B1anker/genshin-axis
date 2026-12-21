use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::mechanics::{shield_type, Shield};
use axis_core::reaction::{LC_KEY, LUNAR_CHARGE_ENABLE_KEY};
use axis_core::sim::*;
use axis_data::talents::ineffa as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct IneffaKit;

const ATTACK_HITMARKS: [&[i32]; 4] = [&[9], &[17], &[10, 21], &[27]];
const ATTACK_HALT: [&[f64]; 4] = [&[0.06], &[0.06], &[0.0, 0.06], &[0.1]];
const ATTACK_DEF_HALT: [&[bool]; 4] = [&[true], &[true], &[false, true], &[true]];
const ATTACK_OFFSETS: [&[f64]; 4] = [&[0.3], &[0.5], &[0.2, -0.2], &[0.5]];

const CHARGE_HITMARK: i32 = 23;
const SKILL_HITMARK: i32 = 26;
const BURST_HITMARK: i32 = 111;

const PARTICLE_ICD_KEY: &str = "ineffa-particle-icd";
const BIRGITTA_KEY: &str = "birgitta";
const A4_KEY: &str = "ineffa-a4";
const LC_BONUS_KEY: &str = "ineffa-lc-bonus";
const C1_KEY: &str = "ineffa-c1";
const C4_KEY: &str = "ineffa-c4";
const C4_ICD_KEY: &str = "ineffa-c4-icd";
const C6_KEY: &str = "ineffa-c6";
const C6_ICD_KEY: &str = "ineffa-c6-icd";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut a = [[0; FRAMES_LEN]; 4];
    a[0] = init_normal_cancel_slice(9, 35);
    a[0][Action::Attack as usize] = 12;
    a[0][Action::Charge as usize] = 27;
    a[1] = init_normal_cancel_slice(17, 46);
    a[1][Action::Attack as usize] = 19;
    a[1][Action::Charge as usize] = 39;
    a[2] = init_normal_cancel_slice(21, 48);
    a[2][Action::Attack as usize] = 33;
    a[2][Action::Charge as usize] = 39;
    a[3] = init_normal_cancel_slice(27, 55);
    a[3][Action::Attack as usize] = 52;
    a
};

static CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(60);
    a[Action::Attack as usize] = 45;
    a[Action::Skill as usize] = 45;
    a[Action::Burst as usize] = 45;
    a[Action::Dash as usize] = CHARGE_HITMARK;
    a[Action::Jump as usize] = CHARGE_HITMARK;
    a[Action::Swap as usize] = 43;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(32);
    a[Action::Swap as usize] = 31;
    a
};

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(130);
    a[Action::Attack as usize] = 127;
    a[Action::Skill as usize] = 127;
    a[Action::Dash as usize] = 105;
    a[Action::Jump as usize] = 106;
    a[Action::Swap as usize] = 126;
    a
};

fn add_shield(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 1);
    let atk = total_atk(sim, idx);
    let hp = T::SHIELDATK[talent] * atk + T::SHIELDFLAT[talent];
    sim.add_shield(Shield {
        owner: idx,
        target: -1,
        name: "Optical Flow Shield Barrier".to_string(),
        src: sim.f,
        typ: shield_type::INEFFA_SKILL,
        ele: Element::Electro,
        hp,
        expires: sim.f + 20 * 60,
        on_overwrite: None,
    });
    if sim.chars[idx].cons >= 1 {
        sim.add_status(idx, C1_KEY, 1200, true);
    }
}

fn summon_birgitta(sim: &mut Sim, idx: usize) {
    let src = sim.f;
    sim.set_var(idx, "birgitta_src", src as f64);
    sim.add_status(idx, BIRGITTA_KEY, 1200, false);
    sim.add_task(Box::new(move |sim| birgitta_discharge(sim, idx, src)), 42);
}

fn birgitta_discharge(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "birgitta_src") != src || !sim.mod_active(idx, BIRGITTA_KEY) {
        return;
    }
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Birgitta", tag::ELEMENTAL_ART, Element::Electro);
    ai.durability = 25.0;
    ai.mult = T::SKILLDOT[talent];
    let pat = pat_circle_on_primary(sim, None, 4.0);
    sim.queue_attack(ai, pat, 0, 0, vec![base_particle_cb(idx)]);
    // A1
    if sim.chars[idx].ascension >= 1 && sim.status_duration(LC_KEY) > 0 {
        sim.add_task(
            Box::new(move |sim: &mut Sim| {
                let mut a1 = AttackInfo::new(idx, "Birgitta (A1)", tag::DIRECT_LUNAR_CHARGED, Element::Electro);
                a1.mult = 0.65;
                a1.ignore_def_percent = 1.0;
                let p = pat_circle_on_primary(sim, None, 4.0);
                sim.queue_attack(a1, p, 0, 0, Vec::new());
            }),
            38,
        );
    }
    sim.add_task(Box::new(move |sim| birgitta_discharge(sim, idx, src)), 119);
}

fn base_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 18, true);
        if sim.rng.float64() < 0.66 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("ineffa", 1.0, Element::Electro, delay);
        }
    }))
}

fn c2_make_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 || done.get() || !cb.target_is_enemy {
            return;
        }
        done.set(true);
        let e = (cb.target_key - 1).max(0) as usize;
        let target_key = cb.target_key;
        let atk_done = Rc::new(Cell::new(false));
        let atk_done_1 = atk_done.clone();
        sim.queue_char_task(
            idx,
            Box::new(move |sim: &mut Sim| {
                if atk_done_1.get() {
                    return;
                }
                atk_done_1.set(true);
                let mut ai = AttackInfo::new(idx, "Punishment Edit (C2)", tag::DIRECT_LUNAR_CHARGED, Element::Electro);
                ai.mult = 3.0;
                ai.ignore_def_percent = 1.0;
                let pat = sim.pat_circle_on_enemy(e, 6.0);
                sim.queue_attack(ai, pat, 0, 0, Vec::new());
            }),
            60,
        );
        let atk_done_2 = atk_done.clone();
        sim.subscribe(EV_ENEMY_HIT, "ineffa-c2-enemyhit", move |sim, ev| {
            let hit_e = match ev {
                Event::EnemyHit { enemy, .. } => *enemy,
                _ => return,
            };
            if sim.enemies[hit_e].key != target_key {
                return;
            }
            sim.unsubscribe(EV_ENEMY_HIT, "ineffa-c2-enemyhit");
            if !atk_done_2.get() {
                atk_done_2.set(true);
                let mut ai = AttackInfo::new(idx, "Punishment Edit (C2)", tag::DIRECT_LUNAR_CHARGED, Element::Electro);
                ai.mult = 3.0;
                ai.ignore_def_percent = 1.0;
                let pat = sim.pat_circle_on_enemy(e, 6.0);
                sim.queue_attack(ai, pat, 0, 0, Vec::new());
            }
        });
    }))
}

impl CharacterKit for IneffaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // Lunar-Charged enable & base damage bonus
        sim.custom_flags.insert(LUNAR_CHARGE_ENABLE_KEY.to_string(), 1.0);
        sim.subscribe_enemy_hit(LC_BONUS_KEY, move |sim, _e, atk| {
            if atk.info.attack_tag != tag::DIRECT_LUNAR_CHARGED {
                return;
            }
            let val = total_atk(sim, idx);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "atk", val, 100.0, 0.007, 0.14);
        });
        sim.subscribe_special_contrib("ineffa-lc-bonus-lc-atk", move |sim, _e, atk| {
            if atk.info.attack_tag != tag::REACTION_LUNAR_CHARGE {
                return;
            }
            let val = total_atk(sim, idx);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "atk", val, 100.0, 0.007, 0.14);
        });

        // A4
        if sim.chars[idx].ascension >= 4 {
            for i in 0..sim.chars.len() {
                sim.add_stat_mod(
                    i,
                    "ineffa-a4-buff",
                    -1,
                    true,
                    EM,
                    true,
                    Box::new(move |sim, ci| {
                        if sim.active != ci && ci != idx {
                            return None;
                        }
                        if !sim.mod_active(idx, A4_KEY) {
                            return None;
                        }
                        let mut m = new_stats();
                        m[EM] = total_atk_non_extra(sim, idx) * 0.06;
                        Some(m)
                    }),
                    None,
                );
            }
        }

        // C1
        if sim.chars[idx].cons >= 1 {
            for i in 0..sim.chars.len() {
                sim.add_react_bonus_mod(
                    i,
                    "ineffa-c1-buff",
                    -1,
                    false,
                    Box::new(move |sim, _, ai| {
                        if !sim.mod_active(idx, C1_KEY) {
                            return 0.0;
                        }
                        if !matches!(ai.attack_tag, tag::REACTION_LUNAR_CHARGE | tag::DIRECT_LUNAR_CHARGED) {
                            return 0.0;
                        }
                        (total_atk(sim, idx) / 100.0 * 0.025).min(0.50)
                    }),
                );
            }
        }

        // C4
        if sim.chars[idx].cons >= 4 {
            sim.subscribe(EV_LUNAR_CHARGED, C4_KEY, move |sim, _ev| {
                sim.add_energy(idx, C4_KEY, 5.0);
                sim.add_status(idx, C4_ICD_KEY, 240, true);
            });
        }

        // C6
        if sim.chars[idx].cons >= 6 {
            sim.subscribe_special_contrib(C6_KEY, move |sim, _e, atk| {
                if atk.info.attack_tag != tag::REACTION_LUNAR_CHARGE {
                    return;
                }
                if !sim.mod_active(idx, C1_KEY) || sim.mod_active(idx, C6_ICD_KEY) {
                    return;
                }
                sim.add_status(idx, C6_ICD_KEY, 210, true);
                let mut ai = AttackInfo::new(idx, "A Dawning Morn for You (C6)", tag::DIRECT_LUNAR_CHARGED, Element::Electro);
                ai.mult = 1.35;
                ai.ignore_def_percent = 1.0;
                let pat = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai, pat, 10, 10, Vec::new());
            });
        }
        Ok(())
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
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                for (i, row) in T::ATTACK[nc].iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = if nc == 3 { StrikeType::Spear } else { StrikeType::Slash };
                    ai.durability = 25.0;
                    ai.mult = row[talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let off = Some(Point::new(0.0, ATTACK_OFFSETS[nc][i]));
                    let pat = match nc {
                        0 | 1 => sim.pat_circle_on_player(off, 1.6),
                        2 => sim.pat_box_on_player(off, 2.8, 2.0),
                        _ => sim.pat_box_on_player(off, 2.4, 4.0),
                    };
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.queue_attack(ai, pat, 0, 0, Vec::new())),
                        ATTACK_HITMARKS[nc][i],
                    );
                }
                let hitmark = *ATTACK_HITMARKS[nc].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                ai.hitlag_halt_frames = 0.06;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 0.5)), 2.35);
                sim.queue_attack(ai, pat, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Cleaning Mode: Carrier Frequency", tag::ELEMENTAL_ART, Element::Electro);
                ai.durability = 25.0;
                ai.mult = T::SKILLINITIAL[talent];
                let pat = sim.pat_circle_on_player(None, 3.5);
                sim.queue_attack(ai, pat, SKILL_HITMARK, SKILL_HITMARK, Vec::new());
                sim.queue_char_task(idx, Box::new(move |sim| add_shield(sim, idx)), 4);
                sim.queue_char_task(idx, Box::new(move |sim| summon_birgitta(sim, idx)), SKILL_HITMARK + 42);
                sim.set_cd_with_delay(idx, Action::Skill, 960, 1);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[Action::Swap as usize], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Supreme Instruction: Cyclonic Exterminator", tag::ELEMENTAL_BURST, Element::Electro);
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let cbs = if sim.chars[idx].cons >= 2 { vec![c2_make_cb(idx)] } else { Vec::new() };
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim: &mut Sim| {
                        let pat = sim.pat_circle_on_player(None, 6.0);
                        sim.queue_attack(ai, pat, 0, 0, cbs);
                    }),
                    BURST_HITMARK,
                );
                if sim.chars[idx].ascension >= 4 {
                    sim.add_status(idx, A4_KEY, 1200, true);
                }
                if sim.chars[idx].cons >= 2 {
                    sim.queue_char_task(idx, Box::new(move |sim| add_shield(sim, idx)), 37);
                }
                sim.set_cd(idx, Action::Burst, 900);
                sim.delete_mod(idx, BIRGITTA_KEY);
                sim.queue_char_task(idx, Box::new(move |sim| summon_birgitta(sim, idx)), BURST_HITMARK);
                sim.consume_energy(idx, 4);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[Action::Dash as usize], AnimState::Burst))
            }
            _ => make_ability(action),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
}
