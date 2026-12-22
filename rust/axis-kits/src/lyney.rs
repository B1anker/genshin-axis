use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::lyney as t;
use axis_gcsl::attr::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

pub struct LyneyKit;
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut f = [[0; FRAMES_LEN]; 4];
    f[0] = init_normal_cancel_slice(17, 32);
    f[0][ATTACK] = 22;
    f[0][AIM] = 22;
    f[1] = init_normal_cancel_slice(12, 34);
    f[1][ATTACK] = 24;
    f[1][WALK] = 31;
    f[2] = init_normal_cancel_slice(29, 86);
    f[2][ATTACK] = 39;
    f[2][AIM] = 81;
    f[3] = init_normal_cancel_slice(29, 66);
    f[3][ATTACK] = 59;
    f
};
const HAT: i32 = 4;
fn add_stack(s: &mut Sim, idx: usize) {
    let n = (s.ivar(idx, "lyney-prop") + 1).min(5);
    s.set_var(idx, "lyney-prop", n as f64);
}
fn c4(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if s.chars[idx].cons < 4 || !cb.target_is_enemy {
            return;
        }
        if let Some(e) = s.enemies.iter().position(|e| e.key == cb.target_key) {
            s.add_enemy_resist_mod(e, "lyney-c4", Element::Pyro, -0.2, 360, true);
        }
    }))
}
fn hat_cb(idx: usize, drained: bool) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if s.chars[idx].ascension >= 1 && drained && cb.target_is_enemy && !done.replace(true) {
            s.add_energy(idx, "lyney-a1", 3.0);
        }
        if s.chars[idx].cons >= 4 && cb.target_is_enemy {
            if let Some(e) = s.enemies.iter().position(|e| e.key == cb.target_key) {
                s.add_enemy_resist_mod(e, "lyney-c4", Element::Pyro, -0.2, 360, true);
            }
        }
    }))
}
fn hat_explode(s: &mut Sim, g: usize, enhanced: bool) {
    if !s.gadgets[g].alive {
        return;
    }
    let idx = s.gadgets[g].owner;
    let pos = s.gadgets[g].pos;
    let drained = s.gadgets[g].ele == Element::Pyro;
    let mut ai = s.gadgets[g].info.clone();
    let mut snap = s.gadgets[g].snapshot.clone();
    snap.source_frame = s.f;
    let (pat, delay) = if enhanced {
        ai.icd_tag = icd_tag::LYNEY_END_BOOM_ENHANCED;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = 90.0;
        (
            AttackPattern::new_circle(pos, 3.5, default_direction(), 360.0),
            13,
        )
    } else {
        (
            s.pat_circle_player_to_primary(1.0),
            *s.chars[idx].params.get("pyrotechnic_travel").unwrap_or(&36),
        )
    };
    s.gadgets[g].alive = false;
    s.queue_attack_with_snap(ai, snap, pat, delay, vec![hat_cb(idx, drained)]);
}
fn spawn_hat(s: &mut Sim, idx: usize, pos: Point, drained: bool, dur: i32) {
    let max = if s.chars[idx].cons >= 1 { 2 } else { 1 };
    let hats: Vec<usize> = s
        .gadgets
        .iter()
        .enumerate()
        .filter(|(_, g)| g.alive && g.kind == HAT && g.owner == idx)
        .map(|(i, _)| i)
        .collect();
    if hats.len() >= max {
        hat_explode(s, hats[0], false);
    }
    let mut ai = AttackInfo::new(idx, "Pyrotechnic Strike", tag::EXTRA, Element::Pyro);
    ai.icd_tag = icd_tag::LYNEY_END_BOOM;
    ai.icd_group = icd_group::LYNEY_EXTRA;
    ai.durability = 25.0;
    ai.mult = t::PROPPYROTECHNIC[char_talent(s, idx, 0)];
    let snap = s.make_snapshot(idx, &mut ai);
    if s.chars[idx].ascension >= 1 && drained {
        ai.mult += 0.8;
    }
    s.add_status(idx, "lyney-grinmalkinhat", dur, false);
    let on_tick = Rc::new(RefCell::new(|s: &mut Sim, g: usize| {
        if s.gadgets[g].duration == 1 {
            hat_explode(s, g, false);
        }
    }));
    let g = Gadget {
        key: 0,
        owner: idx,
        pos,
        radius: 1.0,
        direction: default_direction(),
        alive: true,
        duration: dur,
        timer: 0,
        src: s.f,
        info: ai,
        snapshot: snap,
        guoba_flame_range: 0.0,
        callbacks: Vec::new(),
        kind: HAT,
        core_actor: idx,
        core_src: s.f,
        char_src: s.f,
        ele: if drained {
            Element::Pyro
        } else {
            Element::NoElement
        },
        earliest_pickup: 0,
        shield_hp: 0.0,
        shield_em_bonus: 0.0,
        on_hit: None,
        on_tick: Some(on_tick),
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
fn c2_tick(s: &mut Sim, idx: usize, src: i32) {
    if s.ivar(idx, "lyney-c2-src") != src || s.active != idx {
        return;
    }
    let n = s.ivar(idx, "lyney-c2-stacks");
    if n >= 3 {
        return;
    }
    s.set_var(idx, "lyney-c2-stacks", (n + 1) as f64);
    s.queue_char_task(idx, Box::new(move |s| c2_tick(s, idx, src)), 120);
}
fn burst_tick(s: &mut Sim, idx: usize) {
    if !s.mod_active(idx, "lyney-q") {
        return;
    }
    let pat = s.pat_circle_on_player(None, 4.0);
    let es: Vec<usize> = s
        .enemies
        .iter()
        .enumerate()
        .filter(|(i, e)| {
            e.alive && pat.shape.point_in_shape(e.pos) && !s.enemy_status_active(*i, "lyney-q-mark")
        })
        .map(|(i, _)| i)
        .collect();
    for e in es {
        let mut ai = AttackInfo::new(
            idx,
            "Wondrous Trick: Miracle Parade",
            tag::ELEMENTAL_BURST,
            Element::Pyro,
        );
        ai.durability = 25.0;
        ai.mult = t::BURST[char_talent(s, idx, 2)];
        s.queue_attack(
            ai,
            AttackPattern::single_target(s.enemies[e].key),
            0,
            0,
            Vec::new(),
        );
        let dur = s.mod_duration(idx, "lyney-q");
        s.add_enemy_status(e, "lyney-q-mark", dur, true);
    }
    s.queue_char_task(idx, Box::new(move |s| burst_tick(s, idx)), 9);
}
fn firework(s: &mut Sim, idx: usize) {
    if !s.mod_active(idx, "lyney-q") {
        return;
    }
    s.delete_mod(idx, "lyney-q");
    for e in 0..s.enemies.len() {
        s.delete_enemy_mod(e, "lyney-q-mark");
    }
    let mut ai = AttackInfo::new(
        idx,
        "Wondrous Trick: Miracle Parade (Explosive Firework)",
        tag::ELEMENTAL_BURST,
        Element::Pyro,
    );
    ai.durability = 25.0;
    ai.mult = t::EXPLOSIVEFIREWORK[char_talent(s, idx, 2)];
    let pos = s.player_pos;
    s.queue_attack(
        ai,
        AttackPattern::new_circle(pos, 6.0, default_direction(), 360.0),
        6,
        6,
        Vec::new(),
    );
    spawn_hat(s, idx, pos, false, 245);
    add_stack(s, idx);
}
fn prop_release(s: &mut Sim, idx: usize, travel: i32, c6travel: i32, weak: bool) {
    if s.chars[idx].cons >= 6 {
        let mut ai = AttackInfo::new(
            idx,
            "Pyrotechnic Strike: Reprised (C6)",
            tag::EXTRA,
            Element::Pyro,
        );
        ai.icd_tag = icd_tag::LYNEY_END_BOOM;
        ai.icd_group = icd_group::LYNEY_EXTRA;
        ai.durability = 25.0;
        ai.mult = t::PROPPYROTECHNIC[char_talent(s, idx, 0)] * 0.8;
        let pat = s.pat_circle_player_to_primary(1.0);
        s.queue_attack(ai, pat, 0, c6travel, vec![c4(idx)]);
    }
    let mut ai = AttackInfo::new(
        idx,
        "Fully-Charged Aimed Shot (Prop Arrow)",
        tag::EXTRA,
        Element::Pyro,
    );
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = t::PROP[char_talent(s, idx, 0)];
    ai.hit_weak_point = weak;
    ai.hitlag_halt_frames = 7.2;
    ai.hitlag_factor = 0.01;
    ai.hitlag_on_headshot_only = true;
    ai.is_deployable = true;
    let pat = pat_box_player_to_primary(s, Some(Point::new(0.0, -0.5)), 0.1, 1.0);
    s.queue_attack(ai, pat, 0, travel, vec![c4(idx)]);
    let drained = s.chars[idx].hp_ratio > 0.6000001;
    if drained {
        let max = s.char_max_hp(idx);
        let amount = (0.2 * max).min(s.current_hp(idx) - 0.6 * max);
        s.drain_hp(idx, "Prop Surplus", amount);
        add_stack(s, idx);
    }
    s.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.chars[idx].cons >= 1 && !s.mod_active(idx, "lyney-c1-icd") {
                add_stack(s, idx);
            }
        }),
        travel,
    );
    let target = s.enemies[s.primary_target()].pos;
    s.queue_char_task(
        idx,
        Box::new(move |s| {
            let count = if s.chars[idx].cons >= 1 && !s.mod_active(idx, "lyney-c1-icd") {
                s.add_status(idx, "lyney-c1-icd", 900, true);
                2
            } else {
                1
            };
            for _ in 0..count {
                spawn_hat(s, idx, target, drained, 238);
            }
        }),
        travel,
    );
    s.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.mod_active(idx, "lyney-aligned-icd") {
                return;
            }
            s.add_status(idx, "lyney-aligned-icd", 360, true);
            let mut ai =
                AttackInfo::new(idx, "Spiritbreath Thorn (lyney)", tag::EXTRA, Element::Pyro);
            ai.strike_type = StrikeType::Pierce;
            ai.mult = t::PROPALIGNED[char_talent(s, idx, 0)];
            s.queue_attack(
                ai,
                AttackPattern::new_circle(target, 2.0, default_direction(), 360.0),
                42,
                42,
                vec![c4(idx)],
            );
        }),
        travel,
    );
}
impl CharacterKit for LyneyKit {
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        if s.chars[idx].ascension >= 4 {
            let count = s
                .chars
                .iter()
                .filter(|c| c.element == Element::Pyro)
                .count();
            let bonus = (0.6 + (count.saturating_sub(1) as f64) * 0.2).min(1.0);
            let f: AttackFn = Box::new(move |s, _, _, key, is_enemy| {
                if !is_enemy {
                    return None;
                }
                let Some(e) = s.enemies.iter().find(|e| e.key == key) else {
                    return None;
                };
                if !e.has_aura(Element::Pyro) && e.aura_dura(mod_key::BURNING) <= ZERO_DUR {
                    return None;
                }
                let mut v = new_stats();
                v[DMG_P] = bonus;
                Some(v)
            });
            s.add_attack_mod(idx, "lyney-a4", -1, false, f);
        }
        if s.chars[idx].cons >= 2 {
            let a: StatFn = Box::new(move |s, _| {
                let mut v = new_stats();
                v[CD] = s.ivar(idx, "lyney-c2-stacks") as f64 * 0.2;
                Some(v)
            });
            s.add_stat_mod(idx, "lyney-c2", -1, false, CD, false, a, None);
            s.subscribe(EV_CHARACTER_SWAP, "lyney-c2-swap", move |s, e| {
                if let Event::CharacterSwap { prev, next } = e {
                    if *prev == idx {
                        s.set_var(idx, "lyney-c2-src", -1.0);
                        s.set_var(idx, "lyney-c2-stacks", 0.0);
                    }
                    if *next == idx {
                        let src = s.f;
                        s.set_var(idx, "lyney-c2-src", src as f64);
                        s.queue_char_task(idx, Box::new(move |s| c2_tick(s, idx, src)), 120);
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
    fn condition(&mut self, s: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        if fields.first().map(String::as_str) == Some("propSurplusStacks") {
            Some(Ok(s.var(idx, "lyney-prop")))
        } else {
            None
        }
    }
    fn action_ready(
        &self,
        s: &Sim,
        idx: usize,
        a: Action,
        _: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if a == Action::Skill && s.mod_active(idx, "lyney-q") {
            Some((true, Failure::NoFailure))
        } else {
            None
        }
    }
    fn next_queue_item_is_valid(&self, s: &Sim, _: usize, a: Action) -> Option<Result<(), String>> {
        if a == Action::Aim
            && s.last_action.kind == Action::Attack
            && s.chars[s.active].normal_counter == 0
        {
            Some(Err("cannot use aim after n4".into()))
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
                let n = s.chars[idx].normal_counter as usize;
                let marks: &[i32] = match n {
                    0 => &[17],
                    1 => &[12],
                    2 => &[20, 29],
                    _ => &[29],
                };
                let travel = *p.get("travel").unwrap_or(&10);
                for (i, &hit) in marks.iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.strike_type = StrikeType::Pierce;
                    ai.durability = 25.0;
                    ai.mult = t::ATTACK[n][i][char_talent(s, idx, 0)];
                    let pat = pat_box_player_to_primary(s, Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                    s.queue_attack(ai, pat, hit, hit + travel, Vec::new());
                }
                let info = normal_attack_info(s, idx, &FRAMES, n, *marks.last().unwrap());
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = *p.get("hold").unwrap_or(&2);
                if !(0..=2).contains(&hold) {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                let travel = *p.get("travel").unwrap_or(&10);
                let weak = *p.get("weakspot").unwrap_or(&0) == 1;
                if hold == 2 {
                    let c6travel = *p.get("c6_travel").unwrap_or(&10);
                    s.queue_char_task(
                        idx,
                        Box::new(move |s| prop_release(s, idx, travel, c6travel, weak)),
                        103,
                    );
                    let mut f = init_abil_slice(111);
                    f[DASH] = 103;
                    f[JUMP] = 103;
                    return Ok(ActionInfo::abil(f, 103, AnimState::Aim));
                }
                let mut ai = AttackInfo::new(
                    idx,
                    if hold == 0 {
                        "Aimed Shot"
                    } else {
                        "Fully-Charged Aimed Shot"
                    },
                    tag::EXTRA,
                    if hold == 0 {
                        Element::Physical
                    } else {
                        Element::Pyro
                    },
                );
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = if hold == 0 {
                    t::AIM[char_talent(s, idx, 0)]
                } else {
                    t::FULLAIM[char_talent(s, idx, 0)]
                };
                ai.hit_weak_point = weak;
                ai.hitlag_halt_frames = 7.2;
                ai.hitlag_factor = 0.01;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;
                let hit = if hold == 0 { 15 } else { 72 };
                let pat = pat_box_player_to_primary(s, Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                s.queue_attack(ai, pat, hit, hit + travel, vec![c4(idx)]);
                let mut f = init_abil_slice(if hold == 0 { 23 } else { 80 });
                f[DASH] = hit;
                f[JUMP] = hit;
                Ok(ActionInfo::abil(f, hit, AnimState::Aim))
            }
            Action::Skill => {
                if s.mod_active(idx, "lyney-q") {
                    firework(s, idx);
                    let mut f = init_abil_slice(39);
                    f[ATTACK] = 14;
                    f[AIM] = 14;
                    f[SKILL] = 14;
                    f[DASH] = 8;
                    f[JUMP] = 7;
                    f[SWAP] = 28;
                    return Ok(ActionInfo::abil(f, 7, AnimState::Skill));
                }
                let n = s.ivar(idx, "lyney-prop");
                s.set_var(idx, "lyney-prop", 0.0);
                let mut ai =
                    AttackInfo::new(idx, "Bewildering Lights", tag::ELEMENTAL_ART, Element::Pyro);
                ai.durability = 25.0;
                let talent = char_talent(s, idx, 1);
                ai.mult = t::SKILL[talent] + t::SKILLBONUS[talent] * n as f64;
                let amount = 0.2 * s.char_max_hp(idx) * n as f64;
                let bonus = s.stat(idx, HEAL);
                let pos = calc_offset_point(s.player_pos, Point::new(0.0, 5.5), s.player_dir);
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let cb: AttackCallback =
                            Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
                                if cb.target_is_enemy && !s.mod_active(idx, "lyney-particle-icd") {
                                    s.add_status(idx, "lyney-particle-icd", 18, true);
                                    s.queue_particle(
                                        "lyney",
                                        5.0,
                                        Element::Pyro,
                                        s.chars[idx].particle_delay,
                                    );
                                }
                            }));
                        s.queue_attack(
                            ai,
                            AttackPattern::new_circle(pos, 5.5, default_direction(), 360.0),
                            0,
                            0,
                            vec![cb],
                        );
                        let hats: Vec<usize> = s
                            .gadgets
                            .iter()
                            .enumerate()
                            .filter(|(_, g)| g.alive && g.kind == HAT && g.owner == idx)
                            .map(|(i, _)| i)
                            .collect();
                        for g in hats {
                            hat_explode(s, g, true);
                        }
                        s.heal(idx, idx, "Bewildering Lights", amount, bonus);
                    }),
                    18,
                );
                s.set_cd_with_delay(idx, Action::Skill, 900, 15);
                let mut f = init_abil_slice(43);
                f[ATTACK] = 42;
                f[AIM] = 42;
                f[SKILL] = 42;
                f[BURST] = 42;
                f[JUMP] = 42;
                f[WALK] = 42;
                f[SWAP] = 41;
                Ok(ActionInfo::abil(f, 41, AnimState::Skill))
            }
            Action::Burst => {
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        s.add_status(idx, "lyney-q", 182, true);
                        s.queue_char_task(idx, Box::new(move |s| burst_tick(s, idx)), 12);
                        s.queue_char_task(idx, Box::new(move |s| firework(s, idx)), 182);
                    }),
                    100,
                );
                s.set_cd(idx, Action::Burst, 900);
                s.consume_energy(idx, 8);
                let mut f = init_abil_slice(321);
                f[ATTACK] = 297;
                f[AIM] = 297;
                f[SKILL] = 101;
                f[DASH] = 287;
                f[JUMP] = 285;
                f[SWAP] = 283;
                Ok(ActionInfo::abil(f, 101, AnimState::Burst))
            }
            Action::Dash => Ok(s.default_dash(idx, p)),
            Action::Jump => Ok(s.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
