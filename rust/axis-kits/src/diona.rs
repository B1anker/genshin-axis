use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_core::stellar::{POLESTAR_FIELD_KEY, RADIANCE_SWIRL_KEY};
use axis_data::talents::diona as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct DionaKit;

const NORMAL_HIT_NUM: usize = 5;
const ATTACK_HITMARKS: [i32; NORMAL_HIT_NUM] = [19, 11, 21, 10, 38];
const ATTACK_FRAMES: [[i32; FRAMES_LEN]; NORMAL_HIT_NUM] = {
    let mut t = [[0; FRAMES_LEN]; NORMAL_HIT_NUM];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 30);
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 21);
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 44);
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 21);
    t[4] = init_normal_cancel_slice(ATTACK_HITMARKS[4], 73);
    t
};

const AIMED_HITMARKS: [i32; 2] = [15, 86];
const AIMED_C4_HITMARK: i32 = 50;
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
const AIMED_C4_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(58);
    f[DASH] = AIMED_C4_HITMARK;
    f[JUMP] = AIMED_C4_HITMARK;
    f
};

const SKILL_PRESS_HITMARK: i32 = 5;
const SKILL_HOLD_HITMARK: i32 = 29;
const SKILL_PRESS_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(34);
    f[ATTACK] = 33;
    f[BURST] = 33;
    f[DASH] = 11;
    f[JUMP] = 11;
    f[SWAP] = 16;
    f
};
const SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(49);
    f[ATTACK] = 36;
    f[BURST] = 37;
    f[DASH] = 31;
    f[JUMP] = 31;
    f[SWAP] = SKILL_HOLD_HITMARK;
    f
};

const BURST_START: i32 = 58;
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(64);
    f[DASH] = 43;
    f[JUMP] = 44;
    f[SWAP] = 41;
    f
};

const REVELATION_SKILL_KEY: &str = "diona-revelation-skill";
const REVELATION_KEY: &str = "diona-revelation";
const REVELATION_ICD_KEY: &str = "diona-revelation-icd";

const VAR_SHIELD_SRC: &str = "diona_shield_src";
const VAR_BURST_AREA_SET: &str = "diona_burst_area_set";
const VAR_BURST_AREA_X: &str = "diona_burst_area_x";
const VAR_BURST_AREA_Y: &str = "diona_burst_area_y";

#[derive(Clone, Copy, PartialEq, Eq)]
enum RadianceState {
    None,
    StellarConduct,
    StellarSwirl,
}

fn is_revelation(sim: &Sim, idx: usize) -> bool {
    sim.chars[idx].params.get("revelation").copied().unwrap_or(1) > 0
}

fn get_radiance(sim: &Sim, idx: usize) -> RadianceState {
    if !is_revelation(sim, idx) {
        return RadianceState::None;
    }
    if sim.mod_active(idx, POLESTAR_FIELD_KEY) {
        return RadianceState::StellarConduct;
    }
    if sim.mod_active(idx, RADIANCE_SWIRL_KEY) {
        return RadianceState::StellarSwirl;
    }
    RadianceState::None
}

fn dynamic_normal_attack_info(
    idx: usize,
    table: &'static [[i32; FRAMES_LEN]],
    row: usize,
    hitmark: i32,
) -> ActionInfo {
    ActionInfo {
        frames: Frames::Dynamic(Rc::new(move |sim, next| {
            atk_spd_adjust(table[row][next.index()], sim.stat(idx, ATK_SPD))
        })),
        animation_length: table[row][INVALID],
        can_queue_after: hitmark,
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        paused_char: None,
    }
}

fn arrow_box_pat(sim: &Sim) -> AttackPattern {
    let ei = sim.primary_enemy_idx();
    let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
    let center = calc_offset_point(sim.enemies[ei].pos, Point::new(0.0, -0.5), dir);
    AttackPattern::new_box(center, 0.1, 1.0, dir)
}

fn burst_buff_area(sim: &Sim, idx: usize) -> Option<AttackPattern> {
    if sim.ivar(idx, VAR_BURST_AREA_SET) == 0 {
        return None;
    }
    let pos = Point::new(sim.var(idx, VAR_BURST_AREA_X), sim.var(idx, VAR_BURST_AREA_Y));
    Some(AttackPattern::new_circle(pos, 7.0, default_direction(), 360.0))
}

