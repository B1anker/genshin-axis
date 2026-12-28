use axis_data::talents::varesa as T;

use axis_core::trace::BurstState;
use crate::kit::*;

pub struct VaresaKit;

const ATTACK_HITMARKS: [i32; 3] = [23, 7, 33];
const ATTACK_CQA: [i32; 3] = [23, 7, 32];
const FIERY_ATTACK_HITMARKS: [i32; 3] = [17, 29, 37];
const FIERY_ATTACK_CQA: [i32; 3] = [17, 25, 37];
const CHARGE_HITMARK: i32 = 69;
const FAST_CHARGE_HITMARK: i32 = 11;
const FAST_CHARGED_FRAME: i32 = 57;
const FAST_FIERY_CHARGED_FRAME: i32 = 58;
const SKILL_HITMARK: i32 = 5;
const FIERY_SKILL_HITMARK: i32 = 2;
const COLLISION_HM: i32 = 31;
const BURST_HM: i32 = 88;
const KABLAM_HM: i32 = 42;
const KABLAM_COST: f64 = 30.0;
const APEX_DURATION: i32 = 140;

const SKILL_STATUS: &str = "follow-up";
const APEX_STATE: &str = "apex-drive";
const A1_STATUS: &str = "rainbow-crash";
const C4_STATUS: &str = "diligent-refinement";
const KABLAM_ABIL: &str = "Volcano Kablam";

fn attack_table() -> [[i32; FRAMES_LEN]; 3] {
    let mut t = [
        init_normal_cancel_slice(ATTACK_HITMARKS[0], 49),
        init_normal_cancel_slice(ATTACK_HITMARKS[1], 30),
        init_normal_cancel_slice(ATTACK_HITMARKS[2], 59),
    ];
    t[0][ATTACK] = 33;
    t[0][CHARGE] = 23;
    t[1][CHARGE] = 17;
    t[1][WALK] = 28;
    t[2][ATTACK] = 45;
    t[2][CHARGE] = 32;
    t
}

fn fiery_attack_table() -> [[i32; FRAMES_LEN]; 3] {
    let mut t = [
        init_normal_cancel_slice(FIERY_ATTACK_HITMARKS[0], 39),
        init_normal_cancel_slice(FIERY_ATTACK_HITMARKS[1], 47),
        init_normal_cancel_slice(FIERY_ATTACK_HITMARKS[2], 63),
    ];
    t[0][ATTACK] = 29;
    t[0][CHARGE] = 31;
    t[1][ATTACK] = 39;
    t[1][CHARGE] = 25;
    t[2][CHARGE] = 37;
    t
}

fn clear_nightsoul(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "varesa_free_skill", 0.0);
    sim.ns_exit_blessing(idx);
}

fn clear_nightsoul_cb(sim: &mut Sim, idx: usize, next: AnimState) {
    if next == AnimState::Burst {
        return;
    }
    if sim.ivar(idx, "varesa_exit_ns") != 0 {
        clear_nightsoul(sim, idx);
        sim.set_var(idx, "varesa_exit_ns", 0.0);
    }
}

fn gen_plunge_ns(sim: &mut Sim, idx: usize) {
    sim.ns_generate(idx, 25.0);
    if !sim.ns_has_blessing(idx) && sim.ns_points(idx) == sim.chars[idx].nightsoul_max {
        let pts = sim.ns_points(idx);
        sim.ns_enter_timed(idx, pts, 15 * 60, Some(Box::new(move |s| clear_nightsoul(s, idx))));
        sim.set_var(idx, "varesa_free_skill", 1.0);
    }
}

fn update_a1_bonus(sim: &mut Sim, idx: usize, src: i32) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, "varesa_a1_src") != src {
                return;
            }
            let atk = s.char_total_atk(idx);
            s.set_var(idx, "varesa_a1_atk", atk);
            update_a1_bonus(s, idx, src);
        }),
        6,
    );
}

fn a1_plunge_bonus(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 1 || !sim.mod_active(idx, A1_STATUS) {
        return 0.0;
    }
    let mult = if sim.chars[idx].cons >= 1 || sim.ns_has_blessing(idx) { 1.8 } else { 0.5 };
    mult * sim.var(idx, "varesa_a1_atk")
}

