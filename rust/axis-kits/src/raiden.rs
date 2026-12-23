use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::raidenshogun as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct RaidenKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(14, 24);
    t[0][ATTACK] = 18;
    t[1] = init_normal_cancel_slice(9, 26);
    t[1][ATTACK] = 13;
    t[2] = init_normal_cancel_slice(14, 36);
    t[2][ATTACK] = 26;
    t[3] = init_normal_cancel_slice(27, 57);
    t[3][ATTACK] = 41;
    t[4] = init_normal_cancel_slice(34, 50);
    t
};
const SWORD_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(12, 21);
    t[0][ATTACK] = 19;
    t[1] = init_normal_cancel_slice(13, 26);
    t[1][ATTACK] = 16;
    t[2] = init_normal_cancel_slice(11, 34);
    t[2][ATTACK] = 16;
    t[3] = init_normal_cancel_slice(33, 67);
    t[3][ATTACK] = 44;
    t[4] = init_normal_cancel_slice(33, 59);
    t
};

const ATTACK_HITMARKS: [&[i32]; 5] = [&[14], &[9], &[14], &[14, 27], &[34]];
const SWORD_HITMARKS: [&[i32]; 5] = [&[12], &[13], &[11], &[22, 33], &[33]];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.02], &[0.02], &[0.02], &[0.0, 0.0], &[0.02]];
const ATTACK_DEFHALT: [&[bool]; 5] = [&[true], &[true], &[true], &[false, false], &[true]];
const ATTACK_HITBOXES: [&[f64]; 5] = [&[1.8, 2.8], &[2.5], &[1.8, 4.0], &[2.8], &[3.0]];
const ATTACK_OFFSETS: [&[[f64; 2]]; 5] = [
    &[[0.0, -0.2]],
    &[[0.0, 0.5]],
    &[[0.0, -1.2]],
    &[[-0.5, 0.7], [0.3, 0.7]],
    &[[0.0, 0.0]],
];
const ATTACK_FAN: [f64; 5] = [360.0, 270.0, 360.0, 360.0, 360.0];
const SWORD_HITBOXES: [&[[f64; 2]]; 5] = [
    &[[3.8, 4.8]],
    &[[9.8, 4.5]],
    &[[3.2, 4.3]],
    &[[11.0, 6.6], [4.5, 8.5]],
    &[[11.0, 5.5]],
];
const SWORD_OFFSETS: [&[[f64; 2]]; 5] = [
    &[[0.0, -0.1]],
    &[[1.0, -1.0]],
    &[[0.0, -0.1]],
    &[[1.0, 0.0], [0.3, -1.5]],
    &[[0.0, -0.1]],
];

fn burst_restore_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let restore_icd = sim.ivar(idx, "restore_icd");
        let restore_count = sim.ivar(idx, "restore_count");
        if sim.f > restore_icd && restore_count < 5 {
            sim.set_var(idx, "restore_count", (restore_count + 1) as f64);
            sim.set_var(idx, "restore_icd", (sim.f + 60) as f64);
            let talent = char_talent(sim, idx, 2);
            let er = (sim.non_extra_stat(idx, ER) - 1.0).max(0.0);
            let a4 = if sim.chars[idx].ascension >= 4 {
                let excess = (er * 100.0) as i32;
                excess as f64 * 0.006
            } else {
                0.0
            };
            let energy = T::BURSTRESTORE[talent] * (1.0 + a4);
            for ci in 0..sim.chars.len() {
                sim.add_energy(ci, "raiden-burst", energy);
            }
        }
    }))
}

fn c6_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if sim.chars[idx].cons < 6 {
            return;
        }
        let c6_icd = sim.ivar(idx, "c6_icd");
        let c6_count = sim.ivar(idx, "c6_count");
        if sim.f < c6_icd || c6_count == 5 {
            return;
        }
        sim.set_var(idx, "c6_icd", (sim.f + 60) as f64);
        sim.set_var(idx, "c6_count", (c6_count + 1) as f64);
        for ci in 0..sim.chars.len() {
            if ci != idx {
                sim.reduce_action_cooldown(ci, Action::Burst, 60);
            }
        }
    }))
}

pub fn raiden_c4(sim: &mut Sim, idx: usize) {
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[ATKP] = 0.3;
            Some(st)
        });
        sim.add_stat_mod(ci, "raiden-c4", 600, true, ATKP, false, amount, None);
    }
}