fn make_particle_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        if sim.rng.float64() < 0.8 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("diona", 1.0, Element::Cryo, delay);
        }
    }))
}

fn paws_pew_pew(sim: &mut Sim, idx: usize, f: i32, travel: i32, paw_count: i32) {
    let bonus = if paw_count == 5 { 1.75 } else { 1.0 };
    let talent = char_talent(sim, idx, 1);
    let mut shd_hp = (T::PAWSHIELDPER[talent] * sim.char_max_hp(idx) + T::PAWSHIELDFLAT[talent]) * bonus;
    if sim.chars[idx].cons >= 2 {
        shd_hp *= 1.15;
    }
    let skill_src = sim.f;

    let mut ai = AttackInfo::new(idx, "Icy Paw", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = T::PAW[talent];

    for i in 0..paw_count {
        let done = Rc::new(Cell::new(false));
        let paw_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
            if done.get() {
                return;
            }
            done.set(true);

            let dur = (T::PAWDUR[char_talent(sim, idx, 1)] * 60.0) as i32;
            let mut shd = if let Some(exist) = sim.shield_of_type(shield_type::DIONA_SKILL).cloned() {
                let mut s = exist;
                if sim.ivar(idx, VAR_SHIELD_SRC) != skill_src {
                    s.hp = shd_hp;
                    sim.set_var(idx, VAR_SHIELD_SRC, skill_src as f64);
                    s.expiry += dur;
                }
                s.expiry += dur;
                s
            } else {
                sim.set_var(idx, VAR_SHIELD_SRC, skill_src as f64);
                Shield {
                    key: "Icy Paws (Shield)".to_string(),
                    target: -1,
                    owner: idx,
                    typ: shield_type::DIONA_SKILL,
                    hp: shd_hp,
                    expiry: sim.f + dur,
                    ele: Element::Cryo,
                    em_bonus: 0.0,
                }
            };

            let max_dur = sim.f + dur * 5;
            if shd.expiry > max_dur {
                shd.expiry = max_dur;
            }
            sim.add_typed_shield(shd);
        }));

        let pat = sim.pat_circle_player_to_primary(0.5);
        sim.queue_attack(
            ai.clone(),
            pat,
            0,
            travel + f - 5 + i,
            vec![paw_cb, make_particle_cb(idx)],
        );
    }
}

fn revelation_on_skill(sim: &mut Sim, idx: usize) {
    if !is_revelation(sim, idx) {
        return;
    }
    sim.add_status(idx, REVELATION_SKILL_KEY, 20 * 60, true);
}

fn trigger_revelation_paws(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, REVELATION_SKILL_KEY) {
        return;
    }
    if sim.mod_active(idx, REVELATION_ICD_KEY) {
        return;
    }
    sim.add_status(idx, REVELATION_ICD_KEY, (3.5 * 60.0) as i32, true);

    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Icy Paw (Revelation)", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = T::PAW[talent];

    for i in 0..3 {
        let pat = sim.pat_circle_player_to_primary(0.5);
        sim.queue_attack(ai.clone(), pat, 0, 5 + i, Vec::new());
    }
}

fn run_c6_ticks(sim: &mut Sim, idx: usize, buff_area: AttackPattern) {
    for i in (30..=750).step_by(30) {
        let area = buff_area.clone();
        sim.add_task(
            Box::new(move |sim| {
                if !sim.player_in_shape(&area) {
                    return;
                }
                let active = sim.active;
                if sim.chars[active].hp_ratio > 0.5 {
                    let amount: StatFn = Box::new(|_, _| {
                        let mut st = new_stats();
                        st[EM] = 200.0;
                        Some(st)
                    });
                    sim.add_stat_mod(active, "diona-c6", 120, true, EM, false, amount, None);
                } else {
                    let key = format!("c6bonus-{}", sim.chars[active].key);
                    let exp = sim.f + 120;
                    sim.chars[idx].tags.insert(key, exp);
                }

                match get_radiance(sim, idx) {
                    RadianceState::StellarConduct => {
                        sim.add_react_bonus_mod(
                            active,
                            "diona-revelation-c6-ssc",
                            120,
                            true,
                            Box::new(|_, _, ai| {
                                if matches!(
                                    ai.attack_tag,
                                    tag::DIRECT_STELLAR_CONDUCT | tag::SUPERCONDUCT_DAMAGE
                                ) {
                                    0.4
                                } else {
                                    0.0
                                }
                            }),
                        );
                    }
                    RadianceState::StellarSwirl => {
                        sim.add_react_bonus_mod(
                            active,
                            "diona-revelation-c6-ssw",
                            120,
                            true,
                            Box::new(|_, _, ai| {
                                if matches!(
                                    ai.attack_tag,
                                    tag::DIRECT_STELLAR_SWIRL
                                        | tag::REACTION_STELLAR_SWIRL
                                        | tag::SWIRL_CRYO
                                ) {
                                    0.4
                                } else {
                                    0.0
                                }
                            }),
                        );
                    }
                    RadianceState::None => {}
                }
            }),
            i,
        );
    }
}

