use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::runner::GUOBA_INFUSE_DURABILITY;
use axis_core::sim::*;
use axis_data::talents::xiangling as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct XianglingKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(12, 20);
    t[1] = init_normal_cancel_slice(8, 17);
    t[2] = init_normal_cancel_slice(18, 28);
    t[2][CHARGE] = 24;
    t[3] = init_normal_cancel_slice(29, 37);
    t[3][CHARGE] = 34;
    t[4] = init_normal_cancel_slice(21, 70);
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[12], &[8], &[11, 18], &[5, 15, 24, 29], &[21]];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.03], &[0.03], &[0.03, 0.0], &[0.0, 0.0, 0.0, 0.03], &[0.09]];
const ATTACK_HITBOXES: [&[[f64; 2]]; 5] = [
    &[[1.2, 3.0]],
    &[[1.6, 3.3]],
    &[[1.6, 3.3], [1.2, 3.3]],
    &[[1.2, 3.3], [1.2, 3.3], [1.2, 3.3], [1.2, 3.3]],
    &[[1.6, 3.3]],
];

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, "xiangling-particle-icd") {
            return;
        }
        sim.add_status(idx, "xiangling-particle-icd", 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("xiangling", 1.0, Element::Pyro, delay);
    }))
}

fn c1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 1 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        let m = EnemyMod {
            key: "xiangling-c1".to_string(),
            hitlag: true,
            expiry: sim.f + 6 * 60,
            extension: 0,
            event_idx: axis_core::log::NO_LOG,
            kind: EnemyModKind::Resist { ele: Element::Pyro, value: -0.15 },
        };
        let en = &mut sim.enemies[e];
        if let Some(slot) = en.mods.iter_mut().find(|x| x.key == m.key) {
            *slot = m;
        } else {
            en.mods.push(m);
        }
    }))
}

fn xiangling_a4(sim: &mut Sim, idx: usize, a4_delay: i32) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    sim.add_task(
        Box::new(move |sim| {
            let active = sim.active;
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[ATKP] = 0.10;
                Some(st)
            });
            sim.add_stat_mod(active, "xiangling-a4", 10 * 60, true, ATKP, false, amount, None);
        }),
        a4_delay,
    );
}

fn spawn_guoba(sim: &mut Sim, idx: usize, mut ai: AttackInfo, a4_delay: i32) {
    let pos = calc_offset_point(sim.player_pos, Point::new(0.0, 1.3), sim.player_dir);
    let snap = snap_for(sim, idx, &mut ai);
    let range = sim.var(idx, "guoba_range");
    let duration = 438;
    let mut cbs = vec![particle_cb(idx)];
    if sim.chars[idx].cons >= 1 {
        cbs.insert(0, c1_cb(idx));
    }
    // Only Sucrose's skill and Faruzan's vortex can swirl Guoba, and only while he is infused.
    let on_hit: Rc<RefCell<dyn FnMut(&mut Sim, usize, &mut AttackEvent)>> = Rc::new(RefCell::new(|s: &mut Sim, g: usize, ae: &mut AttackEvent| {
        let p = s.gadget_reactable(g);
        let old = s.enemies[p].aura_dura(mod_key::PYRO);
        if ae.info.attack_tag != tag::ELEMENTAL_ART || old <= ZERO_DUR {
            return;
        }
        match s.chars[ae.info.actor_index].key.as_str() {
            "sucrose" => {}
            "faruzan" if ae.info.abil == "Pressurized Collapse" => {}
            _ => return,
        }
        ae.info.durability = 50.0;
        s.set_aura_durability(p, mod_key::PYRO, GUOBA_INFUSE_DURABILITY, 0);
        s.react_proxy(p, ae);
        s.set_aura_durability(p, mod_key::PYRO, old, 0);
    }));
    let g = Gadget {
        key: 0,
        owner: idx,
        pos,
        radius: 0.2,
        direction: default_direction(),
        alive: true,
        duration,
        timer: 0,
        src: sim.f,
        info: ai,
        snapshot: snap,
        guoba_flame_range: if range == 0.0 { 5.0 } else { range },
        callbacks: cbs,
        kind: 0,
        core_actor: idx,
        core_src: sim.f,
        char_src: sim.f,
        ele: Element::NoElement,
        earliest_pickup: 0,
        shield_hp: 0.0,
        shield_em_bonus: 0.0,
        on_hit: Some(on_hit),
        on_tick: None,
        typ: 0,
        think_interval: 0,
        since_last_think: 0,
        on_think: None,
        on_kill: None,
        on_expiry: None,
        stellar: None,
        bountiful: false,
        proxy: None,
    };
    sim.add_gadget(g);
    sim.add_status(idx, "xianglingguoba", duration, false);
    if a4_delay >= 0 {
        sim.add_task(
            Box::new(move |sim| xiangling_a4(sim, idx, a4_delay)),
            duration + a4_delay,
        );
    }
}

