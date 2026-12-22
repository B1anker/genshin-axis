use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::aino as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct AinoKit;

const ATTACK_HITMARKS: [&[i32]; 3] = [&[23], &[20], &[35, 43]];
const ATTACK_POISE: [f64; 3] = [88.923, 88.512, 48.3];
const ATTACK_HALT: [&[f64]; 3] = [&[0.1], &[0.1], &[0.0, 0.08]];
const ATTACK_DEF_HALT: [&[bool]; 3] = [&[true], &[true], &[false, true]];
const ATTACK_OFFSETS: [&[f64]; 3] = [&[0.5], &[0.8], &[-1.0, 0.5]];

const SKILL_HITMARKS: [i32; 2] = [15, 33];
const SKILL_HITBOXES: [f64; 2] = [1.2, 3.5];
const SKILL_OFFSETS: [f64; 2] = [0.0, 1.2];

const PARTICLE_ICD_KEY: &str = "aino-particle-icd";
const BURST_START: i32 = 123;
const BURST_KEY: &str = "aino-q";
const BURST_MARK_KEY: &str = "aino-burst-mark";
const C1_KEY: &str = "aino-c1";
const C2_KEY: &str = "aino-c2";
const C2_ICD_KEY: &str = "aino-c2-icd";
const C4_KEY: &str = "aino-c4";
const C4_ICD_KEY: &str = "aino-c4-icd";
const C6_KEY: &str = "aino-c6";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut a = [[0; FRAMES_LEN]; 3];
    a[0] = init_normal_cancel_slice(23, 48);
    a[0][Action::Attack as usize] = 32;
    a[1] = init_normal_cancel_slice(20, 75);
    a[1][Action::Attack as usize] = 43;
    a[2] = init_normal_cancel_slice(43, 93);
    a[2][Action::Attack as usize] = 62;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(52);
    a[Action::Attack as usize] = 50;
    a[Action::Burst as usize] = 50;
    a[Action::Dash as usize] = 39;
    a[Action::Jump as usize] = 38;
    a[Action::Walk as usize] = 50;
    a[Action::Swap as usize] = 49;
    a
};

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(60);
    a[Action::Attack as usize] = 55;
    a[Action::Charge as usize] = 55;
    a[Action::Skill as usize] = 55;
    a[Action::Dash as usize] = 56;
    a[Action::Jump as usize] = 56;
    a[Action::Swap as usize] = 54;
    a
};

fn a1_burst_enhance(sim: &Sim, idx: usize) -> (i32, f64, usize, u32) {
    if sim.chars[idx].ascension < 1 || sim.get_moonsign_level() < 2 {
        (90, 1.0, icd_group::DEFAULT, icd_tag::ELEMENTAL_BURST)
    } else {
        (42, 4.0, icd_group::AINO_BURST_MOON_HIT, icd_tag::AINO_BURST_MOON_HIT)
    }
}

fn a4_dmg(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 4 {
        return 0.0;
    }
    sim.stat(idx, EM) * 0.5
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 36, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("aino", 3.0, Element::Hydro, delay);
    }))
}

fn c4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 4 || !cb.target_is_enemy || sim.mod_active(idx, C4_ICD_KEY) {
            return;
        }
        sim.add_status(idx, C4_ICD_KEY, 600, true);
        sim.add_energy(idx, C4_KEY, 10.0);
    }))
}

