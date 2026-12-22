use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::lohen as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct LohenKit;

const SKILL_KEY: &str = "lohen-masterstroke";
const SKILL_HITMARK: i32 = 19;
const PARTICLE_ICD_KEY: &str = "lohen-particle-icd";
const JOY_ICD_KEY: &str = "lohen-joy-icd";
const JOY_MAX: f64 = 100.0;
const SKILL_BONUS_KEY: &str = "lohen-skill-bonus";
const SKILL_BONUS_ICD_KEY: &str = "lohen-skill-bonus-icd";
const A4_KEY: &str = "lohen-a4";
const C2_KEY: &str = "lohen-c2";
const C2_ICD_KEY: &str = "lohen-c2-icd";
const C2_EM_KEY: &str = "lohen-c2-em";
const C4_KEY: &str = "lohen-c4";
const C6_KEY: &str = "lohen-c6";
const C6_ICD_KEY: &str = "lohen-c6-icd";

const SKILL_PIERCE_HITMARKS: [i32; 4] = [28, 28 + 7, 28 + 7 + 10, 28 + 7 + 10 + 7];
// Go burst.go: 6 hits, the flurry hit inserted before the final strike.
const BURST_HITMARKS: [i32; 6] = [101, 101 + 21, 101 + 21 + 6, 101 + 21 + 6 + 9, 101 + 21 + 6 + 9 + 9, 101 + 21 + 6 + 9 + 25];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(8, 26);
    t[0][ATTACK] = 12;
    t[0][CHARGE] = 12;
    t[1] = init_normal_cancel_slice(16, 39);
    t[1][ATTACK] = 23;
    t[1][CHARGE] = 18;
    t[2] = init_normal_cancel_slice(35, 55);
    t[2][ATTACK] = 37;
    t[2][CHARGE] = 36;
    t[3] = init_normal_cancel_slice(10, 46);
    t[3][ATTACK] = 30;
    t[3][CHARGE] = 16;
    t[4] = init_normal_cancel_slice(38, 73);
    t[4][ATTACK] = 69;
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[8], &[16], &[13, 24, 35], &[10], &[18, 38]];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.03], &[0.03], &[0.0, 0.0, 0.03], &[0.03], &[0.0, 0.09]];
const ATTACK_HITBOXES: [&[[f64; 2]]; 5] = [
    &[[1.2, 3.0]],
    &[[1.6, 3.3]],
    &[[1.2, 3.3], [1.2, 3.3], [1.2, 3.3]],
    &[[1.6, 3.3]],
    &[[1.6, 3.3], [1.2, 3.3]],
];

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(24);
    t[ATTACK] = 20;
    t[SKILL] = 22;
    t[BURST] = 22;
    t[DASH] = 24;
    t[JUMP] = 23;
    t[WALK] = 22;
    t[SWAP] = 21;
    t
};

const SKILL_PIERCE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(80);
    t[ATTACK] = 78;
    t[DASH] = 79;
    t[JUMP] = 79;
    t[SWAP] = 79;
    t
};

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(40);
    t[ATTACK] = 32;
    t[SKILL] = 27;
    t[BURST] = 27;
    t[DASH] = 26;
    t[JUMP] = 26;
    t[WALK] = 39;
    t[SWAP] = 30;
    t
};
const CHARGE_HITMARKS: [i32; 2] = [18, 26];

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(130);
    t[ATTACK] = 129;
    t[SKILL] = 129;
    t[SWAP] = 129;
    t
};

/// Go's `char.TalentLvlSkill` override: +1 while the skill-bonus status is active.
fn talent_lvl_skill(sim: &Sim, idx: usize) -> usize {
    let mut lvl = sim.chars[idx].talent_lvl(1);
    if sim.mod_active(idx, SKILL_BONUS_KEY) {
        lvl += 1;
    }
    lvl
}

