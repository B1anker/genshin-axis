use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::emilie as t;
use axis_gcsl::attr::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

pub struct EmilieKit;
const CASE: &str = "lumidouce-case";
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut f = [[0; FRAMES_LEN]; 4];
    f[0] = init_normal_cancel_slice(11, 28);
    f[0][ATTACK] = 20;
    f[0][CHARGE] = 20;
    f[1] = init_normal_cancel_slice(16, 32);
    f[1][ATTACK] = 19;
    f[1][CHARGE] = 22;
    f[2] = init_normal_cancel_slice(33, 49);
    f[2][ATTACK] = 40;
    f[2][CHARGE] = 46;
    f[3] = init_normal_cancel_slice(34, 71);
    f[3][ATTACK] = 70;
    f
};
fn pos(s: &Sim, idx: usize) -> Point {
    Point::new(s.var(idx, "emilie-case-x"), s.var(idx, "emilie-case-y"))
}
fn burning(s: &Sim, e: usize) -> bool {
    s.enemies[e].aura_dura(mod_key::BURNING) > ZERO_DUR
        && s.enemies[e].aura_dura(mod_key::BURNING_FUEL) > ZERO_DUR
}
fn scent(s: &mut Sim, idx: usize) {
    s.set_var(
        idx,
        "emilie-scent",
        (s.ivar(idx, "emilie-scent") + 1) as f64,
    );
}
fn c1_scent(s: &mut Sim, idx: usize) {
    if s.mod_active(idx, "emilie-c1-attack-icd") {
        return;
    }
    s.add_status(idx, "emilie-c1-attack-icd", 174, true);
    scent(s, idx);
}
fn c2(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if s.chars[idx].cons < 2 || !cb.target_is_enemy || cb.damage == 0.0 {
            return;
        }
        if let Some(e) = s.enemies.iter().position(|e| e.key == cb.target_key) {
            s.add_enemy_resist_mod(e, "emilie-c2", Element::Dendro, -0.3, 600, true);
        }
    }))
}
fn particle(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || s.mod_active(idx, "skill-particle-icd") {
            return;
        }
        s.add_status(idx, "skill-particle-icd", 150, true);
        s.queue_particle("emilie", 1.0, Element::Dendro, s.chars[idx].particle_delay);
    }))
}
fn c6_start(s: &mut Sim, idx: usize) {
    if s.chars[idx].cons < 6 || s.mod_active(idx, "emilie-c6-icd") {
        return;
    }
    s.set_var(idx, "emilie-c6-scents", 0.0);
    s.add_status(idx, "emilie-c6", 300, true);
    s.add_status(idx, "emilie-c6-icd", 720, true);
}
fn c6_bonus(s: &Sim, idx: usize, ai: &mut AttackInfo) -> bool {
    if s.chars[idx].cons < 6
        || !s.mod_active(idx, "emilie-c6")
        || !matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA)
    {
        return false;
    }
    ai.flat_dmg += total_atk(s, idx) * 3.0;
    ai.element = Element::Dendro;
    ai.ignore_infusion = true;
    true
}
fn c6_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.replace(true) {
            return;
        }
        scent(s, idx);
        let n = s.ivar(idx, "emilie-c6-scents") + 1;
        s.set_var(idx, "emilie-c6-scents", n as f64);
        if n == 4 {
            s.delete_mod(idx, "emilie-c6");
        }
    }))
}
fn a1(s: &mut Sim, idx: usize) {
    if s.chars[idx].ascension < 1 {
        return;
    }
    let n = s.ivar(idx, "emilie-scent") - 2;
    s.set_var(idx, "emilie-scent", n as f64);
    let mut ai = AttackInfo::new(idx, "Cleardew Cologne (A1)", tag::NONE, Element::Dendro);
    ai.durability = 25.0;
    ai.mult = 6.0;
    let pat = s.pat_circle_on_primary(3.0);
    s.queue_attack(ai, pat, 18, 18, vec![c2(idx)]);
}
fn collect(s: &mut Sim, idx: usize, src: i32) {
    if s.ivar(idx, "emilie-case-src") != src || !s.mod_active(idx, CASE) {
        return;
    }
    let level = s.ivar(idx, "emilie-level");
    if !s.mod_active(idx, "lumidouce-scent-reset") && level > 1 {
        s.set_var(idx, "emilie-level", 1.0);
        s.set_var(idx, "emilie-scent", 0.0);
    }
    if s.ivar(idx, "emilie-scent") >= 2 {
        if s.ivar(idx, "emilie-level") < 2 {
            let level = s.ivar(idx, "emilie-level") + 1;
            s.set_var(idx, "emilie-level", level as f64);
            let n = s.ivar(idx, "emilie-scent") - 2;
            s.set_var(idx, "emilie-scent", n as f64);
        } else {
            a1(s, idx);
        }
    }
    s.queue_char_task(idx, Box::new(move |s| collect(s, idx, src)), 30);
}
fn check_burning(s: &mut Sim, idx: usize, src: i32) {
    if s.ivar(idx, "emilie-case-src") != src || !s.mod_active(idx, CASE) {
        return;
    }
    if !s.mod_active(idx, "lumidouce-scent-cd") {
        let center = pos(s, idx);
        if s.enemies
            .iter()
            .enumerate()
            .any(|(e, en)| en.alive && en.pos.distance(center) <= 20.0 && burning(s, e))
        {
            scent(s, idx);
            s.add_status(idx, "lumidouce-scent-cd", 120, true);
            s.add_status(idx, "lumidouce-scent-reset", 480, true);
        }
    }
    s.queue_char_task(idx, Box::new(move |s| check_burning(s, idx, src)), 30);
}
fn case_attack(s: &mut Sim, idx: usize, src: i32) {
    if s.ivar(idx, "emilie-case-src") != src || !s.mod_active(idx, CASE) {
        return;
    }
    let level = s.ivar(idx, "emilie-level").clamp(1, 2) as usize;
    let mut ai = AttackInfo::new(
        idx,
        &format!("Lumidouce Case (Level {level})"),
        tag::ELEMENTAL_ART,
        Element::Dendro,
    );
    ai.icd_tag = icd_tag::EMILIE_LUMIDOUCE;
    ai.icd_group = icd_group::EMILIE_LUMIDOUCE;
    ai.durability = 25.0;
    ai.mult = t::SKILLLUMIDOUCE[level - 1][char_talent(s, idx, 1)];
    let pat = s.pat_circle_on_primary(1.0);
    let travel = s.ivar(idx, "emilie-travel");
    s.queue_attack(ai.clone(), pat.clone(), travel, travel, vec![particle(idx)]);
    if level == 2 {
        s.queue_attack(ai, pat, 18 + travel, 18 + travel, vec![particle(idx)]);
    }
    collect(s, idx, src);
    s.queue_char_task(idx, Box::new(move |s| case_attack(s, idx, src)), 90);
}
fn spawn_case(s: &mut Sim, idx: usize, level: i32, p: Point, after: bool) {
    if s.mod_active(idx, CASE) && s.ivar(idx, "emilie-level") == 3 {
        s.add_status(idx, "lumidouce-scent-reset", 480, true);
        return;
    }
    let src = s.f;
    s.set_var(idx, "emilie-case-src", src as f64);
    s.set_var(idx, "emilie-case-x", p.x);
    s.set_var(idx, "emilie-case-y", p.y);
    s.set_var(idx, "emilie-level", level as f64);
    s.add_status(idx, CASE, 1320, true);
    s.queue_char_task(idx, Box::new(move |s| case_attack(s, idx, src)), 90);
    s.queue_char_task(idx, Box::new(move |s| check_burning(s, idx, src)), 30);
    s.queue_char_task(idx, Box::new(move |s| collect(s, idx, src)), 30);
    if !after {
        s.set_var(idx, "emilie-scent", 0.0);
        s.add_status(idx, "lumidouce-scent-reset", 480, true);
    }
}
fn burst_case(s: &mut Sim, idx: usize, dur: i32) {
    let src = s.f;
    let p = calc_offset_point(s.player_pos, Point::new(0.0, 2.1), s.player_dir);
    s.set_var(idx, "emilie-case-src", src as f64);
    s.set_var(idx, "emilie-case-x", p.x);
    s.set_var(idx, "emilie-case-y", p.y);
    s.set_var(idx, "emilie-level", 3.0);
    s.add_status(idx, CASE, dur, true);
    s.add_status(idx, "lumidouce-scent-reset", 480, true);
    s.queue_char_task(idx, Box::new(move |s| burst_tick(s, idx, src)), 18);
}
fn burst_tick(s: &mut Sim, idx: usize, src: i32) {
    if s.ivar(idx, "emilie-case-src") != src || !s.mod_active(idx, CASE) {
        return;
    }
    let center = pos(s, idx);
    let list: Vec<usize> = s
        .enemies
        .iter()
        .enumerate()
        .filter(|(i, e)| {
            e.alive
                && e.pos.distance(center) <= 12.0
                && !s.enemy_status_active(*i, "emilie-burst-mark")
        })
        .map(|(i, _)| i)
        .collect();
    let target = if list.is_empty() {
        s.calc_random_point_from_center(center, 0.5, 12.0)
    } else {
        let e = list[s.rng.intn(list.len() as i32) as usize];
        s.add_enemy_status(
            e,
            "emilie-burst-mark",
            if s.chars[idx].cons >= 4 { 24 } else { 42 },
            true,
        );
        s.enemies[e].pos
    };
    let mut ai = AttackInfo::new(
        idx,
        "Lumidouce Case (Level 3)",
        tag::ELEMENTAL_BURST,
        Element::Dendro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.durability = 25.0;
    ai.mult = t::BURSTDMG[char_talent(s, idx, 2)];
    s.queue_attack(
        ai,
        AttackPattern::new_circle(target, 2.5, default_direction(), 360.0),
        12,
        12,
        vec![particle(idx), c2(idx)],
    );
    s.queue_char_task(idx, Box::new(move |s| burst_tick(s, idx, src)), 18);
}
impl CharacterKit for EmilieKit {
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        if s.chars[idx].ascension >= 4 {
            let f: AttackFn = Box::new(move |s, _, _, key, is_enemy| {
                if !is_enemy {
                    return None;
                }
                let e = s.enemies.iter().position(|e| e.key == key)?;
                if !burning(s, e) {
                    return None;
                }
                let mut v = new_stats();
                v[DMG_P] = (total_atk(s, idx) / 1000.0 * 0.15).min(0.36);
                Some(v)
            });
            s.add_attack_mod(idx, "emilie-a4", -1, false, f);
        }
        if s.chars[idx].cons >= 1 {
            if s.chars[idx].ascension >= 1 {
                let f: AttackFn = Box::new(|_, _, ai, _, _| {
                    if ai.attack_tag != tag::ELEMENTAL_ART && ai.abil != "Cleardew Cologne (A1)" {
                        return None;
                    }
                    let mut v = new_stats();
                    v[DMG_P] = 0.2;
                    Some(v)
                });
                s.add_attack_mod(idx, "emilie-c1", -1, false, f);
            }
            s.subscribe(EV_REACTION, "emilie-c1-burning", move |s, e| {
                if let Event::Reaction { reaction, .. } = e {
                    if reaction == "burning" {
                        c1_scent(s, idx);
                    }
                }
            });
            s.subscribe(EV_ENEMY_DAMAGE, "emilie-c1-dendro", move |s, e| {
                if let Event::EnemyDamage { enemy, element, .. } = e {
                    if *element == Element::Dendro && burning(s, *enemy) {
                        c1_scent(s, idx);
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
                let hit = [11, 16, 33, 34][n];
                let mut ai =
                    AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.strike_type = if n == 1 {
                    StrikeType::Spear
                } else {
                    StrikeType::Slash
                };
                ai.durability = 25.0;
                ai.mult = t::ATTACK[n][char_talent(s, idx, 0)];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = if n == 3 { 5.4 } else { 3.6 };
                ai.can_be_defense_halted = true;
                let c = c6_bonus(s, idx, &mut ai);
                let pat = if n == 1 {
                    pat_box_on_primary(s, None, 1.6, 3.0)
                } else {
                    pat_circle_on_primary(s, Some(Point::new(0.0, 0.4)), [2.0, 0.0, 2.5, 3.0][n])
                };
                s.queue_attack(
                    ai,
                    pat,
                    hit,
                    hit,
                    if c { vec![c6_cb(idx)] } else { Vec::new() },
                );
                let info = normal_attack_info(s, idx, &FRAMES, n, hit);
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Charge => {
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = t::CHARGE[char_talent(s, idx, 0)];
                ai.hitlag_halt_frames = 5.4;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let c = c6_bonus(s, idx, &mut ai);
                let pat = pat_box_on_primary(s, Some(Point::new(0.0, -1.2)), 3.3, 3.5);
                s.queue_attack(
                    ai,
                    pat,
                    26,
                    26,
                    if c { vec![c6_cb(idx)] } else { Vec::new() },
                );
                let mut f = init_abil_slice(50);
                f[ATTACK] = 39;
                f[SKILL] = 42;
                f[BURST] = 39;
                f[SWAP] = 47;
                Ok(ActionInfo::abil(f, 26, AnimState::ChargeAttack))
            }
            Action::Skill => {
                s.set_var(idx, "emilie-travel", *p.get("travel").unwrap_or(&5) as f64);
                let mut ai = AttackInfo::new(
                    idx,
                    "Lumidouce Case (Summon)",
                    tag::ELEMENTAL_ART,
                    Element::Dendro,
                );
                ai.durability = 25.0;
                ai.mult = t::SKILLDMG[char_talent(s, idx, 1)];
                let pat = s.pat_circle_on_player(Some(Point::new(0.0, 2.6)), 4.5);
                s.queue_attack(ai, pat, 37, 37, vec![c2(idx)]);
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let pos =
                            calc_offset_point(s.player_pos, Point::new(0.0, 2.6), s.player_dir);
                        spawn_case(s, idx, 1, pos, false);
                        c6_start(s, idx);
                    }),
                    16,
                );
                if !s.mod_active(idx, "lumidouce-arkhe-cd") {
                    s.add_status(idx, "lumidouce-arkhe-cd", 600, true);
                    let mut ai = AttackInfo::new(
                        idx,
                        "Spiritbreath Thorn",
                        tag::ELEMENTAL_ART,
                        Element::Dendro,
                    );
                    ai.mult = t::SKILLARKE[char_talent(s, idx, 1)];
                    let pat = pat_circle_on_primary(s, Some(Point::new(0.0, 2.6)), 4.5);
                    s.queue_attack(ai, pat, 62, 62, vec![c2(idx)]);
                }
                s.set_cd(idx, Action::Skill, 840);
                let mut f = init_abil_slice(37);
                f[ATTACK] = 28;
                f[BURST] = 24;
                f[DASH] = 23;
                f[JUMP] = 24;
                f[SWAP] = 34;
                Ok(ActionInfo::abil(f, 23, AnimState::Skill))
            }
            Action::Burst => {
                s.set_var(idx, "emilie-travel", *p.get("travel").unwrap_or(&5) as f64);
                let extra = if s.chars[idx].cons >= 4 { 120 } else { 0 };
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let lvl = if s.mod_active(idx, CASE) {
                            s.ivar(idx, "emilie-level")
                        } else {
                            1
                        };
                        s.set_var(idx, "emilie-prev-level", lvl as f64);
                        burst_case(s, idx, 168 + extra);
                        c6_start(s, idx);
                    }),
                    96,
                );
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let lvl = s.ivar(idx, "emilie-prev-level");
                        let p = pos(s, idx);
                        spawn_case(s, idx, lvl, p, true);
                    }),
                    306 + extra,
                );
                s.consume_energy(idx, 9);
                s.set_cd(idx, Action::Burst, 810);
                let mut f = init_abil_slice(111);
                f[ATTACK] = 108;
                f[DASH] = 97;
                f[JUMP] = 98;
                f[WALK] = 96;
                f[SWAP] = 105;
                Ok(ActionInfo::abil(f, 96, AnimState::Burst))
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
                    let pat = s.pat_circle_on_player(off, 1.0);
                    s.queue_attack(ai, pat, 41, 41, Vec::new());
                }
                let hit = if high { 49 } else { 47 };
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
                let pat = s.pat_circle_on_player(off, if high { 5.0 } else { 3.0 });
                s.queue_attack(ai, pat, hit, hit, Vec::new());
                let mut f = init_abil_slice(if high { 79 } else { 78 });
                f[ATTACK] = if high { 63 } else { 61 };
                f[SKILL] = if high { 64 } else { 60 };
                f[BURST] = if high { 61 } else { 60 };
                if !high {
                    f[DASH] = 76;
                }
                f[WALK] = if high { 78 } else { 75 };
                f[SWAP] = if high { 74 } else { 73 };
                Ok(ActionInfo::abil(f, f[BURST], AnimState::PlungeAttack))
            }
            Action::Dash => Ok(s.default_dash(idx, p)),
            Action::Jump => Ok(s.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
