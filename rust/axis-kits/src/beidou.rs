use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::beidou as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct BeidouKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = [
    init_normal_cancel_slice(23, 31),
    init_normal_cancel_slice(22, 36),
    init_normal_cancel_slice(45, 54),
    init_normal_cancel_slice(25, 36),
    init_normal_cancel_slice(43, 96),
];
const ATTACK_HITMARKS: [i32; 5] = [23, 22, 45, 25, 43];
const ATTACK_POISE_DMG: [f64; 5] = [85.67, 85.33, 106.37, 104.19, 135.12];
const ATTACK_HITLAG_HALT: [f64; 5] = [0.09, 0.12, 0.09, 0.09, 0.12];
const ATTACK_OFFSETS: [f64; 5] = [0.5, 0.0, 1.0, 1.0, -0.5];
const ATTACK_FAN_ANGLES: [f64; 5] = [270.0, 360.0, 360.0, 270.0, 360.0];

const SKILL_HITMARK: i32 = 23;
const SKILL_HITLAG_STAGES: [f64; 3] = [0.09, 0.09, 0.15];
const SKILL_RADIUS: [f64; 3] = [6.0, 7.0, 8.0];
const PARTICLE_ICD_KEY: &str = "beidou-particle-icd";
const HOLD_REFUND_ICD_KEY: &str = "beidou-hold-refund-icd";

const BURST_HITMARK: i32 = 28;
const BURST_KEY: &str = "beidouburst";
const BURST_ICD_KEY: &str = "beidou-burst-icd";
const C4_KEY: &str = "beidou-c4";

thread_local! {
    static BURST_ATK: RefCell<HashMap<usize, (AttackInfo, Snapshot)>> = RefCell::new(HashMap::new());
}

fn a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let atk_mod: AttackFn = Box::new(|_, _, ai, _, _| {
        if ai.attack_tag != tag::NORMAL && ai.attack_tag != tag::EXTRA {
            return None;
        }
        let mut st = new_stats();
        st[DMG_P] = 0.15;
        Some(st)
    });
    sim.add_attack_mod(idx, "beidou-a4-dmg", 600, true, atk_mod);
    let spd_mod: StatFn = Box::new(|_, _| {
        let mut st = new_stats();
        st[ATK_SPD] = 0.15;
        Some(st)
    });
    sim.add_stat_mod(idx, "beidou-a4-atkspd", 600, true, ATK_SPD, false, spd_mod, None);
}

fn skill_cb(idx: usize, counter: i32, held: bool, revelation: bool) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if held && revelation && counter > 0 && !sim.mod_active(idx, HOLD_REFUND_ICD_KEY) {
            sim.add_status(idx, HOLD_REFUND_ICD_KEY, 15 * 60, false);
            sim.reduce_action_cooldown(idx, Action::Skill, 4 * 60 * counter);
            sim.add_energy(idx, "beidou-hold-refund", 8.0 * counter as f64);
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, (0.4 * 60.0) as i32, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("beidou", 2.0 + counter as f64, Element::Electro, delay);
    }))
}

fn c4_cb(idx: usize) -> Vec<AttackCallback> {
    vec![Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.chars[idx].cons < 4 || !sim.mod_active(idx, C4_KEY) {
            return;
        }
        let mut ai = AttackInfo::new(idx, "Stunning Revenge (C4)", tag::NONE, Element::Electro);
        ai.icd_tag = icd_tag::ELEMENTAL_BURST;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = 0.2;
        sim.queue_attack(ai, AttackPattern::single_target(cb.target_key), 0, 1, Vec::new());
    }))]
}

fn chain_cb(idx: usize, src: i32, count: i32) -> Vec<AttackCallback> {
    let max_bounces = if sim_c2_bounces(idx) { 5 } else { 3 };
    if count >= max_bounces {
        return Vec::new();
    }
    vec![Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        let max_b = if sim.chars[idx].cons >= 2 { 5 } else { 3 };
        if count >= max_b {
            return;
        }
        let target_key = cb.target_key;
        let center = sim
            .enemies
            .iter()
            .find(|e| e.key == target_key)
            .map(|e| e.pos)
            .unwrap_or_default();
        let candidates: Vec<i32> = sim
            .enemies
            .iter()
            .filter(|e| e.alive && e.key != target_key && (e.pos.x - center.x).hypot(e.pos.y - center.y) <= 8.0 + e.radius)
            .map(|e| e.key)
            .collect();
        if candidates.is_empty() {
            return;
        }
        let pick = candidates[sim.rng.intn(candidates.len() as i32) as usize];
        let Some((ai, snap)) = BURST_ATK.with(|m| m.borrow().get(&idx).cloned()) else {
            return;
        };
        let cbs = chain_cb(idx, src, count + 1);
        sim.queue_attack_with_snap(ai, snap, AttackPattern::single_target(pick), 1, cbs);
    }))]
}

fn sim_c2_bounces(_idx: usize) -> bool {
    true
}

