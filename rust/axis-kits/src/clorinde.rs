use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::clorinde as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub struct ClorindeKit;
const STATE: &str = "clorinde-night-watch";
const NORMAL: [[i32; FRAMES_LEN]; 5] = {
    let mut f = [[0; FRAMES_LEN]; 5];
    f[0] = init_normal_cancel_slice(18, 24);
    f[0][ATTACK] = 19;
    f[1] = init_normal_cancel_slice(12, 27);
    f[1][ATTACK] = 12;
    f[2] = init_normal_cancel_slice(32, 42);
    f[2][ATTACK] = 40;
    f[3] = init_normal_cancel_slice(23, 35);
    f[3][ATTACK] = 32;
    f[4] = init_normal_cancel_slice(21, 60);
    f
};
const SKILL_NORMAL: [[i32; FRAMES_LEN]; 3] = {
    let mut f = [[0; FRAMES_LEN]; 3];
    f[0] = init_normal_cancel_slice(8, 18);
    f[0][SKILL] = 11;
    f[0][BURST] = 10;
    f[1] = init_normal_cancel_slice(8, 17);
    f[1][SKILL] = 10;
    f[1][BURST] = 10;
    f[2] = init_normal_cancel_slice(9, 20);
    f[2][SKILL] = 11;
    f[2][BURST] = 11;
    f
};
fn add_stack(s: &mut Sim, idx: usize, name: &'static str, cap: usize) {
    let serial = s.ivar(idx, "clorinde-stack-serial") + 1;
    s.set_var(idx, "clorinde-stack-serial", serial as f64);
    let slot = (0..cap)
        .min_by_key(|i| {
            let x = s.ivar(idx, &format!("{name}-{i}"));
            if x == 0 {
                -1
            } else {
                x
            }
        })
        .unwrap();
    let key = format!("{name}-{slot}");
    s.set_var(idx, &key, serial as f64);
    s.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, &key) == serial {
                s.set_var(idx, &key, 0.0);
            }
        }),
        900,
    );
}
fn stacks(s: &Sim, idx: usize, name: &str, cap: usize) -> i32 {
    (0..cap)
        .filter(|i| s.ivar(idx, &format!("{name}-{i}")) != 0)
        .count() as i32
}
fn particle(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if cb.target_is_enemy && !s.mod_active(idx, "clorinde-particle-icd") {
            s.add_status(idx, "clorinde-particle-icd", 120, true);
            s.queue_particle(
                "clorinde",
                1.0,
                Element::Electro,
                s.chars[idx].particle_delay,
            );
        }
    }))
}
fn c6(s: &mut Sim, idx: usize) {
    if s.mod_active(idx, "glimbrightIcdKey") {
        return;
    }
    s.set_var(
        idx,
        "clorinde-c6-stacks",
        (s.ivar(idx, "clorinde-c6-stacks") - 1) as f64,
    );
    s.add_status(idx, "glimbrightIcdKey", 60, true);
    let mut ai = AttackInfo::new(idx, "Glimbright Shade (C6)", tag::NORMAL, Element::Electro);
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.icd_group = icd_group::CLORINDE_ELEMENTAL_ART;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 25.0;
    ai.mult = 2.0;
    ai.ignore_infusion = true;
    let pat = pat_circle_on_primary(s, None, 8.0);
    s.queue_attack(ai, pat, 0, 0, Vec::new());
}
impl CharacterKit for ClorindeKit {
    fn reset_normal_counter(&self, vars: &mut HashMap<String, f64>) {
        vars.insert("clorinde-scounter".into(), 0.0);
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        if s.chars[idx].ascension >= 1 {
            const CLORINDE_A1_REACTIONS: &[&str] = &[
                "stellar-conduct",
                "electrocharged",
                "lunarcharged",
                "superconduct",
                "aggravate",
                "quicken",
                "hyperbloom",
                "overload",
                "swirl-electro",
                "crystallize-electro",
            ];
            crate::kit::on_react(s, CLORINDE_A1_REACTIONS, "clorinde-a1", move |s, r| {
                if r.enemy.is_none() && r.kind != "hyperbloom" {
                    return;
                }
                add_stack(s, idx, "clorinde-a1", 3);
                let m: AttackFn = Box::new(|_, _, _, _, _| None);
                s.add_attack_mod(idx, "clorinde-a1-buff", 900, true, m);
            });
            s.enemy_hit_hooks.push(Rc::new(RefCell::new(
                move |s: &mut Sim, ae: &mut AttackEvent, _| {
                    if ae.info.actor_index == idx
                        && s.mod_active(idx, "clorinde-a1-buff")
                        && (ae.info.attack_tag == tag::ELEMENTAL_BURST
                            || ae.info.attack_tag == tag::NORMAL
                                && ae.info.element == Element::Electro)
                    {
                        let (p, cap) = if s.chars[idx].cons >= 2 {
                            (0.3, 2700.0)
                        } else {
                            (0.2, 1800.0)
                        };
                        let amt = (stats_total_atk(&ae.snapshot.stats)
                            * p
                            * stacks(s, idx, "clorinde-a1", 3) as f64)
                            .min(cap);
                        ae.info.flat_dmg += amt;
                        if s.tracing && amt != 0.0 {
                            ae.info.trace_flat.push(TraceSource::base(
                                "clorinde-a1-buff",
                                "attack",
                                amt,
                            ));
                        }
                    }
                },
            )));
        }
        if s.chars[idx].ascension >= 4 {
            s.subscribe(EV_HP_DEBT, "clorinde-a4", move |s, e| {
                if let Event::HpDebt { target, change } = e {
                    if *target != idx {
                        return;
                    }
                    let prev = s.var(idx, "clorinde-prev-bol");
                    if prev >= 1.0 && change.abs() > 0.0000001 {
                        add_stack(s, idx, "clorinde-a4", 2);
                        let m: StatFn = Box::new(move |s, _| {
                            let mut v = new_stats();
                            v[CR] = 0.1 * stacks(s, idx, "clorinde-a4", 2) as f64;
                            Some(v)
                        });
                        s.add_stat_mod(idx, "clorinde-a4-buff", 900, true, CR, false, m, None);
                    }
                    s.set_var(
                        idx,
                        "clorinde-prev-bol",
                        s.chars[idx].hp_debt / s.char_max_hp(idx),
                    );
                }
            });
        }
        if s.chars[idx].cons >= 1 {
            s.subscribe(EV_ENEMY_DAMAGE, "clorinde-c1", move |s, e| {
                if let Event::EnemyDamage {
                    actor,
                    attack_tag,
                    element,
                    ..
                } = e
                {
                    if *actor != idx
                        || *attack_tag != tag::NORMAL
                        || *element != Element::Electro
                        || !s.mod_active(idx, STATE)
                        || s.mod_active(idx, "clorinde-c1-IcdKey")
                    {
                        return;
                    }
                    s.add_status(idx, "clorinde-c1-IcdKey", 72, false);
                    for _ in 0..2 {
                        let mut ai = AttackInfo::new(
                            idx,
                            "Nightwatch Shade (C1)",
                            tag::NORMAL,
                            Element::Electro,
                        );
                        ai.icd_tag = icd_tag::NORMAL_ATTACK;
                        ai.icd_group = icd_group::CLORINDE_ELEMENTAL_ART;
                        ai.strike_type = StrikeType::Slash;
                        ai.durability = 25.0;
                        ai.mult = 0.3;
                        ai.hitlag_factor = 0.01;
                        ai.ignore_infusion = true;
                        let pat = s.pat_circle_on_player(Some(Point::new(0.0, -3.0)), 4.0);
                        s.queue_attack(ai, pat, 1, 1, vec![particle(idx)]);
                    }
                }
            });
        }
        if s.chars[idx].cons >= 4 {
            let m: AttackFn = Box::new(move |s, _, ai, _, _| {
                if ai.attack_tag != tag::ELEMENTAL_BURST {
                    return None;
                }
                let mut v = new_stats();
                v[DMG_P] = (2.0 * s.chars[idx].hp_debt / s.char_max_hp(idx)).min(2.0);
                Some(v)
            });
            s.add_attack_mod(idx, "clorinde-c4-burst-bonus", -1, false, m);
        }
        Ok(())
    }
    fn intercept_heal(
        &mut self,
        s: &mut Sim,
        idx: usize,
        caller: usize,
        msg: &str,
        amount: f64,
    ) -> bool {
        if !s.mod_active(idx, STATE) || caller == idx && msg.starts_with("Impale the Night") {
            return false;
        }
        let factor = if s.chars[idx].ascension >= 4 {
            1.0
        } else {
            0.8
        };
        s.modify_hp_debt(idx, amount * factor);
        true
    }
    fn action_ready(
        &self,
        s: &Sim,
        idx: usize,
        a: Action,
        _: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if a == Action::Skill && s.mod_active(idx, STATE) {
            Some((true, Failure::NoFailure))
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
            Action::Attack if s.mod_active(idx, STATE) => {
                let n = s.ivar(idx, "clorinde-scounter") as usize;
                let hit = [8, 8, 9][n];
                let enhanced = s.chars[idx].hp_debt / s.char_max_hp(idx) < 1.0;
                let lvl = char_talent(s, idx, 1);
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let mut ai = AttackInfo::new(
                            idx,
                            &format!(
                                "Swift Hunt ({}) {n}",
                                if enhanced {
                                    "Piercing Shot"
                                } else {
                                    "Normal shot"
                                }
                            ),
                            tag::NORMAL,
                            Element::Electro,
                        );
                        ai.icd_tag = icd_tag::NORMAL_ATTACK;
                        ai.durability = 25.0;
                        ai.mult = if enhanced {
                            t::SKILLENHANCEDNA[lvl]
                        } else {
                            t::SKILLNA[lvl]
                        };
                        ai.ignore_infusion = true;
                        let pat = if enhanced {
                            pat_box_on_primary(s, None, 2.0, 14.0)
                        } else {
                            pat_circle_on_primary(s, None, 0.6)
                        };
                        s.queue_attack(ai, pat, 0, 0, vec![particle(idx)]);
                        if !s.mod_active(idx, "clorinde-arkhe-icd") {
                            let mut ai = AttackInfo::new(
                                idx,
                                "Surging Blade",
                                tag::ELEMENTAL_ART,
                                Element::Electro,
                            );
                            ai.strike_type = StrikeType::Spear;
                            ai.mult = t::ARKHEDAMAGE[lvl];
                            ai.hitlag_factor = 0.01;
                            ai.can_be_defense_halted = true;
                            let pat = pat_circle_on_primary(s, None, 4.5);
                            s.queue_attack(ai, pat, 42, 42, Vec::new());
                            s.add_status(idx, "clorinde-arkhe-icd", 600, true);
                        }
                        if enhanced {
                            s.modify_hp_debt(idx, 0.35 * s.char_max_hp(idx));
                        }
                    }),
                    hit,
                );
                let mut info = normal_attack_info(s, idx, &SKILL_NORMAL, n, hit);
                let atk_spd = s.stat(idx, ATK_SPD);
                info.animation_length = atk_spd_adjust(SKILL_NORMAL[n][INVALID], atk_spd);
                info.can_queue_after = atk_spd_adjust(hit, atk_spd);
                s.set_var(idx, "clorinde-scounter", ((n + 1) % 3) as f64);
                Ok(info)
            }
            Action::Attack => {
                let n = s.chars[idx].normal_counter as usize;
                let hits: &[i32] = match n {
                    0 => &[18],
                    1 => &[12],
                    2 => &[23, 32],
                    3 => &[12, 18, 23],
                    _ => &[21],
                };
                for (i, &h) in hits.iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = t::ATTACK[n][i][char_talent(s, idx, 0)];
                    ai.hitlag_factor = if n >= 3 { 0.05 } else { 0.01 };
                    ai.hitlag_halt_frames = if n == 3 { 1.2 } else { 1.8 };
                    ai.can_be_defense_halted = true;
                    let off = Some(Point::new(0.0, [1.1, 1.3, 1.2, 1.3, 1.4][n]));
                    let pat = if n == 3 {
                        s.pat_box_on_player(off, 2.0, if i == 0 { 3.5 } else { 3.0 })
                    } else {
                        s.pat_circle_on_player(off, [1.7, 1.9, 2.1, 2.0, 2.5][n])
                    };
                    s.queue_attack(ai, pat, h, h, Vec::new());
                }
                let info = normal_attack_info(s, idx, &NORMAL, n, *hits.last().unwrap());
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Charge => {
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.durability = 25.0;
                ai.mult = t::CHARGE[char_talent(s, idx, 0)];
                ai.hitlag_factor = 0.02;
                let pat = s.pat_circle_on_player(None, 4.1);
                s.queue_attack(ai, pat, 38, 38, Vec::new());
                let mut f = init_abil_slice(68);
                f[ATTACK] = 66;
                f[JUMP] = 38;
                f[DASH] = 38;
                f[SWAP] = 45;
                Ok(ActionInfo::abil(f, 38, AnimState::ChargeAttack))
            }
            Action::Skill if !s.mod_active(idx, STATE) => {
                s.add_status(idx, STATE, 456, true);
                s.set_cd_with_delay(idx, Action::Skill, 960, 6);
                if s.chars[idx].cons >= 6 {
                    s.set_var(idx, "clorinde-c6-stacks", 6.0);
                    if !s.mod_active(idx, "clorinde-c6-icd") {
                        s.add_status(idx, "clorinde-c6-icd", 720, true);
                        for (key, attr, val) in [
                            ("clorinde-c6-cr-bonus", CR, 0.1),
                            ("clorinde-c6-cd-bonus", CD, 0.7),
                        ] {
                            let m: StatFn = Box::new(move |_, _| {
                                let mut v = new_stats();
                                v[attr] = val;
                                Some(v)
                            });
                            s.add_stat_mod(idx, key, 720, false, attr, false, m, None);
                        }
                    }
                }
                let mut f = init_abil_slice(33);
                f[ATTACK] = 31;
                f[SKILL] = 32;
                f[DASH] = 6;
                f[JUMP] = 25;
                f[SWAP] = 25;
                f[WALK] = 32;
                Ok(ActionInfo::abil(f, 6, AnimState::Skill))
            }
            Action::Skill => {
                s.set_var(idx, "clorinde-scounter", 0.0);
                let ratio = s.chars[idx].hp_debt / s.char_max_hp(idx);
                let full = ratio >= 1.0;
                let zero = ratio.abs() < 0.0000001;
                let msg = if full {
                    "Impale the Night (100%+ BoL)"
                } else if zero {
                    "Impale the Night (0% BoL)"
                } else {
                    "Impale the Night (<100% BoL)"
                };
                let lvl = char_talent(s, idx, 1);
                for _ in 0..if full { 3 } else { 1 } {
                    let mut ai = AttackInfo::new(idx, msg, tag::NORMAL, Element::Electro);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = if full {
                        t::SKILLLUNGEFULLBOL[lvl]
                    } else if zero {
                        t::SKILLLUNGENOBOL[lvl]
                    } else {
                        t::SKILLLUNGELOWBOL[lvl]
                    };
                    ai.hitlag_factor = 0.01;
                    ai.ignore_infusion = true;
                    let pat = pat_circle_on_primary(s, None, if zero { 0.6 } else { 0.8 });
                    s.queue_attack(ai, pat, 11, 11, vec![particle(idx)]);
                }
                if !zero {
                    s.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            let amt = s.chars[idx].hp_debt * if full { 1.1 } else { 1.04 };
                            s.heal(idx, idx, msg, amt, s.stat(idx, HEAL));
                        }),
                        6,
                    );
                }
                if full && s.chars[idx].cons >= 6 && s.ivar(idx, "clorinde-c6-stacks") > 0 {
                    s.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            if s.mod_active(idx, STATE) {
                                c6(s, idx);
                            }
                        }),
                        37,
                    );
                }
                let mut f = init_abil_slice(43);
                f[ATTACK] = 24;
                f[SKILL] = 24;
                f[BURST] = 24;
                f[DASH] = 25;
                f[JUMP] = 25;
                f[SWAP] = 42;
                Ok(ActionInfo::abil(f, 24, AnimState::Skill))
            }
            Action::Burst => {
                let mut ai = AttackInfo::new(
                    idx,
                    "Last Lightfall",
                    tag::ELEMENTAL_BURST,
                    Element::Electro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = t::BURSTDAMAGE[char_talent(s, idx, 2)];
                ai.hitlag_halt_frames = 0.1;
                for h in [97, 103, 109, 115, 121] {
                    let pat = s.pat_box_on_player(Some(Point::new(0.0, -1.0)), 11.2, 9.0);
                    s.queue_attack(ai.clone(), pat, h, h, Vec::new());
                }
                s.set_cd(idx, Action::Burst, 900);
                s.consume_energy(idx, 14);
                let amt = t::BURSTBOL[char_talent(s, idx, 2)];
                s.queue_char_task(
                    idx,
                    Box::new(move |s| s.modify_hp_debt(idx, amt * s.char_max_hp(idx))),
                    13,
                );
                let mut f = init_abil_slice(128);
                f[DASH] = 127;
                f[SWAP] = 127;
                if s.mod_active(idx, STATE) {
                    f[ATTACK] = 127;
                    f[SKILL] = 127;
                }
                Ok(ActionInfo::abil(f, 127, AnimState::Burst))
            }
            Action::Dash => Ok(s.default_dash(idx, p)),
            Action::Jump => Ok(s.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