fn c4_flat_bonus(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 4 || !sim.mod_active(idx, C4_STATUS) {
        return 0.0;
    }
    (sim.char_total_atk(idx) * 5.0).min(20000.0)
}

fn a1_cancel_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if cb.target_is_enemy && sim.chars[idx].ascension >= 1 {
            sim.delete_mod(idx, A1_STATUS);
        }
    }))
}

fn c2_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 || !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        sim.add_energy(idx, "varesa-c2", 11.5);
    }))
}

fn c4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if cb.target_is_enemy && sim.chars[idx].cons >= 4 {
            sim.delete_mod(idx, C4_STATUS);
        }
    }))
}

fn get_apex_drive(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 && !sim.ns_has_blessing(idx) {
        return;
    }
    sim.add_status(idx, APEX_STATE, APEX_DURATION, true);
    if sim.chars[idx].cons >= 6 {
        sim.add_energy(idx, "varesa-c6", 30.0);
    }
}

fn do_charge(sim: &mut Sim, idx: usize) -> ActionInfo {
    clear_nightsoul_cb(sim, idx, AnimState::ChargeAttack);
    let fiery = sim.ns_has_blessing(idx);
    let t = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(
        idx,
        if fiery { "Fiery Passion Charged Attack" } else { "Charged Attack" },
        tag::EXTRA,
        Element::Electro,
    )
    .with_nightsoul();
    ai.poise_dmg = if fiery { 120.0 } else { 80.0 };
    ai.icd_tag = icd_tag::VARESA_COMBAT_CYCLE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.durability = 25.0;
    ai.mult = if fiery { T::FIERYCHARGED[t] } else { T::CHARGED[t] };
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = 0.03 * 60.0;
    ai.can_be_defense_halted = true;

    let mut fr = if fiery {
        let mut f = init_abil_slice(143);
        f[ATTACK] = 142;
        f[SKILL] = 141;
        f[BURST] = 141;
        f[DASH] = 142;
        f[WALK] = 141;
        f[SWAP] = 138;
        f[HIGH_PLUNGE] = 81;
        f
    } else {
        let mut f = init_abil_slice(143);
        f[ATTACK] = 142;
        f[CHARGE] = 141;
        f[SKILL] = 142;
        f[WALK] = 142;
        f[SWAP] = 139;
        f[HIGH_PLUNGE] = 77;
        f
    };

    let mut hm = CHARGE_HITMARK;
    if sim.mod_active(idx, SKILL_STATUS) {
        ai.abil.push_str(" (Follow-Up Strike)");
        hm = FAST_CHARGE_HITMARK;
        fr[HIGH_PLUNGE] -= if fiery { FAST_FIERY_CHARGED_FRAME } else { FAST_CHARGED_FRAME };
        sim.delete_mod(idx, SKILL_STATUS);
    }

    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 0.7)), 3.5);
    sim.queue_attack(ai, pat, hm, hm, Vec::new());
    ActionInfo::abil(fr, hm, AnimState::ChargeAttack)
}

static HIGH: [i32; FRAMES_LEN] =
    abil_frames(72, [(ATTACK, 40), (CHARGE, 47), (SKILL, 40), (BURST, 40), (DASH, 40), (JUMP, 51), (SWAP, 37)]);
static FIERY_HIGH: [i32; FRAMES_LEN] =
    abil_frames(90, [(ATTACK, 47), (CHARGE, 46), (SKILL, 47), (BURST, 47), (DASH, 40), (JUMP, 79), (SWAP, 45)]);
// After Xianyun's jump.
static XY_LOW: [i32; FRAMES_LEN] =
    abil_frames(75, [(ATTACK, 40), (CHARGE, 39), (SKILL, 39), (BURST, 39), (DASH, 37), (JUMP, 50), (SWAP, 38)]);
static XY_HIGH: [i32; FRAMES_LEN] =
    abil_frames(77, [(ATTACK, 39), (CHARGE, 40), (SKILL, 39), (BURST, 39), (DASH, 38), (JUMP, 49), (SWAP, 39)]);
