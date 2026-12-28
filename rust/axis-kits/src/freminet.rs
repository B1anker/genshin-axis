use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::freminet as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub struct FreminetKit;
const PERS: &str = "freminet-pers-time";
const BURST_KEY: &str = "freminet-stalking";
const PRESSURE: &str = "Pressurized Floe: Shattering Pressure";
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut f = [[0; FRAMES_LEN]; 4];
    f[0] = init_normal_cancel_slice(26, 47);
    f[0][ATTACK] = 32;
    f[1] = init_normal_cancel_slice(23, 49);
    f[1][ATTACK] = 33;
    f[2] = init_normal_cancel_slice(31, 65);
    f[2][ATTACK] = 59;
    f[3] = init_normal_cancel_slice(42, 86);
    f[3][WALK] = 68;
    f
};
fn particle(idx: usize, key: &'static str) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, key) {
            return;
        }
        sim.add_status(idx, key, 18, true);
        let n = if sim.mod_active(idx, BURST_KEY) {
            1.0
        } else {
            2.0
        };
        sim.queue_particle("freminet", n, Element::Cryo, sim.chars[idx].particle_delay);
    }))
}
fn detonate(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let stacks = sim.ivar(idx, "freminet-stacks").clamp(0, 4) as usize;
    let is4 = stacks == 4;
    let hm = if is4 { 37 } else { 42 };
    let talent = char_talent(sim, idx, 1);
    if stacks <= 3 {
        let mut ai = AttackInfo::new(
            idx,
            &format!("{PRESSURE} (Cryo Lvl {stacks})"),
            tag::ELEMENTAL_ART,
            Element::Cryo,
        );
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = if stacks == 0 { 150.0 } else { 70.0 };
        ai.durability = 25.0;
        ai.mult = t::SKILLPRESSURECRYO[stacks][talent];
        ai.hitlag_factor = 0.01;
        ai.hitlag_halt_frames = 6.0;
        let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 2.5);
        sim.queue_attack(ai, pat, 0, hm, Vec::new());
    }
    if stacks >= 1 {
        let mut ai = AttackInfo::new(
            idx,
            &format!("{PRESSURE} (Physical Lvl {stacks})"),
            tag::ELEMENTAL_ART,
            Element::Physical,
        );
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = if is4 { 150.0 } else { 70.0 };
        ai.durability = 25.0;
        ai.mult = t::SKILLPRESSUREPHYS[stacks - 1][talent];
        if is4 {
            ai.hitlag_factor = 0.01;
            ai.hitlag_halt_frames = 5.4;
        }
        let pat = if is4 {
            sim.pat_box_on_player(Some(Point::new(0.5, 0.5)), 3.0, 7.0)
        } else {
            sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 2.5)
        };
        let cb = if is4 {
            vec![particle(idx, "freminet-particle-icd-lv4")]
        } else {
            Vec::new()
        };
        sim.queue_attack(ai, pat, 0, hm, cb);
    }
    if sim.chars[idx].ascension >= 1 && !is4 {
        sim.reduce_action_cooldown(idx, Action::Skill, 60)
    }
    if sim.chars[idx].cons >= 2 {
        sim.add_energy(idx, "freminet-c1", if is4 { 3.0 } else { 2.0 })
    }
    sim.delete_mod(idx, PERS);
    sim.set_var(idx, "freminet-stacks", 0.0);
    let mut f = init_abil_slice(if is4 { 59 } else { 55 });
    f[ATTACK] = 53;
    f[SKILL] = if is4 { 42 } else { 47 };
    f[BURST] = f[SKILL];
    f[DASH] = if is4 { 43 } else { 47 };
    f[JUMP] = if is4 { 41 } else { 47 };
    f[SWAP] = 51;
    Ok(ActionInfo::abil(f, f[JUMP], AnimState::Skill))
}
fn reaction_buff(sim: &mut Sim, idx: usize) {
    if sim.mod_active(idx, "freminet-c4-c6-icd") {
        return;
    }
    sim.add_status(idx, "freminet-c4-c6-icd", 18, true);
    let n = if sim.mod_active(idx, "freminet-c4") {
        sim.ivar(idx, "freminet-c4-stacks").min(1) + 1
    } else {
        1
    };
    sim.set_var(idx, "freminet-c4-stacks", n as f64);
    let a: StatFn = Box::new(move |_, _| {
        let mut s = new_stats();
        s[ATKP] = n as f64 * 0.09;
        Some(s)
    });
    sim.add_stat_mod(idx, "freminet-c4", 360, true, ATKP, false, a, None);
    if sim.chars[idx].cons >= 6 {
        let n = if sim.mod_active(idx, "freminet-c6") {
            sim.ivar(idx, "freminet-c6-stacks").min(2) + 1
        } else {
            1
        };
        sim.set_var(idx, "freminet-c6-stacks", n as f64);
        let a: StatFn = Box::new(move |_, _| {
            let mut s = new_stats();
            s[CD] = n as f64 * 0.12;
            Some(s)
        });
        sim.add_stat_mod(idx, "freminet-c6", 360, true, CD, false, a, None);
    }
}
impl CharacterKit for FreminetKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.subscribe(EV_CHARACTER_SWAP, "freminet-exit", move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx && sim.mod_active(idx, BURST_KEY) {
                    sim.delete_mod(idx, BURST_KEY)
                }
            }
        });
        if sim.chars[idx].cons >= 1 {
            let a: AttackFn = Box::new(|_, _, ai, _, _| {
                if ai.abil.starts_with(PRESSURE) {
                    let mut s = new_stats();
                    s[CR] = 0.15;
                    Some(s)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "freminet-c1", -1, false, a);
        }
        if sim.chars[idx].ascension >= 4 || sim.chars[idx].cons >= 4 {
            sim.subscribe(EV_SHATTER, "freminet-shatter", move |sim, ev| {
                let Event::Shatter { actor, .. } = ev else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if sim.chars[idx].ascension >= 4 {
                    let a: AttackFn = Box::new(|_, _, ai, _, _| {
                        if ai.abil.starts_with(PRESSURE) {
                            let mut s = new_stats();
                            s[DMG_P] = 0.4;
                            Some(s)
                        } else {
                            None
                        }
                    });
                    sim.add_attack_mod(idx, "freminet-a4-buff", 300, true, a);
                }
                if sim.chars[idx].cons >= 4 {
                    reaction_buff(sim, idx)
                }
            });
        }
        if sim.chars[idx].cons >= 4 {
            for event in [EV_FROZEN, EV_SUPERCONDUCT] {
                sim.subscribe(event, &format!("freminet-c4-{event:?}"), move |sim, ev| {
                    let actor = match ev {
                        Event::Frozen { actor, .. } | Event::Superconduct { actor, .. } => *actor,
                        _ => return,
                    };
                    if actor == idx {
                        reaction_buff(sim, idx)
                    }
                });
            }
            sim.subscribe(EV_REACT, "freminet-c4-stellar-conduct", move |sim, ev| {
                if let Event::React { kind: "stellar-conduct", actor, .. } = ev {
                    if *actor == idx {
                        reaction_buff(sim, idx);
                    }
                }
            });
        }
        Ok(())
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, PERS) {
            Some((true, Failure::NoFailure))
        } else {
            None
        }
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
                if sim.ivar(idx, "freminet-stacks") >= 4 {
                    sim.chars[idx].normal_counter = 0;
                    return detonate(sim, idx);
                }
                let n = sim.chars[idx].normal_counter as usize;
                let hm = [26, 23, 31, 42][n];
                let mut ai =
                    AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = [112.6437, 107.8804, 136.267, 165.5529][n];
                ai.durability = 25.0;
                ai.mult = t::ATTACK[n][char_talent(sim, idx, 0)];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = if n == 3 { 5.4 } else { 3.6 };
                ai.can_be_defense_halted = true;
                let offset = if n == 2 { -0.5 } else { 0.5 };
                let pat = if n == 2 {
                    sim.pat_box_on_player(Some(Point::new(0.0, offset)), 2.0, 3.0)
                } else {
                    sim.pat_circle_on_player(Some(Point::new(0.0, offset)), [2.2, 2.2, 2.0, 2.4][n])
                };
                sim.queue_attack(ai, pat.clone(), hm, hm, Vec::new());
                if sim.mod_active(idx, PERS) {
                    let burst = sim.mod_active(idx, BURST_KEY);
                    let mut ai = AttackInfo::new(
                        idx,
                        "Pressurized Floe: Pers Time Frost",
                        tag::ELEMENTAL_ART,
                        Element::Cryo,
                    );
                    ai.icd_tag = icd_tag::ELEMENTAL_ART;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 25.0;
                    ai.durability = 25.0;
                    ai.mult =
                        t::SKILLADDNA[char_talent(sim, idx, 1)] * if burst { 2.0 } else { 1.0 };
                    let hit = hm + [10, 9, 10, 10][n];
                    sim.queue_attack(ai, pat, hit, hit, Vec::new());
                    let count =
                        (sim.ivar(idx, "freminet-stacks") + if burst { 2 } else { 1 }).min(4);
                    sim.set_var(idx, "freminet-stacks", count as f64);
                }
                let info = normal_attack_info(sim, idx, &FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                if sim.mod_active(idx, PERS) {
                    return detonate(sim, idx);
                }
                sim.set_var(idx, "freminet-stacks", 0.0);
                sim.add_status(idx, PERS, 600, true);
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    "Pressurized Floe: Upward Thrust",
                    tag::ELEMENTAL_ART,
                    Element::Cryo,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 75.0;
                ai.durability = 25.0;
                ai.mult = t::SKILLTHRUST[talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = 4.8;
                let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 2.5);
                sim.queue_attack(
                    ai,
                    pat.clone(),
                    0,
                    29,
                    vec![particle(idx, "freminet-particle-icd-thrust")],
                );
                if !sim.mod_active(idx, "freminet-aligned-icd") {
                    sim.add_status(idx, "freminet-aligned-icd", 540, true);
                    let mut ai = AttackInfo::new(
                        idx,
                        "Pressurized Floe: Spiritbreath Thorn",
                        tag::ELEMENTAL_ART,
                        Element::Cryo,
                    );
                    ai.mult = t::SKILLBREATH[talent];
                    sim.queue_attack(ai, pat, 62, 62, Vec::new());
                }
                let cd = if sim.mod_active(idx, BURST_KEY) {
                    180
                } else {
                    600
                };
                sim.set_cd_with_delay(idx, Action::Skill, cd, 35);
                let mut f = init_abil_slice(46);
                f[ATTACK] = 42;
                f[SKILL] = 31;
                f[BURST] = 42;
                f[DASH] = 32;
                f[JUMP] = 31;
                Ok(ActionInfo::abil(f, 31, AnimState::Skill))
            }
            Action::LowPlunge | Action::HighPlunge => {
                if sim.airborne != AirborneSource::Xianyun {
                    return Err(format!("{} can only be used while airborne", action.name()));
                }
                let high = action == Action::HighPlunge;
                let talent = char_talent(sim, idx, 0);
                let offset = Some(Point::new(0.0, 1.0));
                if *params.get("collision").unwrap_or(&0) > 0 {
                    let mut ai =
                        AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
                    ai.strike_type = StrikeType::Slash;
                    ai.mult = t::COLLISION[talent];
                    let pat = sim.pat_circle_on_player(offset, 1.0);
                    sim.queue_attack(ai, pat, 37, 37, Vec::new());
                }
                let hitmark = if high { 45 } else { 43 };
                let mut ai = AttackInfo::new(
                    idx,
                    if high { "High Plunge" } else { "Low Plunge" },
                    tag::PLUNGE,
                    Element::Physical,
                );
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = if high { 200.0 } else { 150.0 };
                ai.durability = 25.0;
                ai.mult = if high {
                    t::HIGHPLUNGE[talent]
                } else {
                    t::LOWPLUNGE[talent]
                };
                let pat = sim.pat_circle_on_player(offset, if high { 5.0 } else { 3.0 });
                sim.queue_attack(ai, pat, hitmark, hitmark, Vec::new());
                let mut frames = init_abil_slice(if high { 87 } else { 85 });
                frames[ATTACK] = if high { 58 } else { 56 };
                frames[SKILL] = if high { 58 } else { 55 };
                frames[BURST] = if high { 59 } else { 57 };
                frames[DASH] = hitmark;
                frames[JUMP] = if high { 86 } else { 84 };
                frames[SWAP] = if high { 68 } else { 67 };
                Ok(ActionInfo::abil(frames, hitmark, AnimState::PlungeAttack))
            }
            Action::Burst => {
                sim.add_status(idx, BURST_KEY, 600, true);
                sim.reset_action_cooldown(idx, Action::Skill);
                let mut ai = AttackInfo::new(
                    idx,
                    "Shadowhunter's Ambush",
                    tag::ELEMENTAL_BURST,
                    Element::Cryo,
                );
                ai.strike_type = StrikeType::Blunt;
                ai.durability = 25.0;
                ai.mult = t::BURST[char_talent(sim, idx, 2)];
                let pat = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, pat, 44, 44, Vec::new());
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 4);
                let mut f = init_abil_slice(65);
                f[ATTACK] = 52;
                f[SKILL] = 52;
                f[DASH] = 53;
                f[JUMP] = 52;
                f[SWAP] = 51;
                Ok(ActionInfo::abil(f, 51, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
