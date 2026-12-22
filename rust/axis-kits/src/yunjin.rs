use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::yunjin as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct YunjinKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(15, 25);
    t[0][ATTACK] = 20;
    t[1] = init_normal_cancel_slice(13, 29);
    t[1][ATTACK] = 22;
    t[2] = init_normal_cancel_slice(23, 32);
    t[2][ATTACK] = 31;
    t[3] = init_normal_cancel_slice(23, 46);
    t[3][ATTACK] = 45;
    t[4] = init_normal_cancel_slice(15, 67);
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[15], &[13], &[8, 23], &[11, 23], &[15]];
const ATTACK_HITLAG_HALT: [&[f64]; 5] = [&[0.03], &[0.03], &[0.0, 0.03], &[0.0, 0.03], &[0.04]];
const ATTACK_DEF_HALT: [&[bool]; 5] = [&[true], &[true], &[false, true], &[false, false], &[true]];
const ATTACK_RADIUS: [f64; 5] = [2.0, 2.0, 2.0, 2.0, 2.4];
const ATTACK_OFFSETS: [f64; 5] = [0.8, 0.8, 0.8, -1.2, 1.1];
const ATTACK_FAN_ANGLES: [f64; 5] = [220.0, 220.0, 220.0, 360.0, 360.0];

const SKILL_HITMARKS: [i32; 3] = [13, 50, 93];
const SKILL_CD_STARTS: [i32; 3] = [11, 48, 90];
const PARTICLE_ICD_KEY: &str = "yunjin-particle-icd";

const BURST_HITMARK: i32 = 35;
const BURST_BUFF_KEY: &str = "yunjin-q";
const C2_KEY: &str = "yunjin-c2";
const C6_KEY: &str = "yunjin-c6";

fn skill_frames(idx: usize) -> [i32; FRAMES_LEN] {
    match idx {
        0 => {
            let mut fr = init_abil_slice(62);
            fr[DASH] = 49;
            fr[JUMP] = 48;
            fr[SWAP] = 59;
            fr
        }
        1 => {
            let mut fr = init_abil_slice(97);
            fr[ATTACK] = 96;
            fr[DASH] = 85;
            fr[JUMP] = 85;
            fr[SWAP] = 95;
            fr
        }
        _ => {
            let mut fr = init_abil_slice(141);
            fr[ATTACK] = 140;
            fr[DASH] = 129;
            fr[JUMP] = 129;
            fr[SWAP] = 138;
            fr
        }
    }
}

fn a4_bonus(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 4 {
        return 0.0;
    }
    let types = sim.ivar(idx, "party_elements");
    if types == 4 {
        0.115
    } else {
        0.025 * types as f64
    }
}

