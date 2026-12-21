use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::wriothesley as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
pub struct WriothesleyKit;
const E: &str = "wriothesley-e";
const SSC_CA: i32 = 10001;
const SSC_N5: i32 = 10002;
fn in_stellar_field(s: &Sim, idx: usize) -> bool {
    *s.chars[idx].params.get("revelation").unwrap_or(&1) > 0 && s.mod_active(idx, "polestar-field")
}
fn stellar(s: &Sim, idx: usize) -> bool {
    s.chars[idx].ascension >= 1
        && *s.chars[idx].params.get("revelation").unwrap_or(&1) > 0
        && s.mod_active(idx, "polestar-field")
}
fn stellar_rebuke(s: &Sim, idx: usize) -> bool {
    stellar(s, idx) && s.chars[idx].hp_ratio < 0.6
}
fn stellar_react_mod(s: &mut Sim, idx: usize, name: &'static str, tag: i32) {
    s.add_react_bonus_mod(
        idx,
        name,
        300,
        true,
        Box::new(move |_, _, ai| {
            if ai.additional_tags.contains(&tag) {
                0.5
            } else {
                0.0
            }
        }),
    );
}
fn extend_e(s: &mut Sim, idx: usize) {
    if s.ivar(idx, "wrio-c1-extension") == 0 && s.mod_active(idx, E) {
        s.extend_status(idx, E, 240);
        s.extend_status(idx, "wriothesley-a4", 240);
        s.set_var(idx, "wrio-c1-extension", 1.0);
    }
}
fn stellar_ca_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if !s.mod_active(idx, "wriothesley-a1-stellar-icd") {
            s.add_status(idx, "wriothesley-a1-stellar-icd", 120, true);
            s.heal(
                idx,
                idx,
                "There Shall Be a Plea for Justice",
                0.3 * s.char_max_hp(idx),
                s.stat(idx, HEAL),
            );
        }
        if s.chars[idx].cons >= 1 && stellar(s, idx) {
            stellar_react_mod(s, idx, "wriothesley-c1-revelation-n5", SSC_N5);
            extend_e(s, idx);
        }
    }))
}