pub fn raiden_a4_tick(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let er = (sim.non_extra_stat(idx, ER) - 1.0).max(0.0);
    sim.set_var(idx, "a4_electro", er * 0.4);
    sim.queue_char_task(idx, Box::new(move |sim| raiden_a4_tick(sim, idx)), 30);
}

pub fn raiden_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, "raiden-particle-icd") {
            return;
        }
        sim.add_status(idx, "raiden-particle-icd", 48, true);
        if sim.rng.float64() < 0.5 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("raidenshogun", 1.0, Element::Electro, delay);
        }
    }))
}

impl CharacterKit for RaidenKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // eyeOnDamage
        sim.subscribe(EV_ENEMY_DAMAGE, "raiden-eye", move |sim, ev| {
            let (enemy_idx, actor, attack_tag, strike_type, dmg) = match ev {
                Event::EnemyDamage { enemy, actor, attack_tag, strike_type, dmg, .. } => {
                    (*enemy, *actor, *attack_tag, *strike_type, *dmg)
                }
                _ => return,
            };
            let eye_icd = sim.ivar(idx, "eye_icd");
            if eye_icd > sim.f {
                return;
            }
            if !sim.mod_active(actor, "raiden-e") {
                return;
            }
            if attack_tag == tag::EC_DAMAGE
                || attack_tag == tag::BURNING_DAMAGE
                || attack_tag == tag::SWIRL_HYDRO
            {
                return;
            }
            if actor == idx && attack_tag == tag::ELEMENTAL_ART && strike_type == StrikeType::Slash {
                return;
            }
            if dmg == 0.0 {
                return;
            }
            let talent = char_talent(sim, idx, 1);
            let mut ai = AttackInfo::new(idx, "Eye of Stormy Judgement (Strike)", tag::ELEMENTAL_ART, Element::Electro);
            ai.icd_tag = icd_tag::ELEMENTAL_ART;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Slash;
            ai.durability = 25.0;
            ai.mult = T::SKILLTICK[talent];
            let pat = sim.pat_circle_on_enemy(enemy_idx, 4.0);
            sim.queue_attack(ai, pat, 5, 5, vec![raiden_particle_cb(idx)]);
            sim.set_var(idx, "eye_icd", (sim.f + 54) as f64);
        });
        // a1
        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_PARTICLE_RECEIVED, "raiden-particle-stacks", move |sim, _ev| {
                let icd = sim.ivar(idx, "a1_icd");
                if icd > sim.f {
                    return;
                }
                sim.set_var(idx, "a1_icd", (sim.f + 180) as f64);
                let prev = sim.var(idx, "stacks");
                let v = (prev + 2.0).min(60.0);
                sim.set_var(idx, "stacks", v);
            });
        }
        // a4
        if sim.chars[idx].ascension >= 4 {
            let amount: StatFn = Box::new(move |sim, ci| {
                let mut st = new_stats();
                st[ELECTRO_P] = sim.var(ci, "a4_electro");
                Some(st)
            });
            sim.add_stat_mod(idx, "raiden-a4", -1, false, ELECTRO_P, true, amount, None);
            raiden_a4_tick(sim, idx);
        }
        // onBurstStackCount
        sim.subscribe(EV_ENERGY_BURST, "raiden-stacks", move |sim, ev| {
            let (drained, amount) = match ev {
                Event::EnergyBurst { char_idx, amount, .. } => (*char_idx, *amount),
                _ => return,
            };
            if sim.active == idx {
                return;
            }
            let talent = char_talent(sim, idx, 2);
            let mut stacks = T::RESOLVESTACKGAIN[talent] * amount;
            if sim.chars[idx].cons > 0 {
                if sim.chars[drained].element == Element::Electro {
                    stacks *= 1.8;
                } else {
                    stacks *= 1.2;
                }
            }
            let prev = sim.var(idx, "stacks");
            let v = (prev + stacks).min(60.0);
            sim.set_var(idx, "stacks", v);
        });
        // onSwapClearBurst
        sim.subscribe(EV_CHARACTER_SWAP, "raiden-burst-clear", move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if !sim.mod_active(idx, "raidenburst") {
                    return;
                }
                if *prev == idx {
                    sim.delete_mod(idx, "raidenburst");
                    if sim.var(idx, "apply_c4") != 0.0 {
                        sim.set_var(idx, "apply_c4", 0.0);
                        raiden_c4(sim, idx);
                    }
                }
            }
        });
        Ok(())
    }

    fn condition(&mut self, _sim: &Sim, _idx: usize, _fields: &[String]) -> Option<Result<f64, String>> {
        None
    }

    fn on_enemy_hit(&mut self, sim: &Sim, idx: usize, atk: &mut AttackInfo, _enemy: usize) {
        if sim.chars[idx].cons < 2 {
            return;
        }
        if atk.actor_index != idx {
            return;
        }
        let burst_anim_src = sim.ivar(idx, "burst_anim_src");
        if sim.mod_active(idx, "raidenburst") || sim.current_state_start() == burst_anim_src {
            atk.ignore_def_percent += 0.6;
        }
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge {
            if sim.mod_active(idx, "raidenburst") {
                return Some(20.0);
            }
            return Some(25.0);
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
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        let _ = params;
        match action {
            Action::Attack => {
                if sim.mod_active(idx, "raidenburst") {
                    return raiden_sword_attack(sim, idx);
                }
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                for i in 0..T::ATTACK[n].len() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = ATTACK_DEFHALT[n][i];
                    ai.mult = T::ATTACK[n][i][talent];
                    let off = Point::new(ATTACK_OFFSETS[n][i][0], ATTACK_OFFSETS[n][i][1]);
                    let ap = if n == 0 || n == 2 {
                        sim.pat_box_on_player(Some(off), ATTACK_HITBOXES[n][0], ATTACK_HITBOXES[n][1])
                    } else {
                        sim.pat_circle_fan_on_player(Some(off), ATTACK_HITBOXES[n][0], ATTACK_FAN[n])
                    };
                    let hitmark = ATTACK_HITMARKS[n][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, Vec::new());
                        }),
                        hitmark,
                    );
                }
                let last = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                if sim.mod_active(idx, "raidenburst") {
                    return raiden_sword_charge(sim, idx);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.hitlag_halt_frames = 0.02 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.mult = T::CHARGE[talent];
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.1)), 2.8, 4.8);
                sim.queue_attack(ai, ap, 22, 22, Vec::new());
                let mut fr = init_abil_slice(37);
                fr[DASH] = 22;
                fr[JUMP] = 22;
                fr[SWAP] = 36;
                Ok(ActionInfo::abil(fr, 22, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Eye of Stormy Judgement", tag::ELEMENTAL_ART, Element::Electro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                let ap = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, ap, 51, 51, Vec::new());
                let mult = T::SKILLBURSTBONUS[talent];
                for ci in 0..sim.chars.len() {
                    sim.add_task(
                        Box::new(move |sim| {
                            let amount: AttackFn = Box::new(move |sim, _actor, info, _key, _is_enemy| {
                                if info.attack_tag != tag::ELEMENTAL_BURST {
                                    return None;
                                }
                                let mut st = new_stats();
                                st[DMG_P] = mult * sim.chars[ci].energy_max;
                                Some(st)
                            });
                            sim.add_attack_mod(ci, "raiden-e", 1500, true, amount);
                        }),
                        66,
                    );
                }
                sim.set_cd_with_delay(idx, Action::Skill, 600, 6);
                let mut fr = init_abil_slice(37);
                fr[DASH] = 17;
                fr[JUMP] = 17;
                fr[SWAP] = 36;
                Ok(ActionInfo::abil(fr, 17, AnimState::Skill))
            }
            Action::Burst => {
                let f = sim.f;
                sim.set_var(idx, "burst_anim_src", f as f64);
                sim.set_var(idx, "burst_cast_f", f as f64);
                sim.set_var(idx, "restore_count", 0.0);
                sim.set_var(idx, "restore_icd", 0.0);
                sim.set_var(idx, "c6_count", 0.0);
                sim.set_var(idx, "c6_icd", 0.0);
                sim.add_status(idx, "raidenburst", 420 + 98, true);
                if sim.chars[idx].cons >= 4 {
                    sim.set_var(idx, "apply_c4", 1.0);
                    let src = sim.ivar(idx, "burst_cast_f");
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            if src == sim.ivar(idx, "burst_cast_f") && sim.var(idx, "apply_c4") != 0.0 {
                                sim.set_var(idx, "apply_c4", 0.0);
                                raiden_c4(sim, idx);
                            }
                        }),
                        420 + 98,
                    );
                }
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Musou Shinsetsu", tag::ELEMENTAL_BURST, Element::Electro);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 50.0;
                ai.mult = T::BURSTBASE[talent];
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.1)), 13.0, 8.0);
                let mut ai_shared = ai;
                let ap_shared = ap;
                sim.add_task(
                    Box::new(move |sim| {
                        let stacks = sim.var(idx, "stacks");
                        sim.set_var(idx, "stacks_consumed", stacks);
                        sim.set_var(idx, "stacks", 0.0);
                        let talent = char_talent(sim, idx, 2);
                        ai_shared.mult += T::RESOLVEBASEBONUS[talent] * stacks;
                        sim.queue_attack(ai_shared, ap_shared, 0, 0, Vec::new());
                    }),
                    98,
                );
                sim.set_cd(idx, Action::Burst, 18 * 60);
                sim.consume_energy(idx, 8);
                let mut fr = init_abil_slice(112);
                fr[ATTACK] = 111;
                fr[SKILL] = 111;
                fr[DASH] = 111;
                fr[SWAP] = 110;
                Ok(ActionInfo::abil(fr, 110, AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge if sim.mod_active(idx, "raidenburst") => {
                sim.set_var(idx, "burst_anim_src", sim.f as f64);
                let bonus = T::RESOLVEBONUS[char_talent(sim, idx, 2)] * sim.var(idx, "stacks_consumed");
                sim.plunge(idx, "raidenshogun#burst", action, params, |ai, _| {
                    ai.attack_tag = tag::ELEMENTAL_BURST;
                    ai.mult += bonus;
                })
            }
            other => make_ability(other),
        }
    }
}