// Hexerei party size (Go `Core.Player.GetHexereiCount`).
fn hex_count(sim: &Sim) -> i32 {
    sim.chars
        .iter()
        .filter(|c| crate::hexerei_enabled(&c.key, &c.params))
        .count() as i32
}

fn hexerei_on(sim: &Sim, idx: usize) -> bool {
    crate::hexerei_enabled("lohen", &sim.chars[idx].params)
}

// Go `hexereiOnSkillBurst`: consuming at least half the will-to-win cap on the special
// skill or burst grants +40% DMG on normal and charged attacks for 6s.
fn hexerei_on_skill_burst(sim: &mut Sim, idx: usize, will: f64) {
    if !hexerei_on(sim, idx) || hex_count(sim) < 2 {
        return;
    }
    if will < sim.var(idx, "lohen_will_max") / 2.0 {
        return;
    }
    let amount: AttackFn = Box::new(|_, _, info: &AttackInfo, _, _| {
        if info.attack_tag != tag::NORMAL && info.attack_tag != tag::EXTRA {
            return None;
        }
        let mut st = new_stats();
        st[DMG_P] = 0.4;
        Some(st)
    });
    sim.add_attack_mod(idx, "lohen-hexerei", 6 * 60, true, amount);
}

fn gain_will_to_win(sim: &mut Sim, idx: usize, mut amt: f64) {
    if sim.chars[idx].cons >= 1 {
        amt *= 5.0;
    }
    let max = sim.var(idx, "lohen_will_max");
    let will = (sim.var(idx, "lohen_will") + amt).min(max);
    sim.set_var(idx, "lohen_will", will);
}

fn consume_will(sim: &mut Sim, idx: usize) -> f64 {
    let will = sim.var(idx, "lohen_will");
    sim.set_var(idx, "lohen_will", 0.0);
    if sim.mod_active(idx, SKILL_KEY) {
        return will;
    }
    0.0
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 2 * 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("lohen", 1.0, Element::Cryo, delay);
    }))
}

fn joy_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.ivar(idx, "lohen_skills_used") >= sim.ivar(idx, "lohen_max_skills") {
            return;
        }
        if sim.mod_active(idx, JOY_ICD_KEY) {
            return;
        }
        sim.add_status(idx, JOY_ICD_KEY, 6, true);
        let joy = (sim.var(idx, "lohen_joy") + 17.0).min(JOY_MAX);
        sim.set_var(idx, "lohen_joy", joy);
    }))
}

fn c2_hit_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 {
            return;
        }
        if !sim.mod_active(idx, C2_KEY) {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        let mut ai = AttackInfo::new(idx, "Lohen C2", tag::NORMAL, Element::Cryo);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = 5.0;
        let pat = sim.pat_circle_on_enemy(e, 4.0);
        sim.queue_attack(ai, pat, 5, 5, Vec::new());
        for ci in 0..sim.chars.len() {
            if ci == idx {
                continue;
            }
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[EM] = 200.0;
                Some(st)
            });
            sim.add_stat_mod(ci, C2_EM_KEY, 8 * 60, true, EM, false, amount, None);
        }
        sim.delete_mod(idx, C2_KEY);
    }))
}

fn masterstroke_cbs(idx: usize, cons2: bool) -> Vec<AttackCallback> {
    let mut cbs = vec![particle_cb(idx), joy_cb(idx)];
    if cons2 {
        cbs.push(c2_hit_cb(idx));
    }
    cbs
}

fn c2_on_skill_burst(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    if sim.mod_active(idx, C2_ICD_KEY) {
        return;
    }
    sim.add_status(idx, C2_ICD_KEY, 4 * 60, true);
    sim.add_status(idx, C2_KEY, 4 * 60, true);
}

fn c6_add_cd(snap: &mut Snapshot) {
    snap.stats[CD] += 1.75;
}

