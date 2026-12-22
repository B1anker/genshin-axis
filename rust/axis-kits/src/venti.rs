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

const NORMAL_HIT_NUM: usize = 6;
const ATTACK_HITMARKS: [&[i32]; NORMAL_HIT_NUM] = [&[17, 27], &[19], &[28], &[15, 28], &[17], &[49]];
const ATTACK_FRAMES: [[i32; FRAMES_LEN]; NORMAL_HIT_NUM] = {
    let mut t = [[0; FRAMES_LEN]; NORMAL_HIT_NUM];
    t[0] = init_normal_cancel_slice(27, 30);
    t[1] = init_normal_cancel_slice(19, 38);
    t[2] = init_normal_cancel_slice(28, 33);
    t[3] = init_normal_cancel_slice(28, 31);
    t[4] = init_normal_cancel_slice(17, 22);
    t[5] = init_normal_cancel_slice(49, 98);
    t
};

const AIMED_HITMARKS: [i32; 2] = [15, 86];
const AIMED_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(23);
    t[0][DASH] = AIMED_HITMARKS[0];
    t[0][JUMP] = AIMED_HITMARKS[0];
    t[1] = init_abil_slice(94);
    t[1][DASH] = AIMED_HITMARKS[1];
    t[1][JUMP] = AIMED_HITMARKS[1];
    t
};

const HIGH_PLUNGE_HITMARK: i32 = 58;
const HIGH_PLUNGE_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(HIGH_PLUNGE_HITMARK);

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

const BURST_KEY: &str = "stormeye";
const BURST_START: i32 = 94;
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(95);
    t[JUMP] = 94;
    t[SWAP] = 93;
    t
};

const HEXEREI_BURST_ICD_KEY: &str = "hexerei-burst-icd";
const HEXEREI_ON_SWIRL_KEY: &str = "hexerei-on-swirl";
const HEXEREI_ON_SWIRL_BUFF_KEY: &str = "hexerei-on-swirl-buff";
const C2_BUFF_KEY: &str = "c2-skill-dmg";

const VAR_HEX_EXT: &str = "venti-hex-ext";
const VAR_Q_SRC: &str = "venti-q-src";
const VAR_Q_ABSORB: &str = "venti-q-absorb";
const VAR_Q_ABSORB_BONUS: &str = "venti-q-absorb-bonus";
const VAR_LAST_SKILL_HOLD: &str = "venti-last-skill-hold";

fn elem_to_code(e: Element) -> f64 {
    match e {
        Element::Pyro => 1.0,
        Element::Hydro => 2.0,
        Element::Electro => 3.0,
        Element::Cryo => 4.0,
        _ => 0.0,
    }
}

fn code_to_elem(c: i32) -> Element {
    match c {
        1 => Element::Pyro,
        2 => Element::Hydro,
        3 => Element::Electro,
        4 => Element::Cryo,
        _ => Element::NoElement,
    }
}

fn arrow_box_pat(sim: &Sim) -> AttackPattern {
    let ei = sim.primary_enemy_idx();
    let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
    let center = calc_offset_point(sim.enemies[ei].pos, Point::new(0.0, -0.5), dir);
    AttackPattern::new_box(center, 0.1, 1.0, dir)
}

fn hurricane_box_pat(sim: &Sim) -> AttackPattern {
    let ei = sim.primary_enemy_idx();
    let p_pos = sim.player_pos;
    let e_pos = sim.enemies[ei].pos;
    let dx = p_pos.x - e_pos.x;
    let dy = p_pos.y - e_pos.y;
    let dist = (dx * dx + dy * dy).sqrt();
    let dir = calc_direction(p_pos, e_pos);
    let center = calc_offset_point(e_pos, Point::new(0.0, -dist), dir);
    AttackPattern::new_box(center, 0.1, 15.0, dir)
}

fn absorb_check_at(sim: &Sim, pat: &AttackPattern) -> Element {
    for ele in [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo] {
        for e in 0..sim.enemies.len() {
            if !sim.attack_will_land_enemy(e, pat) {
                continue;
            }
            let en = &sim.enemies[e];
            // Go AuraContains counts Burning as Pyro and Frozen as Cryo.
            let hit = en.has_aura(ele)
                || (ele == Element::Pyro && en.aura_dura(mod_key::BURNING) > ZERO_DUR)
                || (ele == Element::Cryo && en.aura_dura(mod_key::FROZEN) > ZERO_DUR);
            if hit {
                return ele;
            }
        }
    }
    Element::NoElement
}

fn hexerei_active(sim: &Sim, idx: usize) -> bool {
    sim.chars[idx].is_hexerei && sim.get_hexerei_count() >= 2
}