impl CharacterKit for BeidouKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        BURST_ATK.with(|m| {
            m.borrow_mut().remove(&idx);
        });
        sim.subscribe(EV_ENEMY_DAMAGE, &format!("beidou-burst-{idx}"), move |sim, ev| {
            let Event::EnemyDamage { enemy_key, actor, attack_tag, .. } = ev else {
                return;
            };
            if *attack_tag != tag::NORMAL && *attack_tag != tag::EXTRA {
                return;
            }
            if *actor != sim.active {
                return;
            }
            if !sim.mod_active(idx, BURST_KEY) || sim.mod_active(idx, BURST_ICD_KEY) {
                return;
            }
            let Some((ai, snap)) = BURST_ATK.with(|m| m.borrow().get(&idx).cloned()) else {
                return;
            };
            let max_b = if sim.chars[idx].cons >= 2 { 5 } else { 3 };
            let cbs = if max_b > 1 { chain_cb(idx, sim.f, 1) } else { Vec::new() };
            sim.queue_attack_with_snap(ai, snap, AttackPattern::single_target(*enemy_key), 1, cbs);
            sim.add_status(idx, BURST_ICD_KEY, 60, false);
        });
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
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE_DMG[nc];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG_HALT[nc] * 60.0;
                ai.can_be_defense_halted = true;
                let ap = match nc {
                    1 => sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 2.0, 2.5),
                    4 => sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 2.0, 3.0),
                    _ => sim.pat_circle_fan_on_player(
                        Some(Point::new(0.0, ATTACK_OFFSETS[nc])),
                        2.0,
                        ATTACK_FAN_ANGLES[nc],
                    ),
                };
                let hm = ATTACK_HITMARKS[nc];
                let cbs = if sim.chars[idx].cons >= 4 { c4_cb(idx) } else { Vec::new() };
                sim.queue_attack(ai, ap, hm, hm, cbs);
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let hold = (*params.get("hold").unwrap_or(&0)).max(0);
                let mut counter = (*params.get("counter").unwrap_or(&0)).clamp(0, 2);
                let revelation = sim.chars[idx].params.get("revelation").map(|&v| v > 0).unwrap_or(true);
                if revelation {
                    counter = (counter + hold / 48).min(2);
                }
                if counter == 2 {
                    sim.queue_char_task(idx, Box::new(move |sim| a4(sim, idx)), hold);
                }
                let talent = char_talent(sim, idx, 1);
                let abil = if counter > 0 {
                    format!("Tidecaller (Level {counter})")
                } else {
                    "Tidecaller".to_string()
                };
                let mut ai = AttackInfo::new(idx, &abil, tag::ELEMENTAL_ART, Element::Electro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0 * (counter + 1) as f64;
                ai.durability = 50.0;
                ai.mult = T::SKILLBASE[talent] + T::SKILLBONUS[talent] * counter as f64;
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = SKILL_HITLAG_STAGES[counter as usize] * 60.0;
                ai.can_be_defense_halted = true;
                let ap = sim.pat_circle_on_player(None, SKILL_RADIUS[counter as usize]);
                sim.queue_attack(
                    ai,
                    ap,
                    SKILL_HITMARK + hold,
                    SKILL_HITMARK + hold,
                    vec![skill_cb(idx, counter, hold > 0, revelation)],
                );
                let hp = T::SHIELDPER[talent] * sim.char_max_hp(idx) + T::SHIELDBASE[talent];
                sim.add_shield(idx, shield_type::BEIDOU_THUNDER_SHIELD, "beidou-skill-shield", idx as i32, hp, SKILL_HITMARK + hold, Element::Electro);
                sim.set_cd_with_delay(idx, Action::Skill, 450, 4 + hold);
                let mut fr = init_abil_slice(45);
                fr[ATTACK] = 44;
                fr[DASH] = 24;
                fr[JUMP] = 24;
                fr[SWAP] = 44;
                for f in fr.iter_mut() {
                    *f += hold;
                }
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Stormbreaker (Initial)", tag::ELEMENTAL_BURST, Element::Electro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 100.0;
                ai.mult = T::BURSTONHIT[talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = 0.1 * 60.0;
                let ap = sim.pat_circle_on_player(None, 4.0);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());

                let dur = 15 * 60;
                sim.add_status(idx, BURST_KEY, dur, false);

                let mut proc_ai = AttackInfo::new(idx, "Stormbreaker (Bounce)", tag::ELEMENTAL_BURST, Element::Electro);
                proc_ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                proc_ai.icd_group = icd_group::DEFAULT;
                proc_ai.strike_type = StrikeType::Default;
                proc_ai.durability = 25.0;
                proc_ai.mult = T::BURSTPROC[talent];
                let snap = snap_for(sim, idx, &mut proc_ai);
                BURST_ATK.with(|m| {
                    m.borrow_mut().insert(idx, (proc_ai, snap));
                });

                if sim.chars[idx].cons >= 1 {
                    let hp = 0.16 * sim.char_max_hp(idx);
                    sim.add_shield(idx, shield_type::BEIDOU_C1, "beidou-c1-shield", -1, hp, dur, Element::Electro);
                }
                if sim.chars[idx].cons >= 6 {
                    let mut i = 30;
                    while i <= dur {
                        sim.add_task(
                            Box::new(move |sim| {
                                let pat = sim.pat_circle_on_player(None, 5.0);
                                for e in 0..sim.enemies.len() {
                                    if sim.enemies[e].alive && pat.target_in_shape(sim.enemies[e].pos, sim.enemies[e].radius) {
                                        sim.add_enemy_resist_mod(e, "beidouc6", Element::Electro, -0.15, 90, true);
                                    }
                                }
                            }),
                            i,
                        );
                        i += 30;
                    }
                }
                sim.consume_energy(idx, 6);
                sim.set_cd(idx, Action::Burst, 1200);
                let mut fr = init_abil_slice(58);
                fr[ATTACK] = 55;
                fr[DASH] = 48;
                fr[JUMP] = 48;
                fr[SWAP] = 46;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