static XY_FIERY_LOW: [i32; FRAMES_LEN] =
    abil_frames(91, [(ATTACK, 46), (CHARGE, 45), (SKILL, 45), (BURST, 46), (DASH, 40), (JUMP, 76), (SWAP, 46)]);
static XY_FIERY_HIGH: [i32; FRAMES_LEN] =
    abil_frames(91, [(ATTACK, 47), (CHARGE, 47), (SKILL, 47), (BURST, 47), (DASH, 40), (JUMP, 77), (SWAP, 46)]);

fn plunge(sim: &mut Sim, idx: usize, action: Action, params: &Params) -> Acted {
    let high = action == Action::HighPlunge;
    let after_charge = high && sim.anim_state == AnimState::ChargeAttack;
    if !after_charge && sim.airborne != AirborneSource::Xianyun {
        return Err(if high {
            "high_plunge can only be used after charge or while airborne".into()
        } else {
            "low_plunge can only be used while airborne".into()
        });
    }
    let t = char_talent(sim, idx, 0);
    if arg(params, "collision", 0) > 0 {
        let mut ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Electro);
        ai.mult = T::COLLISION[t];
        ai.hitlag_factor = 0.02;
        let ap = sim.pat_circle_on_player(None, 1.0);
        sim.queue_attack(ai, ap, COLLISION_HM, COLLISION_HM, Vec::new());
    }
    let fiery = sim.ns_has_blessing(idx);
    let (hm, frames) = match (after_charge, high, fiery) {
        (true, _, false) => (37, HIGH),
        (true, _, true) => (41, FIERY_HIGH),
        (_, false, false) => (37, XY_LOW),
        (_, false, true) => (40, XY_FIERY_LOW),
        (_, true, false) => (38, XY_HIGH),
        (_, true, true) => (40, XY_FIERY_HIGH),
    };
    let mult = match (high, fiery) {
        (false, false) => T::LOWPLUNGE[t],
        (false, true) => T::FIERYLOWPLUNGE[t],
        (true, false) => T::HIGHPLUNGE[t],
        (true, true) => T::FIERYHIGHPLUNGE[t],
    };
    let name = format!("{}{} Plunge", if fiery { "Fiery Passion " } else { "" }, if high { "High" } else { "Low" });
    let mut ai = AttackInfo::new(idx, &name, tag::PLUNGE, Element::Electro).with_nightsoul();
    ai.durability = 25.0;
    ai.mult = mult;
    ai.flat_dmg = a1_plunge_bonus(sim, idx) + c4_flat_bonus(sim, idx);
    ai.hitlag_factor = 0.1;
    sim.set_var(idx, "varesa_exit_ns", if fiery { 1.0 } else { 0.0 });
    if fiery {
        later(sim, idx, 2, move |s| {
            let pts = s.ns_points(idx);
            s.ns_consume(idx, pts);
        });
    } else {
        later(sim, idx, hm, move |s| gen_plunge_ns(s, idx));
    }
    get_apex_drive(sim, idx);
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), if high { 5.0 } else { 3.0 });
    sim.queue_attack(ai, ap, hm, hm, vec![a1_cancel_cb(idx), c2_cb(idx), c4_cb(idx)]);
    let mut info = ActionInfo::abil(frames, frames[DASH], AnimState::PlungeAttack);
    if !after_charge && !fiery {
        // The walk cancel depends on whether the landing gave her the blessing.
        let mut plain = frames;
        plain[WALK] = 72;
        info.frames = Frames::AbilStatus { active: frames, inactive: plain, char_idx: idx, status: "nightsoul-blessing" };
    }
    Ok(info)
}

impl CharacterKit for VaresaKit {
    fn trace_burst(&self, sim: &Sim, idx: usize, burst: &mut BurstState) {
        if sim.mod_active(idx, APEX_STATE) {
            burst.mode = "apex";
            burst.need = 30.0;
        }
    }

    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.chars[idx].nightsoul_max = 40.0;
        sim.set_num_charges(idx, Action::Skill, 2);
        let src = sim.f;
        sim.set_var(idx, "varesa_a1_src", src as f64);
        update_a1_bonus(sim, idx, src);

