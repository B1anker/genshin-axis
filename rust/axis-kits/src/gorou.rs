use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::sim::*;
use axis_data::talents::gorou as T;
use axis_gcsl::attr::*;
use std::collections::HashMap;
pub struct GorouKit;
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(17, 21);
    t[1] = init_normal_cancel_slice(12, 26);
    t[2] = init_normal_cancel_slice(27, 43);
    t[3] = init_normal_cancel_slice(31, 55);
    t
};
const HITMARKS: [&[i32]; 4] = [&[17], &[12], &[27], &[31]];
fn total_def(sim: &Sim, idx: usize) -> f64 {
    stats_total_def(&sim.snapshot_stats(idx))
}
fn buff_tick(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "field_src") != src
        || (!sim.mod_active(idx, "gorou-skill") && !sim.mod_active(idx, "gorou-burst"))
    {
        return;
    }
    let geo = sim
        .chars
        .iter()
        .filter(|c| c.element == Element::Geo)
        .count();
    let def = T::SKILLDEFBONUS[char_talent(sim, idx, 1)];
    let c6 = sim.chars[idx].cons >= 6;
    let active = sim.active;
    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[DEF] = def;
        if geo >= 3 {
            st[GEO_P] = 0.15;
        }
        if c6 {
            st[CD] = match geo {
                1 => 0.1,
                2 => 0.2,
                _ => 0.4,
            };
        }
        Some(st)
    });
    sim.add_stat_mod(
        active,
        "gorou-buff",
        120,
        true,
        NO_STAT,
        false,
        amount,
        None,
    );
    sim.add_task(Box::new(move |sim| buff_tick(sim, idx, src)), 18);
}
fn collapse_tick(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "burst_src") != src || !sim.mod_active(idx, "gorou-burst") {
        return;
    }
    let t = char_talent(sim, idx, 2);
    let mut ai = attack_info(
        idx,
        "Crystal Collapse",
        tag::ELEMENTAL_BURST,
        Element::Geo,
        T::BURSTTICK[t],
    );
    ai.use_def = true;
    if sim.chars[idx].ascension >= 4 {
        ai.flat_dmg = total_def(sim, idx) * 0.156;
    }
    let ap = sim.pat_circle_player_to_primary(3.5);
    sim.queue_attack(ai, ap, 0, 1, Vec::new());
    sim.add_task(Box::new(move |sim| collapse_tick(sim, idx, src)), 90);
}
impl CharacterKit for GorouKit {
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
                sim.queue_attack(ai, ap, HITMARKS[n][0], HITMARKS[n][0] + travel, Vec::new());
                let info = normal_attack_info(sim, idx, &FRAMES, n, HITMARKS[n][0]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = params.get("hold").copied().unwrap_or(0).clamp(0, 1) as usize;
                let t = char_talent(sim, idx, 0);
                let (mult, ele, hm) = if hold == 1 {
                    (T::FULLAIM[t], Element::Geo, 86)
                } else {
                    (T::AIM[t], Element::Physical, 15)
                };
                let mut ai = attack_info(
                    idx,
                    if hold == 1 {
                        "Fully Charged Aimed Shot"
                    } else {
                        "Aimed Shot"
                    },
                    tag::EXTRA,
                    ele,
                    mult,
                );
                ai.strike_type = StrikeType::Pierce;
                let ap = sim.pat_box_on_player(None, 0.1, 1.0);
                sim.queue_attack(
                    ai,
                    ap,
                    hm,
                    hm + params.get("travel").copied().unwrap_or(10),
                    Vec::new(),
                );
                Ok(ActionInfo::abil(
                    simple_ability_frames(hm + 9, hm),
                    hm,
                    AnimState::Aim,
                ))
            }
            Action::Skill => {
                let t = char_talent(sim, idx, 1);
                let mut ai = attack_info(
                    idx,
                    "Inuzaka All-Round Defense",
                    tag::ELEMENTAL_ART,
                    Element::Geo,
                    T::SKILL[t],
                );
                ai.icd_tag = icd_tag::NONE;
                ai.strike_type = StrikeType::Blunt;
                if sim.chars[idx].ascension >= 4 {
                    ai.flat_dmg = total_def(sim, idx) * 1.56;
                }
                sim.add_task(
                    Box::new(move |sim| {
                        let ap = sim.pat_circle_on_player(None, 5.0);
                        sim.queue_attack(
                            ai,
                            ap,
                            0,
                            0,
                            vec![particle_cb(idx, "gorou", Element::Geo, 2.0, 12)],
                        );
                        sim.add_status(idx, "gorou-skill", 600, false);
                        let src = sim.f;
                        sim.set_var(idx, "field_src", src as f64);
                        sim.add_task(Box::new(move |sim| buff_tick(sim, idx, src)), 17);
                    }),
                    34,
                );
                sim.set_cd_with_delay(idx, Action::Skill, 600, 32);
                let mut fr = init_abil_slice(47);
                fr[DASH] = 33;
                fr[JUMP] = 33;
                fr[SWAP] = 46;
                Ok(ActionInfo::abil(fr, 33, AnimState::Skill))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                sim.add_task(
                    Box::new(move |sim| {
                        let mut ai = attack_info(
                            idx,
                            "Juuga: Forward Unto Victory",
                            tag::ELEMENTAL_BURST,
                            Element::Geo,
                            T::BURST[t],
                        );
                        ai.use_def = true;
                        if sim.chars[idx].ascension >= 4 {
                            ai.flat_dmg = total_def(sim, idx) * 0.156;
                        }
                        let ap = sim.pat_circle_on_player(None, 5.0);
                        sim.queue_attack(ai, ap, 0, 0, Vec::new());
                        sim.add_status(idx, "gorou-burst", 540, false);
                        let src = sim.f;
                        sim.set_var(idx, "burst_src", src as f64);
                        sim.set_var(idx, "field_src", src as f64);
                        sim.add_task(Box::new(move |sim| buff_tick(sim, idx, src)), 17);
                        sim.add_task(Box::new(move |sim| collapse_tick(sim, idx, src)), 90);
                        if sim.chars[idx].ascension >= 1 {
                            add_team_stat(sim, idx, "gorou-a1", 720, DEFP, 0.25, true);
                        }
                    }),
                    31,
                );
                sim.set_cd(idx, Action::Burst, 1200);
                sim.consume_energy(idx, 7);
                let mut fr = init_abil_slice(56);
                fr[ATTACK] = 53;
                fr[DASH] = 42;
                fr[JUMP] = 43;
                fr[SWAP] = 55;
                Ok(ActionInfo::abil(fr, 42, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