impl CharacterKit for XianglingKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let mut range = 5.0;
        if sim.chars[idx].ascension >= 1 {
            range *= 1.2;
        }
        sim.set_var(idx, "guoba_range", range);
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
                let talent = char_talent(sim, idx, 0);
                let c2_done = Rc::new(Cell::new(false));
                let c2_cb: Option<AttackCallback> = if sim.chars[idx].cons >= 2 && n == 4 {
                    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                        if c2_done.get() {
                            return;
                        }
                        if !cb.target_is_enemy {
                            return;
                        }
                        let e = (cb.target_key - 1).max(0) as usize;
                        if !sim.enemies[e].mods.iter().any(|m| m.key == "xiangling-c2" && m.exp() > sim.f) {
                            let fnow = sim.f;
                            sim.add_task(
                                Box::new(move |sim: &mut Sim| {
                                    let talent = char_talent(sim, idx, 1);
                                    let mut ai = AttackInfo::new(
                                        idx,
                                        "Oil Meets Fire (C2)",
                                        tag::NONE,
                                        Element::Pyro,
                                    );
                                    ai.icd_tag = icd_tag::NONE;
                                    ai.icd_group = icd_group::DEFAULT;
                                    ai.strike_type = StrikeType::Default;
                                    ai.durability = 25.0;
                                    ai.mult = 0.75;
                                    let _ = talent;
                                    let pat = sim.pat_circle_on_enemy(e, 2.0);
                                    sim.queue_attack(ai, pat, 0, 0, Vec::new());
                                }),
                                120,
                            );
                            let _ = fnow;
                            let m = EnemyMod {
                                key: "xiangling-c2".to_string(),
                                hitlag: true,
                                expiry: sim.f + 120,
                                extension: 0,
                                event_idx: axis_core::log::NO_LOG,
                                kind: EnemyModKind::Status,
                            };
                            let en = &mut sim.enemies[e];
                            if let Some(slot) = en.mods.iter_mut().find(|x| x.key == "xiangling-c2") {
                                *slot = m;
                            } else {
                                en.mods.push(m);
                            }
                        }
                        c2_done.set(true);
                    })))
                } else {
                    None
                };
                for i in 0..T::ATTACK[n].len() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Spear;
                    ai.durability = 25.0;
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.can_be_defense_halted = true;
                    ai.mult = T::ATTACK[n][i][talent];
                    let ap = sim.pat_box_on_player(None, ATTACK_HITBOXES[n][i][0], ATTACK_HITBOXES[n][i][1]);
                    let hm = ATTACK_HITMARKS[n][i];
                    let cbs = c2_cb.iter().cloned().collect();
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, cbs);
                        }),
                        hm,
                    );
                }
                let last = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Spear;
                ai.durability = 25.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                ai.mult = T::NC[talent];
                let ap = sim.pat_circle_player_to_primary(0.8);
                sim.queue_attack(ai, ap, 24, 24, Vec::new());
                let mut fr = init_abil_slice(69);
                fr[ATTACK] = 67;
                fr[BURST] = 67;
                fr[DASH] = 24;
                fr[JUMP] = 24;
                fr[SWAP] = 66;
                Ok(ActionInfo::abil(fr, 24, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Guoba", tag::ELEMENTAL_ART, Element::Pyro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::GUOBATICK[talent];
                let mut a4_delay = *params.get("a4_delay").unwrap_or(&-1);
                if a4_delay > 10 * 60 {
                    a4_delay = 10 * 60;
                }
                sim.add_task(
                    Box::new(move |sim| spawn_guoba(sim, idx, ai, a4_delay)),
                    13,
                );
                sim.set_cd_with_delay(idx, Action::Skill, 12 * 60, 13);
                let mut fr = init_abil_slice(39);
                fr[DASH] = 14;
                fr[JUMP] = 14;
                fr[SWAP] = 38;
                Ok(ActionInfo::abil(fr, 14, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let radii = [2.5, 2.5, 3.0];
                for i in 0..3 {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Pyronado Hit {}", i + 1),
                        tag::ELEMENTAL_BURST,
                        Element::Pyro,
                    );
                    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.hitlag_halt_frames = 0.03 * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = true;
                    ai.mult = T::PYRONADOINITIAL[i][talent];
                    let radius = radii[i];
                    let hm = [18, 33, 57][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            let pat = sim.pat_circle_on_player(None, radius);
                            sim.queue_attack(ai, pat, 0, 0, Vec::new());
                        }),
                        hm,
                    );
                }
                let mut burst_hit = AttackInfo::new(idx, "Pyronado", tag::ELEMENTAL_BURST, Element::Pyro);
                burst_hit.icd_tag = icd_tag::NONE;
                burst_hit.icd_group = icd_group::DEFAULT;
                burst_hit.strike_type = StrikeType::Default;
                burst_hit.durability = 25.0;
                burst_hit.mult = T::PYRONADOSPIN[talent];
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let max_duration = if sim.chars[idx].cons >= 4 { 14 * 60 } else { 10 * 60 };
                        sim.add_core_status("xianglingburst", max_duration);
                        let mut burst_hit_mut = burst_hit.clone();
                        let snap = snap_for(sim, idx, &mut burst_hit_mut);
                        let burst_hit = burst_hit_mut;
                        let mut delay = 0;
                        while delay <= max_duration {
                            let hit = burst_hit.clone();
                            let s = snap.clone();
                            sim.add_task(
                                Box::new(move |sim| {
                                    let pat = sim.pat_circle_on_player(None, 2.5);
                                    sim.queue_attack_with_snap(hit.clone(), s.clone(), pat, 0, Vec::new());
                                }),
                                delay,
                            );
                            delay += 73;
                        }
                        if sim.chars[idx].cons >= 6 {
                            sim.add_core_status("xlc6", max_duration);
                            for ci in 0..sim.chars.len() {
                                sim.add_stat_mod(ci, "xiangling-c6", max_duration, true, PYRO_P, false, amount_box(), None);
                            }
                        }
                    }),
                    56,
                );
                sim.set_cd_with_delay(idx, Action::Burst, 20 * 60, 18);
                sim.consume_energy(idx, 24);
                let mut fr = init_abil_slice(80);
                fr[SWAP] = 79;
                Ok(ActionInfo::abil(fr, 79, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}

fn amount_box() -> StatFn {
    Box::new(|_, _| {
        let mut st = new_stats();
        st[PYRO_P] = 0.15;
        Some(st)
    })
}
