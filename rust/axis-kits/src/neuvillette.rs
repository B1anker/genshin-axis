use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::neuvillette as t;
use axis_gcsl::attr::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

pub struct NeuvilletteKit;
const DROP: i32 = 5;
const JUDGEMENT: &str = "Charged Attack: Equitable Judgment";
const FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut f = [[0; FRAMES_LEN]; 3];
    f[0] = init_normal_cancel_slice(19, 36);
    f[0][ATTACK] = 29;
    f[0][CHARGE] = 20;
    f[1] = init_normal_cancel_slice(16, 33);
    f[1][ATTACK] = 31;
    f[1][CHARGE] = 22;
    f[2] = init_normal_cancel_slice(32, 62);
    f[2][WALK] = 61;
    f[2][CHARGE] = 51;
    f
};
pub(crate) fn add_drop_kind(s: &mut Sim, idx: usize, pos: Point, kind: i32) {
    let g = Gadget {
        key: 0,
        owner: idx,
        pos,
        radius: 1.0,
        direction: default_direction(),
        alive: true,
        duration: 878,
        timer: 0,
        src: s.f,
        info: AttackInfo::new(idx, "Sourcewater Droplet", tag::NONE, Element::NoElement),
        snapshot: Snapshot::empty(),
        guoba_flame_range: 0.0,
        callbacks: Vec::new(),
        kind,
        core_actor: idx,
        core_src: s.f,
        char_src: s.f,
        ele: Element::NoElement,
        earliest_pickup: 0,
        shield_hp: 0.0,
        shield_em_bonus: 0.0,
        on_hit: None,
        on_tick: None,
        typ: 0,
        think_interval: 0,
        since_last_think: 0,
        on_think: None,
        on_kill: None,
        on_expiry: None,
        stellar: None,
        bountiful: false,
        on_player_touch: None,
        proxy: None,
    };
    s.add_gadget(g);
}
fn drop_near(s: &mut Sim, idx: usize, offset: Point, min: f64, max: f64) {
    let center = calc_offset_point(s.player_pos, offset, s.player_dir);
    let pos = s.calc_random_point_from_center(center, min, max);
    add_drop_kind(s, idx, pos, DROP);
}
fn droplets(s: &Sim, c6: bool) -> Vec<usize> {
    let fan = s.pat_circle_fan_on_player(None, 14.0, 80.0);
    let rect = s.pat_box_on_player(Some(Point::new(0.0, -7.0)), 8.0, 18.0);
    let circle = s.pat_circle_on_player(None, 15.0);
    s.gadgets
        .iter()
        .enumerate()
        .filter(|(_, g)| {
            g.alive
                && (g.kind == DROP || g.kind == 6 || g.kind == 7)
                && if c6 {
                    circle.shape.point_in_shape(g.pos)
                } else {
                    rect.shape.point_in_shape(g.pos) || fan.shape.point_in_shape(g.pos)
                }
        })
        .map(|(i, _)| i)
        .collect()
}
fn consume(s: &mut Sim, idx: usize, g: usize) {
    let key = s.gadgets[g].key;
    for drop in &mut s.gadgets {
        if drop.key == key {
            drop.alive = false;
        }
    }
    s.queue_char_task(
        idx,
        Box::new(move |s| {
            let heal = s.char_max_hp(idx) * 0.16;
            s.heal(
                idx,
                idx,
                "Sourcewater Droplets Healing",
                heal,
                s.stat(idx, HEAL),
            );
        }),
        5,
    );
}
fn find_drops(s: &mut Sim, idx: usize) -> usize {
    let all = droplets(s, false);
    let order = s.rng.perm(all.len());
    let mut n = 0;
    for i in order {
        consume(s, idx, all[i]);
        n += 1;
        if n == 3 {
            break;
        }
    }
    n
}
fn skill_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if !done.replace(true) {
            let Some(e) = s.enemies.iter().position(|e| e.key == cb.target_key) else {
                return;
            };
            let dist = s.enemies[e].pos.distance(s.player_pos);
            let k = if dist <= 5.0 {
                0
            } else if dist <= 10.0 {
                1
            } else {
                2
            };
            let offsets = [
                [[-1.0, 3.0], [0.0, 3.8], [1.0, 3.0]],
                [[-2.0, 7.0], [0.0, 8.0], [2.0, 7.0]],
                [[-3.0, 10.0], [0.0, 11.0], [3.0, 10.0]],
            ];
            let ranges = [
                [[0.5, 1.5], [0.5, 1.5], [0.5, 1.5]],
                [[1.0, 2.5], [3.5, 4.0], [1.0, 2.5]],
                [[2.0, 3.0], [2.0, 4.0], [2.0, 3.0]],
            ];
            for j in 0..3 {
                drop_near(
                    s,
                    idx,
                    Point::new(offsets[k][j][0], offsets[k][j][1]),
                    ranges[k][j][0],
                    ranges[k][j][1],
                );
            }
        }
        if !s.mod_active(idx, "neuvillette-particle-icd") {
            s.add_status(idx, "neuvillette-particle-icd", 18, true);
            s.queue_particle(
                "neuvillette",
                4.0,
                Element::Hydro,
                s.chars[idx].particle_delay,
            );
        }
    }))
}
fn stacks(s: &Sim, idx: usize) -> i32 {
    if s.chars[idx].ascension < 1 {
        return 0;
    }
    let mut n = if s.chars[idx].cons >= 1 { 1 } else { 0 };
    for k in [
        "bloom",
        "lunarbloom",
        "crystallize-hydro",
        "electro-charged",
        "lunar-charged",
        "lunar-crystallize",
        "frozen",
        "swirl-hydro",
        "vaporize",
    ] {
        if s.mod_active(idx, &format!("neuv-a1-{k}")) {
            n += 1;
            if n == 3 {
                break;
            }
        }
    }
    n.min(3)
}
fn c6_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || s.mod_active(idx, "neuvillette-c6-icd") {
            return;
        }
        s.add_status(idx, "neuvillette-c6-icd", 120, true);
        let mut ai = AttackInfo::new(
            idx,
            "Charged Attack: Equitable Judgment (C6)",
            tag::EXTRA,
            Element::Hydro,
        );
        ai.icd_tag = icd_tag::NEUVILLETTE_C6;
        ai.strike_type = StrikeType::Pierce;
        ai.durability = 25.0;
        ai.flat_dmg = 0.1 * s.char_max_hp(idx) * [1.0, 1.1, 1.25, 1.6][stacks(s, idx) as usize];
        let pat = s.pat_circle_on_primary(0.5);
        s.queue_attack(ai.clone(), pat.clone(), 29, 29, Vec::new());
        s.queue_attack(ai, pat, 29, 29, Vec::new());
    }))
}
fn wave(s: &mut Sim, idx: usize) {
    let mut ai = AttackInfo::new(idx, JUDGEMENT, tag::EXTRA, Element::Hydro);
    ai.icd_tag = icd_tag::EXTRA_ATTACK;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.flat_dmg = if s.chars[idx].ascension >= 1 {
        t::CHARGEJUDGEMENT[char_talent(s, idx, 0)]
            * s.char_max_hp(idx)
            * [1.0, 1.1, 1.25, 1.6][stacks(s, idx) as usize]
    } else {
        s.var(idx, "neuv-charge-flat")
    };
    let pat = s.pat_box_on_player(None, 3.5, 15.0);
    s.queue_attack(
        ai,
        pat,
        0,
        0,
        if s.chars[idx].cons >= 6 {
            vec![c6_cb(idx)]
        } else {
            Vec::new()
        },
    );
}
fn tick_delay(tick: i32) -> i32 {
    if tick == 1 {
        6
    } else if tick == 2 {
        22
    } else {
        25
    }
}
fn judgement_tick(s: &mut Sim, idx: usize, src: i32, tick: i32, max_tick: i32, last: bool) {
    if s.ivar(idx, "neuv-charge-start") != src || s.f > src + s.ivar(idx, "neuv-charge-duration") {
        return;
    }
    if last {
        if s.f == src + s.ivar(idx, "neuv-charge-duration") {
            wave(s, idx);
            s.swap_cd = 27;
        } else {
            s.set_var(idx, "neuv-tick-length", s.var(idx, "neuv-tick-extend"));
        }
        return;
    }
    wave(s, idx);
    if tick == max_tick {
        s.set_var(idx, "neuv-early", 1.0);
        return;
    }
    let delay = tick_delay(tick + 1);
    let next = s.f - src + delay;
    s.add_task(
        Box::new(move |s| judgement_tick(s, idx, src, tick + 1, max_tick, false)),
        delay,
    );
    let duration = s.ivar(idx, "neuv-charge-duration");
    if next > duration {
        let d = duration - s.ivar(idx, "neuv-tick-length");
        s.add_task(
            Box::new(move |s| judgement_tick(s, idx, src, tick + 1, max_tick, true)),
            d,
        );
        s.set_var(idx, "neuv-tick-length", duration as f64);
        s.set_var(idx, "neuv-tick-extend", next as f64);
    } else {
        s.set_var(idx, "neuv-tick-length", next as f64);
    }
}
fn consume_hp(s: &mut Sim, idx: usize, src: i32) {
    if s.ivar(idx, "neuv-charge-start") != src || s.f > src + s.ivar(idx, "neuv-charge-duration") {
        return;
    }
    if s.chars[idx].hp_ratio > 0.5 {
        let amount = s.char_max_hp(idx) * 0.08;
        s.drain_hp(idx, JUDGEMENT, amount);
    }
    s.queue_char_task(idx, Box::new(move |s| consume_hp(s, idx, src)), 30);
}
fn c6_check(s: &mut Sim, idx: usize, src: i32) {
    if s.ivar(idx, "neuv-charge-start") != src || s.f > src + s.ivar(idx, "neuv-tick-length") {
        return;
    }
    if src + s.ivar(idx, "neuv-charge-duration") - s.f <= 60 {
        if let Some(g) = droplets(s, true).first().copied() {
            consume(s, idx, g);
            let d = s.ivar(idx, "neuv-charge-duration") + 60;
            s.set_var(idx, "neuv-charge-duration", d as f64);
        }
    }
    s.queue_char_task(idx, Box::new(move |s| c6_check(s, idx, src)), 18);
}
fn burst_drop(s: &mut Sim, idx: usize, i: usize, ai: AttackInfo) {
    let offsets: [&[[f64; 2]]; 3] = [
        &[[0.0, 7.0], [-1.0, 7.5], [0.8, 6.5]],
        &[[-3.5, 7.5], [-2.5, 6.0]],
        &[[3.3, 6.0]],
    ];
    let ranges = [[0.5, 2.0], [0.5, 1.2], [0.5, 1.2]];
    for off in offsets[i] {
        drop_near(
            s,
            idx,
            Point::new(off[0], off[1]),
            ranges[i][0],
            ranges[i][1],
        );
    }
    let pat = if i == 0 {
        s.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 8.0)
    } else {
        let target = s.primary_target();
        let pos = if s.enemies[target].pos.distance(s.player_pos) <= 10.0 {
            let base = calc_offset_point(
                s.enemies[target].pos,
                Point::new(if i == 1 { 1.5 } else { -1.5 }, 0.0),
                default_direction(),
            );
            s.calc_random_point_from_center(base, 0.0, 1.5)
        } else {
            calc_offset_point(
                s.player_pos,
                if i == 1 {
                    Point::new(-3.0, 7.5)
                } else {
                    Point::new(4.0, 6.0)
                },
                s.player_dir,
            )
        };
        AttackPattern::new_circle(pos, 5.0, default_direction(), 360.0)
    };
    s.queue_attack(ai, pat, 0, 0, Vec::new());
}
fn end_charge(s: &mut Sim, idx: usize) {
    if s.anim_state == AnimState::ChargeAttack && s.ivar(idx, "neuv-judgement-active") != 0 {
        s.swap_cd = (60 - (s.f - s.ivar(idx, "neuv-last-swap"))).max(0);
    }
    s.set_var(idx, "neuv-judgement-active", 0.0);
    s.set_var(idx, "neuv-early", 0.0);
}
impl CharacterKit for NeuvilletteKit {
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        if s.chars[idx].ascension >= 1 {
            for (event, key) in [
                (EV_BLOOM, "bloom"),
                (EV_LUNAR_BLOOM, "lunarbloom"),
                (EV_CRYSTALLIZE_HYDRO, "crystallize-hydro"),
                (EV_ELECTROCHARGED, "electro-charged"),
                (EV_LUNAR_CHARGED, "lunar-charged"),
                (EV_LUNAR_CRYSTALLIZE, "lunar-crystallize"),
                (EV_FROZEN, "frozen"),
                (EV_VAPORIZE, "vaporize"),
            ] {
                let modkey = format!("neuv-a1-{key}");
                s.subscribe(event, &modkey.clone(), move |s, _| {
                    s.add_status(idx, &modkey, 1800, true)
                });
            }
            s.subscribe(EV_REACTION, "neuv-a1-swirl", move |s, e| {
                if let Event::Reaction { reaction, .. } = e {
                    if reaction == "swirl-hydro" {
                        s.add_status(idx, "neuv-a1-swirl-hydro", 1800, true);
                    }
                }
            });
        }
        if s.chars[idx].ascension >= 4 {
            let f: StatFn = Box::new(move |s, _| {
                let mut v = new_stats();
                v[HYDRO_P] = s.var(idx, "neuv-a4-buff");
                Some(v)
            });
            s.add_stat_mod(idx, "neuvillette-a4", -1, false, HYDRO_P, true, f, None);
            s.subscribe(EV_HP_DRAIN, "neuv-a4-drain", move |s, e| {
                if let Event::HpDrain { target, amount, .. } = e {
                    if *target == idx && *amount > 0.0 {
                        s.set_var(
                            idx,
                            "neuv-a4-buff",
                            ((s.chars[idx].hp_ratio - 0.3) * 0.6).clamp(0.0, 0.3),
                        );
                    }
                }
            });
            s.subscribe(EV_HEAL, "neuv-a4-heal", move |s, e| {
                if let Event::Heal {
                    target,
                    amount,
                    overheal,
                    ..
                } = e
                {
                    if *target == idx && *amount > 0.0 && (*amount - *overheal).abs() > 1e-9 {
                        s.set_var(
                            idx,
                            "neuv-a4-buff",
                            ((s.chars[idx].hp_ratio - 0.3) * 0.6).clamp(0.0, 0.3),
                        );
                    }
                }
            });
        }
        if s.chars[idx].cons >= 2 && s.chars[idx].ascension >= 1 {
            let f: AttackFn = Box::new(move |s, _, ai, _, _| {
                if !ai.abil.contains(JUDGEMENT) {
                    return None;
                }
                let mut v = new_stats();
                v[CD] = 0.14 * stacks(s, idx) as f64;
                Some(v)
            });
            s.add_attack_mod(idx, "neuvillette-c2", -1, false, f);
        }
        if s.chars[idx].cons >= 4 {
            s.subscribe(EV_HEAL, "neuvillette-c4", move |s, e| {
                let Event::Heal { target, .. } = e else {
                    return;
                };
                if s.active != idx || *target != idx || s.mod_active(idx, "neuvillette-c4-icd") {
                    return;
                }
                s.add_status(idx, "neuvillette-c4-icd", 240, true);
                drop_near(s, idx, Point::new(0.0, 8.0), 1.3, 3.0);
            });
        }
        s.subscribe(EV_CHARACTER_SWAP, "neuvillette-swap", move |s, e| {
            if let Event::CharacterSwap { next, .. } = e {
                if *next == idx {
                    s.set_var(idx, "neuv-last-swap", s.f as f64);
                }
            }
        });
        Ok(())
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn action_stam(&self, _: &Sim, _: usize, a: Action, _: &HashMap<String, i32>) -> Option<f64> {
        if a == Action::Charge {
            Some(0.0)
        } else {
            None
        }
    }
    fn next_queue_item_is_valid(
        &self,
        s: &Sim,
        idx: usize,
        action: Action,
    ) -> Option<Result<(), String>> {
        if action == Action::Walk && s.ivar(idx, "neuv-early") != 0 {
            Some(Err(
                "neuvillette: Cannot early cancel Charged Attack: Equitable Judgement with Walk"
                    .into(),
            ))
        } else {
            None
        }
    }
    fn condition(&mut self, s: &Sim, _: usize, f: &[String]) -> Option<Result<f64, String>> {
        match f.first().map(String::as_str) {
            Some("droplets") => Some(Ok(droplets(s, false).len() as f64)),
            Some("droplets-c6") => Some(Ok(droplets(s, true).len() as f64)),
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
                if s.ivar(idx, "neuv-early") != 0 {
                    return Err("neuvillette: Cannot early cancel Charged Attack: Equitable Judgement with Normal Attack".into());
                }
                let n = s.chars[idx].normal_counter as usize;
                let hit = [19, 16, 32][n];
                let mut ai =
                    AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Hydro);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.durability = 25.0;
                ai.mult = t::ATTACK[n][char_talent(s, idx, 0)];
                let pat = s.pat_circle_on_primary([1.0, 1.0, 1.5][n]);
                s.queue_attack(ai, pat, hit, hit, Vec::new());
                let info = normal_attack_info(s, idx, &FRAMES, n, hit);
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Skill => {
                end_charge(s, idx);
                let mut ai = AttackInfo::new(
                    idx,
                    "O Tears, I Shall Repay",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                );
                ai.durability = 25.0;
                ai.flat_dmg = t::SKILL[char_talent(s, idx, 1)] * s.char_max_hp(idx);
                let pos = s.enemies[s.primary_target()].pos;
                s.queue_attack(
                    ai,
                    AttackPattern::new_circle(pos, 6.0, default_direction(), 360.0),
                    23,
                    23,
                    vec![skill_cb(idx)],
                );
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        if s.mod_active(idx, "neuvillette-aligned-icd") {
                            return;
                        }
                        s.add_status(idx, "neuvillette-aligned-icd", 600, true);
                        let mut ai = AttackInfo::new(
                            idx,
                            "Spiritbreath Thorn (neuvillette)",
                            tag::ELEMENTAL_ART,
                            Element::Hydro,
                        );
                        ai.strike_type = StrikeType::Spear;
                        ai.mult = t::THORN[char_talent(s, idx, 1)];
                        ai.hitlag_factor = 0.01;
                        ai.can_be_defense_halted = true;
                        s.queue_attack(
                            ai,
                            AttackPattern::new_circle(pos, 4.5, default_direction(), 360.0),
                            37,
                            37,
                            Vec::new(),
                        );
                    }),
                    23,
                );
                s.set_cd_with_delay(idx, Action::Skill, 720, 20);
                let mut f = init_abil_slice(42);
                f[CHARGE] = 21;
                f[BURST] = 30;
                f[DASH] = 29;
                f[JUMP] = 32;
                f[WALK] = 41;
                f[SWAP] = 29;
                Ok(ActionInfo::abil(f, 21, AnimState::Skill))
            }
            Action::Burst => {
                end_charge(s, idx);
                let max = s.char_max_hp(idx);
                let lvl = char_talent(s, idx, 2);
                for i in 0..3 {
                    let mut ai = AttackInfo::new(
                        idx,
                        if i == 0 {
                            "O Tides, I Have Returned: Skill DMG"
                        } else {
                            "O Tides, I Have Returned: Waterfall DMG"
                        },
                        tag::ELEMENTAL_BURST,
                        Element::Hydro,
                    );
                    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                    ai.durability = 25.0;
                    ai.flat_dmg = if i == 0 {
                        t::BURST[lvl]
                    } else {
                        t::BURSTWATERFALL[lvl]
                    } * max;
                    s.queue_char_task(
                        idx,
                        Box::new(move |s| burst_drop(s, idx, i, ai)),
                        [95, 135, 154][i],
                    );
                }
                s.set_cd(idx, Action::Burst, 1080);
                s.consume_energy(idx, 4);
                let mut f = init_abil_slice(135);
                f[CHARGE] = 133;
                f[SKILL] = 127;
                f[DASH] = 127;
                f[JUMP] = 128;
                f[WALK] = 134;
                f[SWAP] = 120;
                Ok(ActionInfo::abil(f, 120, AnimState::Burst))
            }
            Action::Charge => {
                if s.ivar(idx, "neuv-early") != 0 {
                    return Err("neuvillette: Cannot early cancel Charged Attack: Equitable Judgement with Charged Attack".into());
                }
                let windup = if matches!(
                    s.anim_state,
                    AnimState::Idle
                        | AnimState::Dash
                        | AnimState::Jump
                        | AnimState::Walk
                        | AnimState::Swap
                ) {
                    14
                } else {
                    0
                };
                let short = *p.get("short").unwrap_or(&0) != 0;
                if short {
                    s.set_var(idx, "neuv-judgement-active", 0.0);
                    s.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            find_drops(s, idx);
                            if s.stam > 50.0 {
                                s.stam -= 50.0;
                                s.last_stam_use = s.f;
                                let mut ai = AttackInfo::new(
                                    idx,
                                    "Charge Attack",
                                    tag::EXTRA,
                                    Element::Hydro,
                                );
                                ai.strike_type = StrikeType::Pierce;
                                ai.durability = 25.0;
                                ai.mult = t::CHARGE[char_talent(s, idx, 0)];
                                let pat = s.pat_box_on_player(None, 3.0, 8.0);
                                s.queue_attack(ai, pat, 27 + windup, 27 + windup, Vec::new());
                            }
                        }),
                        windup + 3,
                    );
                    let mut f = init_abil_slice(87 + windup);
                    f[CHARGE] = 69 + windup;
                    f[SKILL] = 26 + windup;
                    f[BURST] = 27 + windup;
                    f[DASH] = 25 + windup;
                    f[JUMP] = 26 + windup;
                    f[WALK] = 61 + windup;
                    f[SWAP] = 58 + windup;
                    return Ok(ActionInfo::abil(f, 25 + windup, AnimState::ChargeAttack));
                }
                s.set_var(idx, "neuv-judgement-active", 1.0);
                s.set_var(idx, "neuv-charge-duration", 0.0);
                s.set_var(idx, "neuv-tick-length", 6.0);
                s.set_var(idx, "neuv-legal", 0.0);
                let maxtick = p.get("ticks").copied().map(|v| v.max(1)).unwrap_or(-1);
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let n = find_drops(s, idx);
                        let flat = t::CHARGEJUDGEMENT[char_talent(s, idx, 0)] * s.char_max_hp(idx);
                        s.set_var(idx, "neuv-charge-flat", flat);
                        let legal = 209 - [0, 57, 111, 209][n];
                        let src = s.f + legal;
                        s.set_var(idx, "neuv-legal", legal as f64);
                        s.set_var(idx, "neuv-charge-start", src as f64);
                        s.set_var(idx, "neuv-charge-duration", 173.0);
                        if s.chars[idx].cons >= 6 {
                            s.queue_char_task(idx, Box::new(move |s| c6_check(s, idx, src)), legal);
                        }
                        s.swap_cd = 32767;
                        s.add_task(
                            Box::new(move |s| judgement_tick(s, idx, src, 1, maxtick, false)),
                            legal + 6,
                        );
                        s.queue_char_task(
                            idx,
                            Box::new(move |s| consume_hp(s, idx, src)),
                            legal + 40,
                        );
                    }),
                    windup + 3,
                );
                let frames = Frames::Dynamic(Rc::new(move |s: &Sim, next: Action| {
                    let end = match next {
                        Action::Walk => 36,
                        Action::Charge => 30,
                        Action::Swap => 27,
                        Action::Burst | Action::Skill | Action::Dash | Action::Jump => 0,
                        _ => 51,
                    };
                    windup + 3 + s.ivar(idx, "neuv-legal") + s.ivar(idx, "neuv-tick-length") + end
                }));
                Ok(ActionInfo {
                    frames,
                    animation_length: 1200,
                    can_queue_after: windup + 3,
                    state: AnimState::ChargeAttack,
                    queued: Vec::new(),
                    paused_char: None,
                })
            }
            Action::Dash => {
                end_charge(s, idx);
                Ok(s.default_dash(idx, p))
            }
            Action::Jump => {
                end_charge(s, idx);
                Ok(s.default_jump(idx))
            }
            other => make_ability(other),
        }
    }
}