        if sim.chars[idx].ascension >= 4 {
            let slots = Rc::new(RefCell::new([(-1i32, 0u64); 2]));
            let slots_r = slots.clone();
            let amt: StatFn = Box::new(move |_, _| {
                let cnt = slots_r.borrow().iter().filter(|(f, _)| *f >= 0).count() as f64;
                let mut st = new_stats();
                st[ATKP] = 0.35 * cnt;
                Some(st)
            });
            sim.add_stat_mod(idx, "varesa-a4", -1, false, NO_STAT, false, amt, None);
            let tok = Rc::new(Cell::new(0u64));
            sim.subscribe(EV_NIGHTSOUL_BURST, "varesa-a4", move |s, _ev| {
                let mut sl = slots.borrow_mut();
                let mut pick = 0usize;
                for i in 0..2 {
                    if sl[i].0 < 0 {
                        pick = i;
                        break;
                    }
                    if sl[i].0 < sl[pick].0 {
                        pick = i;
                    }
                }
                let t = tok.get() + 1;
                tok.set(t);
                sl[pick] = (s.f, t);
                drop(sl);
                let slots_c = slots.clone();
                s.queue_char_task(
                    idx,
                    Box::new(move |_| {
                        let mut sl = slots_c.borrow_mut();
                        if sl[pick].1 == t {
                            sl[pick] = (-1, 0);
                        }
                    }),
                    12 * 60,
                );
            });
        }

