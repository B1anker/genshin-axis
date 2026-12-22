use crate::common::*;
use axis_core::action::*;
use std::cell::RefCell;
use std::rc::Rc;
use axis_core::combat::*;
use axis_core::sim::*;
use axis_data::talents::chiori as T;
use axis_gcsl::attr::*;
use std::collections::HashMap;
pub struct ChioriKit;
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(17, 22);
    t[0][ATTACK] = 19;
    t[1] = init_normal_cancel_slice(16, 33);
    t[1][ATTACK] = 22;
    t[2] = init_normal_cancel_slice(32, 42);
    t[2][ATTACK] = 41;
    t[3] = init_normal_cancel_slice(37, 59);
    t
};
const HITMARKS: [&[i32]; 4] = [&[17], &[16], &[24, 32], &[37]];
fn hybrid(sim: &Sim, idx: usize, ai: &mut AttackInfo, def_mult: f64) {
    ai.flat_dmg = stats_total_def(&sim.snapshot_stats(idx)) * def_mult;
}
fn doll_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, "chiori-particle-icd") {
            return;
        }
        sim.add_status(idx, "chiori-particle-icd", 180, true);
        let count = if sim.rng.float64() < 0.2 { 2.0 } else { 1.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("chiori", count, Element::Geo, delay);
    }))
}
fn doll_tick(sim: &mut Sim, idx: usize, src: i32, doll: i32) {
    if sim.ivar(idx, "doll_src") != src || sim.ivar(idx, &format!("doll_{doll}")) == 0 {
        return;
    }
    sim.add_task(
        Box::new(move |sim| {
            let t = char_talent(sim, idx, 1);
            let mut ai = attack_info(
                idx,
                "Fluttering Hasode (Tamato)",
                tag::ELEMENTAL_ART,
                Element::Geo,
                T::TURRETATKSCALING[t],
            );
            ai.strike_type = StrikeType::Blunt;
            let snap = snap_for(sim, idx, &mut ai);
            ai.flat_dmg = stats_total_def(&snap.stats) * T::TURRETDEFSCALING[t];
            let ap = sim.pat_circle_player_to_primary(1.2);
            sim.queue_attack_with_snap(ai, snap, ap, 0, vec![doll_particle_cb(idx)]);
        }),
        5,
    );
    sim.add_task(Box::new(move |sim| doll_tick(sim, idx, src, doll)), 216);
}
impl CharacterKit for ChioriKit {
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
                if sim.mod_active(idx, "chiori-a1-window") {
                    sim.set_var(idx, "a1_triggered", 1.0);
                    set_infusion(sim, idx, "chiori-a1", Element::Geo, 300);
                    sim.delete_mod(idx, "chiori-a1-window");
                }
                let n = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                const HITLAG: [&[f64]; 4] = [&[1.8], &[1.8], &[3.6, 0.0], &[0.0]];
                const FACTOR: [&[f64]; 4] = [&[0.01], &[0.01], &[0.01, 0.01], &[0.05]];
                const DEF_HALT: [&[bool]; 4] = [&[true], &[true], &[true, false], &[true]];
                const RADII: [f64; 4] = [1.6, 1.8, 1.8, 2.8];
                for i in 0..HITMARKS[n].len() {
                    let mut ai = attack_info(
                        idx,
                        format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                        T::ATTACK[n][i][t],
                    );
                    ai.strike_type = StrikeType::Slash;
                    ai.hitlag_factor = FACTOR[n][i];
                    ai.hitlag_halt_frames = HITLAG[n][i];
                    ai.can_be_defense_halted = DEF_HALT[n][i];
                    let ap = sim.pat_circle_player_to_primary(RADII[n]);
                    let hm = HITMARKS[n][i];
                    sim.add_task(
                        Box::new(move |sim| {
                            let snap = snap_for(sim, idx, &mut ai);
                            sim.queue_attack_with_snap(ai, snap, ap, 0, Vec::new());
                        }),
                        hm,
                    );
                }
                let last = *HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &FRAMES, n, last);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let t = char_talent(sim, idx, 0);
                for i in 0..2 {
                    let mut ai = attack_info(
                        idx,
                        "Charge",
                        tag::EXTRA,
                        Element::Physical,
                        T::CHARGE[i][t],
                    );
                    ai.strike_type = StrikeType::Slash;
                    let ap = sim.pat_circle_on_player(None, 2.0);
                    sim.queue_attack(ai, ap, 25 + i as i32, 25 + i as i32, Vec::new());
                }
                Ok(ActionInfo::abil(
                    init_abil_slice(44),
                    26,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                if sim.mod_active(idx, "chiori-a1-window") {
                    sim.set_var(idx, "a1_triggered", 1.0);
                    sim.delete_mod(idx, "chiori-a1-window");
                    add_stat(sim, idx, "chiori-a1", 480, GEO_P, 0.2);
                    return Ok(ActionInfo::abil(init_abil_slice(1), 1, AnimState::Skill));
                }
                let hold = params.get("hold").copied().unwrap_or(0).clamp(0, 1);
                let t = char_talent(sim, idx, 1);
                let mut ai = attack_info(
                    idx,
                    "Fluttering Hasode (Upward Sweep)",
                    tag::ELEMENTAL_ART,
                    Element::Geo,
                    T::THRUSTATKSCALING[t],
                );
                ai.strike_type = StrikeType::Blunt;
                hybrid(sim, idx, &mut ai, T::THRUSTDEFSCALING[t]);
                sim.add_task(
                    Box::new(move |sim| {
                        let snap = snap_for(sim, idx, &mut ai);
                        let ap = sim.pat_box_on_player(None, 5.5, 3.5);
                        sim.queue_attack_with_snap(ai, snap, ap, 0, Vec::new());
                    }),
                    if hold == 1 { 37 } else { 21 },
                );
                let spawn = if hold == 1 { 34 } else { 19 };
                let construct = params.get("construct").copied().unwrap_or(0) != 0;
                sim.add_task(
                    Box::new(move |sim| {
                        let src = sim.f;
                        sim.set_var(idx, "doll_src", src as f64);
                        let dolls = if sim.chars[idx].cons >= 1 || construct {
                            2
                        } else {
                            1
                        };
                        for doll in 0..dolls {
                            sim.set_var(idx, &format!("doll_{doll}"), 1.0);
                            sim.add_task(
                                Box::new(move |sim| doll_tick(sim, idx, src, doll)),
                                36 + doll * 36,
                            );
                            sim.add_task(
                                Box::new(move |sim| sim.set_var(idx, &format!("doll_{doll}"), 0.0)),
                                1050,
                            );
                        }
                        if dolls == 2 {
                            add_stat(sim, idx, "chiori-a4", 1200, GEO_P, 0.2);
                        }
                    }),
                    spawn,
                );
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.set_var(idx, "a1_triggered", 0.0);
                        sim.add_status(idx, "chiori-a1-window", 78, true);
                        sim.queue_char_task(
                            idx,
                            Box::new(move |sim| {
                                if sim.ivar(idx, "a1_triggered") == 0 {
                                    set_infusion(sim, idx, "chiori-a1", Element::Geo, 300);
                                    sim.delete_mod(idx, "chiori-a1-window");
                                }
                            }),
                            78,
                        );
                    }),
                    if hold == 1 { 42 } else { 26 },
                );
                sim.set_cd_with_delay(idx, Action::Skill, 960, spawn);
                let mut fr = init_abil_slice(if hold == 1 { 88 } else { 51 });
                if hold == 0 {
                    fr[ATTACK] = 42;
                    fr[BURST] = 43;
                    fr[DASH] = 42;
                    fr[JUMP] = 42;
                }
                fr[SKILL] = if hold == 1 { 44 } else { 30 };
                fr[SWAP] = if hold == 1 { 87 } else { 49 };
                Ok(ActionInfo::abil(fr, fr[SKILL], AnimState::Skill))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut ai = attack_info(
                    idx,
                    "Hiyoku: Twin Blades",
                    tag::ELEMENTAL_BURST,
                    Element::Geo,
                    T::BURSTATKSCALING[t],
                );
                ai.strike_type = StrikeType::Blunt;
                sim.add_task(
                    Box::new(move |sim| {
                        let snap = snap_for(sim, idx, &mut ai);
                        ai.flat_dmg = stats_total_def(&snap.stats) * T::BURSTDEFSCALING[t];
                        let ap = sim.pat_circle_on_player(None, 12.0);
                        sim.queue_attack_with_snap(ai, snap, ap, 1, Vec::new());
                    }),
                    91,
                );
                sim.consume_energy(idx, 10);
                sim.set_cd(idx, Action::Burst, 810);
                let mut fr = init_abil_slice(101);
                fr[SKILL] = 100;
                fr[DASH] = 100;
                fr[SWAP] = 99;
                Ok(ActionInfo::abil(fr, 99, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
