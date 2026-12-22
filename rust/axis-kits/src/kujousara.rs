use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::{calc_offset_point, degrees_to_direction, AttackPattern, Point, Shape};
use axis_core::sim::*;
use axis_data::talents::kujousara as T;
use axis_gcsl::attr::*;
use std::collections::HashMap;
pub struct KujouSaraKit;
const FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(14, 25);
    t[1] = init_normal_cancel_slice(13, 28);
    t[2] = init_normal_cancel_slice(19, 37);
    t[3] = init_normal_cancel_slice(19, 38);
    t[4] = init_normal_cancel_slice(32, 45);
    t
};
const HITMARKS: [i32; 5] = [14, 13, 19, 19, 32];
fn attack_buff(sim: &mut Sim, idx: usize, ap: &axis_core::geometry::AttackPattern, delay: i32) {
    let ap = ap.clone();
    sim.add_task(
        Box::new(move |sim| {
            let player = axis_core::geometry::Circle::new(sim.player_pos, sim.player_radius, sim.player_dir, 360.0);
            let collision = match &ap.shape {
                Shape::Circle(c) => player.intersect_circle(c),
                Shape::Rectangle(r) => r.intersect_circle(&player),
                Shape::SingleTarget(_) => false,
            };
            if !collision {
                return;
            }
            let active = sim.active;
            let amount = T::ATKBUFF[char_talent(sim, idx, 1)] * sim.snapshot_stats(idx)[BASE_ATK];
            let extra: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[ATK] = amount;
                Some(st)
            });
            sim.add_stat_mod(
                active,
                "sara-attack-buff",
                360,
                true,
                ATK,
                true,
                extra,
                None,
            );
            if sim.chars[idx].cons >= 6 {
                sim.add_attack_mod(
                    active,
                    "sara-c6",
                    360,
                    true,
                    Box::new(|_, _, ai, _, _| {
                        if ai.element != Element::Electro {
                            return None;
                        }
                        let mut st = new_stats();
                        st[CD] = 0.6;
                        Some(st)
                    }),
                );
            }
            if sim.chars[idx].cons >= 1 && !sim.mod_active(idx, "sara-c1-icd") {
                sim.reduce_action_cooldown(idx, Action::Skill, 60);
                sim.add_status(idx, "sara-c1-icd", 180, true);
            }
        }),
        delay,
    );
}
impl CharacterKit for KujouSaraKit {
    fn init(&mut self, _sim: &mut Sim, _idx: usize) -> Result<(), String> {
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
                let travel = params.get("travel").copied().unwrap_or(10);
                let mut ai = attack_info(
                    idx,
                    format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Physical,
                    T::ATTACK[n][char_talent(sim, idx, 0)],
                );
                ai.strike_type = StrikeType::Pierce;
                let ap = sim.pat_box_on_player(None, 0.1, 1.0);
                sim.queue_attack(ai, ap, HITMARKS[n], HITMARKS[n] + travel, Vec::new());
                let hm = [&[14][..], &[13], &[19], &[19], &[32]];
                let info = normal_attack_info(sim, idx, &FRAMES, n, HITMARKS[n]);
                advance_normal(sim, idx);
                let _ = hm;
                Ok(info)
            }
            Action::Aim => {
                let hold = params.get("hold").copied().unwrap_or(0).clamp(0, 1) as usize;
                let t = char_talent(sim, idx, 0);
                let (mult, ele, hm) = if hold == 1 {
                    (T::FULLAIM[t], Element::Electro, 86)
                } else {
                    (T::AIM[t], Element::Physical, 15)
                };
                let mut ai = attack_info(idx, "Aimed Shot", tag::EXTRA, ele, mult);
                ai.strike_type = StrikeType::Pierce;
                let ap = sim.pat_box_on_player(None, 0.1, 1.0);
                sim.queue_attack(
                    ai,
                    ap,
                    hm,
                    hm + params.get("travel").copied().unwrap_or(10),
                    Vec::new(),
                );
                if hold == 1 && sim.mod_active(idx, "sara-skill") {
                    sim.delete_mod(idx, "sara-skill");
                    let mut crow = attack_info(
                        idx,
                        "Tengu Juurai: Ambush",
                        tag::ELEMENTAL_ART,
                        Element::Electro,
                        T::SKILL[char_talent(sim, idx, 1)],
                    );
                    crow.strike_type = StrikeType::Pierce;
                    let ap = sim.pat_circle_player_to_primary(3.0);
                    sim.queue_attack(
                        crow,
                        ap.clone(),
                        50,
                        140 + params.get("travel").copied().unwrap_or(10),
                        vec![particle_cb(idx, "kujousara", Element::Electro, 3.0, 6)],
                    );
                    attack_buff(sim, idx, &ap,141);
                    return Ok(ActionInfo::abil(
                        simple_ability_frames(60, 50),
                        50,
                        AnimState::Aim,
                    ));
                }
                Ok(ActionInfo::abil(
                    simple_ability_frames(hm + 10, hm),
                    hm,
                    AnimState::Aim,
                ))
            }
            Action::Skill => {
                sim.add_status(idx, "sara-skill", 1080, true);
                if sim.chars[idx].cons >= 2 {
                    let ai = attack_info(
                        idx,
                        "Tengu Juurai: Ambush (C2)",
                        tag::ELEMENTAL_ART,
                        Element::Electro,
                        0.3 * T::SKILL[char_talent(sim, idx, 1)],
                    );
                    let ap = sim.pat_circle_on_player(None, 3.0);
                    sim.queue_attack(ai, ap.clone(), 50, 103, Vec::new());
                    attack_buff(sim, idx, &ap,104);
                }
                sim.set_cd_with_delay(idx, Action::Skill, 600, 7);
                let mut fr = init_abil_slice(52);
                fr[ATTACK] = 29;
                fr[AIM] = 30;
                fr[BURST] = 32;
                fr[JUMP] = 51;
                fr[SWAP] = 50;
                Ok(ActionInfo::abil(fr, 29, AnimState::Skill))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut ai = attack_info(
                    idx,
                    "Tengu Juurai: Titanbreaker",
                    tag::ELEMENTAL_BURST,
                    Element::Electro,
                    T::BURSTMAIN[t],
                );
                ai.durability = 25.0;
                ai.icd_tag = icd_tag::NONE;
                let ap = sim.pat_circle_player_to_primary(6.0);
                sim.queue_attack(ai, ap.clone(), 0, 51, Vec::new());
                attack_buff(sim, idx, &ap,52);
                let clusters = if sim.chars[idx].cons >= 4 { 6 } else { 4 };
                let burst_pos = sim.enemies[sim.primary_enemy_idx()].pos;
                let burst_dir = sim.player_dir;
                for i in 0..clusters {
                    let ai = attack_info(
                        idx,
                        "Tengu Juurai: Stormcluster",
                        tag::ELEMENTAL_BURST,
                        Element::Electro,
                        T::BURSTCLUSTER[t],
                    );
                    let direction = degrees_to_direction(i as f64 * 360.0 / clusters as f64).rotate(burst_dir);
                    let pos = calc_offset_point(burst_pos, Point::new(0.0, 3.6), direction);
                    let ap = AttackPattern::new_circle(pos, 3.0, direction, 360.0);
                    sim.queue_attack(ai, ap.clone(), 0, 100, Vec::new());
                    attack_buff(sim, idx, &ap,101);
                }
                sim.set_cd_with_delay(idx, Action::Burst, 1200, 47);
                sim.consume_energy(idx, 50);
                let mut fr = init_abil_slice(80);
                fr[ATTACK] = 78;
                fr[SKILL] = 57;
                fr[DASH] = 58;
                fr[JUMP] = 58;
                fr[SWAP] = 56;
                Ok(ActionInfo::abil(fr, 56, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
