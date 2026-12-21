use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::kamisatoayato as T;
use axis_gcsl::attr::*;
use std::collections::HashMap;

pub struct KamisatoAyatoKit;
const FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(12, 21);
    t[1] = init_normal_cancel_slice(18, 27);
    t[2] = init_normal_cancel_slice(20, 34);
    t[3] = init_normal_cancel_slice(25, 29);
    t[4] = init_normal_cancel_slice(41, 63);
    t
};
const HITMARKS: [&[i32]; 5] = [&[12], &[18], &[20], &[22, 25], &[41]];
const RADII: [f64; 5] = [1.8, 1.8, 2.0, 2.0, 2.5];
const SHUN_FRAME: [[i32; FRAMES_LEN]; 1] = [init_normal_cancel_slice(5, 23)];

fn a4_tick(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    if sim.active != idx && sim.chars[idx].energy < 40.0 {
        sim.add_energy(idx, "ayato-a4", 2.0);
    }
    sim.queue_char_task(idx, Box::new(move |sim| a4_tick(sim, idx)), 60);
}
fn stack_cb(idx: usize) -> AttackCallback {
    std::rc::Rc::new(std::cell::RefCell::new(
        move |sim: &mut Sim, cb: &AttackCB| {
            if !cb.target_is_enemy {
                return;
            }
            let max = if sim.chars[idx].cons >= 2 { 5 } else { 4 };
            let stacks = (sim.ivar(idx, "namisen") + 1).min(max);
            sim.set_var(idx, "namisen", stacks as f64);
        },
    ))
}

impl CharacterKit for KamisatoAyatoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.subscribe(EV_CHARACTER_SWAP, "ayato-exit", move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx {
                    sim.set_var(idx, "namisen", 0.0);
                    sim.delete_mod(idx, "soukaikanka");
                }
            }
        });
        a4_tick(sim, idx);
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
                if sim.mod_active(idx, "soukaikanka") {
                    let n = sim.chars[idx].normal_counter as usize;
                    let mut ai = attack_info(
                        idx,
                        format!("Shunsuiken {n}"),
                        tag::NORMAL,
                        Element::Hydro,
                        T::SHUNSUIKEN[n][char_talent(sim, idx, 1)],
                    );
                    ai.strike_type = StrikeType::Slash;
                    ai.flat_dmg = sim.char_max_hp(idx)
                        * T::SKILLPP[char_talent(sim, idx, 1)]
                        * sim.var(idx, "namisen");
                    let ap = sim.pat_box_on_player(None, 8.0, 7.0);
                    sim.queue_attack(
                        ai,
                        ap,
                        0,
                        5,
                        vec![
                            particle_cb(idx, "kamisatoayato", Element::Hydro, 1.0, 114),
                            stack_cb(idx),
                        ],
                    );
                    let info = normal_attack_info(sim, idx, &SHUN_FRAME, 0, 5);
                    sim.chars[idx].normal_counter = (sim.chars[idx].normal_counter + 1) % 3;
                    return Ok(info);
                }
                normal_action(
                    sim,
                    idx,
                    &FRAMES,
                    &HITMARKS,
                    &RADII,
                    Element::Physical,
                    StrikeType::Slash,
                    |n, i, t| T::ATTACK[n][i][t],
                )
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let element = if sim.mod_active(idx, "soukaikanka") {
                    Element::Hydro
                } else {
                    Element::Physical
                };
                let mut ai = attack_info(idx, "Charge", tag::EXTRA, element, T::CA[talent]);
                ai.strike_type = StrikeType::Slash;
                if sim.mod_active(idx, "soukaikanka") {
                    ai.flat_dmg = sim.char_max_hp(idx)
                        * T::SKILLPP[char_talent(sim, idx, 1)]
                        * sim.var(idx, "namisen");
                }
                let ap = sim.pat_box_on_player(None, 3.0, 4.0);
                sim.queue_attack(ai, ap, 24, 24, Vec::new());
                let mut fr = init_abil_slice(55);
                fr[DASH] = 24;
                fr[JUMP] = 24;
                Ok(ActionInfo::abil(fr, 24, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let delay = params
                    .get("illusion_delay")
                    .copied()
                    .unwrap_or(35)
                    .max(35)
                    .min(360);
                let mut ai = attack_info(
                    idx,
                    "Kamisato Art: Kyouka",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                    T::SKILL[char_talent(sim, idx, 1)],
                );
                ai.strike_type = StrikeType::Default;
                let ap = sim.pat_circle_on_player(None, 3.5);
                if sim.chars[idx].ascension >= 1 {
                    sim.set_var(idx, "namisen", 2.0);
                }
                sim.add_task(
                    Box::new(move |sim| {
                        sim.queue_attack(ai, ap, 0, 0, Vec::new());
                        if sim.chars[idx].ascension >= 1 {
                            let max = if sim.chars[idx].cons >= 2 { 5 } else { 4 };
                            sim.set_var(idx, "namisen", max as f64);
                        }
                    }),
                    delay,
                );
                sim.add_status(idx, "soukaikanka", 360, true);
                sim.set_cd(idx, Action::Skill, 720);
                if sim.chars[idx].cons >= 6 {
                    sim.set_var(idx, "c6_ready", 1.0);
                }
                Ok(ActionInfo::abil(init_abil_slice(21), 21, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let ai = attack_info(
                    idx,
                    "Kamisato Art: Suiyuu",
                    tag::ELEMENTAL_BURST,
                    Element::Hydro,
                    T::BURST[talent],
                );
                let ap = sim.pat_circle_on_player(None, 10.0);
                sim.add_task(
                    Box::new(move |sim| {
                        let mut ai = ai;
                        let snap = snap_for(sim, idx, &mut ai);
                        for i in 0..36 {
                            sim.queue_attack_with_snap(
                                ai.clone(),
                                snap.clone(),
                                ap.clone(),
                                i * 30 + 38,
                                Vec::new(),
                            );
                            let mult = T::BURSTATKP[talent];
                            sim.add_task(
                                Box::new(move |sim| {
                                    let active = sim.active;
                                    sim.add_attack_mod(
                                        active,
                                        "ayato-burst",
                                        90,
                                        true,
                                        Box::new(move |_, _, ai, _, _| {
                                            if ai.attack_tag != tag::NORMAL {
                                                return None;
                                            }
                                            let mut st = new_stats();
                                            st[DMG_P] = mult;
                                            Some(st)
                                        }),
                                    );
                                }),
                                i * 30,
                            );
                        }
                    }),
                    101,
                );
                if sim.chars[idx].cons >= 4 {
                    add_team_stat(sim, idx, "ayato-c4", 900, ATK_SPD, 0.15, true);
                }
                sim.set_cd(idx, Action::Burst, 1200);
                sim.consume_energy(idx, 5);
                let mut fr = init_abil_slice(123);
                fr[SKILL] = 122;
                fr[DASH] = 122;
                fr[JUMP] = 122;
                fr[SWAP] = 120;
                Ok(ActionInfo::abil(fr, 120, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