fn c6_on_skill_burst(sim: &mut Sim, idx: usize, will: f64, snap: &mut Snapshot) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    if !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    if sim.mod_active(idx, C6_KEY) {
        c6_add_cd(snap);
        sim.delete_mod(idx, C6_KEY);
        return;
    }
    if sim.mod_active(idx, C6_ICD_KEY) {
        return;
    }
    sim.set_var(idx, "lohen_will", will);
    sim.set_var(idx, "lohen_joy", JOY_MAX);
    sim.add_status(idx, C6_KEY, 18 * 60, true);
    sim.add_status(idx, C6_ICD_KEY, 7 * 60, true);
    c6_add_cd(snap);
}

fn c4_on_skill_masterstroke(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    if sim.chars[idx].energy < sim.chars[idx].energy_max {
        sim.add_energy(idx, "lohen-c4", 15.0);
        return;
    }
    sim.add_status(idx, C4_KEY, 15 * 60, true);
}

fn skill_bonus_on_masterstroke(sim: &mut Sim, idx: usize) {
    if sim.mod_active(idx, SKILL_BONUS_ICD_KEY) {
        return;
    }
    sim.add_status(idx, SKILL_BONUS_ICD_KEY, 18 * 60, true);
    let mut dur = 9 * 60;
    let my_skill = sim.chars[idx].talent_lvl(1);
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let max_talent = sim.chars[ci].talent_lvl(0).max(sim.chars[ci].talent_lvl(1)).max(sim.chars[ci].talent_lvl(2));
        if max_talent >= my_skill {
            dur += 6 * 60;
            break;
        }
    }
    sim.add_status(idx, SKILL_BONUS_KEY, dur, true);
}

/// Shared (attack, snapshot) filled by the delayed snapshot task; Go closures capture
/// `ai`/`snapshot` by reference so the mult consumed at hitmark time is authoritative.
type SharedHit = Rc<RefCell<Option<(AttackInfo, Snapshot)>>>;

fn queue_snapshot_task(sim: &mut Sim, idx: usize, ai: AttackInfo, shared: SharedHit, delay: i32, burst: bool) {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let mut ai = ai;
            let mut snap = sim.make_snapshot(idx, &mut ai);
            if burst && sim.chars[idx].cons >= 4 && sim.mod_active(idx, SKILL_KEY) {
                let max = sim.var(idx, "lohen_will_max");
                gain_will_to_win(sim, idx, max);
            }
            let will = consume_will(sim, idx);
            ai.mult *= 1.0 + will * 0.004;
            hexerei_on_skill_burst(sim, idx, will);
            c2_on_skill_burst(sim, idx);
            c6_on_skill_burst(sim, idx, will, &mut snap);
            *shared.borrow_mut() = Some((ai, snap));
        }),
        delay,
    );
}

fn queue_hits_with_shared(sim: &mut Sim, idx: usize, shared: &SharedHit, ap: &AttackPattern, hitmarks: &[i32]) {
    for &hm in hitmarks {
        let shared = shared.clone();
        let ap = ap.clone();
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                let (ai, snap) = match shared.borrow().as_ref() {
                    Some((ai, snap)) => (ai.clone(), snap.clone()),
                    None => return,
                };
                sim.queue_attack_with_snap(ai, snap, ap, 0, Vec::new());
            }),
            hm,
        );
    }
}

