use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::amber as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct AmberKit;

// Matches Go's info.GadgetTypBaronBunny.
const GADGET_TYP_BARON_BUNNY: i32 = 9;
// Non-Guoba (0), non-DendroCore (1), non-CrystallizeShard (2) gadget kind.
const GADGET_KIND_BARON_BUNNY: i32 = 3;
const MANUAL_EXPLOSION_ABIL: &str = "Baron Bunny (Manual Explosion)";

const ATTACK_HITMARKS: [i32; 5] = [14, 10, 27, 26, 26];
const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 26);
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 22);
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 37);
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 34);
    t[4] = init_normal_cancel_slice(ATTACK_HITMARKS[4], 60);
    t
};

const AIMED_HITMARKS: [i32; 2] = [15, 86];
const C1_DELAY: i32 = 9;
const AIMED_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(25);
    t[0][DASH] = AIMED_HITMARKS[0];
    t[0][JUMP] = AIMED_HITMARKS[0];
    t[1] = init_abil_slice(96);
    t[1][DASH] = AIMED_HITMARKS[1];
    t[1][JUMP] = AIMED_HITMARKS[1];
    t
};

const SKILL_START: i32 = 5;
const BUNNY_LAND: i32 = 45;
const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(33);
    f[ATTACK] = 32;
    f[BURST] = 32;
    f[DASH] = 8;
    f[JUMP] = 8;
    f[SWAP] = 23;
    f
};

const BURST_START: i32 = 72;
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(111);
    f[DASH] = 57;
    f[JUMP] = 58;
    f[WALK] = 62;
    f[SWAP] = 60;
    f
};

fn arrow_box_pat(sim: &Sim) -> AttackPattern {
    let ei = sim.primary_enemy_idx();
    let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
    let center = calc_offset_point(sim.enemies[ei].pos, Point::new(0.0, -0.5), dir);
    AttackPattern::new_box(center, 0.1, 1.0, dir)
}

fn make_a4_cb(idx: usize, weakspot: bool) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !weakspot || !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[ATKP] = 0.15;
            Some(st)
        });
        sim.add_stat_mod(idx, "amber-a4", 600, true, ATKP, false, amount, None);
    }))
}

fn make_particle_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("amber", 4.0, Element::Pyro, delay);
    }))
}

fn explode_bunny(sim: &mut Sim, key: i32, pat: AttackPattern) {
    let Some(gi) = sim.gadget_index_by_key(key) else {
        return;
    };
    let ae = AttackEvent {
        info: sim.gadgets[gi].info.clone(),
        pattern: pat,
        snapshot: sim.gadgets[gi].snapshot.clone(),
        source_frame: sim.gadgets[gi].src,
        callbacks: sim.gadgets[gi].callbacks.clone(),
        reacted: false,
        trace_reactions: Vec::new(),
        attack_sequence: 0,
        attack_id: 0,
        special_reaction: None,
    };
    sim.queue_dmg(ae, 1);
}

fn make_bunny(sim: &mut Sim, idx: usize) {
    let bunny_pos = calc_offset_point(sim.player_pos, Point::new(0.0, 1.4), sim.player_dir);
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Baron Bunny", tag::ELEMENTAL_ART, Element::Pyro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 260.0;
    ai.durability = 50.0;
    ai.mult = T::BUNNYEXPLODE[talent];

    let snap = snap_for(sim, idx, &mut ai);
    let pat = sim.pat_circle_on_player(None, 3.0);

    let mut g = Gadget::new(bunny_pos, 1.0, GADGET_TYP_BARON_BUNNY);
    g.owner = idx;
    g.kind = GADGET_KIND_BARON_BUNNY;
    g.duration = 484;
    g.src = sim.f;
    g.info = ai;
    g.snapshot = snap;
    g.callbacks = vec![make_particle_cb(idx)];
    g.on_hit = Some(Rc::new(RefCell::new(|s: &mut Sim, g: usize, ae: &mut AttackEvent| {
        s.gadget_apply_element(g, ae, serde_json::json!("Bunny"));
    })));
    let pat_kill = pat.clone();
    g.on_kill = Some(Box::new(move |sim, key| explode_bunny(sim, key, pat_kill)));
    g.on_expiry = Some(Box::new(move |sim, key| explode_bunny(sim, key, pat)));
    sim.add_gadget(g);
}

fn manual_explode(sim: &mut Sim, idx: usize) {
    if let Some(gi) = sim
        .gadgets
        .iter()
        .position(|g| g.alive && g.owner == idx && g.typ == GADGET_TYP_BARON_BUNNY)
    {
        sim.gadgets[gi].info.abil = MANUAL_EXPLOSION_ABIL.to_string();
        sim.kill_gadget(gi);
    }
}