        if sim.chars[idx].cons >= 4 {
            let amt: AttackFn = Box::new(move |s, ci, info, _, _| {
                if info.attack_tag != tag::ELEMENTAL_BURST && info.abil != KABLAM_ABIL {
                    return None;
                }
                if !s.ns_has_blessing(ci) && !s.mod_active(ci, APEX_STATE) {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 1.0;
                Some(st)
            });
            sim.add_attack_mod(idx, "varesa-c4", -1, false, amt);
        }

        if sim.chars[idx].cons >= 6 {
            let amt: AttackFn = Box::new(|_, _, info, _, _| {
                let ok = info.attack_tag == tag::ELEMENTAL_BURST
                    || (info.attack_tag == tag::PLUNGE && info.durability > 0.0);
                if !ok {
                    return None;
                }
                let mut st = new_stats();
                st[CR] = 0.1;
                st[CD] = 1.0;
                Some(st)
            });
            sim.add_attack_mod(idx, "varesa-c6", -1, false, amt);
        }

        sim.subscribe(EV_STATE_CHANGE, "varesa-plunge-exit", move |s, ev| {
            if let Event::StateChange { prev, next, .. } = ev {
                if *prev == AnimState::PlungeAttack {
                    clear_nightsoul_cb(s, idx, *next);
                    s.set_var(idx, "varesa_short_burst", 0.0);
                }
            }
        });

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge && sim.mod_active(idx, SKILL_STATUS) {
            return Some(0.0);
        }
        None
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.ivar(idx, "varesa_free_skill") != 0 {
            return Some((true, Failure::NoFailure));
        }
        if action == Action::Burst && sim.mod_active(idx, APEX_STATE) {
            if !sim.flags.ignore_burst_energy && sim.chars[idx].energy < KABLAM_COST {
                return Some((false, Failure::InsufficientEnergy));
            }
            return Some((true, Failure::NoFailure));
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        sim.ns_condition(idx, fields)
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
                clear_nightsoul_cb(sim, idx, AnimState::NormalAttack);
                if sim.mod_active(idx, SKILL_STATUS) {
                    return Ok(do_charge(sim, idx));
                }
                let nc = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                if sim.ns_has_blessing(idx) {
                    let windup = match sim.anim_state {
                        AnimState::NormalAttack => 0,
                        AnimState::Burst => if sim.ivar(idx, "varesa_short_burst") != 0 { 0 } else { 4 },
                        _ => 6,
                    };
                    let mut ai = AttackInfo::new(idx, &format!("Fiery Passion {nc}"), tag::NORMAL, Element::Electro);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.durability = 25.0;
                    ai.mult = T::FIERYATTACK[nc][t];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = 1.8;
                    ai.can_be_defense_halted = true;
                    let pat = match nc {
                        0 => sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 2.5),
                        1 => sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 4.0, 4.0),
                        _ => sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 4.0, 4.5),
                    };
                    let hm = FIERY_ATTACK_HITMARKS[nc] - windup;
                    sim.queue_attack(ai, pat, hm, hm, Vec::new());
                    let mut fr = fiery_attack_table()[nc];
                    for v in fr.iter_mut() { *v -= windup; }
                    let info = ActionInfo::abil(fr, FIERY_ATTACK_CQA[nc] - windup, AnimState::NormalAttack);
                    advance_normal(sim, idx);
                    return Ok(info);
                }
                let windup = if nc == 0 {
                    if sim.anim_state == AnimState::Burst && sim.ivar(idx, "varesa_short_burst") != 0 { 4 } else { 6 }
                } else {
                    0
                };
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Electro);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][t];
                ai.hitlag_factor = if nc == 2 { 0.01 } else { 0.0 };
                ai.hitlag_halt_frames = if nc == 2 { 1.8 } else { 0.0 };
                ai.can_be_defense_halted = true;
                let pat = match nc {
                    0 => sim.pat_box_on_player(Some(Point::new(0.0, -0.2)), 2.5, 2.5),
                    1 => sim.pat_box_on_player(Some(Point::new(0.0, -0.2)), 2.8, 3.5),
                    _ => sim.pat_circle_on_player(None, 2.5),
                };
                let hm = ATTACK_HITMARKS[nc] - windup;
                sim.queue_attack(ai, pat, hm, hm, Vec::new());
                let mut fr = attack_table()[nc];
                for v in fr.iter_mut() { *v -= windup; }
                let info = ActionInfo::abil(fr, ATTACK_CQA[nc] - windup, AnimState::NormalAttack);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => Ok(do_charge(sim, idx)),
            Action::Skill => {
                clear_nightsoul_cb(sim, idx, AnimState::Skill);
                let fiery = sim.ns_has_blessing(idx);
                let t = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, if fiery { "Fiery Passion Rush" } else { "Rush" }, tag::ELEMENTAL_ART, Element::Electro).with_nightsoul();
                ai.icd_tag = icd_tag::VARESA_COMBAT_CYCLE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = if fiery { T::FIERYRUSH[t] } else { T::RUSH[t] };
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let hm = if fiery { FIERY_SKILL_HITMARK } else { SKILL_HITMARK };
                let mut cbs = Vec::new();
                if sim.ivar(idx, "varesa_free_skill") != 0 {
                    sim.set_var(idx, "varesa_free_skill", 0.0);
                } else {
                    sim.set_var(idx, "varesa_particle", 0.0);
                    sim.set_cd(idx, Action::Skill, 9 * 60);
                    cbs.push(Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
                        if !cb.target_is_enemy || s.ivar(idx, "varesa_particle") != 0 {
                            return;
                        }
                        s.set_var(idx, "varesa_particle", 1.0);
                        let cnt = if s.rng.float64() < 0.5 { 3.0 } else { 2.0 };
                        let delay = s.chars[idx].particle_delay;
                        s.queue_particle("varesa", cnt, Element::Electro, delay);
                    })) as AttackCallback);
                }
                let ei = sim.primary_enemy_idx();
                let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
                let pat = AttackPattern::new_box(sim.enemies[ei].pos, 0.1, 2.0, dir);
                sim.queue_attack(ai, pat, hm, hm, cbs);
                if sim.chars[idx].ascension >= 1 {
                    sim.add_status(idx, A1_STATUS, 5 * 60, true);
                }
                sim.queue_char_task(idx, Box::new(move |s| s.ns_generate(idx, 20.0)), 5);
                sim.add_status(idx, SKILL_STATUS, 5 * 60, true);
                if sim.mod_active(idx, APEX_STATE) {
                    sim.delete_mod(idx, APEX_STATE);
                }
                let fr = if fiery {
                    let mut f = init_abil_slice(52);
                    f[ATTACK] = 23;
                    f[CHARGE] = 23;
                    f[SKILL] = 22;
                    f[BURST] = 22;
                    f[DASH] = 38;
                    f[JUMP] = 39;
                    f[SWAP] = 21;
                    f
                } else {
                    let mut f = init_abil_slice(43);
                    f[ATTACK] = 22;
                    f[CHARGE] = 22;
                    f[BURST] = 22;
                    f[DASH] = 37;
                    f[JUMP] = 37;
                    f[SWAP] = 21;
                    f
                };
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Skill))
            }
            Action::LowPlunge | Action::HighPlunge => plunge(sim, idx, action, params),
            Action::Burst => {
                if sim.chars[idx].cons >= 4 && !sim.ns_has_blessing(idx) && !sim.mod_active(idx, APEX_STATE) {
                    sim.add_status(idx, C4_STATUS, 15 * 60, true);
                }
                if sim.mod_active(idx, APEX_STATE) {
                    if sim.chars[idx].cons >= 1 && sim.chars[idx].ascension >= 1 {
                        sim.add_status(idx, A1_STATUS, 5 * 60, true);
                    }
                    let t = char_talent(sim, idx, 2);
                    let mut ai = AttackInfo::new(idx, KABLAM_ABIL, tag::PLUNGE, Element::Electro).with_nightsoul();
                    ai.poise_dmg = 75.0;
                    ai.icd_tag = icd_tag::VARESA_COMBAT_CYCLE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.durability = 25.0;
                    ai.mult = T::KABLAM[t];
                    ai.hitlag_factor = 0.1;
                    ai.flat_dmg = a1_plunge_bonus(sim, idx);
                    let ei = sim.primary_enemy_idx();
                    let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
                    let center = calc_offset_point(sim.enemies[ei].pos, Point::new(0.0, 1.0), dir);
                    let pat = AttackPattern::new_circle(center, 7.5, dir, 360.0);
                    sim.add_task(
                        Box::new(move |s| {
                            s.queue_attack(ai, pat, 0, 0, vec![a1_cancel_cb(idx)]);
                            s.delete_mod(idx, APEX_STATE);
                        }),
                        KABLAM_HM,
                    );
                    sim.consume_energy_partial(idx, 0, KABLAM_COST);
                    sim.set_var(idx, "varesa_short_burst", 1.0);
                    let mut fr = init_abil_slice(47);
                    fr[ATTACK] = 46;
                    fr[SKILL] = 45;
                    fr[DASH] = 43;
                    fr[SWAP] = 42;
                    return Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::PlungeAttack));
                }
                let t = char_talent(sim, idx, 2);
                let fiery = sim.ns_has_blessing(idx);
                let mut ai = AttackInfo::new(idx, if fiery { "Fiery Passion Flying Kick" } else { "Flying Kick" }, tag::ELEMENTAL_BURST, Element::Electro).with_nightsoul();
                ai.poise_dmg = if fiery { 150.0 } else { 100.0 };
                ai.strike_type = StrikeType::Blunt;
                ai.durability = 25.0;
                ai.mult = if fiery { T::FIERYKICK[t] } else { T::KICK[t] };
                ai.hitlag_factor = 0.1;
                sim.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let max_p = s.chars[idx].nightsoul_max;
                        s.ns_generate(idx, max_p);
                        gen_plunge_ns(s, idx);
                    }),
                    3,
                );
                let ei = sim.primary_enemy_idx();
                let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
                let center = calc_offset_point(sim.enemies[ei].pos, Point::new(0.0, 1.0), dir);
                let pat = AttackPattern::new_circle(center, 7.5, dir, 360.0);
                sim.queue_attack(ai, pat, BURST_HM, BURST_HM, Vec::new());
                sim.consume_energy(idx, 9);
                sim.set_cd(idx, Action::Burst, 18 * 60);
                let mut fr = init_abil_slice(122);
                fr[ATTACK] = 93;
                fr[SKILL] = 90;
                fr[DASH] = 93;
                fr[WALK] = 101;
                fr[SWAP] = 90;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