impl CharacterKit for AinoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let cons = sim.chars[idx].cons;
        if cons >= 1 {
            let mut buff = new_stats();
            buff[EM] = 80.0;
            for i in 0..sim.chars.len() {
                let b = buff;
                if i == idx {
                    sim.add_stat_mod(
                        i,
                        "aino-c1-buff",
                        -1,
                        false,
                        EM,
                        false,
                        Box::new(move |sim, _| if sim.mod_active(idx, C1_KEY) { Some(b) } else { None }),
                        None,
                    );
                } else {
                    sim.add_stat_mod(
                        i,
                        "aino-c1-buff",
                        -1,
                        false,
                        EM,
                        false,
                        Box::new(move |sim, ci| {
                            if sim.active == ci && sim.mod_active(idx, C1_KEY) {
                                Some(b)
                            } else {
                                None
                            }
                        }),
                        None,
                    );
                }
            }
        }
        if cons >= 2 {
            sim.subscribe(EV_ENEMY_HIT, C2_KEY, move |sim, ev| {
                let (e, actor) = match ev {
                    Event::EnemyHit { enemy, actor, .. } => (*enemy, *actor),
                    _ => return,
                };
                if sim.active == idx || actor != sim.active {
                    return;
                }
                if !sim.mod_active(idx, BURST_KEY) || sim.mod_active(idx, C2_ICD_KEY) {
                    return;
                }
                sim.add_status(idx, C2_ICD_KEY, 300, true);
                let em = sim.stat(idx, EM);
                let mut ai = AttackInfo::new(idx, "Cool Your Jets Ducky (C2)", tag::ELEMENTAL_BURST, Element::Hydro);
                ai.durability = 25.0;
                ai.mult = 0.25;
                ai.flat_dmg = em + a4_dmg(sim, idx);
                let pat = sim.pat_circle_on_enemy(e, 1.5);
                sim.queue_attack(ai, pat, 0, 10, Vec::new());
            });
        }
        if cons >= 6 {
            for i in 0..sim.chars.len() {
                sim.add_react_bonus_mod(
                    i,
                    "aino-c6-buff",
                    -1,
                    false,
                    Box::new(move |sim, ci, ai| {
                        if !sim.mod_active(idx, C6_KEY) || sim.active != ci {
                            return 0.0;
                        }
                        if !tag::is_lunar(ai.attack_tag)
                            && ai.attack_tag != tag::EC_DAMAGE
                            && ai.attack_tag != tag::BLOOM
                            && ai.attack_tag != tag::BOUNTIFUL_CORE
                        {
                            return 0.0;
                        }
                        let mut buff = 0.15;
                        if sim.get_moonsign_level() >= 2 {
                            buff += 0.2;
                        }
                        buff
                    }),
                );
            }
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
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = ATTACK_POISE[nc];
                    ai.durability = 25.0;
                    ai.mult = row[talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let off = Some(Point::new(0.0, ATTACK_OFFSETS[nc][i]));
                    let pat = if nc == 2 && i == 0 {
                        sim.pat_box_on_player(off, 2.5, 3.5)
                    } else {
                        sim.pat_circle_on_player(off, 2.0)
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
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Musecatcher 0", tag::ELEMENTAL_ART, Element::Hydro);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                for (i, row) in T::SKILL.iter().enumerate() {
                    ai.abil = format!("Musecatcher {i}");
                    let mut ax = ai.clone();
                    ax.mult = row[talent];
                    let off = Some(Point::new(0.0, SKILL_OFFSETS[i]));
                    let pat = if i == 1 {
                        ai.strike_type = StrikeType::Blunt;
                        ai.poise_dmg = 60.0;
                        ai.hitlag_halt_frames = 0.03 * 60.0;
                        ai.hitlag_factor = 0.01;
                        sim.pat_circle_on_player(off, SKILL_HITBOXES[i])
                    } else {
                        pat_circle_on_primary(sim, off, SKILL_HITBOXES[i])
                    };
                    let cbs = vec![particle_cb(idx), c4_cb(idx)];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.queue_attack(ax, pat, 0, 0, cbs)),
                        SKILL_HITMARKS[i],
                    );
                }
                sim.set_cd_with_delay(idx, Action::Skill, 600, 13);
                if sim.chars[idx].cons >= 1 {
                    sim.add_status(idx, C1_KEY, 900, true);
                }
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[Action::Jump as usize], AnimState::Skill))
            }
            Action::Burst => {
                let (tickrate, radius, icd_grp, icd_t) = a1_burst_enhance(sim, idx);
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Cool Your Jets Ducky", tag::ELEMENTAL_BURST, Element::Hydro);
                ai.icd_tag = icd_t;
                ai.icd_group = icd_grp;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let burst_area = sim.pat_circle_on_player(None, 10.0);
                let area_center = sim.player_pos;
                let mut i = 0;
                while i < 852 {
                    let mut ai_t = ai.clone();
                    let ba = burst_area.clone();
                    sim.add_task(
                        Box::new(move |sim: &mut Sim| {
                            let candidates: Vec<usize> = sim
                                .enemies_within_area(&ba)
                                .into_iter()
                                .filter(|&e| !sim.enemy_status_active(e, BURST_MARK_KEY))
                                .collect();
                            let pos = if !candidates.is_empty() {
                                let pick = sim.rng.intn(candidates.len() as i32) as usize;
                                let e = candidates[pick];
                                sim.add_enemy_status(e, BURST_MARK_KEY, 48, true);
                                sim.enemies[e].pos
                            } else {
                                sim.calc_random_point_from_center(area_center, 1.5, 9.0)
                            };
                            ai_t.flat_dmg = a4_dmg(sim, idx);
                            sim.queue_attack(ai_t, pat_circle_on_pos(pos, radius), 0, 10, Vec::new());
                        }),
                        i + BURST_START,
                    );
                    i += tickrate;
                }
                sim.queue_char_task(idx, Box::new(move |sim| sim.add_status(idx, BURST_KEY, 840, false)), BURST_START);
                sim.set_cd(idx, Action::Burst, 810);
                sim.consume_energy(idx, 5);
                if sim.chars[idx].cons >= 1 {
                    sim.add_status(idx, C1_KEY, 900, true);
                }
                if sim.chars[idx].cons >= 6 {
                    sim.add_status(idx, C6_KEY, 900, true);
                }
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[Action::Swap as usize], AnimState::Burst))
            }
            _ => make_ability(action),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
}
