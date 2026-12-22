use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::venti as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct VentiKit;

const BURST_KEY: &str = "stormeye";
const BURST_START: i32 = 94;
const C2_BUFF_KEY: &str = "venti-c2-skill-dmg";
const HIGH_PLUNGE_HITMARK: i32 = 58;
const HEX_BURST_ICD_KEY: &str = "hexerei-burst-icd";
const HEX_ON_SWIRL_KEY: &str = "hexerei-on-swirl";
const HEX_ON_SWIRL_BUFF_KEY: &str = "hexerei-on-swirl-buff";

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 6] = {
    let mut t = [[0; FRAMES_LEN]; 6];
    t[0] = init_normal_cancel_slice(27, 30);
    t[1] = init_normal_cancel_slice(19, 38);
    t[2] = init_normal_cancel_slice(28, 33);
    t[3] = init_normal_cancel_slice(28, 31);
    t[4] = init_normal_cancel_slice(17, 22);
    t[5] = init_normal_cancel_slice(49, 98);
    t
};
// per-row hitmarks (rows 0 and 3 have two hits) and last hitmark (CanQueueAfter)
const ATTACK_HITMARKS: [[i32; 2]; 6] = [[17, 27], [19, 0], [28, 0], [15, 28], [17, 0], [49, 0]];
const ATTACK_LAST_HITMARKS: [i32; 6] = [27, 19, 28, 28, 17, 49];

const AIMED_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    // Aimed Shot
    t[0] = init_abil_slice(23);
    t[0][DASH] = 15;
    t[0][JUMP] = 15;
    // Fully-Charged Aimed Shot
    t[1] = init_abil_slice(94);
    t[1][DASH] = 86;
    t[1][JUMP] = 86;
    t
};
const AIMED_HITMARKS: [i32; 2] = [15, 86];

const SKILL_PRESS_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(98);
    t[ATTACK] = 22;
    t[AIM] = 22;
    t[SKILL] = 22;
    t[BURST] = 22;
    t[DASH] = 22;
    t[JUMP] = 22;
    t
};
const SKILL_SHORT_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(86);
    t[ATTACK] = 10;
    t[AIM] = 10;
    t[SKILL] = 10;
    t[BURST] = 10;
    t[DASH] = 10;
    t[JUMP] = 10;
    t
};
const SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(289);
    t[HIGH_PLUNGE] = 116;
    t
};

// Q -> N1/CA/E/D; Q -> J 94; Q -> Swap 93
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(95);
    t[JUMP] = 94;
    t[SWAP] = 93;
    t
};

const HIGH_PLUNGE_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(HIGH_PLUNGE_HITMARK);

fn ele_num(e: Element) -> f64 {
    (e as i32) as f64
}

fn ele_from_num(v: f64) -> Element {
    match v as i32 {
        1 => Element::Pyro,
        2 => Element::Hydro,
        3 => Element::Dendro,
        4 => Element::Electro,
        5 => Element::Cryo,
        6 => Element::Anemo,
        7 => Element::Geo,
        8 => Element::Physical,
        9 => Element::Frozen,
        10 => Element::Quicken,
        _ => Element::NoElement,
    }
}

fn particle_cb(idx: usize, count: f64) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("venti", count, Element::Anemo, delay);
    }))
}

// C6: burst damage ticks drop the target's RES towards the tick's element by 20%.
fn c6_cb(cons: i32, ele: Element) -> Option<AttackCallback> {
    if cons < 6 {
        return None;
    }
    let key = format!("venti-c6-{}", ele.name());
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let Some(e) = sim.enemies.iter().position(|en| en.key == cb.target_key) else {
            return;
        };
        sim.add_enemy_resist_mod(e, &key, ele, -0.20, 600, true);
    })))
}

// C4: on skill/burst, all party members get +25% Anemo DMG for 10s (others only while active).
fn c4_on_skill_burst(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let amount: StatFn = Box::new(move |sim, cur| {
            if sim.active != cur {
                return None;
            }
            let mut st = new_stats();
            st[ANEMO_P] = 0.25;
            Some(st)
        });
        sim.add_stat_mod(ci, "venti-c4", 600, true, ANEMO_P, false, amount, None);
    }
    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[ANEMO_P] = 0.25;
        Some(st)
    });
    sim.add_stat_mod(idx, "venti-c4", 600, true, ANEMO_P, false, amount, None);
}

// C2: burst resets the skill CD and arms the next skill tap for 3x damage.
fn c2_on_burst(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    sim.add_status(idx, C2_BUFF_KEY, 15 * 60, true);
    sim.reset_action_cooldown(idx, Action::Skill);
}

