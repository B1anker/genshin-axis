use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::sim::*;
use axis_data::talents::xianyun as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct XianyunKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(12, 34);
    t[0][ATTACK] = 17;
    t[0][CHARGE] = 17;
    t[1] = init_normal_cancel_slice(14, 38);
    t[1][ATTACK] = 24;
    t[1][CHARGE] = 23;
    t[2] = init_normal_cancel_slice(34, 65);
    t[2][ATTACK] = 40;
    t[2][CHARGE] = 40;
    t[3] = init_normal_cancel_slice(38, 93);
    t[3][ATTACK] = 91;
    t
};
const ATTACK_HITMARKS: [i32; 4] = [12, 14, 34, 38];
const ATTACK_RADIUS: [f64; 4] = [0.8, 0.8, 0.8, 1.0];

const SKILL_PRESS_HITMARK: i32 = 3;
const SKILL_STATE_KEY: &str = "cloud-transmogrification";
const SKILL_STATE_DUR: [i32; 3] = [220, 238, 179];
const PARTICLE_ICD_KEY: &str = "xianyun-particle-icd";
const BURST_HITMARK: i32 = 75;
const BURST_KEY: &str = "xianyun-burst";
const BURST_DURATION: i32 = 960;
const BURST_HEAL: i32 = 4;
const BURST_DOT_DELAY: i32 = 5;
const AIRBORNE_BUFF: &str = "xianyun-airborne-buff";
const A4_WINDOW_KEY: &str = "xianyun-a4-window";
const A4_ICD_KEY: &str = "xianyun-a4-icd";
const A1_CRIT: [f64; 5] = [0.0, 0.04, 0.06, 0.08, 0.10];

fn leap_frames(count: usize) -> [i32; FRAMES_LEN] {
    match count {
        0 => {
            let mut fr = init_abil_slice(244);
            fr[ATTACK] = 221;
            fr[SKILL] = 14;
            fr[BURST] = 40;
            fr[DASH] = 39;
            fr[JUMP] = 41;
            fr[WALK] = 43;
            fr[SWAP] = 36;
            fr[HIGH_PLUNGE] = 14;
            fr[LOW_PLUNGE] = 14;
            fr
        }
        1 => {
            let mut fr = init_abil_slice(243);
            fr[SKILL] = 15;
            fr[BURST] = 60;
            fr[DASH] = 60;
            fr[JUMP] = 60;
            fr[WALK] = 66;
            fr[SWAP] = 59;
            fr[HIGH_PLUNGE] = 15;
            fr[LOW_PLUNGE] = 15;
            fr
        }
        _ => {
            let mut fr = init_abil_slice(178);
            fr[SKILL] = 128;
            fr[BURST] = 126;
            fr[DASH] = 130;
            fr[JUMP] = 129;
            fr[WALK] = 125;
            fr[SWAP] = 126;
            fr[HIGH_PLUNGE] = 18;
            fr[LOW_PLUNGE] = 18;
            fr
        }
    }
}

fn a4_atk_update(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "a4_src") != src {
        return;
    }
    let atk = total_atk(sim, idx);
    sim.set_var(idx, "a4_atk", atk);
    sim.add_task(Box::new(move |sim| a4_atk_update(sim, idx, src)), 30);
}

fn burst_heal_dot(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 2);
    let src = T::HEALDOTP[talent] * total_atk(sim, idx) + T::HEALDOTFLAT[talent];
    let bonus = sim.stat(idx, HEAL);
    let n = sim.chars.len();
    for ch in 0..n {
        sim.heal(idx, ch, "Starwicker Heal", src, bonus);
    }
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 12, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("xianyun", 5.0, Element::Anemo, delay);
    }))
}