fn skill_pierce(sim: &mut Sim, idx: usize) -> ActionInfo {
    // c6 duration extension happens immediately on skill use
    // to ensure that the skill doesn't expire during the animation,
    // causing the extension to fail
    if sim.chars[idx].cons >= 6 && sim.mod_active(idx, C6_KEY) {
        sim.extend_status(idx, SKILL_KEY, 75);
        let m = sim.ivar(idx, "lohen_max_skills") + 1;
        sim.set_var(idx, "lohen_max_skills", m as f64);
    }

    let used = sim.ivar(idx, "lohen_skills_used") + 1;
    sim.set_var(idx, "lohen_skills_used", used as f64);
    sim.set_var(idx, "lohen_joy", 0.0);

    let talent = talent_lvl_skill(sim, idx);
    let mut ai = AttackInfo::new(idx, "Etched Into Bone and Soul", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLPIERCE[talent];

    let ap = sim.pat_circle_fan_on_player(None, 5.0, 60.0);
    let shared: SharedHit = Rc::new(RefCell::new(None));
    queue_snapshot_task(sim, idx, ai, shared.clone(), SKILL_PIERCE_HITMARKS[0] - 1, false);
    queue_hits_with_shared(sim, idx, &shared, &ap, &SKILL_PIERCE_HITMARKS);

    ActionInfo::abil(SKILL_PIERCE_FRAMES, SKILL_PIERCE_FRAMES[DASH], AnimState::Skill)
}

fn skill_attack(sim: &mut Sim, idx: usize) -> ActionInfo {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = talent_lvl_skill(sim, idx);
    let cbs = masterstroke_cbs(idx, sim.chars[idx].cons >= 2);
    for i in 0..T::SKILLATTACK[n].len() {
        let mut ai = AttackInfo::new(idx, &format!("Normal {n} (Masterstroke)"), tag::NORMAL, Element::Cryo);
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Spear;
        ai.durability = 25.0;
        ai.hitlag_factor = 0.01;
        ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
        ai.can_be_defense_halted = true;
        ai.ignore_infusion = true;
        ai.mult = T::SKILLATTACK[n][i][talent];
        let ap = sim.pat_box_on_player(None, ATTACK_HITBOXES[n][i][0], ATTACK_HITBOXES[n][i][1]);
        let hm = ATTACK_HITMARKS[n][i];
        let cbs = cbs.clone();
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
    info
}

impl CharacterKit for LohenKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let will_max = if sim.chars[idx].cons >= 1 { 300.0 } else { 100.0 };
        sim.set_var(idx, "lohen_will_max", will_max);
        sim.set_var(idx, "lohen_joy", 0.0);
        sim.set_var(idx, "lohen_will", 0.0);
        sim.set_var(idx, "lohen_skills_used", 0.0);
        sim.set_var(idx, "lohen_max_skills", 3.0);

        sim.subscribe(EV_CHARACTER_SWAP, "lohen-exit", move |sim, ev| {
            let Event::CharacterSwap { prev, .. } = ev else {
                return;
            };
            // do nothing if previous char wasn't lohen
            if *prev != idx {
                return;
            }
            if !sim.mod_active(idx, SKILL_KEY) {
                return;
            }
            sim.delete_mod(idx, SKILL_KEY);
        });

        sim.subscribe(EV_ENEMY_DAMAGE, "lohen-will-to-win", move |sim, ev| {
            let Event::EnemyDamage { actor, dmg, .. } = ev else {
                return;
            };
            if !sim.mod_active(idx, SKILL_KEY) {
                return;
            }
            if *actor == idx {
                return;
            }
            let base_atk = sim.stat(idx, BASE_ATK);
            let mut gen = 1.0;
            if *dmg > base_atk * 10.0 {
                gen = 20.0;
            }
            if sim.chars[idx].ascension >= 1 && *dmg >= base_atk * 30.0 {
                gen += 60.0;
            }
            gain_will_to_win(sim, idx, gen);
        });

        // A4: cryo reactions grant +15% ATK to the reacting character and lohen for 8s.
        for evt in [EV_SWIRL_CRYO, EV_CRYSTALLIZE_CRYO, EV_SUPERCONDUCT, EV_FROZEN, EV_MELT] {
            sim.subscribe(evt, "lohen-a4-", move |sim, ev| {
                let actor = match ev {
                    Event::Swirl { actor, .. }
                    | Event::Crystallize { actor, .. }
                    | Event::Superconduct { actor, .. }
                    | Event::Frozen { actor, .. }
                    | Event::Melt { actor, .. } => *actor,
                    _ => return,
                };
                if actor == idx {
                    return;
                }
                for ci in [actor, idx] {
                    let amount: StatFn = Box::new(|_, _| {
                        let mut st = new_stats();
                        st[ATKP] = 0.15;
                        Some(st)
                    });
                    sim.add_stat_mod(ci, A4_KEY, 8 * 60, true, ATKP, false, amount, None);
                }
            });
        }
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _params: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        // check if it is possible to use next skill
        if action == Action::Skill && sim.mod_active(idx, SKILL_KEY) {
            if sim.var(idx, "lohen_joy") >= JOY_MAX {
                return Some((true, Failure::NoFailure));
            }
            return Some((false, Failure::InsufficientStamina));
        }
        None
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge && sim.mod_active(idx, SKILL_KEY) {
            return Some(10.0);
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields[0].as_str() {
            "joy" => Some(Ok(if sim.mod_active(idx, SKILL_KEY) { sim.var(idx, "lohen_joy") } else { 0.0 })),
            "will-to-win" => Some(Ok(if sim.mod_active(idx, SKILL_KEY) { sim.var(idx, "lohen_will") } else { 0.0 })),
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
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                if sim.mod_active(idx, SKILL_KEY) {
                    return Ok(skill_attack(sim, idx));
                }
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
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
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, Vec::new());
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
                let mut ai;
                let cbs;
                if sim.mod_active(idx, SKILL_KEY) {
                    let talent = talent_lvl_skill(sim, idx);
                    ai = AttackInfo::new(idx, "Charge (Masterstroke)", tag::EXTRA, Element::Cryo);
                    ai.icd_tag = icd_tag::EXTRA_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLCHARGE[talent];
                    ai.can_be_defense_halted = true;
                    ai.ignore_infusion = true;
                    cbs = masterstroke_cbs(idx, sim.chars[idx].cons >= 2);
                } else {
                    let talent = char_talent(sim, idx, 0);
                    ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                    ai.icd_tag = icd_tag::EXTRA_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::CHARGE[talent];
                    ai.can_be_defense_halted = true;
                    cbs = Vec::new();
                }
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, 1.5)), 3.3, 3.0);
                for &hm in &CHARGE_HITMARKS {
                    sim.queue_attack(ai.clone(), ap.clone(), hm, hm, cbs.clone());
                }
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARKS[1], AnimState::ChargeAttack))
            }
            Action::Skill => {
                if sim.mod_active(idx, SKILL_KEY) {
                    return Ok(skill_pierce(sim, idx));
                }
                sim.set_var(idx, "lohen_will", 0.0);
                sim.set_var(idx, "lohen_joy", 0.0);
                sim.set_var(idx, "lohen_max_skills", 3.0);
                sim.set_var(idx, "lohen_skills_used", 0.0);
                // trigger 0 damage attack; matters because this stacks PJWS
                let mut ai = AttackInfo::new(idx, "Strategem (0 dmg)", tag::NONE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                let ap = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, Vec::new());

                sim.add_status(idx, SKILL_KEY, 13 * 60 + SKILL_HITMARK, true);
                sim.set_cd_with_delay(idx, Action::Skill, 18 * 60, SKILL_HITMARK);

                skill_bonus_on_masterstroke(sim, idx);
                c4_on_skill_masterstroke(sim, idx);

                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[ATTACK], AnimState::Skill))
            }
            Action::Burst => {
                if sim.mod_active(idx, SKILL_KEY) {
                    sim.extend_status(idx, SKILL_KEY, 99);
                }
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Manifest Judgement", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];

                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -5.0)), 14.0, 12.0);
                let shared: SharedHit = Rc::new(RefCell::new(None));
                queue_snapshot_task(sim, idx, ai, shared.clone(), BURST_HITMARKS[0] - 1, true);
                queue_hits_with_shared(sim, idx, &shared, &ap, &BURST_HITMARKS);

                sim.consume_energy(idx, 7);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        if sim.chars[idx].cons < 4 {
                            return;
                        }
                        if !sim.mod_active(idx, C4_KEY) {
                            return;
                        }
                        sim.add_energy(idx, "lohen-c4", 15.0);
                    }),
                    7,
                );

                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, 0);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
