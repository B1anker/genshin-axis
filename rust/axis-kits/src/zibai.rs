use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::zibai as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ZibaiKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(11, 40);
    t[0][ATTACK] = 18;
    t[0][CHARGE] = 21;
    t[1] = init_normal_cancel_slice(12, 36);
    t[1][ATTACK] = 18;
    t[1][WALK] = 29;
    t[2] = init_normal_cancel_slice(27, 45);
    t[2][ATTACK] = 40;
    t[2][WALK] = 40;
    t[3] = init_normal_cancel_slice(27, 67);
    t[3][ATTACK] = 57;
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[11], &[12], &[17, 27], &[27]];
const ATTACK_HALT: [&[f64]; 4] = [&[0.01], &[0.02], &[0.02, 0.01], &[0.03]];
const SKILL_ATTACK_HALT: [&[f64]; 4] = [&[0.01], &[0.02], &[0.02, 0.02], &[0.03]];
const ATTACK_DEF_HALT: [&[bool]; 4] = [&[true], &[true], &[true, false], &[true]];
const ATTACK_OFFSETS: [&[f64]; 4] = [&[0.65], &[-0.1], &[0.2, -0.2], &[0.9]];
const ATTACK_POISE: [&[f64]; 4] = [&[52.9], &[48.7], &[32.3, 32.3], &[81.5]];

const SKILL_HITMARK: i32 = 18;
const SKILL_KEY: &str = "zibai-skill";
const PARTICLE_ICD_KEY: &str = "zibai-particle-icd";
const RADIANCE_NA_ICD_KEY: &str = "zibai-radiance-na-icd";
const MAX_RADIANCE: f64 = 100.0;
const SKILL_STRIDE_HITMARKS: [i32; 2] = [30, 34];

fn add_radiance(sim: &mut Sim, idx: usize, amt: f64) {
    let eff = if sim.chars[idx].cons >= 6 { 1.5 } else { 1.0 };
    let next = (sim.var(idx, "radiance") + amt * eff).min(MAX_RADIANCE);
    sim.set_var(idx, "radiance", next);
}

fn radiance_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "skill_src") != src || !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    add_radiance(sim, idx, 1.0);
    sim.add_task(Box::new(move |sim| radiance_ticker(sim, idx, src)), 6);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        if sim.rng.float64() > 0.67 {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 120, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("zibai", 1.0, Element::Geo, delay);
    }))
}

fn radiance_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, RADIANCE_NA_ICD_KEY) {
            return;
        }
        sim.add_status(idx, RADIANCE_NA_ICD_KEY, 30, true);
        add_radiance(sim, idx, 5.0);
    }))
}

