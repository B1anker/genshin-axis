use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::kamisatoayaka as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct KamisatoAyakaKit;

const FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(8, 22);
    t[0][ATTACK] = 9;
    t[1] = init_normal_cancel_slice(10, 20);
    t[1][ATTACK] = 19;
    t[2] = init_normal_cancel_slice(16, 32);
    t[2][CHARGE] = 31;
    t[3] = init_normal_cancel_slice(22, 23);
    t[3][ATTACK] = 22;
    t[4] = init_normal_cancel_slice(27, 66);
    t
};
const HITMARKS: [&[i32]; 5] = [&[8], &[10], &[16], &[8, 15, 22], &[27]];
const RADII: [f64; 5] = [1.6, 1.2, 2.8, 1.6, 0.8];

fn c1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 1
            || !cb.target_is_enemy
            || cb.element != Element::Cryo
            || sim.mod_active(idx, "ayaka-c1-icd")
            || sim.rng.float64() < 0.5
        {
            return;
        }
        sim.reduce_action_cooldown(idx, Action::Skill, 18);
        sim.add_status(idx, "ayaka-c1-icd", 6, true);
    }))
}

fn c4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 4 || cb.damage == 0.0 || !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        sim.enemies[e].mods.push(EnemyMod {
            key: "ayaka-c4".into(),
            hitlag: true,
            expiry: sim.f + 360,
            extension: 0,
            event_idx: axis_core::log::NO_LOG,
            kind: EnemyModKind::Def { value: -0.3 },
        });
    }))
}

fn c6_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 6 || !cb.target_is_enemy || sim.ivar(idx, "c6_ready") == 0 {
            return;
        }
        sim.set_var(idx, "c6_ready", 0.0);
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                sim.delete_mod(idx, "ayaka-c6");
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.set_var(idx, "c6_ready", 1.0);
                        ayaka_c6(sim, idx);
                    }),
                    600,
                );
            }),
            30,
        );
    }))
}

fn ayaka_c6(sim: &mut Sim, idx: usize) {
    sim.add_attack_mod(
        idx,
        "ayaka-c6",
        -1,
        false,
        Box::new(|_, _, ai, _, _| {
            if ai.attack_tag != tag::EXTRA {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = 2.98;
            Some(st)
        }),
    );
}

fn skill_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, "ayaka-particle-icd") {
            return;
        }
        sim.add_status(idx, "ayaka-particle-icd", 18, false);
        let count = if sim.rng.float64() < 0.5 { 5.0 } else { 4.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("kamisatoayaka", count, Element::Cryo, delay);
    }))
}

fn a4_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].ascension < 4 || !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        add_stat(sim, idx, "ayaka-a4", 600, CRYO_P, 0.18);
    }))
}