fn hexerei_burst_buff(sim: &Sim, idx: usize) -> f64 {
    if !hexerei_active(sim, idx) || !sim.mod_active(idx, HEXEREI_ON_SWIRL_KEY) {
        return 1.0;
    }
    1.35
}

fn hexerei_init(sim: &mut Sim, idx: usize) {
    if !sim.chars[idx].is_hexerei {
        return;
    }
    // Subscribe unconditionally when Venti is Hexerei and check hexerei_count >= 2 at trigger time
    // so party init ordering does not affect registration.
    sim.subscribe(EV_REACTION, "venti-hexerei-hook-swirl", move |sim, ev| {
        let Event::Reaction { actor, reaction, .. } = ev else {
            return;
        };
        if !hexerei_active(sim, idx) {
            return;
        }
        if !matches!(
            reaction.as_str(),
            "swirl-pyro" | "swirl-cryo" | "stellar-swirl" | "swirl-electro" | "swirl-hydro"
        ) {
            return;
        }
        if *actor != sim.active {
            return;
        }
        if !sim.mod_active(idx, BURST_KEY) {
            return;
        }
        sim.add_status(idx, HEXEREI_ON_SWIRL_KEY, 4 * 60, true);
        let active = sim.active;
        sim.add_attack_mod(
            active,
            HEXEREI_ON_SWIRL_BUFF_KEY,
            4 * 60,
            true,
            Box::new(|_, _, _, _, _| {
                let mut st = new_stats();
                st[DMG_P] = 0.50;
                Some(st)
            }),
        );
    });
}

fn hexerei_na_buff(sim: &Sim, idx: usize, n: usize, mult: f64) -> (AttackInfo, AttackPattern, bool) {
    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.mult = mult;
    ai.durability = 25.0;

    let ap = arrow_box_pat(sim);
    if !hexerei_active(sim, idx) || !sim.mod_active(idx, BURST_KEY) {
        return (ai, ap, false);
    }

    let talent = char_talent(sim, idx, 0);
    ai.abil = format!("Hurricane Arrow {n}");
    ai.mult *= T::HURRICANEBONUS[talent];
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.element = Element::Anemo;
    ai.ignore_infusion = true;

    (ai, hurricane_box_pat(sim), true)
}

fn hexerei_na_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let ext = sim.ivar(idx, VAR_HEX_EXT);
        if ext >= 2 {
            return;
        }
        if !hexerei_active(sim, idx) {
            return;
        }
        let dur = sim.mod_duration(idx, BURST_KEY);
        if dur == 0 {
            return;
        }
        if sim.mod_active(idx, HEXEREI_BURST_ICD_KEY) {
            return;
        }
        sim.add_status(idx, HEXEREI_BURST_ICD_KEY, 6, true);
        sim.add_status(idx, BURST_KEY, dur + 60, false);
        let bonus = sim.ivar(idx, VAR_Q_ABSORB_BONUS) + 3;
        sim.set_var(idx, VAR_Q_ABSORB_BONUS, bonus as f64);

        sim.increase_action_cooldown(idx, Action::Burst, 30);
        sim.set_var(idx, VAR_HEX_EXT, (ext + 1) as f64);
    }))
}

fn c1_charge(sim: &mut Sim, idx: usize, mut ai: AttackInfo, hitmark: i32, travel: i32) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    ai.abil.push_str(" (C1)");
    ai.mult /= 3.0;
    for _ in 0..2 {
        let ap = arrow_box_pat(sim);
        sim.queue_attack(ai.clone(), ap, hitmark, hitmark + travel, Vec::new());
    }
}

fn c1_normal(sim: &mut Sim, idx: usize, mut ai: AttackInfo, hitmark: i32, travel: i32) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    ai.abil.push_str(" (C1)");
    ai.mult *= 0.2;
    for _ in 0..2 {
        let ap = arrow_box_pat(sim);
        sim.queue_attack(ai.clone(), ap, hitmark, hitmark + travel, Vec::new());
    }
}

fn c2_skill_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 || !cb.target_is_enemy {
            return;
        }
        let Some(ei) = sim.enemies.iter().position(|e| e.key == cb.target_key) else { return; };
        sim.add_enemy_resist_mod(ei, "venti-c2-anemo", Element::Anemo, -0.24, 600, true);
        sim.add_enemy_resist_mod(ei, "venti-c2-phys", Element::Physical, -0.24, 600, true);
    }))
}

fn c2_on_skill_tap(sim: &mut Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 2 || !sim.mod_active(idx, C2_BUFF_KEY) {
        return 1.0;
    }
    sim.delete_mod(idx, C2_BUFF_KEY);
    3.0
}