fn c2_on_skill_tap(sim: &mut Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 2 || !sim.mod_active(idx, C2_BUFF_KEY) {
        return 1.0;
    }
    sim.delete_mod(idx, C2_BUFF_KEY);
    3.0
}

// C2: skill hits lower Anemo and Physical RES by 24% for 10s (airborne extension not modelled).
fn c2_skill_cb(cons: i32) -> Option<AttackCallback> {
    if cons < 2 {
        return None;
    }
    Some(Rc::new(RefCell::new(|sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let Some(e) = sim.enemies.iter().position(|en| en.key == cb.target_key) else {
            return;
        };
        sim.add_enemy_resist_mod(e, "venti-c2-anemo", Element::Anemo, -0.24, 600, true);
        sim.add_enemy_resist_mod(e, "venti-c2-phys", Element::Physical, -0.24, 600, true);
    })))
}

// A4: 15 energy back to Venti when the burst ends; 15 more to party members of the absorbed element.
fn a4(sim: &mut Sim, idx: usize, absorbed: Element) {
    sim.add_energy(idx, "venti-a4", 15.0);
    if absorbed == Element::NoElement {
        return;
    }
    for ci in 0..sim.chars.len() {
        if sim.chars[ci].element == absorbed {
            sim.add_energy(ci, "venti-a4", 15.0);
        }
    }
}

// Hexerei party size (Go `Core.Player.GetHexereiCount`).
fn hex_count(sim: &Sim) -> i32 {
    sim.chars
        .iter()
        .filter(|c| crate::hexerei_enabled(&c.key, &c.params))
        .count() as i32
}

fn hexerei_on(sim: &Sim, idx: usize) -> bool {
    crate::hexerei_enabled("venti", &sim.chars[idx].params)
}

// Go `hexereiBurstBuff`: burst ticks deal 1.35x for 4s after a swirl by the active char.
fn hexerei_burst_buff(sim: &Sim, idx: usize) -> f64 {
    if !hexerei_on(sim, idx) || hex_count(sim) < 2 || !sim.mod_active(idx, HEX_ON_SWIRL_KEY) {
        return 1.0;
    }
    1.35
}

// Go `hexereiNaCB`: each hexerei normal hit while the burst is up extends the burst by 1s
// (max 2 extensions) and adds 3 absorbed-tick bonus ticks.
fn hexerei_na_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.ivar(idx, "venti_hex_burst_ext") >= 2 {
            return;
        }
        if !hexerei_on(sim, idx) || hex_count(sim) < 2 {
            return;
        }
        let dur = sim.mod_duration(idx, BURST_KEY);
        if dur == 0 {
            return;
        }
        if sim.mod_active(idx, HEX_BURST_ICD_KEY) {
            return;
        }
        sim.add_status(idx, HEX_BURST_ICD_KEY, 6, true);
        sim.add_status(idx, BURST_KEY, dur + 60, false);
        let t = sim.ivar(idx, "venti_q_absorb_bonus_ticks") + 3;
        sim.set_var(idx, "venti_q_absorb_bonus_ticks", t as f64);
        // Go IncreaseActionCooldown(Burst, 0.5*60): extend the recovering charge.
        sim.reduce_action_cooldown(idx, Action::Burst, -30);
        let ext = sim.ivar(idx, "venti_hex_burst_ext") + 1;
        sim.set_var(idx, "venti_hex_burst_ext", ext as f64);
    }))
}

// C2: each normal hit has a 25% chance to re-arm the next skill tap's 3x damage (hexerei
// normals register this callback, Go `c2NaCB`).
fn c2_na_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if sim.rng.float64() > 0.25 {
            return;
        }
        sim.add_status(idx, C2_BUFF_KEY, 15 * 60, true);
    }))
}

fn burst_ticks(
    sim: &mut Sim,
    idx: usize,
    src: i32,
    ai: AttackInfo,
    snap: Snapshot,
    ap: AttackPattern,
    cb: Option<AttackCallback>,
) {
    if sim.ivar(idx, "venti_q_src") != src {
        return;
    }
    if !sim.mod_active(idx, BURST_KEY) {
        return;
    }
    let cbs = cb.clone().into_iter().collect();
    sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), 0, cbs);
    // subsequent ticks recompute the mult with the current hexerei swirl buff
    let mut ai = ai;
    let talent = char_talent(sim, idx, 2);
    ai.mult = T::BURSTDOT[talent] * hexerei_burst_buff(sim, idx);
    sim.add_task(
        Box::new(move |sim| burst_ticks(sim, idx, src, ai, snap, ap, cb)),
        24,
    );
}