impl CharacterKit for DionaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, VAR_SHIELD_SRC, -1.0);

        // Revelation hooks
        if is_revelation(sim, idx) {
            sim.subscribe(EV_STELLAR_SWIRL, REVELATION_KEY, move |sim, _ev| {
                trigger_revelation_paws(sim, idx);
            });
            sim.subscribe(EV_SUPERCONDUCT, REVELATION_KEY, move |sim, _ev| {
                trigger_revelation_paws(sim, idx);
            });
            sim.subscribe(EV_STELLAR_CONDUCT, REVELATION_KEY, move |sim, _ev| {
                trigger_revelation_paws(sim, idx);
            });
            sim.subscribe(EV_REACTION, REVELATION_KEY, move |sim, ev| {
                if let Event::Reaction { reaction, .. } = ev {
                    if reaction == "swirl-cryo" {
                        trigger_revelation_paws(sim, idx);
                    }
                }
            });
        }

        // A1: Characters shielded by Icy Paws have Stamina Consumption decreased by 10%.
        if sim.chars[idx].ascension >= 1 {
            let has_shield = Rc::new(Cell::new(false));
            let hs_add = has_shield.clone();
            sim.subscribe(EV_SHIELDED, "diona-a1-shield-add", move |_sim, ev| {
                if let Event::Shielded { typ, .. } = ev {
                    if *typ == shield_type::DIONA_SKILL {
                        hs_add.set(true);
                    }
                }
            });
            let hs_brk = has_shield.clone();
            sim.subscribe(EV_SHIELD_BREAK, "diona-a1-shield-break", move |_sim, ev| {
                if let Event::ShieldBreak { typ } = ev {
                    if *typ == shield_type::DIONA_SKILL {
                        hs_brk.set(false);
                    }
                }
            });
            sim.add_stam_percent_mod("diona-a1", -1, Box::new(move |_, _| {
                if has_shield.get() {
                    (-0.1, false)
                } else {
                    (0.0, false)
                }
            }));
        }

        // C2: Increases Icy Paws' DMG by 15%.
        if sim.chars[idx].cons >= 2 {
            sim.add_attack_mod(
                idx,
                "diona-c2",
                -1,
                false,
                Box::new(|_, _, ai, _, _| {
                    if ai.attack_tag == tag::ELEMENTAL_ART {
                        let mut st = new_stats();
                        st[DMG_P] = 0.15;
                        Some(st)
                    } else {
                        None
                    }
                }),
            );
        }

        // C6 Revelation: +25% HP%.
        if sim.chars[idx].cons >= 6 && is_revelation(sim, idx) {
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[HPP] = 0.25;
                Some(st)
            });
            sim.add_stat_mod(idx, "diona-c6-revelation", -1, false, HPP, false, amount, None);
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
                let travel = *params.get("travel").unwrap_or(&10);
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);

                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Physical,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::AUTO[n][talent];

                let hm = ATTACK_HITMARKS[n];
                let pat = arrow_box_pat(sim);
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());

                let info = dynamic_normal_attack_info(idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = *params.get("hold").unwrap_or(&1);
                if hold != 0 && hold != 1 {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                let travel = *params.get("travel").unwrap_or(&10);
                let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
                let talent = char_talent(sim, idx, 0);

                let mut ai = AttackInfo::new(
                    idx,
                    if hold < 1 {
                        "Aimed Shot"
                    } else {
                        "Fully-Charged Aimed Shot"
                    },
                    tag::EXTRA,
                    if hold < 1 {
                        Element::Physical
                    } else {
                        Element::Cryo
                    },
                );
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = if hold < 1 {
                    T::AIM[talent]
                } else {
                    T::FULLAIM[talent]
                };
                ai.hit_weak_point = weakspot;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;

                let in_c4_area = burst_buff_area(sim, idx)
                    .map(|area| sim.player_in_shape(&area))
                    .unwrap_or(false);
                let info = if sim.chars[idx].cons >= 4
                    && sim.core_status_duration("diona-q") > 0
                    && in_c4_area
                    && hold == 1
                {
                    ai.abil.push_str(" (C4)");
                    ActionInfo::abil(AIMED_C4_FRAMES, AIMED_C4_HITMARK, AnimState::Aim)
                } else {
                    let hi = hold as usize;
                    ActionInfo::abil(AIMED_FRAMES[hi], AIMED_HITMARKS[hi], AnimState::Aim)
                };

                let cqa = info.can_queue_after;
                let pat = arrow_box_pat(sim);
                sim.queue_attack(ai, pat, cqa, cqa + travel, Vec::new());
                Ok(info)
            }
            Action::Skill => {
                let travel = *params.get("travel").unwrap_or(&10);
                if params.get("hold").copied().unwrap_or(0) == 1 {
                    paws_pew_pew(sim, idx, SKILL_HOLD_HITMARK, travel, 5);
                    sim.set_cd_with_delay(idx, Action::Skill, 900, SKILL_HOLD_HITMARK);
                    revelation_on_skill(sim, idx);
                    Ok(ActionInfo::abil(
                        SKILL_HOLD_FRAMES,
                        SKILL_HOLD_HITMARK,
                        AnimState::Skill,
                    ))
                } else {
                    paws_pew_pew(sim, idx, SKILL_PRESS_HITMARK, travel, 2);
                    sim.set_cd_with_delay(idx, Action::Skill, 360, SKILL_PRESS_HITMARK);
                    revelation_on_skill(sim, idx);
                    Ok(ActionInfo::abil(
                        SKILL_PRESS_FRAMES,
                        SKILL_PRESS_FRAMES[JUMP],
                        AnimState::Skill,
                    ))
                }
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "Signature Mix (Initial)",
                    tag::ELEMENTAL_BURST,
                    Element::Cryo,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];

                let pat_init = sim.pat_circle_player_to_primary(3.0);
                sim.queue_attack(ai.clone(), pat_init, 0, BURST_START, Vec::new());

                ai.abil = "Signature Mix (Tick)".to_string();
                ai.mult = T::BURSTDOT[talent];
                let ap = sim.pat_circle_player_to_primary(6.5);
                let ap_center = sim.enemies[sim.primary_enemy_idx()].pos;

                let snap = snap_for(sim, idx, &mut ai);
                let hpplus = snap.stats[HEAL];
                let heal = T::BURSTHEALPER[talent] * sim.char_max_hp(idx) + T::BURSTHEALFLAT[talent];

                sim.set_var(idx, VAR_BURST_AREA_SET, 1.0);
                sim.set_var(idx, VAR_BURST_AREA_X, ap_center.x);
                sim.set_var(idx, VAR_BURST_AREA_Y, ap_center.y);
                let buff_area = AttackPattern::new_circle(ap_center, 7.0, default_direction(), 360.0);

                sim.add_core_status("diona-q", 750 + BURST_START);

                let has_c6 = sim.chars[idx].cons >= 6;
                sim.add_task(
                    Box::new(move |sim| {
                        for i in 0..6 {
                            let ai_c = ai.clone();
                            let snap_c = snap.clone();
                            let ap_c = ap.clone();
                            let area_c = buff_area.clone();
                            sim.add_task(
                                Box::new(move |sim| {
                                    sim.queue_attack_with_snap(ai_c, snap_c, ap_c, 0, Vec::new());
                                    if !sim.player_in_shape(&area_c) {
                                        return;
                                    }
                                    let target = sim.active;
                                    sim.heal(idx, target, "Drunken Mist", heal, hpplus);
                                }),
                                120 + i * 120,
                            );
                        }
                        if has_c6 {
                            run_c6_ticks(sim, idx, buff_area);
                        }
                    }),
                    BURST_START,
                );

                if sim.chars[idx].cons >= 1 {
                    sim.add_task(
                        Box::new(move |sim| sim.add_energy(idx, "diona-c1", 15.0)),
                        BURST_START + 750,
                    );
                }

                sim.set_cd_with_delay(idx, Action::Burst, 1200, 41);
                sim.consume_energy(idx, 43);

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[SWAP],
                    AnimState::Burst,
                ))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