impl CharacterKit for YunjinKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let mut eles = HashSet::new();
        for c in &sim.chars {
            eles.insert(c.element as u8);
        }
        sim.set_var(idx, "party_elements", eles.len() as f64);
        sim.add_pre_dmg_hook(
            &format!("yunjin-burst-{idx}"),
            Rc::new(RefCell::new(move |sim: &mut Sim, ae: &mut AttackEvent, _enemy: usize| {
                if ae.info.attack_tag != tag::NORMAL {
                    return;
                }
                let actor = ae.info.actor_index;
                let left = *sim.chars[actor].tags.get(BURST_BUFF_KEY).unwrap_or(&0);
                if left <= 0 || !sim.mod_active(actor, BURST_BUFF_KEY) {
                    return;
                }
                let talent = char_talent(sim, idx, 2);
                let pct = T::BURSTBUFF[talent] + a4_bonus(sim, idx);
                let added = total_def(sim, idx) * pct;
                ae.info.flat_dmg += added;
                if sim.tracing {
                    ae.info.trace_flat.push(TraceSource::base("yunjin-burst", "event", added));
                }
                sim.chars[actor].tags.insert(BURST_BUFF_KEY.to_string(), left - 1);
            })),
        );
        if sim.chars[idx].cons >= 4 {
            for ev_id in [
                EV_CRYSTALLIZE_CRYO,
                EV_CRYSTALLIZE_ELECTRO,
                EV_CRYSTALLIZE_PYRO,
                EV_CRYSTALLIZE_HYDRO,
                EV_LUNAR_CRYSTALLIZE,
            ] {
                sim.subscribe(ev_id, "yunjin-c4", move |sim, ev| {
                    let actor = match ev {
                        Event::CrystallizeCryo { actor, .. }
                        | Event::CrystallizeElectro { actor, .. }
                        | Event::CrystallizePyro { actor, .. }
                        | Event::CrystallizeHydro { actor, .. }
                        | Event::LunarCrystallize { actor, .. } => *actor,
                        _ => return,
                    };
                    if actor == idx {
                        let f: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[DEFP] = 0.2;
                            Some(st)
                        });
                        sim.add_stat_mod(idx, "yunjin-c4", 12 * 60, true, DEFP, false, f, None);
                    }
                });
            }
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
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hms = ATTACK_HITMARKS[nc];
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let ap = if nc == 3 {
                        sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 2.0, 3.2)
                    } else {
                        sim.pat_circle_fan_on_player(
                            Some(Point::new(0.0, ATTACK_OFFSETS[nc])),
                            ATTACK_RADIUS[nc],
                            ATTACK_FAN_ANGLES[nc],
                        )
                    };
                    sim.queue_char_task(idx, Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, Vec::new())), hm);
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let mut charge_level = (*params.get("hold").unwrap_or(&0)).clamp(0, 2);
                let mut anim_idx = charge_level;
                if *params.get("perfect").unwrap_or(&0) == 1 {
                    anim_idx = 0;
                    charge_level = 2;
                }
                let talent = char_talent(sim, idx, 1);
                let (abil, dur, halt, radius, count) = match charge_level {
                    0 => ("Opening Flourish (Press)", 50.0, 0.06, 4.0, 2.0),
                    1 => {
                        let c = if sim.rng.float64() < 0.5 { 2.0 } else { 3.0 };
                        ("Opening Flourish (Level 1)", 50.0, 0.09, 6.0, c)
                    }
                    _ => ("Opening Flourish (Level 2)", 100.0, 0.12, 8.0, 3.0),
                };
                let mut ai = AttackInfo::new(idx, abil, tag::ELEMENTAL_ART, Element::Geo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Spear;
                ai.durability = dur;
                ai.mult = T::SKILLDMG[charge_level as usize][talent];
                ai.use_def = true;
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = halt * 60.0;
                ai.can_be_defense_halted = true;
                let hit_delay = SKILL_HITMARKS[anim_idx as usize];
                let ap = sim.pat_circle_on_player(None, radius);
                let pcb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
                        return;
                    }
                    sim.add_status(idx, PARTICLE_ICD_KEY, 18, true);
                    let delay = sim.chars[idx].particle_delay;
                    sim.queue_particle("yunjin", count, Element::Geo, delay);
                }));
                sim.queue_attack(ai, ap, hit_delay, hit_delay, vec![pcb]);
                let shield_hp = T::SKILLSHIELDPCT[talent] * sim.char_max_hp(idx) + T::SKILLSHIELDFLAT[talent];
                sim.add_shield(idx, shield_type::YUNJIN_SKILL, "yunjin-skill-shield", idx as i32, shield_hp, hit_delay, Element::Geo);
                let cd = if sim.chars[idx].cons >= 1 { 443 } else { 540 };
                sim.set_cd_with_delay(idx, Action::Skill, cd, SKILL_CD_STARTS[anim_idx as usize]);
                let fr = skill_frames(anim_idx as usize);
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Cliffbreaker's Banner", tag::ELEMENTAL_BURST, Element::Geo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 200.0;
                ai.durability = 50.0;
                ai.mult = T::BURSTDMG[talent];
                sim.delete_mod(idx, BURST_BUFF_KEY);
                let n = sim.chars.len();
                for ch in 0..n {
                    sim.delete_mod(ch, C2_KEY);
                    sim.delete_mod(ch, C6_KEY);
                }
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let ap = sim.pat_circle_on_player(None, 6.0);
                        sim.queue_attack(ai, ap, 0, 0, Vec::new());
                        let n = sim.chars.len();
                        for ch in 0..n {
                            sim.chars[ch].tags.insert(BURST_BUFF_KEY.to_string(), 30);
                            sim.add_status(ch, BURST_BUFF_KEY, 720, true);
                            if sim.chars[idx].cons >= 2 {
                                let f: AttackFn = Box::new(|_, _, ai, _, _| {
                                    if ai.attack_tag == tag::NORMAL {
                                        let mut st = new_stats();
                                        st[DMG_P] = 0.15;
                                        Some(st)
                                    } else {
                                        None
                                    }
                                });
                                sim.add_attack_mod(ch, C2_KEY, 720, true, f);
                            }
                            if sim.chars[idx].cons >= 6 {
                                let f: StatFn = Box::new(move |sim, ch| {
                                    if *sim.chars[ch].tags.get(BURST_BUFF_KEY).unwrap_or(&0) == 0 {
                                        return None;
                                    }
                                    let mut st = new_stats();
                                    st[ATK_SPD] = 0.12;
                                    Some(st)
                                });
                                sim.add_stat_mod(ch, C6_KEY, 720, true, ATK_SPD, false, f, None);
                            }
                        }
                    }),
                    BURST_HITMARK,
                );
                sim.consume_energy(idx, 4);
                sim.set_cd(idx, Action::Burst, 900);
                let mut fr = init_abil_slice(57);
                fr[DASH] = 42;
                fr[JUMP] = 41;
                fr[SWAP] = 55;
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Burst))
            }
            Action::Charge => {
                let mult = T::CHARGE[char_talent(sim, idx, 0)];
                let frames = abil_frames(59, [(SKILL, 58), (BURST, 58), (DASH, 29), (JUMP, 29), (SWAP, 57)]);
                Ok(spear_charge(sim, idx, mult, 0.0, 0.0, 25, frames, 29))
            }
            other => make_ability(other),
        }
    }
}