fn raiden_sword_attack(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    sim.set_var(idx, "burst_anim_src", sim.f as f64);
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 2);
    let stacks_consumed = sim.var(idx, "stacks_consumed");
    for i in 0..T::ATTACKB[n].len() {
        let mut ai = AttackInfo::new(idx, &format!("Musou Isshin {n}"), tag::ELEMENTAL_BURST, Element::Electro);
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = if n == 2 { StrikeType::Spear } else { StrikeType::Slash };
        ai.durability = 25.0;
        ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = ATTACK_DEFHALT[n][i];
        ai.mult = T::ATTACKB[n][i][talent] + T::RESOLVEBONUS[talent] * stacks_consumed;
        let off = Point::new(SWORD_OFFSETS[n][i][0], SWORD_OFFSETS[n][i][1]);
        let ap = sim.pat_box_on_player(Some(off), SWORD_HITBOXES[n][i][0], SWORD_HITBOXES[n][i][1]);
        let hitmark = SWORD_HITMARKS[n][i];
        let cbs = vec![burst_restore_cb(idx), c6_cb(idx)];
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                sim.queue_attack(ai, ap, 0, 0, cbs);
            }),
            hitmark,
        );
    }
    let last = *SWORD_HITMARKS[n].last().unwrap();
    let info = normal_attack_info(sim, idx, &SWORD_FRAMES, n, last);
    advance_normal(sim, idx);
    Ok(info)
}