impl CharacterKit for AmberKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 4 {
            let cd = &mut sim.chars[idx].cooldowns[Action::Skill.index()];
            cd.additional = 1;
            cd.max_charges = 2;
            cd.charges = 2;
        }

        if sim.chars[idx].ascension >= 1 {
            sim.add_attack_mod(
                idx,
                "amber-a1",
                -1,
                false,
                Box::new(|_, _, ai, _, _| {
                    if ai.attack_tag == tag::ELEMENTAL_BURST {
                        let mut st = new_stats();
                        st[CR] = 0.1;
                        Some(st)
                    } else {
                        None
                    }
                }),
            );
        }

        if sim.chars[idx].cons >= 2 {
            sim.add_attack_mod(
                idx,
                "amber-c2",
                -1,
                false,
                Box::new(|_, _, ai, _, _| {
                    if ai.attack_tag != tag::ELEMENTAL_ART || ai.abil != MANUAL_EXPLOSION_ABIL {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = 2.0;
                    Some(st)
                }),
            );

            sim.subscribe(EV_OVERLOAD, "amber-bunny-explode-overload", move |sim, ev| {
                let Event::Overload { enemy, actor, abil, .. } = ev else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if !matches!(
                    abil.as_str(),
                    "Fully-Charged Aimed Shot" | "Aimed Shot" | "Aimed Shot (C1)"
                ) {
                    return;
                }
                let pos = sim.enemies[*enemy].pos;
                let area = AttackPattern::new_circle(pos, 3.0, default_direction(), 360.0);
                let to_kill: Vec<usize> = sim
                    .gadgets
                    .iter()
                    .enumerate()
                    .filter(|(_, g)| {
                        g.alive
                            && g.owner == idx
                            && g.typ == GADGET_TYP_BARON_BUNNY
                            && area.hits_circle(g.pos, g.radius)
                    })
                    .map(|(i, _)| i)
                    .collect();
                for gi in to_kill {
                    sim.gadgets[gi].info.abil = MANUAL_EXPLOSION_ABIL.to_string();
                    sim.kill_gadget(gi);
                }
            });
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
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::AMBER;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];

                let pat = arrow_box_pat(sim);
                let hm = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());

                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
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
                let b = *params.get("bunny").unwrap_or(&0);
                let hi = hold as usize;
                let hm = AIMED_HITMARKS[hi];

                // C2 manual detonation of Baron Bunny (fully-charged aimed shot only).
                if sim.chars[idx].cons >= 2 && b != 0 && hold == 1 {
                    sim.add_task(Box::new(move |sim| manual_explode(sim, idx)), hm + travel);
                    return Ok(ActionInfo::abil(AIMED_FRAMES[hi], hm, AnimState::Aim));
                }

                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    if hold == 1 { "Fully-Charged Aimed Shot" } else { "Aimed Shot" },
                    tag::EXTRA,
                    if hold == 1 { Element::Pyro } else { Element::Physical },
                );
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::AMBER;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 50.0;
                ai.mult = if hold == 1 { T::FULLAIM[talent] } else { T::AIM[talent] };
                ai.hit_weak_point = weakspot;

                let pat = arrow_box_pat(sim);
                let cbs = if sim.chars[idx].ascension >= 4 {
                    vec![make_a4_cb(idx, weakspot)]
                } else {
                    Vec::new()
                };
                sim.queue_attack(ai.clone(), pat.clone(), hm, hm + travel, cbs);

                if sim.chars[idx].cons >= 1 {
                    ai.mult *= 0.2;
                    ai.abil = "Aimed Shot (C1)".to_string();
                    sim.queue_attack(ai, pat, hm + C1_DELAY, hm + C1_DELAY + travel, Vec::new());
                }

                Ok(ActionInfo::abil(AIMED_FRAMES[hi], hm, AnimState::Aim))
            }
            Action::Skill => {
                let hold = *params.get("hold").unwrap_or(&0);
                sim.add_task(Box::new(move |sim| make_bunny(sim, idx)), BUNNY_LAND + hold);

                let cd = if sim.chars[idx].cons >= 4 { 720 } else { 900 };
                sim.set_cd_with_delay(idx, Action::Skill, cd, SKILL_START + hold);

                let mut fr = SKILL_FRAMES;
                for f in fr.iter_mut() {
                    *f += hold;
                }
                Ok(ActionInfo::abil(fr, SKILL_START + hold, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Fiery Rain", tag::ELEMENTAL_BURST, Element::Pyro);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::AMBER;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::BURSTTICK[talent];
                let snap = snap_for(sim, idx, &mut ai);

                let burst_radius = if sim.chars[idx].ascension >= 1 {
                    2.0 * 1.3
                } else {
                    2.0
                };
                let burst_center = sim.enemies[sim.primary_enemy_idx()].pos;

                // 2s duration, spawn arrow every 0.4s at a random position burstRadius from burst center.
                for i in (24..=120).step_by(24) {
                    let arrow_pos = sim.calc_random_point_from_center(burst_center, burst_radius, burst_radius);
                    let pat = AttackPattern::new_circle(arrow_pos, burst_radius, default_direction(), 360.0);
                    sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat, BURST_START + i, Vec::new());
                }

                // 2s duration, spawn arrow every 0.6s at a random position burstRadius from burst center.
                for i in (36..=120).step_by(36) {
                    let arrow_pos = sim.calc_random_point_from_center(burst_center, burst_radius, burst_radius);
                    let pat = AttackPattern::new_circle(arrow_pos, burst_radius, default_direction(), 360.0);
                    sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat, BURST_START + i, Vec::new());
                }

                // 2s duration, spawn arrow every 0.2s between 0.1m and burstRadius from burst center.
                for i in (12..=120).step_by(12) {
                    let arrow_pos = sim.calc_random_point_from_center(burst_center, 0.1, burst_radius);
                    let pat = AttackPattern::new_circle(arrow_pos, burst_radius, default_direction(), 360.0);
                    sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat, BURST_START + i, Vec::new());
                }

                if sim.chars[idx].cons >= 6 {
                    for ci in 0..sim.chars.len() {
                        let amount: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[ATKP] = 0.15;
                            Some(st)
                        });
                        sim.add_stat_mod(ci, "amber-c6", 900, true, ATKP, false, amount, None);
                    }
                }

                sim.set_cd_with_delay(idx, Action::Burst, 720, 56);
                sim.consume_energy(idx, 59);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[DASH], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
