use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::yanfei as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct YanfeiKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(12, 26);
    t[0][CHARGE] = 21;
    t[1] = init_normal_cancel_slice(16, 28);
    t[1][CHARGE] = 16;
    t[2] = init_normal_cancel_slice(37, 73);
    t[2][CHARGE] = 42;
    t
};
const ATTACK_HITMARKS: [i32; 3] = [12, 16, 37];
const CHARGE_RADIUS: [f64; 5] = [2.5, 3.0, 3.5, 4.0, 4.0];
const CHARGE_HITMARK: i32 = 63;
const SKILL_HITMARK: i32 = 32;
const BURST_HITMARK: i32 = 24;
const SEAL_BUFF_KEY: &str = "yanfei-seal";
const BURST_BUFF_KEY: &str = "yanfei-q";
const PARTICLE_ICD_KEY: &str = "yanfei-particle-icd";

fn max_tags(sim: &Sim, idx: usize) -> i32 {
    if sim.chars[idx].cons >= 6 { 4 } else { 3 }
}

fn seal_stam_reduction(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons >= 1 { 0.25 } else { 0.15 }
}

fn burst_add_seal_tick(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, BURST_BUFF_KEY) {
        return;
    }
    let max_t = max_tags(sim, idx);
    let cur = sim.ivar(idx, "seal_count");
    if cur < max_t {
        sim.set_var(idx, "seal_count", (cur + 1) as f64);
    }
    sim.add_status(idx, SEAL_BUFF_KEY, 600, true);
    sim.add_task(Box::new(move |sim| burst_add_seal_tick(sim, idx)), 60);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 12, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("yanfei", 3.0, Element::Pyro, delay);
    }))
}