fn c2_on_burst(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    sim.add_status(idx, C2_BUFF_KEY, 15 * 60, true);
    sim.reset_action_cooldown(idx, Action::Skill);
}

fn c2_na_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 || !cb.target_is_enemy {
            return;
        }
        if sim.rng.float64() > 0.25 {
            return;
        }
        sim.add_status(idx, C2_BUFF_KEY, 15 * 60, true);
    }))
}

fn c4_on_skill_burst(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let amount: StatFn = Box::new(move |sim, _| {
            if ci != sim.active {
                return None;
            }
            let mut st = new_stats();
            st[ANEMO_P] = 0.25;
            Some(st)
        });
        sim.add_stat_mod(ci, "venti-c4", 600, true, ANEMO_P, false, amount, None);
    }
    let amount: StatFn = Box::new(|_, _| {
        let mut st = new_stats();
        st[ANEMO_P] = 0.25;
        Some(st)
    });
    sim.add_stat_mod(idx, "venti-c4", 600, true, ANEMO_P, false, amount, None);
}

fn c6_cb(sim: &Sim, idx: usize, ele: Element) -> Option<AttackCallback> {
    if sim.chars[idx].cons < 6 {
        return None;
    }
    let key = format!("venti-c6-{}", ele.name());
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let Some(ei) = sim.enemies.iter().position(|e| e.key == cb.target_key) else { return; };
        sim.add_enemy_resist_mod(ei, &key, ele, -0.20, 600, true);
    })))
}

fn c6_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    sim.add_attack_mod(
        idx,
        "venti-c6-cdmg",
        -1,
        false,
        Box::new(|sim, _ci, _info, target_key, is_enemy| {
            if !is_enemy {
                return None;
            }
            let en = sim.enemies.iter().find(|e| e.key == target_key)?;
            let active = en.mods.iter().any(|m| {
                m.key == "venti-c6-anemo"
                    && matches!(m.kind, EnemyModKind::Resist { .. })
                    && (m.exp() == -1 || m.exp() > sim.f)
            });
            if !active {
                return None;
            }
            let mut st = new_stats();
            st[CD] = 1.0;
            Some(st)
        }),
    );
}