impl CharacterKit for XianyunKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "skill_counter", 0.0);
        sim.set_var(idx, "skill_src", -1.0);
        sim.set_var(idx, "a4_src", -1.0);
        sim.set_var(idx, "a4_atk", 0.0);
        sim.set_var(idx, "adeptal_stacks", 0.0);
        sim.set_var(idx, "a1_stacks", 0.0);
        if sim.chars[idx].cons >= 1 {
            sim.chars[idx].cooldowns[Action::Skill.index()].max_charges = 2;
            sim.chars[idx].cooldowns[Action::Skill.index()].charges = 2;
        }
        if sim.chars[idx].ascension >= 1 {
            let n = sim.chars.len();
            for ch in 0..n {
                let f: AttackFn = Box::new(move |sim, _, ai, _, _| {
                    if ai.attack_tag != tag::PLUNGE {
                        return None;
                    }
                    let s = sim.ivar(idx, "a1_stacks").clamp(0, 4) as usize;
                    if s == 0 {
                        return None;
                    }
                    let mut st = new_stats();
                    st[CR] = A1_CRIT[s];
                    Some(st)
                });
                sim.add_attack_mod(ch, "xianyun-a1-buff", -1, false, f);
            }
        }
        if sim.chars[idx].ascension >= 4 {
            sim.add_pre_dmg_hook(
                &format!("xianyun-starwicker-hook-{idx}"),
                Rc::new(RefCell::new(move |sim: &mut Sim, ae: &mut AttackEvent, _enemy: usize| {
                    if ae.info.attack_tag != tag::PLUNGE || ae.info.durability == 0.0 {
                        return;
                    }
                    if !sim.mod_active(idx, A4_WINDOW_KEY) || sim.mod_active(idx, A4_ICD_KEY) {
                        return;
                    }
                    let atk = sim.var(idx, "a4_atk");
                    let amt = (2.0 * atk).min(9000.0);
                    ae.info.flat_dmg += amt;
                    sim.add_status(idx, A4_ICD_KEY, 24, true);
                })),
            );
        }
        sim.add_pre_dmg_hook(
            &format!("xianyun-plunge-dot-{idx}"),
            Rc::new(RefCell::new(move |sim: &mut Sim, ae: &mut AttackEvent, _enemy: usize| {
                let is_plunge = ae.info.attack_tag == tag::PLUNGE
                    || ae.info.abil.contains("Low Plunge")
                    || ae.info.abil.contains("High Plunge");
                if !is_plunge || ae.info.durability == 0.0 {
                    return;
                }
                if ae.info.actor_index != sim.active {
                    return;
                }
                if !sim.mod_active(sim.active, AIRBORNE_BUFF) {
                    return;
                }
                let stacks = sim.ivar(idx, "adeptal_stacks");
                if stacks <= 0 || sim.mod_active(idx, "xianyun-burst-loss-icd") {
                    return;
                }
                sim.add_status(idx, "xianyun-burst-loss-icd", 3, false);
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Starwicker", tag::ELEMENTAL_BURST, Element::Anemo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURSTDOT[talent];
                let ap = sim.pat_circle_on_player(None, 4.8);
                sim.queue_attack(ai, ap, BURST_DOT_DELAY, BURST_DOT_DELAY, Vec::new());
                let next = stacks - 1;
                sim.set_var(idx, "adeptal_stacks", next as f64);
                if next == 0 {
                    let n = sim.chars.len();
                    for ch in 0..n {
                        sim.delete_mod(ch, AIRBORNE_BUFF);
                    }
                }
                sim.add_status(idx, A4_WINDOW_KEY, 1, false);
            })),
        );
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        let sc = sim.ivar(idx, "skill_counter");
        if action == Action::Skill && sim.mod_active(idx, SKILL_STATE_KEY) && sc < 3 {
            return Some((true, Failure::NoFailure));
        }
        if (action == Action::Attack || action == Action::Charge) && sim.mod_active(idx, SKILL_STATE_KEY) {
            return Some((false, Failure::NoFailure));
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("adeptal-assistance") => Some(Ok(sim.ivar(idx, "adeptal_stacks") as f64)),
            _ => None,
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
                let travel = *params.get("travel").unwrap_or(&10);
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Anemo);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                let ap = sim.pat_circle_player_to_primary(ATTACK_RADIUS[nc]);
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, ap, hm, hm + travel, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let mut sc = sim.ivar(idx, "skill_counter");
                if !sim.mod_active(idx, SKILL_STATE_KEY) || sc >= 3 {
                    sc = 0;
                    sim.set_cd(idx, Action::Skill, 720);
                }
                if sim.chars[idx].cons >= 2 {
                    let f: StatFn = Box::new(|_, _| {
                        let mut st = new_stats();
                        st[ATKP] = 0.2;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "xianyun-c2", 900, true, ATKP, false, f, None);
                }
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Skyladder", tag::ELEMENTAL_ART, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.mult = T::SKILLPRESS[talent];
                let ap = sim.pat_circle_on_player(None, 1.5);
                sim.queue_attack(ai, ap, SKILL_PRESS_HITMARK, SKILL_PRESS_HITMARK, Vec::new());

                let src = sim.f;
                sim.set_var(idx, "skill_src", src as f64);
                let dur = SKILL_STATE_DUR[sc as usize];
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        if sim.ivar(idx, "skill_src") == src {
                            sim.reduce_action_cooldown(idx, Action::Skill, 180);
                        }
                    }),
                    dur,
                );
                sim.add_status(idx, SKILL_STATE_KEY, dur, true);
                let fr = leap_frames(sc as usize);
                sim.set_var(idx, "skill_counter", (sc + 1) as f64);
                Ok(ActionInfo::abil(fr, fr[HIGH_PLUNGE], AnimState::Skill))
            }
            Action::LowPlunge | Action::HighPlunge => {
                let sc = sim.ivar(idx, "skill_counter").clamp(1, 3) as usize;
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Driftcloud Wave", tag::PLUNGE, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.durability = 25.0;
                ai.mult = T::LEAP[sc - 1][talent];
                let ap = sim.pat_circle_on_player(None, 5.0);
                let a1_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || sim.chars[idx].ascension < 1 {
                        return;
                    }
                    sim.add_var(idx, "a1_stacks", 1.0);
                    sim.add_task(Box::new(move |sim| sim.add_var(idx, "a1_stacks", -1.0)), 1200);
                }));
                sim.queue_attack(ai, ap, 32, 32, vec![particle_cb(idx), a1_cb]);
                sim.delete_mod(idx, SKILL_STATE_KEY);
                sim.set_var(idx, "skill_counter", 0.0);
                sim.set_var(idx, "skill_src", -1.0);
                let mut fr = init_abil_slice(75);
                fr[ATTACK] = 56;
                fr[SKILL] = 56;
                fr[BURST] = 56;
                fr[DASH] = 32;
                fr[SWAP] = 62;
                Ok(ActionInfo::abil(fr, 32, AnimState::PlungeAttack))
            }
            Action::Burst => {
                sim.set_cd(idx, Action::Burst, 1080);
                sim.consume_energy(idx, 18);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let talent = char_talent(sim, idx, 2);
                        let mut ai = AttackInfo::new(idx, "Stars Gather at Dusk (Initial)", tag::ELEMENTAL_BURST, Element::Anemo);
                        ai.icd_tag = icd_tag::NONE;
                        ai.icd_group = icd_group::DEFAULT;
                        ai.strike_type = StrikeType::Default;
                        ai.durability = 25.0;
                        ai.mult = T::BURST[talent];
                        let ap = sim.pat_circle_on_player(None, 7.0);
                        sim.queue_attack(ai, ap, 0, 0, Vec::new());

                        let heal_src = T::HEALINSTANTP[talent] * total_atk(sim, idx) + T::HEALINSTANTFLAT[talent];
                        let bonus = sim.stat(idx, HEAL);
                        let n = sim.chars.len();
                        for ch in 0..n {
                            sim.heal(idx, ch, "Stars Gather at Dusk Heal (Initial)", heal_src, bonus);
                            sim.add_status(ch, AIRBORNE_BUFF, BURST_DURATION, false);
                        }
                        sim.add_status(idx, BURST_KEY, BURST_DURATION, false);
                        sim.set_var(idx, "adeptal_stacks", 8.0);
                        let mut i = BURST_HEAL;
                        while i <= BURST_HEAL + BURST_DURATION {
                            sim.add_task(Box::new(move |sim| burst_heal_dot(sim, idx)), i);
                            i += 150;
                        }
                        if sim.chars[idx].ascension >= 4 {
                            let src = sim.f;
                            sim.set_var(idx, "a4_src", src as f64);
                            a4_atk_update(sim, idx, src);
                        }
                    }),
                    BURST_HITMARK,
                );
                let mut fr = init_abil_slice(103);
                fr[ATTACK] = 101;
                fr[CHARGE] = 102;
                fr[SKILL] = 101;
                fr[DASH] = 101;
                fr[WALK] = 101;
                fr[SWAP] = 99;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