impl CharacterKit for YanfeiKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "seal_count", 0.0);
        sim.subscribe(EV_CHARACTER_SWAP, &format!("yanfei-exit-{idx}"), move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx {
                    sim.set_var(idx, "seal_count", 0.0);
                    sim.delete_mod(idx, SEAL_BUFF_KEY);
                    sim.delete_mod(idx, BURST_BUFF_KEY);
                }
            }
        });
        if sim.chars[idx].cons >= 2 && sim.flags.damage_mode {
            sim.add_attack_mod(
                idx,
                "yanfei-c2",
                -1,
                false,
                Box::new(|sim, _ci, ai, target_key, is_enemy| {
                    if ai.attack_tag != tag::EXTRA || !is_enemy {
                        return None;
                    }
                    let e = (target_key - 1).max(0) as usize;
                    let en = sim.enemies.get(e)?;
                    if en.max_hp <= 0.0 || en.hp / en.max_hp >= 0.5 {
                        return None;
                    }
                    let mut st = new_stats();
                    st[CR] = 0.20;
                    Some(st)
                }),
            );
        }
        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("seal-count") => Some(Ok(sim.ivar(idx, "seal_count") as f64)),
            _ => None,
        }
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge {
            let seals = if sim.mod_active(idx, SEAL_BUFF_KEY) {
                sim.ivar(idx, "seal_count")
            } else {
                0
            };
            return Some(50.0 * (1.0 - seal_stam_reduction(sim, idx) * seals as f64));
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
        match action {
            Action::Attack => {
                let travel = *params.get("travel").unwrap_or(&10);
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Pyro);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                let done = Rc::new(Cell::new(false));
                let add_seal: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || sim.active != idx || done.get() {
                        return;
                    }
                    let max_t = max_tags(sim, idx);
                    let cur = sim.ivar(idx, "seal_count");
                    if cur < max_t {
                        sim.set_var(idx, "seal_count", (cur + 1) as f64);
                    }
                    sim.add_status(idx, SEAL_BUFF_KEY, 600, true);
                    done.set(true);
                }));
                let ap = sim.pat_circle_player_to_primary(0.75);
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, ap, hm, hm + travel, vec![add_seal]);
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                if !sim.mod_active(idx, SEAL_BUFF_KEY) {
                    sim.set_var(idx, "seal_count", 0.0);
                }
                let seals = sim.ivar(idx, "seal_count").clamp(0, 4) as usize;
                if sim.chars[idx].ascension >= 1 {
                    let bonus = seals as f64 * 0.05;
                    let f: StatFn = Box::new(move |_, _| {
                        let mut st = new_stats();
                        st[PYRO_P] = bonus;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "yanfei-a1", 360, true, PYRO_P, false, f, None);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Pyro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 80.0;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[seals][talent];
                let windup = if sim.anim_state == AnimState::Idle || sim.anim_state == AnimState::Swap {
                    0
                } else {
                    16
                };
                let primary = sim.primary_enemy_idx();
                let ap = sim.pat_circle_on_enemy(primary, CHARGE_RADIUS[seals]);
                let mut cbs: Vec<AttackCallback> = Vec::new();
                if sim.chars[idx].ascension >= 4 {
                    let done = Rc::new(Cell::new(false));
                    cbs.push(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                        if !cb.target_is_enemy || sim.active != idx || !cb.is_crit || done.get() {
                            return;
                        }
                        done.set(true);
                        let mut a4_ai = AttackInfo::new(idx, "Blazing Eye (A4)", tag::EXTRA, Element::Pyro);
                        a4_ai.icd_tag = icd_tag::NONE;
                        a4_ai.icd_group = icd_group::DEFAULT;
                        a4_ai.strike_type = StrikeType::Default;
                        a4_ai.durability = 25.0;
                        a4_ai.mult = 0.8;
                        a4_ai.hitlag_factor = 0.05;
                        a4_ai.can_be_defense_halted = true;
                        let e = (cb.target_key - 1).max(0) as usize;
                        let ap = sim.pat_circle_on_enemy(e, 3.5);
                        sim.queue_attack(a4_ai, ap, 10, 10, Vec::new());
                    })));
                }
                sim.queue_attack(ai, ap, CHARGE_HITMARK - windup, CHARGE_HITMARK - windup, cbs);
                sim.add_task(
                    Box::new(move |sim| {
                        sim.set_var(idx, "seal_count", 0.0);
                        sim.delete_mod(idx, SEAL_BUFF_KEY);
                    }),
                    1,
                );
                let mut fr = init_abil_slice(79);
                fr[CHARGE] = 78;
                fr[SKILL] = CHARGE_HITMARK;
                fr[BURST] = CHARGE_HITMARK;
                fr[DASH] = 51;
                fr[JUMP] = 49;
                fr[SWAP] = 59;
                for f in fr.iter_mut() {
                    *f -= windup;
                }
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Signed Edict", tag::ELEMENTAL_ART, Element::Pyro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 120.0;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                let done = Rc::new(Cell::new(false));
                let add_seal: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || done.get() {
                        return;
                    }
                    let max_t = max_tags(sim, idx);
                    sim.set_var(idx, "seal_count", max_t as f64);
                    sim.add_status(idx, SEAL_BUFF_KEY, 600, true);
                    done.set(true);
                }));
                let ap = sim.pat_circle_player_to_primary(3.5);
                sim.queue_attack(ai, ap, 0, SKILL_HITMARK, vec![particle_cb(idx), add_seal]);
                sim.set_cd_with_delay(idx, Action::Skill, 540, 28);
                let mut fr = init_abil_slice(46);
                fr[CHARGE] = 35;
                fr[BURST] = 43;
                fr[DASH] = 29;
                fr[JUMP] = 34;
                fr[SWAP] = 44;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                sim.add_status(idx, BURST_BUFF_KEY, 901, true);
                let bonus = T::BURSTBONUS[talent];
                let f: AttackFn = Box::new(move |_, _, ai, _, _| {
                    if ai.attack_tag == tag::EXTRA {
                        let mut st = new_stats();
                        st[DMG_P] = bonus;
                        Some(st)
                    } else {
                        None
                    }
                });
                sim.add_attack_mod(idx, BURST_BUFF_KEY, 900, true, f);
                let done = Rc::new(Cell::new(false));
                let add_seal: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
                    if done.get() {
                        return;
                    }
                    let max_t = max_tags(sim, idx);
                    sim.set_var(idx, "seal_count", max_t as f64);
                    sim.add_status(idx, SEAL_BUFF_KEY, 600, true);
                    done.set(true);
                }));
                let mut ai = AttackInfo::new(idx, "Done Deal", tag::ELEMENTAL_BURST, Element::Pyro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 200.0;
                ai.durability = 50.0;
                ai.mult = T::BURST[talent];
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let ap = sim.pat_circle_on_player(None, 6.5);
                sim.queue_attack(ai, ap, 0, BURST_HITMARK, vec![add_seal]);
                sim.add_task(Box::new(move |sim| burst_add_seal_tick(sim, idx)), 60);
                if sim.chars[idx].cons >= 4 {
                    let hp = sim.char_max_hp(idx) * 0.45;
                    sim.add_shield(idx, shield_type::YANFEI_C4, "yanfei-c4-shield", -1, hp, 900, Element::Pyro);
                }
                sim.set_cd(idx, Action::Burst, 1200);
                sim.consume_energy(idx, 5);
                let mut fr = init_abil_slice(58);
                fr[CHARGE] = 47;
                fr[SKILL] = 55;
                fr[DASH] = 33;
                fr[JUMP] = 32;
                fr[SWAP] = 46;
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