fn burst_absorbed_ticks(
    sim: &mut Sim,
    idx: usize,
    ai_abs: AttackInfo,
    snap: Snapshot,
    ap: AttackPattern,
    cb: Option<AttackCallback>,
    count: i32,
) {
    sim.queue_attack_with_snap(ai_abs.clone(), snap.clone(), ap.clone(), 0, cb.clone().into_iter().collect());
    let bonus = sim.ivar(idx, "venti_q_absorb_bonus_ticks");
    if count + bonus <= 0 {
        return;
    }
    sim.add_task(
        Box::new(move |sim| burst_absorbed_ticks(sim, idx, ai_abs, snap, ap, cb, count - 1)),
        24,
    );
}

fn absorb_check_q(
    sim: &mut Sim,
    idx: usize,
    cons: i32,
    ai_abs: Rc<RefCell<AttackInfo>>,
    snap_abs: Snapshot,
    qpos: Point,
    check_pat: AttackPattern,
    count: i32,
    maxcount: i32,
) {
    if count == maxcount {
        return;
    }
    let ele = sim.absorb_check(idx, &check_pat, &[Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo]);
    if ele != Element::NoElement {
        sim.set_var(idx, "venti_q_absorb", ele_num(ele));
        let mut ai = ai_abs.borrow().clone();
        ai.element = ele;
        ai.icd_tag = match ele {
            Element::Pyro => icd_tag::ELEMENTAL_BURST_PYRO,
            Element::Hydro => icd_tag::ELEMENTAL_BURST_HYDRO,
            Element::Electro => icd_tag::ELEMENTAL_BURST_ELECTRO,
            _ => icd_tag::ELEMENTAL_BURST_CRYO,
        };
        let cb = c6_cb(cons, ele);
        let ap = AttackPattern::new_circle(qpos, 6.0, default_direction(), 360.0);
        sim.add_task(
            Box::new(move |sim| burst_absorbed_ticks(sim, idx, ai, snap_abs, ap, cb, 15)),
            0,
        );
        return;
    }
    sim.add_task(
        Box::new(move |sim| {
            absorb_check_q(sim, idx, cons, ai_abs, snap_abs, qpos, check_pat, count + 1, maxcount)
        }),
        18,
    );
}