impl CharacterKit for KamisatoAyakaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 6 {
            sim.set_var(idx, "c6_ready", 1.0);
            ayaka_c6(sim, idx);
        }
        Ok(())
    }

    fn action_stam(
        &self,
        _sim: &Sim,
        _idx: usize,
        action: Action,
        p: &HashMap<String, i32>,
    ) -> Option<f64> {
        if action == Action::Dash {
            Some((10 + 15 * p.get("f").copied().unwrap_or(0) / 60) as f64)
        } else {
            None
        }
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
                let talent = char_talent(sim, idx, 0);
                for i in 0..T::ATTACK[n].len() {
                    let mut ai = attack_info(
                        idx,
                        format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                        T::ATTACK[n][i][talent],
                    );
                    ai.strike_type = StrikeType::Slash;
                    const HITLAG: [&[f64]; 5] = [&[1.8], &[1.8], &[3.6], &[0.0, 0.0, 1.8], &[0.0]];
                    const FACTOR: [&[f64]; 5] = [&[0.01], &[0.01], &[0.01], &[0.0, 0.0, 0.05], &[0.01]];
                    const DEF_HALT: [&[bool]; 5] = [&[true], &[true], &[true], &[false, false, true], &[false]];
                    ai.hitlag_halt_frames = HITLAG[n][i];
                    ai.hitlag_factor = FACTOR[n][i];
                    ai.can_be_defense_halted = DEF_HALT[n][i];
                    if n == 4 {
                        ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                    }
                    let ap = if n == 4 {
                        sim.pat_circle_player_to_primary(RADII[n])
                    } else {
                        sim.pat_circle_on_player(
                            Some(Point::new(0.0, [0.8, 0.8, -0.5, 0.6, 0.0][n])),
                            RADII[n],
                        )
                    };
                    let hm = HITMARKS[n][i];
                    let cbs = vec![c1_cb(idx)];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, cbs)),
                        hm,
                    );
                }
                let info = normal_attack_info(sim, idx, &FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                for (i, hm) in [27, 33, 39].into_iter().enumerate() {
                    let mut ai =
                        attack_info(idx, "Charge", tag::EXTRA, Element::Physical, T::CA[talent]);
                    ai.strike_type = StrikeType::Slash;
                    let ap = sim.pat_circle_player_to_primary(1.0);
                    let cbs = vec![c1_cb(idx), c6_cb(idx)];
                    sim.add_task(
                        Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, cbs)),
                        hm - 26 + i as i32 * 0,
                    );
                }
                let mut fr = init_abil_slice(71);
                fr[SKILL] = 62;
                fr[BURST] = 63;
                fr[DASH] = 39;
                fr[JUMP] = 39;
                fr[SWAP] = 39;
                Ok(ActionInfo::abil(fr, 39, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let ai = attack_info(
                    idx,
                    "Hyouka",
                    tag::ELEMENTAL_ART,
                    Element::Cryo,
                    T::SKILL[talent],
                );
                if sim.chars[idx].ascension >= 1 {
                    sim.add_attack_mod(
                        idx,
                        "ayaka-a1",
                        360,
                        true,
                        Box::new(|_, _, ai, _, _| {
                            if !matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA) {
                                return None;
                            }
                            let mut st = new_stats();
                            st[DMG_P] = 0.3;
                            Some(st)
                        }),
                    );
                }
                let ap = sim.pat_circle_on_player(None, 4.5);
                sim.queue_attack(
                    ai,
                    ap,
                    0,
                    33,
                    vec![skill_particle_cb(idx)],
                );
                sim.set_cd(idx, Action::Skill, 600);
                let mut fr = init_abil_slice(49);
                fr[BURST] = 48;
                fr[DASH] = 30;
                fr[JUMP] = 32;
                fr[SWAP] = 48;
                Ok(ActionInfo::abil(fr, 30, AnimState::Skill))
            }
            Action::Dash => {
                let hold = params.get("f").copied().unwrap_or(0);
                let ai = attack_info(idx, "Dash", tag::NONE, Element::Cryo, 0.0);
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.1)), 2.0);
                sim.queue_attack(ai, ap, 20 + hold, 20 + hold, vec![a4_cb(idx)]);
                sim.add_task(
                    Box::new(move |sim| set_infusion(sim, idx, "ayaka-dash", Element::Cryo, 300)),
                    20 + hold,
                );
                let mut fr = init_abil_slice(35 + hold);
                fr[DASH] = 30 + hold;
                fr[SWAP] = 34 + hold;
                Ok(ActionInfo::abil(fr, 30 + hold, AnimState::Dash))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                for i in 0..20 {
                    let bloom = i == 19;
                    let hitmark = if bloom { 404 } else { 104 + i * 15 };
                    let mut ai = attack_info(
                        idx,
                        if bloom {
                            "Soumetsu (Bloom)"
                        } else {
                            "Soumetsu (Cutting)"
                        },
                        tag::ELEMENTAL_BURST,
                        Element::Cryo,
                        if bloom {
                            T::BURSTBLOOM[talent]
                        } else {
                            T::BURSTCUT[talent]
                        },
                    );
                    ai.strike_type = if bloom {
                        StrikeType::Default
                    } else {
                        StrikeType::Slash
                    };
                    let ap = sim.pat_circle_player_to_primary(if bloom { 5.0 } else { 3.0 });
                    sim.queue_attack(ai.clone(), ap.clone(), 104, hitmark, vec![c4_cb(idx)]);
                    if sim.chars[idx].cons >= 2 {
                        for _ in 0..2 {
                            let mut mini = ai.clone();
                            mini.mult *= 0.2;
                            mini.abil = format!(
                                "Mini-Frostflake Seki no To ({}) (C2)",
                                if bloom { "Bloom" } else { "Cutting" }
                            );
                            let mini_ap =
                                sim.pat_circle_player_to_primary(if bloom { 3.0 } else { 1.5 });
                            sim.queue_attack(mini, mini_ap, 104, hitmark, vec![c4_cb(idx)]);
                        }
                    }
                }
                sim.consume_energy(idx, 8);
                sim.set_cd(idx, Action::Burst, 1200);
                let mut fr = init_abil_slice(125);
                fr[ATTACK] = 124;
                fr[SKILL] = 124;
                fr[JUMP] = 113;
                fr[SWAP] = 123;
                Ok(ActionInfo::abil(fr, 113, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