const NORMAL: [[i32; FRAMES_LEN]; 5] = {
    let mut f = [[0; FRAMES_LEN]; 5];
    f[0] = init_normal_cancel_slice(12, 27);
    f[0][ATTACK] = 14;
    f[0][CHARGE] = 23;
    f[1] = init_normal_cancel_slice(10, 25);
    f[1][ATTACK] = 13;
    f[1][CHARGE] = 20;
    f[2] = init_normal_cancel_slice(18, 41);
    f[2][ATTACK] = 24;
    f[2][CHARGE] = 19;
    f[3] = init_normal_cancel_slice(35, 56);
    f[3][ATTACK] = 41;
    f[3][CHARGE] = 41;
    f[4] = init_normal_cancel_slice(39, 59);
    f[4][CHARGE] = 39;
    f[4][WALK] = 57;
    f
};
fn enhanced(s: &Sim, idx: usize) -> bool {
    s.mod_active(idx, E) && s.chars[idx].hp_ratio > 0.5
}
fn rebuke(s: &Sim, idx: usize) -> bool {
    s.chars[idx].ascension >= 1
        && if s.chars[idx].cons >= 1 {
            s.ivar(idx, "wrio-n5") != 0
                || s.chars[idx].hp_ratio < 0.6 && !s.mod_active(idx, "wriothesley-c1-icd")
        } else {
            s.chars[idx].hp_ratio < 0.6 && !s.mod_active(idx, "wriothesley-a1-icd")
        }
}
fn a4(s: &mut Sim, idx: usize) {
    if s.active == idx && s.mod_active(idx, E) {
        s.set_var(idx, "wrio-a4", (s.ivar(idx, "wrio-a4") + 1).min(5) as f64);
    }
}
fn particle(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if cb.target_is_enemy && !s.mod_active(idx, "wriothesley-particle-icd") {
            s.add_status(idx, "wriothesley-particle-icd", 120, true);
            s.queue_particle(
                "wriothesley",
                1.0,
                Element::Cryo,
                s.chars[idx].particle_delay,
            );
        }
    }))
}
fn drain(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if cb.target_is_enemy && !s.mod_active(idx, "wriothesley-lose-hp-icd") {
            s.add_status(idx, "wriothesley-lose-hp-icd", 6, true);
            s.drain_hp(idx, "Chilling Penalty", 0.045 * s.char_max_hp(idx));
        }
    }))
}
fn n5(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if cb.target_is_enemy
            && s.chars[idx].cons >= 1
            && stellar(s, idx)
            && cb.attack_tag == tag::DIRECT_STELLAR_CONDUCT
        {
            stellar_react_mod(s, idx, "wriothesley-c1-revelation-ca", SSC_CA);
            return;
        }
        if cb.target_is_enemy
            && s.chars[idx].cons >= 1
            && s.mod_active(idx, E)
            && !s.mod_active(idx, "wriothesley-c1-icd")
        {
            s.set_var(idx, "wrio-n5", 1.0);
        }
    }))
}
fn heal_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        let c1 = s.chars[idx].cons >= 1;
        let status = if c1 {
            "wriothesley-c1"
        } else {
            "wriothesley-a1"
        };
        if !cb.target_is_enemy || !s.mod_active(idx, status) {
            return;
        }
        s.delete_mod(idx, status);
        s.add_status(
            idx,
            if c1 {
                "wriothesley-c1-icd"
            } else {
                "wriothesley-a1-icd"
            },
            if c1 { 150 } else { 300 },
            true,
        );
        if c1 {
            extend_e(s, idx);
        }
        let amt = if s.chars[idx].cons >= 4 { 0.5 } else { 0.3 };
        s.heal(
            idx,
            idx,
            "There Shall Be a Plea for Justice",
            amt * s.char_max_hp(idx),
            s.stat(idx, HEAL),
        );
    }))
}
fn skill_bonus(snap: &mut Snapshot, idx: usize, stat: usize, amount: f64) {
    snap.stats[stat] += amount;
    let mut v = new_stats();
    v[stat] = amount;
    snap.trace_stats_owned("skill-snapshot", "skill", Some(idx), &v);
}
fn c2mult(s: &Sim, idx: usize) -> bool {
    s.chars[idx].cons >= 2
        && *s.chars[idx].params.get("revelation").unwrap_or(&1) > 0
        && s.chars[idx].ascension >= 4
        && s.ivar(idx, "wrio-a4") >= 5
        && s.mod_active(idx, E)
}
impl CharacterKit for WriothesleyKit {
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        if s.chars[idx].ascension >= 1 && *s.chars[idx].params.get("revelation").unwrap_or(&1) > 0 {
            s.add_react_bonus_mod(
                idx,
                "wriothesley-a1-stellar",
                -1,
                false,
                Box::new(|_, _, ai| {
                    if ai.attack_tag == tag::DIRECT_STELLAR_CONDUCT {
                        0.3
                    } else {
                        0.0
                    }
                }),
            );
        }
        s.subscribe(EV_CHARACTER_SWAP, "wriothesley-exit", move |s, e| {
            if let Event::CharacterSwap { prev, .. } = e {
                if *prev == idx && s.mod_active(idx, E) {
                    s.delete_mod(idx, E);
                    s.delete_mod(idx, "wriothesley-a4");
                    s.set_var(idx, "wrio-a4", 0.0);
                }
            }
        });
        if s.chars[idx].ascension >= 4 {
            s.subscribe(EV_HP_DRAIN, "wriothesley-a4-drain", move |s, e| {
                if let Event::HpDrain { target, amount, .. } = e {
                    if *target == idx && *amount > 0.0 {
                        a4(s, idx);
                    }
                }
            });
            s.subscribe(EV_HEAL, "wriothesley-a4-heal", move |s, e| {
                if let Event::Heal {
                    target,
                    amount,
                    overheal,
                    ..
                } = e
                {
                    if *target == idx && *amount > 0.0 && (*amount - *overheal).abs() > 1e-9 {
                        a4(s, idx);
                    }
                }
            });
        }
        if s.chars[idx].cons >= 4 {
            if *s.chars[idx].params.get("revelation").unwrap_or(&1) > 0 {
                for i in 0..s.chars.len() {
                    let amt = if i == idx { 0.2 } else { 0.1 };
                    let m: StatFn = Box::new(move |s, ci| {
                        if s.mod_active(ci, "wriothesley-c4-spd") || !in_stellar_field(s, idx) {
                            return None;
                        }
                        let mut v = new_stats();
                        v[ATK_SPD] = amt;
                        Some(v)
                    });
                    s.add_stat_mod(
                        i,
                        "wriothesley-c4-spd-revelation",
                        -1,
                        false,
                        ATK_SPD,
                        false,
                        m,
                        None,
                    );
                }
            }
            s.subscribe(EV_HEAL, "wriothesley-c4-heal", move |s, e| {
                if in_stellar_field(s, idx) {
                    return;
                }
                if let Event::Heal {
                    target,
                    amount,
                    overheal,
                    ..
                } = e
                {
                    if *target != idx || *amount <= 0.0 || *overheal <= 0.0 {
                        return;
                    }
                    for i in 0..s.chars.len() {
                        s.delete_mod(i, "wriothesley-c4-spd");
                    }
                    if s.active == idx {
                        let m: StatFn = Box::new(|_, _| {
                            let mut v = new_stats();
                            v[ATK_SPD] = 0.2;
                            Some(v)
                        });
                        s.add_stat_mod(
                            idx,
                            "wriothesley-c4-spd",
                            240,
                            true,
                            ATK_SPD,
                            false,
                            m,
                            None,
                        );
                    } else {
                        for i in 0..s.chars.len() {
                            let m: StatFn = Box::new(|_, _| {
                                let mut v = new_stats();
                                v[ATK_SPD] = 0.1;
                                Some(v)
                            });
                            s.add_stat_mod(
                                i,
                                "wriothesley-c4-spd",
                                360,
                                true,
                                ATK_SPD,
                                false,
                                m,
                                None,
                            );
                        }
                    }
                }
            });
        }
        Ok(())
    }
    fn condition(&mut self, s: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(String::as_str) {
            Some("gracious-rebuke") => Some(Ok(if rebuke(s, idx) { 1.0 } else { 0.0 })),
            Some("gracious-rebuke-unveiling") => {
                Some(Ok(if stellar_rebuke(s, idx) { 1.0 } else { 0.0 }))
            }
            _ => None,
        }
    }
    fn action_stam(&self, s: &Sim, idx: usize, a: Action, _: &HashMap<String, i32>) -> Option<f64> {
        if a == Action::Charge && (rebuke(s, idx) || stellar_rebuke(s, idx)) {
            Some(0.0)
        } else {
            None
        }
    }
    fn next_queue_item_is_valid(
        &self,
        s: &Sim,
        _: usize,
        action: Action,
    ) -> Option<Result<(), String>> {
        if action == Action::Charge && s.last_action.kind != Action::Attack {
            Some(Err("need to use attack right before charge".into()))
        } else {
            None
        }
    }
    fn action(
        &mut self,
        s: &mut Sim,
        idx: usize,
        a: Action,
        p: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match a {
            Action::Attack => {
                if matches!(s.anim_state, AnimState::Dash | AnimState::Skill) {
                    s.chars[idx].normal_counter = s.ivar(idx, "wrio-saved") as i32;
                }
                let n = s.chars[idx].normal_counter as usize;
                let hits: &[i32] = match n {
                    0 => &[12],
                    1 => &[10],
                    2 => &[18],
                    3 => &[25, 35],
                    _ => &[39],
                };
                for (i, &h) in hits.iter().enumerate() {
                    let mult = t::ATTACK[n][i][char_talent(s, idx, 0)];
                    s.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            let is = enhanced(s, idx);
                            let mut ai = AttackInfo::new(
                                idx,
                                &format!("Normal {}{}", n + 1, if is { " (Enhanced)" } else { "" }),
                                tag::NORMAL,
                                Element::Cryo,
                            );
                            ai.icd_tag = icd_tag::NORMAL_ATTACK;
                            ai.durability = 25.0;
                            ai.mult = mult
                                * if is {
                                    t::SKILL[char_talent(s, idx, 1)]
                                        * if c2mult(s, idx) && !stellar(s, idx) {
                                            1.25
                                        } else {
                                            1.0
                                        }
                                } else {
                                    1.0
                                };
                            let stellar_na = is && stellar(s, idx);
                            if stellar_na && (n == 2 || n == 4) {
                                ai.abil.push_str(" (Stellar-Conduct)");
                                ai.attack_tag = tag::DIRECT_STELLAR_CONDUCT;
                                ai.ignore_def_percent = 1.0;
                                ai.durability = 0.0;
                                ai.mult *= if n == 2 { 0.6 } else { 0.8 };
                                if n == 4 {
                                    ai.additional_tags.push(SSC_N5);
                                }
                                if c2mult(s, idx) {
                                    ai.mult *= 1.5;
                                }
                            }
                            ai.hitlag_factor = if n == 2 || n == 4 { 0.01 } else { 0.0 };
                            ai.hitlag_halt_frames = if n == 2 {
                                1.8
                            } else if n == 4 {
                                3.6
                            } else {
                                0.0
                            };
                            ai.can_be_defense_halted = true;
                            let w = if is {
                                [2.4, 2.4, 2.8, 2.4, 3.4][n]
                            } else {
                                [2.0, 2.0, 2.5, 2.0, 3.0][n]
                            };
                            let pat = s.pat_box_on_player(
                                Some(Point::new(0.0, if is { 0.0 } else { -0.2 })),
                                w,
                                if is { 3.4 } else { 3.0 },
                            );
                            let mut cb = Vec::new();
                            if n == 4 {
                                cb.push(n5(idx));
                            }
                            if is {
                                cb.push(particle(idx));
                                cb.push(drain(idx));
                            }
                            let mut snap = snap_for(s, idx, &mut ai);
                            if stellar_na && s.chars[idx].cons >= 6 {
                                snap.stats[CR] += 0.1;
                                snap.stats[CD] += 0.8;
                            }
                            s.queue_attack_with_snap(ai.clone(), snap.clone(), pat.clone(), 0, cb);
                            if stellar_na && n == 4 && s.chars[idx].cons >= 6 {
                                ai.abil = "Normal 5 (Enhanced) (C6) (Stellar-Conduct)".into();
                                ai.mult *= 0.2;
                                ai.is_deployable = true;
                                s.queue_attack_with_snap(ai, snap, pat, 0, vec![particle(idx)]);
                            }
                            if stellar_na && n == 4 {
                                s.delete_mod(idx, "wriothesley-c1-revelation-n5");
                            }
                        }),
                        h,
                    );
                }
                let info = normal_attack_info(s, idx, &NORMAL, n, *hits.last().unwrap());
                advance_normal(s, idx);
                s.set_var(idx, "wrio-saved", s.chars[idx].normal_counter as f64);
                Ok(info)
            }
            Action::Skill => {
                if !matches!(s.last_action.kind, Action::Attack | Action::Skill) {
                    s.set_var(idx, "wrio-saved", 0.0);
                }
                s.set_var(idx, "wrio-a4", 0.0);
                s.set_var(idx, "wrio-c1-extension", 0.0);
                s.add_status(idx, E, 601, true);
                if s.chars[idx].ascension >= 4 {
                    let m: StatFn = Box::new(move |s, _| {
                        let mut v = new_stats();
                        v[ATKP] = s.ivar(idx, "wrio-a4") as f64 * 0.06;
                        Some(v)
                    });
                    s.add_stat_mod(idx, "wriothesley-a4", 601, true, ATKP, false, m, None);
                }
                s.set_cd_with_delay(idx, Action::Skill, 960, 1);
                let mut f = init_abil_slice(29);
                f[ATTACK] = 15;
                f[BURST] = 5;
                f[DASH] = 21;
                f[JUMP] = 20;
                f[SWAP] = 19;
                Ok(ActionInfo::abil(f, 5, AnimState::Skill))
            }
            Action::Charge => {
                if stellar_rebuke(s, idx) {
                    let mut ai = AttackInfo::new(
                        idx,
                        "Luster: Vaulting Fist (Stellar-Conduct)",
                        tag::DIRECT_STELLAR_CONDUCT,
                        Element::Cryo,
                    );
                    ai.additional_tags.push(SSC_CA);
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 110.0;
                    ai.ignore_def_percent = 1.0;
                    ai.mult =
                        t::CHARGE[char_talent(s, idx, 0)] * if c2mult(s, idx) { 1.5 } else { 1.0 };
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = 7.2;
                    let mut snap = snap_for(s, idx, &mut ai);
                    if s.chars[idx].cons >= 6 {
                        snap.stats[CR] += 0.1;
                        snap.stats[CD] += 0.8;
                    }
                    let pat = s.pat_box_on_player(Some(Point::new(0.0, -0.8)), 4.0, 5.0);
                    s.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            s.queue_attack_with_snap(
                                ai.clone(),
                                snap.clone(),
                                pat.clone(),
                                0,
                                vec![stellar_ca_cb(idx)],
                            );
                            if s.chars[idx].cons >= 6 {
                                ai.abil = "Luster: Vaulting Fist (C6) (Stellar-Conduct)".into();
                                ai.mult *= 0.2;
                                ai.is_deployable = true;
                                s.queue_attack_with_snap(ai, snap, pat, 0, Vec::new());
                            }
                            s.delete_mod(idx, "wriothesley-c1-revelation-ca");
                        }),
                        19,
                    );
                    let mut f = init_abil_slice(52);
                    f[DASH] = 19;
                    f[JUMP] = 19;
                    f[WALK] = 51;
                    f[SWAP] = 49;
                    return Ok(ActionInfo::abil(f, 19, AnimState::ChargeAttack));
                }
                let active = rebuke(s, idx);
                let mut ai = AttackInfo::new(
                    idx,
                    if active {
                        "Rebuke: Vaulting Fist"
                    } else {
                        "Charge Attack"
                    },
                    tag::EXTRA,
                    Element::Cryo,
                );
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 110.0;
                ai.durability = 25.0;
                ai.mult = t::CHARGE[char_talent(s, idx, 0)]
                    * if c2mult(s, idx) && !stellar(s, idx) {
                        1.3
                    } else {
                        1.0
                    };
                ai.hitlag_factor = if active { 0.03 } else { 0.01 };
                ai.hitlag_halt_frames = if active { 7.2 } else { 5.4 };
                let mut snap = snap_for(s, idx, &mut ai);
                let mut cb = Vec::new();
                if active {
                    let c1 = s.chars[idx].cons >= 1;
                    if c1 {
                        s.set_var(idx, "wrio-n5", 0.0);
                    }
                    s.add_status(
                        idx,
                        if c1 {
                            "wriothesley-c1"
                        } else {
                            "wriothesley-a1"
                        },
                        -1,
                        false,
                    );
                    skill_bonus(&mut snap, idx, DMG_P, if c1 { 2.0 } else { 0.5 });
                    if s.chars[idx].cons >= 6 {
                        snap.stats[CR] += 0.1;
                        snap.stats[CD] += 0.8;
                    }
                    cb.push(heal_cb(idx));
                    cb.push(particle(idx));
                }
                let pat = s.pat_box_on_player(
                    Some(Point::new(0.0, if active { -0.8 } else { -1.2 })),
                    if active { 4.0 } else { 2.8 },
                    if active { 5.0 } else { 3.6 },
                );
                s.queue_attack_with_snap(ai.clone(), snap.clone(), pat.clone(), 19, cb.clone());
                if active && s.chars[idx].cons >= 6 {
                    ai.abil.push_str(" (C6)");
                    ai.strike_type = StrikeType::Default;
                    ai.poise_dmg = 50.0;
                    s.queue_attack_with_snap(ai, snap, pat, 19, cb);
                }
                let mut f = init_abil_slice(52);
                f[DASH] = 19;
                f[JUMP] = 19;
                f[WALK] = 51;
                f[SWAP] = 49;
                Ok(ActionInfo::abil(f, 19, AnimState::ChargeAttack))
            }
            Action::Burst => {
                let mut ai = AttackInfo::new(
                    idx,
                    "Darkgold Wolfbite",
                    tag::ELEMENTAL_BURST,
                    Element::Cryo,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.durability = 25.0;
                ai.mult = t::BURST[char_talent(s, idx, 2)];
                let mut snap = snap_for(s, idx, &mut ai);
                if s.chars[idx].cons >= 2 && s.chars[idx].ascension >= 4 && s.mod_active(idx, E) {
                    skill_bonus(&mut snap, idx, DMG_P, 0.4 * s.ivar(idx, "wrio-a4") as f64);
                }
                let pat = s.pat_box_on_player(None, 8.0, 16.0);
                for h in [99, 104, 109, 114, 119] {
                    s.queue_attack_with_snap(ai.clone(), snap.clone(), pat.clone(), h, Vec::new());
                }
                let lvl = char_talent(s, idx, 2);
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        if s.mod_active(idx, "wriothesley-ousia-icd") {
                            return;
                        }
                        s.add_status(idx, "wriothesley-ousia-icd", 600, true);
                        let mut ai = AttackInfo::new(
                            idx,
                            "Surging Blade",
                            tag::ELEMENTAL_BURST,
                            Element::Cryo,
                        );
                        ai.mult = t::BURSTOUSIA[lvl];
                        ai.hitlag_factor = 0.01;
                        ai.hitlag_halt_frames = 1.8;
                        let pat = s.pat_box_on_player(None, 10.0, 16.0);
                        s.queue_attack_with_snap(ai, snap, pat, 0, Vec::new());
                    }),
                    160,
                );
                s.set_cd(idx, Action::Burst, 900);
                s.consume_energy(idx, 5);
                let mut f = init_abil_slice(133);
                f[SWAP] = 94;
                Ok(ActionInfo::abil(f, 94, AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge => {
                if s.airborne != AirborneSource::Xianyun {
                    return Err(format!("{} can only be used while airborne", a.name()));
                }
                let high = a == Action::HighPlunge;
                let lvl = char_talent(s, idx, 0);
                if *p.get("collision").unwrap_or(&0) > 0 {
                    let mut ai =
                        AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Cryo);
                    ai.mult = t::COLLISION[lvl];
                    let pat = s.pat_circle_on_player(None, 1.5);
                    s.queue_attack(ai, pat, 38, 38, Vec::new());
                }
                let mut ai = AttackInfo::new(
                    idx,
                    if high { "High Plunge" } else { "Low Plunge" },
                    tag::PLUNGE,
                    Element::Cryo,
                );
                ai.durability = 25.0;
                ai.mult = if high {
                    t::HIGHPLUNGE[lvl]
                } else {
                    t::LOWPLUNGE[lvl]
                };
                let pat = s.pat_circle_on_player(None, if high { 3.5 } else { 3.0 });
                let h = if high { 47 } else { 44 };
                s.queue_attack(ai, pat, h, h, Vec::new());
                let mut f = init_abil_slice(if high { 76 } else { 75 });
                f[ATTACK] = if high { 65 } else { 62 };
                f[SKILL] = if high { 64 } else { 63 };
                f[BURST] = if high { 63 } else { 64 };
                f[DASH] = h;
                f[SWAP] = if high { 51 } else { 49 };
                Ok(ActionInfo::abil(f, h, AnimState::PlungeAttack))
            }
            Action::Dash => {
                if !matches!(s.last_action.kind, Action::Attack | Action::Skill) {
                    s.set_var(idx, "wrio-saved", 0.0);
                }
                Ok(s.default_dash(idx, p))
            }
            Action::Jump => Ok(s.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
