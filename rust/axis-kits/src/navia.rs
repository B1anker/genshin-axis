use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::navia as t;
use axis_gcsl::attr::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

pub struct NaviaKit;
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut f = [[0; FRAMES_LEN]; 4];
    f[0] = init_normal_cancel_slice(23, 28);
    f[1] = init_normal_cancel_slice(22, 42);
    f[2] = init_normal_cancel_slice(29, 48);
    f[2][SKILL] = 30;
    f[3] = init_normal_cancel_slice(41, 93);
    f
};
const MULT: [f64; 12] = [
    0.0,
    1.0,
    1.05000000074505806,
    1.10000000149011612,
    1.15000000596046448,
    1.20000000298023224,
    1.36000001430511475,
    1.4000000059604645,
    1.6000000238418579,
    1.6660000085830688,
    1.8999999761581421,
    2.0,
];
const SCANS: [[f64; 4]; 11] = [
    [0.9, 0.0, 0.0, 0.0],
    [0.25, 7.911, 0.0, 0.0],
    [0.25, -1.826, 0.0, 0.0],
    [0.25, -4.325, 0.0, 0.0],
    [0.25, 0.773, 0.0, 0.0],
    [0.25, 6.209, 0.0, 0.0],
    [0.25, -2.752, 0.0, 0.0],
    [0.25, 7.845, 0.01, 0.01],
    [0.25, -7.933, -0.01, -0.01],
    [0.25, 2.626, 0.0, 0.0],
    [0.25, -9.993, 0.0, 0.0],
];
fn gain(s: &mut Sim, idx: usize) {
    let n = s.ivar(idx, "navia-shrapnel");
    s.set_var(idx, "navia-shrapnel", (n + 1).min(6) as f64);
}
fn cannon_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let Some(e) = s.enemies.iter().position(|x| x.key == cb.target_key) else {
            return;
        };
        if !s.mod_active(idx, "navia-q-shrapnel-icd") {
            s.add_status(idx, "navia-q-shrapnel-icd", 144, true);
            gain(s, idx);
        }
        if s.chars[idx].cons >= 4 {
            s.add_enemy_resist_mod(e, "navia-c4-shred", Element::Geo, -0.2, 480, true);
        }
    }))
}
fn cannon_ai(s: &Sim, idx: usize, name: &str) -> AttackInfo {
    let mut ai = AttackInfo::new(idx, name, tag::ELEMENTAL_BURST, Element::Geo);
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::NAVIA_BURST;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 50.0;
    ai.durability = 25.0;
    ai.mult = t::BURST[1][char_talent(s, idx, 2)];
    ai
}
fn shot_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let Some(e) = s.enemies.iter().position(|x| x.key == cb.target_key) else {
            return;
        };
        if !s.mod_active(idx, "navia-particle-icd") {
            s.add_status(idx, "navia-particle-icd", 12, true);
            let count = if s.rng.float64() < 0.5 { 4.0 } else { 3.0 };
            s.queue_particle("navia", count, Element::Geo, s.chars[idx].particle_delay);
        }
        if s.chars[idx].cons >= 2 && !s.mod_active(idx, "navia-c2-icd") {
            s.add_status(idx, "navia-c2-icd", 15, true);
            let pos = s.calc_random_point_from_center(s.enemies[e].pos, 0.0, 1.2);
            let ai = cannon_ai(s, idx, "Cannon Fire Support (C2)");
            let pat = AttackPattern::new_circle(pos, 3.0, default_direction(), 360.0);
            s.queue_attack(ai, pat, 0, 30, vec![cannon_cb(idx)]);
        }
    }))
}
fn add_buffs(s: &Sim, idx: usize, snap: &mut Snapshot, count: i32) {
    let excess = (count - 3).max(0) as f64;
    let mut vals = new_stats();
    vals[DMG_P] = 0.15 * excess;
    if s.chars[idx].cons >= 2 {
        vals[CR] = 0.12 * count.min(3) as f64;
    }
    if s.chars[idx].cons >= 6 {
        vals[CD] = 0.45 * excess;
    }
    for i in 0..vals.len() {
        snap.stats[i] += vals[i];
    }
    let mut traced = new_stats();
    traced[DMG_P] = vals[DMG_P];
    snap.trace_stats_owned("skill-snapshot", "skill", Some(idx), &traced);
}
fn fire(s: &mut Sim, idx: usize, high: Rc<Cell<bool>>) {
    let n = s.ivar(idx, "navia-shrapnel");
    high.set(n >= 3);
    let mut ai = AttackInfo::new(idx, "Rosula Shardshot", tag::ELEMENTAL_ART, Element::Geo);
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 150.0;
    ai.durability = 25.0;
    let mut snap = s.make_snapshot(idx, &mut ai);
    add_buffs(s, idx, &mut snap, n);
    let zone = s.pat_box_on_player(Some(Point::new(-0.20568, -0.043841)), 4.0722, 11.5461);
    let enemies: Vec<usize> = s
        .enemies
        .iter()
        .enumerate()
        .filter(|(_, e)| e.alive && zone.shape.point_in_shape(e.pos))
        .map(|(i, _)| i)
        .collect();
    let count = 5 + (n.min(3) as usize) * 2;
    for e in enemies {
        let mut hits = 0;
        for ray in SCANS.iter().take(count) {
            let off = Point::new(ray[2], ray[3]).rotate(degrees_to_direction(ray[1]));
            let pat = s.pat_box_on_player(Some(off), ray[0], 11.5);
            if s.attack_will_land_enemy(e, &pat) {
                hits += 1;
            }
        }
        let mut shot = ai.clone();
        shot.mult = t::SKILLSHOTGUN[char_talent(s, idx, 1)] * MULT[hits];
        s.queue_attack_with_snap(
            shot,
            snap.clone(),
            AttackPattern::single_target(s.enemies[e].key),
            9,
            vec![shot_cb(idx)],
        );
    }
    if !s.mod_active(idx, "navia-arkhe-icd") {
        let origin = calc_offset_point(s.player_pos, Point::new(-0.20568, -0.043841), s.player_dir);
        let enemy = s
            .enemies
            .iter()
            .enumerate()
            .filter(|(_, e)| e.alive && zone.shape.point_in_shape(e.pos))
            .map(|(i, _)| i)
            .min_by(|&a, &b| {
                s.enemies[a]
                    .pos
                    .distance(origin)
                    .total_cmp(&s.enemies[b].pos.distance(origin))
            });
        let pos = enemy
            .map(|e| s.enemies[e].pos)
            .unwrap_or_else(|| calc_offset_point(s.player_pos, Point::new(0.0, 3.6), s.player_dir));
        s.queue_char_task(
            idx,
            Box::new(move |s| {
                s.add_status(idx, "navia-arkhe-icd", 420, true);
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let mut ai =
                            AttackInfo::new(idx, "Surging Blade", tag::ELEMENTAL_ART, Element::Geo);
                        ai.strike_type = StrikeType::Pierce;
                        ai.mult = t::SKILLBLADE[char_talent(s, idx, 1)];
                        let mut snap = s.make_snapshot(idx, &mut ai);
                        add_buffs(s, idx, &mut snap, n);
                        s.queue_attack_with_snap(
                            ai,
                            snap,
                            AttackPattern::new_circle(pos, 3.0, default_direction(), 360.0),
                            0,
                            Vec::new(),
                        );
                    }),
                    36,
                );
            }),
            28,
        );
    }
    if s.chars[idx].ascension >= 1 {
        let a: AttackFn = Box::new(|_, _, ai, _, _| {
            if !matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA | tag::PLUNGE) {
                return None;
            }
            let mut v = new_stats();
            v[DMG_P] = 0.4;
            Some(v)
        });
        s.add_attack_mod(idx, "navia-a1-dmg", 240, true, a);
        s.delete_char_infusion(idx, "navia-a1");
        s.add_char_infusion(
            idx,
            "navia-a1",
            Element::Geo,
            vec![tag::NORMAL, tag::EXTRA, tag::PLUNGE],
            240,
            false,
        );
    }
    if s.chars[idx].cons >= 1 {
        let count = n.min(3);
        s.reduce_action_cooldown(idx, Action::Burst, count * 60);
        s.add_energy(idx, "navia-c1-energy", (count * 3) as f64);
    }
    s.set_var(
        idx,
        "navia-shrapnel",
        if s.chars[idx].cons >= 6 {
            (n - 3).max(0)
        } else {
            0
        } as f64,
    );
}
fn pull(s: &mut Sim, fire_at: i32) {
    let list: Vec<usize> = s
        .gadgets
        .iter()
        .enumerate()
        .filter(|(_, g)| g.alive && g.kind == 2 && g.pos.distance(s.player_pos) <= 12.0)
        .map(|(i, _)| i)
        .collect();
    for g in list {
        let travel = (s.gadgets[g].pos.distance(s.player_pos) / 0.4).ceil() as i32;
        if s.f + travel >= fire_at || s.f + travel < s.gadgets[g].earliest_pickup {
            continue;
        }
        s.add_task(
            Box::new(move |s| {
                s.pick_up_shard(g);
            }),
            travel,
        );
    }
}
fn artillery(s: &mut Sim, idx: usize) {
    s.add_status(idx, "navia-artillery", 720, false);
    let mut t = 0;
    let mut n = 0;
    while t <= 720 {
        s.add_task(
            Box::new(move |s| {
                let pat = AttackPattern::new_circle(s.player_pos, 10.0, default_direction(), 360.0);
                let enemies: Vec<usize> = s
                    .enemies
                    .iter()
                    .enumerate()
                    .filter(|(_, e)| e.alive && pat.shape.point_in_shape(e.pos))
                    .map(|(i, _)| i)
                    .collect();
                let pos = if enemies.is_empty() {
                    let center =
                        calc_offset_point(s.player_pos, Point::new(0.0, 4.0), s.player_dir);
                    s.calc_random_point_from_center(center, 1.0, 6.0)
                } else {
                    let e = enemies[s.rng.intn(enemies.len() as i32) as usize];
                    s.calc_random_point_from_center(s.enemies[e].pos, 0.0, 1.2)
                };
                let ai = cannon_ai(s, idx, "Cannon Fire Support");
                s.queue_attack(
                    ai,
                    AttackPattern::new_circle(pos, 3.0, default_direction(), 360.0),
                    0,
                    9,
                    vec![cannon_cb(idx)],
                );
            }),
            t,
        );
        n += 1;
        t += if n % 3 == 2 { 48 } else { 42 };
    }
}
impl CharacterKit for NaviaKit {
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        s.set_num_charges(idx, Action::Skill, 2);
        if s.chars[idx].ascension >= 4 {
            let count = s
                .chars
                .iter()
                .filter(|c| {
                    matches!(
                        c.element,
                        Element::Pyro | Element::Hydro | Element::Cryo | Element::Electro
                    )
                })
                .count()
                .min(2);
            let a: StatFn = Box::new(move |_, _| {
                let mut v = new_stats();
                v[ATKP] = count as f64 * 0.2;
                Some(v)
            });
            s.add_stat_mod(idx, "navia-a4", -1, false, ATKP, false, a, None);
        }
        s.subscribe(EV_CRYSTALLIZE_PICKUP, "navia-shrapnel-gain", move |s, _| {
            gain(s, idx)
        });
        s.subscribe(EV_LUNAR_CRYSTALLIZE, "navia-lcr", move |s, _| {
            if !s.mod_active(idx, "navia-lcr-shrapnel-icd") {
                s.add_status(idx, "navia-lcr-shrapnel-icd", 60, true);
                gain(s, idx);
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
    fn condition(&mut self, s: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        if fields.first().map(String::as_str) == Some("shrapnel") {
            Some(Ok(s.var(idx, "navia-shrapnel")))
        } else {
            None
        }
    }
    fn action(
        &mut self,
        s: &mut Sim,
        idx: usize,
        action: Action,
        p: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = s.chars[idx].normal_counter as usize;
                let marks: &[i32] = match n {
                    0 => &[23],
                    1 => &[22],
                    2 => &[31, 39, 48],
                    _ => &[41],
                };
                let early = [23, 22, 29, 41][n];
                for (i, &hit) in marks.iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = [129.8, 120.1, 50.5, 185.9][n];
                    ai.durability = 25.0;
                    ai.mult = t::AUTO[n][i][char_talent(s, idx, 0)];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = if n == 2 { 0.6 } else { 3.6 };
                    ai.can_be_defense_halted = n != 2;
                    ai.is_deployable = n == 2;
                    let off = Some(Point::new(0.0, [0.5, -1.5, 0.3, -1.85][n]));
                    let pat = if n == 0 {
                        s.pat_circle_on_player(off, 2.0)
                    } else {
                        s.pat_box_on_player(off, [0.0, 2.0, 3.0, 2.0][n], [0.0, 4.3, 4.5, 4.7][n])
                    };
                    s.queue_attack(ai, pat, early, hit, Vec::new());
                }
                let info = normal_attack_info(s, idx, &FRAMES, n, early);
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Skill => {
                let hold = (*p.get("hold").unwrap_or(&0)).clamp(0, 241);
                let held = hold > 0;
                let extra = if held { hold - 1 } else { 0 };
                let firing = if held { 41 + extra } else { 11 };
                let at = s.f + firing;
                if held {
                    let mut t = 12;
                    while t < firing {
                        s.add_task(Box::new(move |s| pull(s, at)), t);
                        t += 30;
                    }
                }
                s.set_cd_with_delay(idx, Action::Skill, 540, firing);
                let high = Rc::new(Cell::new(false));
                let flag = high.clone();
                s.queue_char_task(idx, Box::new(move |s| fire(s, idx, flag)), firing);
                let frames = Frames::Dynamic(Rc::new(move |_, next| {
                    let hi = high.get();
                    let mut f = init_abil_slice(if held {
                        if hi {
                            73
                        } else {
                            71
                        }
                    } else if hi {
                        41
                    } else {
                        40
                    });
                    if held {
                        if !hi {
                            f[ATTACK] = 70;
                            f[DASH] = 54;
                            f[JUMP] = 54;
                            f[WALK] = 65;
                            f[SWAP] = 69;
                        } else {
                            f[DASH] = 56;
                            f[JUMP] = 56;
                            f[WALK] = 70;
                            f[SWAP] = 71;
                        }
                    } else if hi {
                        f[ATTACK] = 40;
                        f[DASH] = 26;
                        f[JUMP] = 24;
                        f[WALK] = 39;
                        f[SWAP] = 40;
                    } else {
                        f[ATTACK] = 38;
                        f[DASH] = 24;
                        f[JUMP] = 24;
                        f[WALK] = 35;
                        f[SWAP] = 38;
                    }
                    f[next.index()] + extra
                }));
                Ok(ActionInfo {
                    frames,
                    animation_length: if held { 73 + extra } else { 41 },
                    can_queue_after: if held { 54 + extra } else { 24 },
                    state: AnimState::Skill,
                    queued: Vec::new(),
                    paused_char: None,
                })
            }
            Action::Burst => {
                let mut ai = AttackInfo::new(
                    idx,
                    "As the Sunlit Sky's Singing Salute",
                    tag::ELEMENTAL_BURST,
                    Element::Geo,
                );
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0;
                ai.durability = 50.0;
                ai.mult = t::BURST[0][char_talent(s, idx, 2)];
                let pat = s.pat_box_on_player(None, 5.0, 12.0);
                s.queue_attack(ai, pat, 104, 104, vec![cannon_cb(idx)]);
                s.queue_char_task(idx, Box::new(move |s| artillery(s, idx)), 154);
                s.consume_energy(idx, 12);
                s.set_cd(idx, Action::Burst, 900);
                let mut f = init_abil_slice(127);
                f[ATTACK] = 102;
                f[SKILL] = 102;
                f[DASH] = 103;
                f[JUMP] = 103;
                f[SWAP] = 93;
                Ok(ActionInfo::abil(f, 93, AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge => {
                if s.airborne != AirborneSource::Xianyun {
                    return Err(format!("{} can only be used while airborne", action.name()));
                }
                let high = action == Action::HighPlunge;
                let talent = char_talent(s, idx, 0);
                let off = Some(Point::new(0.0, 1.0));
                if *p.get("collision").unwrap_or(&0) > 0 {
                    let mut ai =
                        AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
                    ai.strike_type = StrikeType::Slash;
                    ai.mult = t::COLLISION[talent];
                    let pat = s.pat_circle_on_player(off, 1.0);
                    s.queue_attack(ai, pat, 31, 31, Vec::new());
                }
                let hit = if high { 40 } else { 37 };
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
                let pat = s.pat_circle_on_player(off, if high { 5.0 } else { 3.0 });
                s.queue_attack(ai, pat, hit, hit, Vec::new());
                let mut f = init_abil_slice(if high { 83 } else { 82 });
                f[ATTACK] = if high { 52 } else { 50 };
                f[SKILL] = if high { 53 } else { 50 };
                f[BURST] = if high { 53 } else { 50 };
                f[DASH] = hit;
                f[WALK] = if high { 82 } else { 80 };
                f[SWAP] = if high { 64 } else { 62 };
                Ok(ActionInfo::abil(f, hit, AnimState::PlungeAttack))
            }
            Action::Dash => Ok(s.default_dash(idx, p)),
            Action::Jump => Ok(s.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