fn make_particle_cb(idx: usize, count: f64) -> AttackCallback {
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

fn a4(sim: &mut Sim, idx: usize) {
    sim.add_energy(idx, "venti-a4", 15.0);
    let q_absorb = code_to_elem(sim.ivar(idx, VAR_Q_ABSORB));
    if q_absorb == Element::NoElement {
        return;
    }
    for ci in 0..sim.chars.len() {
        if sim.chars[ci].element == q_absorb {
            sim.add_energy(ci, "venti-a4", 15.0);
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn schedule_burst_ticks(
    sim: &mut Sim,
    idx: usize,
    src: i32,
    mut ai: AttackInfo,
    snap: Rc<RefCell<Option<Snapshot>>>,
    ap: AttackPattern,
    cb: Option<AttackCallback>,
    delay: i32,
) {
    sim.add_task(
        Box::new(move |sim| {
            if sim.ivar(idx, VAR_Q_SRC) != src {
                return;
            }
            if !sim.mod_active(idx, BURST_KEY) {
                return;
            }
            let Some(s) = snap.borrow().clone() else {
                return;
            };
            let cbs = cb.clone().into_iter().collect();
            sim.queue_attack_with_snap(ai.clone(), s, ap.clone(), 0, cbs);
            let talent = char_talent(sim, idx, 2);
            ai.mult = T::BURSTDOT[talent] * hexerei_burst_buff(sim, idx);
            schedule_burst_ticks(sim, idx, src, ai, snap, ap, cb, 24);
        }),
        delay,
    );
}

#[allow(clippy::too_many_arguments)]
fn schedule_burst_absorbed_ticks(
    sim: &mut Sim,
    idx: usize,
    count: i32,
    ai_absorb: Rc<RefCell<AttackInfo>>,
    snap_absorb: Rc<RefCell<Option<Snapshot>>>,
    ap: AttackPattern,
    cb: Option<AttackCallback>,
    delay: i32,
) {
    sim.add_task(
        Box::new(move |sim| {
            let Some(s) = snap_absorb.borrow().clone() else {
                return;
            };
            let a = ai_absorb.borrow().clone();
            let cbs = cb.clone().into_iter().collect();
            sim.queue_attack_with_snap(a, s, ap.clone(), 0, cbs);
            if count + sim.ivar(idx, VAR_Q_ABSORB_BONUS) <= 0 {
                ai_absorb.borrow_mut().element = Element::NoElement;
                return;
            }
            schedule_burst_absorbed_ticks(sim, idx, count - 1, ai_absorb, snap_absorb, ap, cb, 24);
        }),
        delay,
    );
}

#[allow(clippy::too_many_arguments)]
fn schedule_absorb_check_q(
    sim: &mut Sim,
    idx: usize,
    src: i32,
    count: i32,
    maxcount: i32,
    q_pos: Point,
    absorb_loc: AttackPattern,
    ai_absorb: Rc<RefCell<AttackInfo>>,
    snap_absorb: Rc<RefCell<Option<Snapshot>>>,
    delay: i32,
) {
    sim.add_task(
        Box::new(move |sim| {
            if count == maxcount {
                return;
            }
            let ele = absorb_check_at(sim, &absorb_loc);
            sim.set_var(idx, VAR_Q_ABSORB, elem_to_code(ele));
            if ele != Element::NoElement {
                {
                    let mut a = ai_absorb.borrow_mut();
                    a.element = ele;
                    a.icd_tag = match ele {
                        Element::Pyro => icd_tag::ELEMENTAL_BURST_PYRO,
                        Element::Hydro => icd_tag::ELEMENTAL_BURST_HYDRO,
                        Element::Electro => icd_tag::ELEMENTAL_BURST_ELECTRO,
                        Element::Cryo => icd_tag::ELEMENTAL_BURST_CRYO,
                        _ => a.icd_tag,
                    };
                }
                let cb = c6_cb(sim, idx, ele);
                let ap = pat_circle_on_pos(q_pos, 6.0);
                schedule_burst_absorbed_ticks(sim, idx, 15, ai_absorb, snap_absorb, ap, cb, 0);
                return;
            }
            schedule_absorb_check_q(
                sim,
                idx,
                src,
                count + 1,
                maxcount,
                q_pos,
                absorb_loc,
                ai_absorb,
                snap_absorb,
                18,
            );
        }),
        delay,
    );
}

impl CharacterKit for VentiKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hexerei = sim.chars[idx].params.get("hexerei").copied().unwrap_or(1);
        sim.chars[idx].is_hexerei = hexerei > 0;
        hexerei_init(sim, idx);
        c6_init(sim, idx);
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
                for (i, mult_row) in T::ATTACK[n].iter().enumerate() {
                    let (ai, ap, has_c2) = hexerei_na_buff(sim, idx, n, mult_row[talent]);
                    let hm = ATTACK_HITMARKS[n][i];
                    let mut cbs = vec![hexerei_na_cb(idx)];
                    if has_c2 {
                        cbs.push(c2_na_cb(idx));
                    }
                    let is_anemo = ai.element == Element::Anemo;
                    let ai_c1 = ai.clone();
                    sim.queue_attack(ai, ap, hm, hm + travel, cbs);
                    if is_anemo {
                        c1_normal(sim, idx, ai_c1, hm, travel);
                    }
                }
                let last_hm = ATTACK_HITMARKS[n][ATTACK_HITMARKS[n].len() - 1];
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last_hm);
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
                let mut ai = AttackInfo::new(idx, "Fully-Charged Aimed Shot", tag::EXTRA, Element::Anemo);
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
                let ap = arrow_box_pat(sim);
                let ai_c1 = ai.clone();
                sim.queue_attack(ai, ap, hm, hm + travel, Vec::new());
                c1_charge(sim, idx, ai_c1, hm, travel);
                Ok(ActionInfo::abil(AIMED_FRAMES[hold as usize], hm, AnimState::Aim))
            }
            Action::HighPlunge => {
                sim.airborne = AirborneSource::Grounded;
                let last_hold = sim.ivar(idx, VAR_LAST_SKILL_HOLD) != 0;
                if sim.last_action.char_idx != idx || sim.last_action.kind != Action::Skill || last_hold {
                    return Err("high_plunge should be preceded by hold skill".to_string());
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
                Ok(ActionInfo::abil(HIGH_PLUNGE_FRAMES, HIGH_PLUNGE_HITMARK, AnimState::PlungeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let short_hold = params.get("short_hold").copied().unwrap_or(0) != 0;
                let hold = params.get("hold").copied().unwrap_or(0) != 0;
                sim.set_var(idx, VAR_LAST_SKILL_HOLD, if hold { 1.0 } else { 0.0 });

                let mut ai = AttackInfo::new(idx, "Skyward Sonnett (Press)", tag::ELEMENTAL_ART, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 50.0;
                ai.mult = T::SKILLPRESS[talent];

                let mut act = ActionInfo::abil(SKILL_PRESS_FRAMES, SKILL_PRESS_FRAMES[DASH], AnimState::Skill);
                let mut cd = 360;
                let mut cdstart = 21;
                let mut hitmark = 51;
                let mut radius = 3.0;
                let mut on_player = false;
                let mut count = 3.0;

                if short_hold {
                    cdstart = 9;
                    hitmark = 39;
                    act = ActionInfo::abil(SKILL_SHORT_HOLD_FRAMES, SKILL_SHORT_HOLD_FRAMES[DASH], AnimState::Skill);
                }

                if hold {
                    cd = 900;
                    cdstart = 34;
                    hitmark = 74;
                    radius = 6.0;
                    on_player = true;
                    count = 4.0;
                    ai.mult = T::SKILLHOLD[talent];
                    ai.abil = "Skyward Sonnett (Hold)".to_string();
                    act = ActionInfo::abil(SKILL_HOLD_FRAMES, SKILL_HOLD_FRAMES[HIGH_PLUNGE], AnimState::Skill);
                } else {
                    ai.mult *= c2_on_skill_tap(sim, idx);
                }

                c4_on_skill_burst(sim, idx);
                let ap = if on_player {
                    sim.pat_circle_on_player(None, radius)
                } else {
                    pat_circle_on_primary(sim, None, radius)
                };
                sim.queue_attack(ai, ap, 0, hitmark, vec![c2_skill_cb(idx), make_particle_cb(idx, count)]);
                sim.set_cd_with_delay(idx, Action::Skill, cd, cdstart);
                Ok(act)
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                sim.set_var(idx, VAR_Q_ABSORB, 0.0);
                let q_pos = calc_offset_point(sim.player_pos, Point::new(0.0, 5.0), sim.player_dir);
                let abs_center = calc_offset_point(q_pos, Point::new(0.0, -1.0), default_direction());
                let absorb_loc = AttackPattern::new_box(abs_center, 2.5, 2.5, default_direction());

                let mut ai = AttackInfo::new(idx, "Wind's Grand Ode", tag::ELEMENTAL_BURST, Element::Anemo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST_ANEMO;
                ai.icd_group = icd_group::VENTI;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURSTDOT[talent];
                let ap = pat_circle_on_pos(q_pos, 4.0);

                let mut ai_abs = ai.clone();
                ai_abs.abil = "Wind's Grand Ode (Absorbed)".to_string();
                ai_abs.mult = T::BURSTABSORBDOT[talent];
                ai_abs.element = Element::NoElement;

                let ai_absorb_rc = Rc::new(RefCell::new(ai_abs));
                let snap_rc: Rc<RefCell<Option<Snapshot>>> = Rc::new(RefCell::new(None));
                let snap_absorb_rc: Rc<RefCell<Option<Snapshot>>> = Rc::new(RefCell::new(None));

                let mut ai_for_snap = ai.clone();
                let snap_rc_c = snap_rc.clone();
                let snap_absorb_rc_c = snap_absorb_rc.clone();
                let ai_absorb_rc_c = ai_absorb_rc.clone();
                sim.add_task(
                    Box::new(move |sim| {
                        let s = sim.make_snapshot(idx, &mut ai_for_snap);
                        *snap_rc_c.borrow_mut() = Some(s);
                        let sa = sim.make_snapshot(idx, &mut ai_absorb_rc_c.borrow_mut());
                        *snap_absorb_rc_c.borrow_mut() = Some(sa);
                        sim.set_var(idx, VAR_Q_ABSORB_BONUS, 0.0);
                        c2_on_burst(sim, idx);
                        c4_on_skill_burst(sim, idx);
                    }),
                    104,
                );

                let cb = c6_cb(sim, idx, Element::Anemo);
                let src = sim.f;
                sim.set_var(idx, VAR_Q_SRC, src as f64);
                schedule_burst_ticks(sim, idx, src, ai, snap_rc, ap, cb, 106);
                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_status(idx, BURST_KEY, 8 * 60, false);
                    }),
                    93,
                );

                schedule_absorb_check_q(
                    sim,
                    idx,
                    src,
                    0,
                    (480 - 24 * 4) / 18,
                    q_pos,
                    absorb_loc,
                    ai_absorb_rc,
                    snap_absorb_rc,
                    106 + 24 * 3,
                );

                sim.set_var(idx, VAR_HEX_EXT, 0.0);

                if sim.chars[idx].ascension >= 4 {
                    sim.add_task(Box::new(move |sim| a4(sim, idx)), 480 + BURST_START);
                }

                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, 81);
                sim.consume_energy(idx, 84);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