impl CharacterKit for VentiKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // Go `hexereiInit`: while the burst is up, a swirl by the active char grants the
        // active char +50% DMG for 4s and arms venti's 1.35x burst-tick buff. Go also
        // subscribes OnStellarSwirl; the core has no stellar-swirl event yet.
        if hexerei_on(sim, idx) && hex_count(sim) >= 2 {
            for evt in [EV_SWIRL_PYRO, EV_SWIRL_CRYO, EV_SWIRL_ELECTRO, EV_SWIRL_HYDRO] {
                sim.subscribe(evt, &format!("venti-hexerei-hook-{evt}"), move |sim, ev| {
                    let Event::Swirl { actor, .. } = ev else {
                        return;
                    };
                    if *actor != sim.active {
                        return;
                    }
                    if !sim.mod_active(idx, BURST_KEY) {
                        return;
                    }
                    sim.add_status(idx, HEX_ON_SWIRL_KEY, 4 * 60, true);
                    let active = sim.active;
                    let amount: AttackFn = Box::new(|_, _, _, _, _| {
                        let mut st = new_stats();
                        st[DMG_P] = 0.50;
                        Some(st)
                    });
                    sim.add_attack_mod(active, HEX_ON_SWIRL_BUFF_KEY, 4 * 60, true, amount);
                });
            }
        }
        if sim.chars[idx].cons >= 6 {
            // C6: +100% CD against targets under the C6 anemo RES shred.
            let amount: AttackFn = Box::new(move |sim, _ci, _info, target_key, is_enemy| {
                if !is_enemy {
                    return None;
                }
                let active = sim
                    .enemies
                    .iter()
                    .position(|en| en.key == target_key)
                    .map(|e| sim.enemies[e].mods.iter().any(|m| m.key == "venti-c6-anemo" && m.exp() > sim.f))
                    .unwrap_or(false);
                if !active {
                    return None;
                }
                let mut st = new_stats();
                st[CD] = 1.0;
                Some(st)
            });
            sim.add_attack_mod(idx, "venti-c6-cdmg", -1, false, amount);
        }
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
                let travel = params.get("travel").copied().unwrap_or(10);
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                // Go `hexereiNaBuff`: normals become Anemo Hurricane Arrows while the burst
                // is up in a 2+ Hexerei party.
                let hex =
                    hexerei_on(sim, idx) && hex_count(sim) >= 2 && sim.mod_active(idx, BURST_KEY);
                for (i, mults) in T::ATTACK[n].iter().enumerate() {
                    let mut ai =
                        AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Pierce;
                    ai.durability = 25.0;
                    ai.mult = mults[talent];
                    let mut ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                    if hex {
                        ai.abil = format!("Hurricane Arrow {n}");
                        ai.mult *= T::HURRICANEBONUS[talent];
                        ai.icd_tag = icd_tag::NORMAL_ATTACK;
                        ai.element = Element::Anemo;
                        ai.ignore_infusion = true;
                        // simulate piercing: box from the player through the target, 15 units long
                        let epos = sim.enemies[sim.primary_enemy_idx()].pos;
                        let dir = calc_direction(sim.player_pos, epos);
                        let dist = sim.player_pos.sub(epos).magnitude();
                        let center = calc_offset_point(epos, Point::new(0.0, -dist), dir);
                        ap = AttackPattern::new_box(center, 0.1, 15.0, dir);
                    }
                    let hm = ATTACK_HITMARKS[n][i];
                    let mut cbs = vec![hexerei_na_cb(idx)];
                    if hex {
                        cbs.push(c2_na_cb(idx));
                    }
                    sim.queue_attack(ai.clone(), ap, hm, hm + travel, cbs);
                    // C1 extra arrows only fire on Anemo (Hexerei) normals.
                    if ai.element == Element::Anemo && sim.chars[idx].cons >= 1 {
                        let mut c1 = ai;
                        c1.abil += " (C1)";
                        c1.mult *= 0.2;
                        let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                        for _ in 0..2 {
                            sim.queue_attack(c1.clone(), ap.clone(), hm, hm + travel, Vec::new());
                        }
                    }
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, ATTACK_LAST_HITMARKS[n]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = params.get("hold").copied().unwrap_or(1);
                if hold != 0 && hold != 1 {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                let travel = params.get("travel").copied().unwrap_or(10);
                let weakspot = params.get("weakspot").copied().unwrap_or(0);
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    "Fully-Charged Aimed Shot",
                    tag::EXTRA,
                    Element::Anemo,
                );
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::VENTI;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::FULLAIM[talent];
                ai.hit_weak_point = weakspot == 1;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;
                if hold < 1 {
                    ai.abil = "Aimed Shot".to_string();
                    ai.element = Element::Physical;
                    ai.mult = T::AIM[talent];
                }
                let hm = AIMED_HITMARKS[hold as usize];
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                sim.queue_attack(ai.clone(), ap.clone(), hm, hm + travel, Vec::new());
                // C1: two extra arrows at 1/3 damage per aimed shot.
                if sim.chars[idx].cons >= 1 {
                    let mut c1 = ai;
                    c1.abil += " (C1)";
                    c1.mult /= 3.0;
                    for _ in 0..2 {
                        sim.queue_attack(c1.clone(), ap.clone(), hm, hm + travel, Vec::new());
                    }
                }
                Ok(ActionInfo::abil(AIMED_FRAMES[hold as usize], hm, AnimState::Aim))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let cons = sim.chars[idx].cons;
                let mut cd = 360;
                let mut cdstart = 21;
                let mut hitmark = 51;
                let mut count = 3.0;
                let mut ai = AttackInfo::new(idx, "Skyward Sonnett (Press)", tag::ELEMENTAL_ART, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 50.0;
                ai.mult = T::SKILLPRESS[talent];
                let short_hold = params.get("short_hold").copied().unwrap_or(0) != 0;
                let mut act = if short_hold {
                    ActionInfo::abil(SKILL_SHORT_HOLD_FRAMES, SKILL_SHORT_HOLD_FRAMES[DASH], AnimState::Skill)
                } else {
                    ActionInfo::abil(SKILL_PRESS_FRAMES, SKILL_PRESS_FRAMES[DASH], AnimState::Skill)
                };
                let on_player = params.get("hold").copied().unwrap_or(0) != 0;
                if on_player {
                    cd = 900;
                    cdstart = 34;
                    hitmark = 74;
                    count = 4.0;
                    ai.mult = T::SKILLHOLD[talent];
                    ai.abil = "Skyward Sonnett (Hold)".to_string();
                    act = ActionInfo::abil(
                        SKILL_HOLD_FRAMES,
                        SKILL_HOLD_FRAMES[HIGH_PLUNGE],
                        AnimState::Skill,
                    );
                } else {
                    ai.mult *= c2_on_skill_tap(sim, idx);
                }
                c4_on_skill_burst(sim, idx);
                let ap = if on_player {
                    sim.pat_circle_on_player(None, 6.0)
                } else {
                    sim.pat_circle_on_enemy(sim.primary_enemy_idx(), 3.0)
                };
                let mut cbs = Vec::new();
                if let Some(cb) = c2_skill_cb(cons) {
                    cbs.push(cb);
                }
                cbs.push(particle_cb(idx, count));
                sim.queue_attack(ai, ap, 0, hitmark, cbs);
                sim.set_cd_with_delay(idx, Action::Skill, cd, cdstart);
                Ok(act)
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let cons = sim.chars[idx].cons;
                // reset the absorb state
                sim.set_var(idx, "venti_q_absorb", ele_num(Element::NoElement));
                sim.set_var(idx, "venti_q_absorb_bonus_ticks", 0.0);
                // Go: ensure the hex extension cap gets reset
                sim.set_var(idx, "venti_hex_burst_ext", 0.0);
                let qpos = calc_offset_point(sim.player_pos, Point::new(0.0, 5.0), sim.player_dir);
                let check_pat =
                    AttackPattern::new_box(qpos.add(Point::new(0.0, -1.0)), 2.5, 2.5, default_direction());

                let mut ai = AttackInfo::new(idx, "Wind's Grand Ode", tag::ELEMENTAL_BURST, Element::Anemo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST_ANEMO;
                ai.icd_group = icd_group::VENTI;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURSTDOT[talent];
                let ap = AttackPattern::new_circle(qpos, 4.0, default_direction(), 360.0);

                let mut ai_abs = ai.clone();
                ai_abs.abil = "Wind's Grand Ode (Absorbed)".to_string();
                ai_abs.mult = T::BURSTABSORBDOT[talent];
                ai_abs.element = Element::NoElement;
                let ai_abs = Rc::new(RefCell::new(ai_abs));

                // snapshot both attacks at frame 104, then start ticking at 106
                let anemo_cb = c6_cb(cons, Element::Anemo);
                let src = sim.f;
                sim.set_var(idx, "venti_q_src", src as f64);
                sim.add_task(
                    Box::new(move |sim| {
                        let mut ai = ai;
                        let snap = sim.make_snapshot(idx, &mut ai);
                        let mut ai_abs_v = ai_abs.borrow().clone();
                        let snap_abs = sim.make_snapshot(idx, &mut ai_abs_v);
                        sim.set_var(idx, "venti_q_absorb_bonus_ticks", 0.0);
                        c2_on_burst(sim, idx);
                        c4_on_skill_burst(sim, idx);
                        sim.add_task(
                            Box::new(move |sim| {
                                burst_ticks(sim, idx, src, ai, snap, ap, anemo_cb)
                            }),
                            2,
                        );
                        sim.add_task(
                            Box::new(move |sim| {
                                absorb_check_q(
                                    sim,
                                    idx,
                                    cons,
                                    ai_abs,
                                    snap_abs,
                                    qpos,
                                    check_pat,
                                    0,
                                    (480 - 24 * 4) / 18,
                                )
                            }),
                            106 + 24 * 3 - 104,
                        );
                    }),
                    104,
                );
                sim.add_task(
                    Box::new(move |sim| sim.add_status(idx, BURST_KEY, 8 * 60, false)),
                    93,
                );
                if sim.chars[idx].ascension >= 4 {
                    sim.add_task(
                        Box::new(move |sim| {
                            let absorbed = ele_from_num(sim.var(idx, "venti_q_absorb"));
                            a4(sim, idx, absorbed);
                        }),
                        480 + BURST_START,
                    );
                }
                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, 81);
                sim.consume_energy(idx, 84);
                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[SWAP],
                    AnimState::Burst,
                ))
            }
            Action::HighPlunge => {
                let last = &sim.last_action;
                if last.char_idx != idx
                    || last.kind != Action::Skill
                    || last.param.get("hold").copied().unwrap_or(0) != 0
                {
                    return Err("high_plunge should be preceded by hold skill".into());
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "High Plunge", tag::PLUNGE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::HIGHPLUNGE[talent];
                ai.ignore_infusion = true;
                let ap = sim.pat_circle_on_player(None, 3.5);
                sim.queue_attack(ai, ap, HIGH_PLUNGE_HITMARK, HIGH_PLUNGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(
                    HIGH_PLUNGE_FRAMES,
                    HIGH_PLUNGE_HITMARK,
                    AnimState::PlungeAttack,
                ))
            }
            other => make_ability(other),
        }
    }
}