fn raiden_sword_charge(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    sim.set_var(idx, "burst_anim_src", sim.f as f64);
    let talent = char_talent(sim, idx, 2);
    let stacks_consumed = sim.var(idx, "stacks_consumed");
    for i in 0..2 {
        let mut ai = AttackInfo::new(
            idx,
            &format!("Musou Isshin (Charge Attack {i})"),
            tag::ELEMENTAL_BURST,
            Element::Electro,
        );
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Slash;
        ai.durability = 25.0;
        ai.mult = T::CHARGESWORD[i][talent] + T::RESOLVEBONUS[talent] * stacks_consumed;
        if i == 0 {
            ai.hitlag_halt_frames = 0.0;
            ai.hitlag_factor = 0.01;
            ai.can_be_defense_halted = false;
        } else {
            ai.hitlag_halt_frames = 0.02 * 60.0;
            ai.hitlag_factor = 0.01;
            ai.can_be_defense_halted = true;
        }
        let cbs = vec![burst_restore_cb(idx), c6_cb(idx)];
        let hitmark = [24, 32][i];
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                // Killing the primary target on the first hit can turn the player before the second.
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.1)), 7.5, 8.0);
                sim.queue_attack(ai, ap, 0, 0, cbs);
            }),
            hitmark,
        );
    }
    let mut fr = init_abil_slice(56);
    fr[DASH] = 32;
    fr[JUMP] = 32;
    Ok(ActionInfo::abil(fr, 32, AnimState::ChargeAttack))
}