impl CharacterKit for ZibaiKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "radiance", 0.0);
        sim.set_var(idx, "skill_src", -1.0);
        sim.set_var(idx, "skills_used", 0.0);
        sim.subscribe(EV_CHARACTER_SWAP, &format!("zibai-exit-{idx}"), move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx {
                    sim.delete_mod(idx, SKILL_KEY);
                }
            }
        });
        if sim.chars[idx].ascension >= 4 {
            let mut hydros = 0.0;
            let mut geos = 0.0;
            for i in 0..sim.chars.len() {
                if i == idx {
                    continue;
                }
                match sim.chars[i].element {
                    Element::Hydro => hydros += 1.0,
                    Element::Geo => geos += 1.0,
                    _ => {}
                }
            }
            let mut m = [0.0; STAT_COUNT];
            m[DEFP] = 0.15 * geos;
            m[EM] = 60.0 * hydros;
            sim.add_stat_mod(idx, "zibai-a4", -1, false, NO_STAT, false, Box::new(move |_, _| Some(m)), None);
        }
        sim.add_pre_dmg_hook(
            &format!("zibai-lcr-bonus-{idx}"),
            Rc::new(RefCell::new(move |sim: &mut Sim, ae: &mut AttackEvent, _enemy: usize| {
                if ae.info.attack_tag != tag::DIRECT_LUNAR_CRYSTALLIZE {
                    return;
                }
                let bonus = (total_def(sim, idx) / 100.0 * 0.007).min(0.14);
                ae.info.base_dmg_bonus += bonus;
            })),
        );
        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("radiance") => Some(Ok(if sim.mod_active(idx, SKILL_KEY) {
                sim.var(idx, "radiance")
            } else {
                0.0
            })),
            _ => None,
        }
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, SKILL_KEY) {
            if sim.var(idx, "radiance") < 70.0 {
                return Some((false, Failure::InsufficientStamina));
            }
            return Some((true, Failure::NoFailure));
        }
        None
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
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let in_skill = sim.mod_active(idx, SKILL_KEY);
                let hms = ATTACK_HITMARKS[nc];
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {nc}"),
                        tag::NORMAL,
                        if in_skill { Element::Geo } else { Element::Physical },
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = if in_skill { StrikeType::Blunt } else { StrikeType::Slash };
                    ai.durability = 25.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    if in_skill {
                        ai.ignore_infusion = true;
                        ai.use_def = true;
                        ai.poise_dmg = ATTACK_POISE[nc][i];
                        ai.mult = T::SKILLATTACK[nc][i][talent];
                        ai.hitlag_halt_frames = SKILL_ATTACK_HALT[nc][i] * 60.0;
                    } else {
                        ai.mult = T::ATTACK[nc][i][talent];
                        ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    }
                    let ap = match nc {
                        1 => sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc][i])), 2.0, 3.3),
                        2 => sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc][i])), 3.6, 2.5),
                        3 => sim.pat_circle_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc][i])), 2.8),
                        _ => sim.pat_circle_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc][i])), 2.0),
                    };
                    let cbs = if in_skill {
                        vec![particle_cb(idx), radiance_cb(idx)]
                    } else {
                        Vec::new()
                    };
                    sim.queue_char_task(idx, Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, cbs)), hm);
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                if sim.mod_active(idx, SKILL_KEY) {
                    let talent = char_talent(sim, idx, 1);
                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 2.5)), 3.5);
                    for i in 0..2 {
                        let ap_c = ap.clone();
                        sim.queue_char_task(
                            idx,
                            Box::new(move |sim| {
                                let mut ai = AttackInfo::new(
                                    idx,
                                    if i == 1 {
                                        "Spirit Steed's Stride (Lunar-Crystallize)"
                                    } else {
                                        "Spirit Steed's Stride"
                                    },
                                    if i == 1 {
                                        tag::DIRECT_LUNAR_CRYSTALLIZE
                                    } else {
                                        tag::ELEMENTAL_ART
                                    },
                                    Element::Geo,
                                );
                                ai.icd_tag = icd_tag::NONE;
                                ai.icd_group = icd_group::DEFAULT;
                                ai.strike_type = StrikeType::Blunt;
                                ai.use_def = true;
                                ai.mult = T::SKILLSTRIDE[i][talent];
                                ai.hitlag_halt_frames = 0.02 * 60.0;
                                ai.hitlag_factor = 0.01;
                                if i == 1 {
                                    ai.durability = 0.0;
                                    ai.ignore_def_percent = 1.0;
                                    ai.poise_dmg = 50.0;
                                } else {
                                    ai.durability = 25.0;
                                    ai.poise_dmg = 75.0;
                                }
                                sim.queue_attack(ai, ap_c, 0, 0, vec![particle_cb(idx)]);
                            }),
                            SKILL_STRIDE_HITMARKS[i],
                        );
                    }
                    let used = sim.ivar(idx, "skills_used") + 1;
                    sim.set_var(idx, "skills_used", used as f64);
                    let cur = sim.var(idx, "radiance");
                    let consume = if sim.chars[idx].cons >= 6 { cur } else { 70.0 };
                    sim.set_var(idx, "radiance", (cur - consume).max(0.0));
                    let max_uses = if sim.chars[idx].cons >= 1 { 5 } else { 4 };
                    if used >= max_uses {
                        sim.delete_mod(idx, SKILL_KEY);
                    }
                    let mut fr = init_abil_slice(61);
                    fr[ATTACK] = 45;
                    fr[SKILL] = 54;
                    fr[BURST] = 45;
                    fr[DASH] = 42;
                    fr[JUMP] = 43;
                    fr[WALK] = 47;
                    return Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill));
                }
                let mut ai = AttackInfo::new(idx, "Lunar Phase Shift (0 dmg)", tag::NONE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.3)), 3.1);
                sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, Vec::new());
                sim.add_status(idx, SKILL_KEY, 900 + SKILL_HITMARK, true);
                sim.set_cd_with_delay(idx, Action::Skill, 1080, SKILL_HITMARK);
                sim.set_var(idx, "skills_used", 0.0);
                let src = sim.f;
                sim.set_var(idx, "skill_src", src as f64);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        radiance_ticker(sim, idx, src);
                    }),
                    SKILL_HITMARK,
                );
                let mut fr = init_abil_slice(52);
                fr[ATTACK] = 28;
                fr[SKILL] = 28;
                fr[BURST] = 29;
                fr[DASH] = 27;
                fr[JUMP] = 27;
                fr[WALK] = 41;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let ap = sim.pat_circle_on_player(None, 6.7);
                for i in 0..2 {
                    let mut ai = AttackInfo::new(
                        idx,
                        if i == 1 { "Burst (Lunar-Crystallize)" } else { "Burst" },
                        if i == 1 {
                            tag::DIRECT_LUNAR_CRYSTALLIZE
                        } else {
                            tag::ELEMENTAL_BURST
                        },
                        Element::Geo,
                    );
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.use_def = true;
                    ai.mult = T::BURST[i][talent];
                    if i == 1 {
                        ai.durability = 0.0;
                        ai.ignore_def_percent = 1.0;
                        ai.poise_dmg = 100.0;
                    } else {
                        ai.durability = 25.0;
                        ai.poise_dmg = 75.0;
                    }
                    sim.queue_attack(ai, ap.clone(), 95, 95, Vec::new());
                }
                if sim.mod_active(idx, SKILL_KEY) {
                    let rem = sim.mod_duration(idx, SKILL_KEY);
                    sim.add_status(idx, SKILL_KEY, rem + 102, true);
                }
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 7);
                let mut fr = init_abil_slice(103);
                fr[ATTACK] = 97;
                fr[SKILL] = 98;
                fr[DASH] = 98;
                fr[JUMP] = 99;
                fr[SWAP] = 96;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
