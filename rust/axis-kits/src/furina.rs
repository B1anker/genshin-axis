use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::furina as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub struct FurinaKit;
const SKILL_KEY: &str = "furina-skill";
const BURST_KEY: &str = "furina-burst";
const C6: &str = "center-of-attention";
// Successive visible 2% heals are about 118f apart. Both ticks fit inside 4s.
const WALTZ_INTERVAL: i32 = 118;

// (Initial HP drain, attack interval, first projectile travel) in frames.
// The first wave drains 1.6% + 2.4% together, then 3.6% about 7f later.
// Members acquire a target independently on summon, then keep their own cadence.
const SALON_TIMING: [(f64, f64, i32); 3] = [
    (57.0, 97.5858, 27),
    (57.5, 202.138, 52),
    (64.0, 313.859, 53),
];
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut f = [[0; FRAMES_LEN]; 4];
    f[0] = init_normal_cancel_slice(15, 34);
    f[0][ATTACK] = 31;
    f[1] = init_normal_cancel_slice(12, 28);
    f[1][ATTACK] = 23;
    f[2] = init_normal_cancel_slice(21, 48);
    f[2][ATTACK] = 36;
    f[2][CHARGE] = 45;
    f[3] = init_normal_cancel_slice(27, 58);
    f[3][ATTACK] = 53;
    f
};
fn fanfare(s: &mut Sim, idx: usize, amount: f64) {
    let delay = if !s.mod_active(idx, "furina-fanfare-debounce") {
        if s.ivar(idx, "furina-debounce-queued") == 0 {
            s.set_var(idx, "furina-debounce-queued", 1.0);
            s.add_task(
                Box::new(move |s| {
                    s.add_status(idx, "furina-fanfare-debounce", 35, false);
                    s.set_var(idx, "furina-debounce-queued", 0.0);
                }),
                1,
            );
        }
        6
    } else {
        s.mod_duration(idx, "furina-fanfare-debounce")
    };
    s.add_task(
        Box::new(move |s| {
            let mult = if s.chars[idx].cons >= 2 { 3.5 } else { 1.0 };
            let max = if s.chars[idx].cons >= 2 {
                800.0
            } else if s.chars[idx].cons >= 1 {
                400.0
            } else {
                300.0
            };
            s.set_var(
                idx,
                "furina-fanfare",
                (s.var(idx, "furina-fanfare") + amount * mult).min(max),
            );
        }),
        delay,
    );
}
fn a4_tick(s: &mut Sim, idx: usize) {
    let hp = s.char_max_hp(idx);
    s.set_var(idx, "furina-a4-dmg", (hp / 1000.0 * 0.007).min(0.28));
    s.set_var(idx, "furina-a4-interval", (hp / 1000.0 * 0.004).min(0.16));
    s.queue_char_task(idx, Box::new(move |s| a4_tick(s, idx)), 30);
}
fn a1_heal(s: &mut Sim, idx: usize, src: i32) {
    if !s.mod_active(idx, "furina-a1") || s.ivar(idx, "furina-a1-src") != src {
        return;
    }
    let bonus = s.stat(idx, HEAL);
    let party = s.begin_party_heal();
    for target in 0..s.chars.len() {
        let amount = s.char_max_hp(target) * 0.02;
        s.heal_party_member(party, idx, target, "Endless Waltz", amount, bonus);
    }
    s.add_task(Box::new(move |s| a1_heal(s, idx, src)), WALTZ_INTERVAL);
}
fn c4_energy(s: &mut Sim, idx: usize) {
    if s.mod_active(idx, "furina-c4-icd") {
        return;
    }
    s.add_status(idx, "furina-c4-icd", 300, true);
    s.add_energy(idx, "furina-c4", 4.0);
}
fn c6_heal(s: &mut Sim, idx: usize, target: usize, src: i32) {
    if s.ivar(idx, "furina-c6-heal-src") != src || !s.mod_active(idx, "furina-c6-ousia-heal") {
        return;
    }
    let amount = s.char_max_hp(idx) * 0.04;
    s.heal(
        idx,
        target,
        "Furina C6 Ousia Heal",
        amount,
        s.stat(idx, HEAL),
    );
    s.queue_char_task(target, Box::new(move |s| c6_heal(s, idx, target, src)), 60);
}
fn c6_callback(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || s.mod_active(idx, "furina-c6-icd") {
            return;
        }
        s.add_status(idx, "furina-c6-icd", 6, true);
        if s.ivar(idx, "furina-arkhe") == 0 {
            if !s.mod_active(idx, "furina-c6-ousia-heal") {
                let src = s.f;
                s.set_var(idx, "furina-c6-heal-src", src as f64);
                for target in 0..s.chars.len() {
                    s.queue_char_task(target, Box::new(move |s| c6_heal(s, idx, target, src)), 60);
                    s.add_status(target, "furina-c6-ousia-heal", 174, true);
                }
            } else {
                for target in 0..s.chars.len() {
                    s.extend_status(target, "furina-c6-ousia-heal", 174);
                }
            }
        } else {
            for target in 0..s.chars.len() {
                let amount = s.current_hp(target) * 0.01;
                s.drain_hp(target, "Furina C6 Pneuma Drain", amount);
            }
        }
        let n = s.ivar(idx, "furina-c6-count") + 1;
        s.set_var(idx, "furina-c6-count", n as f64);
        if n == 6 {
            s.delete_mod(idx, C6);
        }
    }))
}
fn c6_modify(s: &Sim, idx: usize, ai: &mut AttackInfo, extra: bool) -> bool {
    if s.chars[idx].cons < 6 || !s.mod_active(idx, C6) {
        return false;
    }
    ai.element = Element::Hydro;
    ai.ignore_infusion = true;
    let ratio = 0.18
        + if extra && s.ivar(idx, "furina-arkhe") == 1 {
            0.25
        } else {
            0.0
        };
    ai.flat_dmg = ratio * s.char_max_hp(idx);
    true
}
fn first_launch(s: &mut Sim, initial: f64) -> i32 {
    let off = ((s.rng.norm_float64() * 1.0403 + 4.073023273).max(0.0)).powf(1.0 / 0.728) - 7.0;
    (initial + off.min(7.0)).round() as i32
}
fn summon(s: &mut Sim, idx: usize, delay: i32, pneuma: bool) {
    s.add_task(
        Box::new(move |s| {
            let src = s.f;
            s.set_var(idx, "furina-summon-src", src as f64);
            if pneuma {
                s.add_task(Box::new(move |s| singer(s, idx, src)), 63);
            } else {
                for (which, (init, _, _)) in SALON_TIMING.into_iter().enumerate() {
                    let delay = first_launch(s, init);
                    s.add_task(Box::new(move |s| salon(s, idx, src, which, 0)), delay);
                }
            }
        }),
        delay,
    );
}
fn singer(s: &mut Sim, idx: usize, src: i32) {
    if s.ivar(idx, "furina-arkhe") != 1
        || s.ivar(idx, "furina-summon-src") != src
        || !s.mod_active(idx, SKILL_KEY)
    {
        return;
    }
    let lvl = char_talent(s, idx, 1);
    let amount = t::SKILLSINGERHEALFLAT[lvl] + t::SKILLSINGERHEALSCALE[lvl] * s.char_max_hp(idx);
    s.heal(
        idx,
        s.active,
        "Singer of Many Waters",
        amount,
        s.stat(idx, HEAL),
    );
    let delay = (120.0 * (1.0 - s.var(idx, "furina-a4-interval")) + 0.5) as i32;
    s.add_task(Box::new(move |s| singer(s, idx, src)), delay);
    if s.chars[idx].cons >= 4 {
        c4_energy(s, idx);
    }
}
fn salon(s: &mut Sim, idx: usize, src: i32, which: usize, tick: i32) {
    if s.ivar(idx, "furina-arkhe") != 0
        || s.ivar(idx, "furina-summon-src") != src
        || !s.mod_active(idx, SKILL_KEY)
    {
        return;
    }
    let (_, step, first_travel) = SALON_TIMING[which];
    // Chevalmarin's drain-to-hit delay grows from ~27f to ~37f during
    // the first five intervals in three observed summons. Approximate
    // this separately from the launch clock (no pet position tracking).
    let travel = match which {
        0 => first_travel + 2 * tick.min(5),
        _ => first_travel,
    };
    let (radius, drain, ability) = match which {
        0 => (0.5, 0.016, "Salon Member: Surintendante Chevalmarin"),
        1 => (2.5, 0.024, "Salon Member: Gentilhomme Usher"),
        _ => (3.5, 0.036, "Salon Member: Mademoiselle Crabaletta"),
    };
    let mut count = 0;
    for target in 0..s.chars.len() {
        if s.chars[target].hp_ratio <= 0.5 {
            continue;
        }
        count += 1;
        if s.active == target && s.anim_state == AnimState::Burst {
            continue;
        }
        let amt = s.char_max_hp(target) * drain;
        s.drain_hp(target, "Salon Solitaire", amt);
    }
    let lvl = char_talent(s, idx, 1);
    let mult = match which {
        0 => t::SKILLCHEVALMARIN[lvl],
        1 => t::SKILLUSHER[lvl],
        _ => t::SKILLCRABALETTA[lvl],
    };
    let mut ai = AttackInfo::new(idx, ability, tag::ELEMENTAL_ART, Element::Hydro);
    ai.durability = 25.0;
    // Lock the eligible party count at launch. Fanfare can change Furina's
    // Max HP during travel, so scale from the same snapshot as the hit.
    ai.use_hp = true;
    ai.mult = mult * (1.0 + 0.1 * count as f64);
    if which != 2 {
        ai.icd_tag = if which == 0 {
            icd_tag::FURINA_CHEVALMARIN
        } else {
            icd_tag::FURINA_USHER
        };
        ai.icd_group = icd_group::FURINA_SALON_SOLITAIRE;
    }
    let pat = s.pat_circle_on_primary(radius);
    s.add_task(
        Box::new(move |s| {
            if s.ivar(idx, "furina-summon-src") != src || !s.mod_active(idx, SKILL_KEY) {
                return;
            }
            let cb: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
                if !cb.target_is_enemy {
                    return;
                }
                if !s.mod_active(idx, "furina-skill-particle-icd") {
                    s.add_status(idx, "furina-skill-particle-icd", 150, true);
                    s.queue_particle("furina", 1.0, Element::Hydro, s.chars[idx].particle_delay);
                }
                if s.chars[idx].cons >= 4 {
                    c4_energy(s, idx);
                }
            }));
            s.queue_attack(ai, pat, 0, 0, vec![cb]);
        }),
        travel,
    );
    // Round absolute offsets from the first drain, so fractional frames carry
    // over. Drawing a fresh launch offset each time also jitters the hit ICD.
    let offset = |n: i32| (n as f64 * step).round() as i32;
    let next = offset(tick + 1) - offset(tick);
    s.add_task(Box::new(move |s| salon(s, idx, src, which, tick + 1)), next);
}
fn arkhe_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, _: &AttackCB| {
        let arkhe = s.ivar(idx, "furina-arkhe");
        let key = if arkhe == 0 {
            "spiritbreath-thorn-icd"
        } else {
            "surging-blade-icd"
        };
        if s.mod_active(idx, key) {
            return;
        }
        s.add_status(idx, key, 360, true);
        let pos = calc_offset_point(s.player_pos, Point::new(0.0, -0.3), s.player_dir);
        s.queue_char_task(
            idx,
            Box::new(move |s| {
                let name = if s.ivar(idx, "furina-arkhe") == 0 {
                    "Spiritbreath Thorn (furina)"
                } else {
                    "Surging Blade (furina)"
                };
                let mut ai = AttackInfo::new(idx, name, tag::NORMAL, Element::Hydro);
                ai.strike_type = StrikeType::Slash;
                ai.mult = t::ARKHE[char_talent(s, idx, 0)];
                ai.ignore_infusion = true;
                if s.chars[idx].cons >= 6 && s.mod_active(idx, C6) {
                    ai.flat_dmg = 0.18 * s.char_max_hp(idx);
                }
                let pat = AttackPattern::new_box(pos, 1.2, 4.5, default_direction());
                s.queue_attack(ai, pat, 0, 0, Vec::new());
            }),
            30,
        );
    }))
}
impl CharacterKit for FurinaKit {
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        if s.chars[idx].ascension >= 1 {
            s.subscribe(EV_HEAL, "furina-a1", move |s, e| {
                let Event::Heal {
                    caller,
                    target,
                    overheal,
                    party_was_full,
                    ..
                } = e
                else {
                    return;
                };
                if *caller == idx || *overheal <= 0.0 || *target != s.active {
                    return;
                }
                if !s.mod_active(idx, "furina-a1") {
                    // A heal cast at full party HP does not pre-charge Waltz.
                    // Check before any party member has received this heal.
                    if *party_was_full {
                        return;
                    }
                    let src = s.f;
                    s.set_var(idx, "furina-a1-src", src as f64);
                    s.add_task(Box::new(move |s| a1_heal(s, idx, src)), WALTZ_INTERVAL);
                }
                s.add_status(idx, "furina-a1", 240, false);
            });
        }
        if s.chars[idx].ascension >= 4 {
            let f: AttackFn = Box::new(move |s, _, ai, _, _| {
                if ai.attack_tag != tag::ELEMENTAL_ART || !ai.abil.contains("Salon Member") {
                    return None;
                }
                let mut v = new_stats();
                v[DMG_P] = s.var(idx, "furina-a4-dmg");
                Some(v)
            });
            s.add_attack_mod(idx, "furina-a4", -1, false, f);
            a4_tick(s, idx);
        }
        if s.chars[idx].cons >= 2 {
            let f: StatFn = Box::new(move |s, _| {
                if !s.mod_active(idx, BURST_KEY) {
                    return None;
                }
                let max = if s.chars[idx].cons >= 1 { 400.0 } else { 300.0 };
                let mut v = new_stats();
                v[HPP] = (s.var(idx, "furina-fanfare") - max).max(0.0) * 0.0035;
                Some(v)
            });
            s.add_stat_mod(idx, "furina-c2-hp", -1, false, HPP, false, f, None);
        }
        s.subscribe(EV_HP_DRAIN, "furina-fanfare-on-hp-drain", move |s, e| {
            if !s.mod_active(idx, BURST_KEY) {
                return;
            }
            let Event::HpDrain { target, amount, .. } = e else {
                return;
            };
            if *amount > 0.0 {
                let v = *amount / s.char_max_hp(*target) * 100.0;
                fanfare(s, idx, v);
            }
        });
        s.subscribe(EV_HEAL, "furina-fanfare-on-heal", move |s, e| {
            if !s.mod_active(idx, BURST_KEY) {
                return;
            }
            let Event::Heal {
                target,
                amount,
                overheal,
                ..
            } = e
            else {
                return;
            };
            if *amount <= 0.0 || (*amount - *overheal).abs() <= 1e-9 {
                return;
            }
            let v = (*amount - *overheal) / s.char_max_hp(*target) * 100.0;
            fanfare(s, idx, v);
        });
        for target in 0..s.chars.len() {
            let f: AttackFn = Box::new(move |s, _, _, _, _| {
                if !s.mod_active(idx, BURST_KEY) {
                    return None;
                }
                let max = if s.chars[idx].cons >= 1 { 400.0 } else { 300.0 };
                let mut v = new_stats();
                v[DMG_P] = s.var(idx, "furina-fanfare").min(max)
                    * t::BURSTFANFAREDMGRATIO[char_talent(s, idx, 2)];
                Some(v)
            });
            s.add_attack_mod(target, "furina-burst-damage-buff", -1, false, f);
            let f: HealFn = Box::new(move |s, _| {
                if !s.mod_active(idx, BURST_KEY) {
                    return 0.0;
                }
                let max = if s.chars[idx].cons >= 1 { 400.0 } else { 300.0 };
                s.var(idx, "furina-fanfare").min(max)
                    * t::BURSTFANFAREHBRATIO[char_talent(s, idx, 2)]
            });
            s.add_heal_bonus_mod(target, "furina-burst-heal-buff", f);
        }
        Ok(())
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn allow_charge_without_normal(&self, _: &Sim, _: usize) -> bool {
        true
    }
    fn condition(&mut self, s: &Sim, idx: usize, f: &[String]) -> Option<Result<f64, String>> {
        match f.first().map(String::as_str) {
            Some("ousia") => Some(Ok(if s.ivar(idx, "furina-arkhe") == 0 {
                1.0
            } else {
                0.0
            })),
            Some("fanfare") => Some(Ok(if s.mod_active(idx, BURST_KEY) {
                s.var(idx, "furina-fanfare")
            } else {
                0.0
            })),
            Some("c6-count") => Some(Ok(s.var(idx, "furina-c6-count"))),
            _ => None,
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
                let n = s.chars[idx].normal_counter as usize;
                let hit = [15, 12, 21, 27][n];
                let mut ai =
                    AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.strike_type = if n == 0 {
                    StrikeType::Spear
                } else {
                    StrikeType::Slash
                };
                ai.durability = 25.0;
                ai.mult = t::ATTACK[n][char_talent(s, idx, 0)];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = if n < 2 { 0.6 } else { 1.2 };
                ai.can_be_defense_halted = true;
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let empowered = c6_modify(s, idx, &mut ai, true);
                        let j = s.chars[idx].normal_counter as usize;
                        let off = if empowered {
                            [-0.1, 0.1, 0.8, -2.5][j]
                        } else {
                            [-0.1, 0.1, 0.5, -2.5][j]
                        };
                        let pat = match j {
                            0 => s.pat_box_on_player(
                                Some(Point::new(0.0, off)),
                                1.5,
                                if empowered { 3.0 } else { 2.8 },
                            ),
                            1 => s.pat_circle_on_player(
                                Some(Point::new(0.0, off)),
                                if empowered { 2.3 } else { 1.7 },
                            ),
                            2 => s.pat_circle_on_player(
                                Some(Point::new(0.0, off)),
                                if empowered { 2.2 } else { 1.9 },
                            ),
                            _ => s.pat_box_on_player(
                                Some(Point::new(0.0, off)),
                                if empowered { 6.0 } else { 5.0 },
                                if empowered { 7.0 } else { 6.0 },
                            ),
                        };
                        let mut cbs = vec![arkhe_cb(idx)];
                        if empowered {
                            cbs.push(c6_callback(idx));
                        }
                        s.queue_attack(ai, pat, 0, 0, cbs);
                    }),
                    hit,
                );
                let info = normal_attack_info(s, idx, &FRAMES, n, hit);
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Charge => {
                let windup = if s.anim_state == AnimState::NormalAttack {
                    11
                } else {
                    0
                };
                let arkhe = s.ivar(idx, "furina-arkhe");
                let mut ai = AttackInfo::new(
                    idx,
                    if arkhe == 0 {
                        "Charge Ousia"
                    } else {
                        "Charge Pneuma"
                    },
                    tag::EXTRA,
                    Element::Physical,
                );
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.hitlag_halt_frames = 1.2;
                ai.mult = t::CHARGE[char_talent(s, idx, 0)];
                let pat = s.pat_circle_on_player(None, 2.6);
                let hit = 33 - windup;
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let c = c6_modify(s, idx, &mut ai, true);
                        s.queue_attack(
                            ai,
                            pat,
                            0,
                            0,
                            if c {
                                vec![c6_callback(idx)]
                            } else {
                                Vec::new()
                            },
                        );
                    }),
                    hit,
                );
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let pneuma = arkhe == 0;
                        s.set_var(idx, "furina-arkhe", if pneuma { 1.0 } else { 0.0 });
                        if s.mod_active(idx, SKILL_KEY) {
                            summon(s, idx, 0, pneuma);
                        }
                    }),
                    hit + 1,
                );
                let mut f = init_abil_slice(253 - windup);
                f[ATTACK] = 37 - windup;
                f[SKILL] = 47 - windup;
                f[BURST] = hit;
                f[DASH] = hit;
                f[JUMP] = hit;
                f[SWAP] = hit;
                Ok(ActionInfo::abil(f, hit, AnimState::ChargeAttack))
            }
            Action::Skill => {
                if s.chars[idx].cons >= 6 {
                    s.set_var(idx, "furina-c6-count", 0.0);
                    s.add_status(idx, C6, 600, true);
                }
                if s.ivar(idx, "furina-arkhe") == 0 {
                    let mut ai = AttackInfo::new(
                        idx,
                        "Salon Solitaire: Ousia Bubble",
                        tag::ELEMENTAL_ART,
                        Element::Hydro,
                    );
                    ai.durability = 25.0;
                    ai.flat_dmg = t::SKILLOUSIABUBBLE[char_talent(s, idx, 1)] * s.char_max_hp(idx);
                    let pat = s.pat_circle_on_player(None, 5.0);
                    s.queue_attack(ai, pat, 18, 18, Vec::new());
                    s.add_status(idx, SKILL_KEY, 1754, false);
                    summon(s, idx, 18, false);
                    s.set_cd(idx, Action::Skill, 1200);
                    let mut f = init_abil_slice(54);
                    f[ATTACK] = 53;
                    f[CHARGE] = 53;
                    f[DASH] = 18;
                    f[JUMP] = 18;
                    f[WALK] = 42;
                    f[SWAP] = 53;
                    Ok(ActionInfo::abil(f, 18, AnimState::Skill))
                } else {
                    s.add_status(idx, SKILL_KEY, 1746, false);
                    summon(s, idx, 10, true);
                    s.set_cd_with_delay(idx, Action::Skill, 1200, 10);
                    let mut f = init_abil_slice(57);
                    f[ATTACK] = 56;
                    f[CHARGE] = 56;
                    f[DASH] = 15;
                    f[JUMP] = 18;
                    f[WALK] = 41;
                    f[SWAP] = 56;
                    Ok(ActionInfo::abil(f, 15, AnimState::Skill))
                }
            }
            Action::Burst => {
                let mut ai = AttackInfo::new(
                    idx,
                    "Let the People Rejoice",
                    tag::ELEMENTAL_BURST,
                    Element::Hydro,
                );
                ai.durability = 25.0;
                ai.flat_dmg = s.char_max_hp(idx) * t::BURSTDMG[char_talent(s, idx, 2)];
                s.set_var(idx, "furina-fanfare", 0.0);
                s.delete_mod(idx, BURST_KEY);
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        if s.chars[idx].cons >= 1 {
                            s.set_var(idx, "furina-fanfare", 150.0);
                        }
                        s.add_status(idx, BURST_KEY, 1092, true);
                    }),
                    95,
                );
                let pat = s.pat_circle_on_player(None, 5.0);
                s.queue_attack(ai, pat, 98, 98, Vec::new());
                s.set_cd(idx, Action::Burst, 900);
                s.consume_energy(idx, 7);
                let mut f = init_abil_slice(121);
                f[ATTACK] = 113;
                f[CHARGE] = 113;
                f[SKILL] = 114;
                f[DASH] = 115;
                f[JUMP] = 115;
                f[SWAP] = 111;
                Ok(ActionInfo::abil(f, 111, AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge => {
                if s.airborne != AirborneSource::Xianyun {
                    return Err(format!("{} can only be used while airborne", a.name()));
                }
                let high = a == Action::HighPlunge;
                let lvl = char_talent(s, idx, 0);
                let off = Some(Point::new(0.0, 1.0));
                if *p.get("collision").unwrap_or(&0) > 0 {
                    let mut ai =
                        AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
                    ai.strike_type = StrikeType::Slash;
                    ai.mult = t::COLLISION[lvl];
                    c6_modify(s, idx, &mut ai, false);
                    let pat = s.pat_circle_on_player(off, 1.0);
                    s.queue_attack(ai, pat, 40, 40, Vec::new());
                }
                let hit = if high { 47 } else { 46 };
                let mut ai = AttackInfo::new(
                    idx,
                    if high { "High Plunge" } else { "Low Plunge" },
                    tag::PLUNGE,
                    Element::Physical,
                );
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = if high { 150.0 } else { 100.0 };
                ai.durability = 25.0;
                ai.mult = if high {
                    t::HIGHPLUNGE[lvl]
                } else {
                    t::LOWPLUNGE[lvl]
                };
                let c = c6_modify(s, idx, &mut ai, true);
                let pat = s.pat_circle_on_player(off, if high { 5.0 } else { 3.0 });
                s.queue_attack(
                    ai,
                    pat,
                    hit,
                    hit,
                    if c {
                        vec![c6_callback(idx)]
                    } else {
                        Vec::new()
                    },
                );
                let mut f = init_abil_slice(if high { 76 } else { 75 });
                f[ATTACK] = if high { 59 } else { 58 };
                f[CHARGE] = if high { 55 } else { 56 };
                f[SKILL] = if high { 59 } else { 58 };
                f[BURST] = f[SKILL];
                f[DASH] = hit;
                f[WALK] = if high { 74 } else { 73 };
                f[SWAP] = if high { 63 } else { 60 };
                Ok(ActionInfo::abil(f, hit, AnimState::PlungeAttack))
            }
            Action::Dash => Ok(s.default_dash(idx, p)),
            Action::Jump => Ok(s.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
