use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::ororon as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct OroronKit;

const ATTACK_HITMARKS: [i32; 3] = [12, 10, 20];
const AIMED_HITMARKS: [i32; 2] = [15, 84];
const SKILL_HITMARK: i32 = 31;
const BURST_HITMARK: i32 = 36;
const BURST_TICK_HITMARK: i32 = 60;
const BURST_STATUS: &str = "supersonic-oculus";

const A1_ON_SKILL_KEY: &str = "ororon-a1";
const A1_GAIN_ICD_KEY: &str = "ororon-a1-gain-icd";
const A1_DMG_ICD_KEY: &str = "ororon-a1-dmg-icd";
const A1_ELE_HYDRO_KEY: &str = "ororon-a1-electro-hydro";
const A1_ABIL: &str = "Hypersense";
const A4_KEY: &str = "ororon-a4";
const A4_ICD_KEY: &str = "ororon-a4-icd";
const C1_KEY: &str = "ororon-c1";
const C2_KEY: &str = "ororon-c2";
const C4_KEY: &str = "ororon-c4";
const C6_KEY: &str = "ororon-c6";

fn attack_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 3] = {
        let mut t = [
            init_normal_cancel_slice(ATTACK_HITMARKS[0], 32),
            init_normal_cancel_slice(ATTACK_HITMARKS[1], 53),
            init_normal_cancel_slice(ATTACK_HITMARKS[2], 70),
        ];
        t[0][ATTACK] = 24;
        t[0][AIM] = 19;
        t[1][ATTACK] = 27;
        t[1][AIM] = 19;
        t[2][WALK] = 61;
        t
    };
    &TABLE
}

fn c6_on_hypersense(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 || sim.chars[idx].ascension < 1 {
        return;
    }
    let cur = sim.ivar(idx, "ororon_c6_stacks") + 1;
    sim.set_var(idx, "ororon_c6_stacks", cur as f64);
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            let v = (s.ivar(idx, "ororon_c6_stacks") - 1).max(0);
            s.set_var(idx, "ororon_c6_stacks", v as f64);
        }),
        9 * 60,
    );
    for ch in 0..sim.chars.len() {
        let amt: StatFn = Box::new(move |s, ci| {
            if s.active != ci {
                return None;
            }
            let st_cnt = s.ivar(idx, "ororon_c6_stacks").min(3) as f64;
            let mut st = new_stats();
            st[ATKP] = st_cnt * 0.1;
            Some(st)
        });
        sim.add_stat_mod(ch, C6_KEY, 9 * 60, true, NO_STAT, false, amt, None);
    }
}

fn hypersense(sim: &mut Sim, idx: usize, mult: f64, abil: &str, init_pos: Point) {
    let mut ai = AttackInfo::new(idx, abil, tag::NONE, Element::Electro).with_nightsoul();
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.durability = 25.0;
    ai.mult = mult;
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;

    let mut positions = Vec::new();
    for en in &sim.enemies {
        if en.alive && init_pos.distance(en.pos) <= 15.0 + en.radius {
            positions.push(en.pos);
        }
    }
    if positions.len() < 4 {
        for pos in positions {
            let pat = AttackPattern::new_box(pos, 0.2, 0.2, default_direction());
            sim.queue_attack(ai.clone(), pat, 12, 12, Vec::new());
        }
    }
    c6_on_hypersense(sim, idx);
}

fn a1_ns_attack(sim: &mut Sim, idx: usize, pos: Point) {
    if sim.ns_points(idx) < 10.0 || sim.mod_active(idx, A1_DMG_ICD_KEY) {
        return;
    }
    sim.add_status(idx, A1_DMG_ICD_KEY, 108, true);
    if !sim.ns_has_blessing(idx) {
        let pts = sim.ns_points(idx);
        sim.ns_enter_blessing(idx, pts);
        sim.queue_char_task(idx, Box::new(move |s| s.ns_exit_blessing(idx)), 6 * 60);
    }
    sim.ns_consume(idx, 10.0);
    hypersense(sim, idx, 1.6, A1_ABIL, pos);
}

fn c2_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 || !cb.target_is_enemy {
            return;
        }
        let v = *sim.chars[idx].tags.get(C2_KEY).unwrap_or(&0);
        sim.chars[idx].tags.insert(C2_KEY.to_string(), v + 1);
    }))
}

fn burst_tick(sim: &mut Sim, idx: usize, src: i32, area: AttackPattern) {
    let tick = if sim.chars[idx].cons >= 4 {
        (BURST_TICK_HITMARK as f64 * 0.75) as i32
    } else {
        BURST_TICK_HITMARK
    };
    sim.add_task(
        Box::new(move |s| {
            if s.ivar(idx, "ororon_burst_src") != src || !s.mod_active(idx, BURST_STATUS) {
                return;
            }
            let t = char_talent(s, idx, 2);
            let mut ai = AttackInfo::new(idx, "Soundwave Collision DMG", tag::ELEMENTAL_BURST, Element::Electro).with_nightsoul();
            ai.icd_tag = icd_tag::ORORON_ELMENTAL_BURST;
            ai.icd_group = icd_group::ORORON_ELEMENTAL_BURST;
            ai.durability = 25.0;
            ai.mult = T::SOUNDWAVE[t];
            ai.hitlag_factor = 0.02;
            s.queue_attack(ai, area.clone(), 0, 0, vec![c2_cb(idx)]);
            burst_tick(s, idx, src, area);
        }),
        tick,
    );
}

impl CharacterKit for OroronKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.chars[idx].nightsoul_max = 80.0;

        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_NIGHTSOUL_BURST, "ororon-a1-ns-burst", move |s, _ev| {
                s.ns_generate(idx, 40.0);
            });
            sim.subscribe(EV_ENEMY_HIT, A1_ELE_HYDRO_KEY, move |s, ev| {
                let Event::EnemyHit { actor, element, .. } = ev else { return };
                if *actor == idx || !matches!(element, Element::Hydro | Element::Electro) {
                    return;
                }
                if !s.mod_active(idx, A1_ON_SKILL_KEY) || s.mod_active(idx, A1_GAIN_ICD_KEY) {
                    return;
                }
                s.add_status(idx, A1_GAIN_ICD_KEY, 18, true);
                s.ns_generate(idx, 5.0);
                let cnt = *s.chars[idx].tags.get(A1_ELE_HYDRO_KEY).unwrap_or(&0) + 1;
                s.chars[idx].tags.insert(A1_ELE_HYDRO_KEY.to_string(), cnt);
                if cnt >= 10 {
                    s.delete_mod(idx, A1_ON_SKILL_KEY);
                }
            });
            sim.subscribe(EV_ELECTROCHARGED, "ororon-a1-ec", move |s, ev| {
                if let Event::ElectroCharged { enemy, .. } = ev {
                    let pos = s.enemies[*enemy].pos;
                    a1_ns_attack(s, idx, pos);
                }
            });
            sim.subscribe(EV_LUNAR_CHARGED, "ororon-a1-lc", move |s, ev| {
                if let Event::LunarCharged { enemy, .. } = ev {
                    let pos = s.enemies[*enemy].pos;
                    a1_ns_attack(s, idx, pos);
                }
            });
            sim.subscribe(EV_ENEMY_DAMAGE, "ororon-a1-ns", move |s, ev| {
                if let Event::EnemyDamage { enemy, actor, nightsoul, .. } = ev {
                    if *actor != idx && *nightsoul {
                        let pos = s.enemies[*enemy].pos;
                        a1_ns_attack(s, idx, pos);
                    }
                }
            });
        }

        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_ENEMY_HIT, A4_KEY, move |s, ev| {
                let Event::EnemyHit { actor, attack_tag, .. } = ev else { return };
                let act = s.active;
                if *actor != act || !matches!(*attack_tag, tag::NORMAL | tag::EXTRA | tag::PLUNGE) {
                    return;
                }
                if !s.mod_active(idx, A4_KEY) || s.mod_active(idx, A4_ICD_KEY) {
                    return;
                }
                s.add_status(idx, A4_ICD_KEY, 60, true);
                s.add_energy(act, A4_KEY, 3.0);
                if act != idx {
                    s.add_energy(idx, A4_KEY, 3.0);
                }
                let cnt = *s.chars[idx].tags.get(A4_KEY).unwrap_or(&0) + 1;
                s.chars[idx].tags.insert(A4_KEY.to_string(), cnt);
                if cnt >= 3 {
                    s.delete_mod(idx, A4_KEY);
                }
            });
        }

        if sim.chars[idx].cons >= 1 {
            let amt: AttackFn = Box::new(|s, _, info, ekey, is_enemy| {
                if !is_enemy || info.abil != A1_ABIL {
                    return None;
                }
                let e = (ekey - 1).max(0) as usize;
                if !s.enemy_has_mod(e, C1_KEY) {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 0.5;
                Some(st)
            });
            sim.add_attack_mod(idx, C1_KEY, -1, false, amt);
        }

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }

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
                let travel = *params.get("travel").unwrap_or(&10);
                let nc = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][t];
                let ei = sim.primary_enemy_idx();
                let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
                let center = calc_offset_point(sim.enemies[ei].pos, Point::new(0.0, -0.5), dir);
                let pat = AttackPattern::new_box(center, 0.1, 1.0, dir);
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());
                let info = normal_attack_info(sim, idx, attack_table(), nc, hm);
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
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    if hold == 0 { "Aimed Shot" } else { "Fully-Charged Aimed Shot" },
                    tag::EXTRA,
                    if hold == 0 { Element::Physical } else { Element::Electro },
                );
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = if hold == 0 { T::AIM[t] } else { T::FULLAIM[t] };
                ai.hit_weak_point = weakspot;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;
                let ei = sim.primary_enemy_idx();
                let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
                let center = calc_offset_point(sim.enemies[ei].pos, Point::new(0.0, -0.5), dir);
                let pat = AttackPattern::new_box(center, 0.1, 1.0, dir);
                let hm = AIMED_HITMARKS[hold as usize];
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());
                let mut fr = init_abil_slice(if hold == 0 { 23 } else { 85 });
                fr[DASH] = hm;
                fr[JUMP] = hm;
                Ok(ActionInfo::abil(fr, hm, AnimState::Aim))
            }
            Action::Skill => {
                sim.set_var(idx, "ororon_particles", 0.0);
                let travel = *params.get("travel").unwrap_or(&10);
                let t = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Spirit Orb DMG", tag::ELEMENTAL_ART, Element::Electro).with_nightsoul();
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.durability = 25.0;
                ai.mult = T::SPIRITORB[t];
                ai.hitlag_factor = 0.05;

                let pe = sim.primary_enemy_idx();
                let mut targets = vec![pe];
                let max_hits = 3 + if sim.chars[idx].cons >= 1 { 2 } else { 0 };
                for ei in 0..sim.enemies.len() {
                    if targets.len() >= max_hits {
                        break;
                    }
                    if !sim.enemies[ei].proxy && ei != pe {
                        targets.push(ei);
                    }
                }
                for (i, ei) in targets.into_iter().enumerate() {
                    let pat = sim.pat_circle_on_enemy(ei, 0.6);
                    let p_cb: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
                        if !cb.target_is_enemy || s.ivar(idx, "ororon_particles") != 0 {
                            return;
                        }
                        s.set_var(idx, "ororon_particles", 1.0);
                        let delay = s.chars[idx].particle_delay;
                        s.queue_particle("ororon", 3.0, Element::Electro, delay);
                    }));
                    let mut cbs = vec![p_cb];
                    if sim.chars[idx].ascension >= 4 {
                        cbs.push(Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
                            if !cb.target_is_enemy {
                                return;
                            }
                            s.add_status(idx, A4_KEY, 15 * 60, true);
                            s.chars[idx].tags.insert(A4_KEY.to_string(), 0);
                        })));
                    }
                    if sim.chars[idx].cons >= 1 && sim.chars[idx].ascension >= 1 {
                        cbs.push(Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
                            if !cb.target_is_enemy {
                                return;
                            }
                            let e = (cb.target_key - 1).max(0) as usize;
                            s.add_enemy_status(e, C1_KEY, 12 * 60, true);
                        })));
                    }
                    sim.queue_attack(ai.clone(), pat, SKILL_HITMARK, SKILL_HITMARK + travel * (i as i32 + 1), cbs);
                }
                sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, 14);
                if sim.chars[idx].ascension >= 1 {
                    sim.add_status(idx, A1_ON_SKILL_KEY, 15 * 60, true);
                    sim.chars[idx].tags.insert(A1_ON_SKILL_KEY.to_string(), 0);
                }
                let mut fr = init_abil_slice(31);
                fr[ATTACK] = 30;
                fr[CHARGE] = 30;
                fr[BURST] = 30;
                fr[JUMP] = 30;
                fr[WALK] = 30;
                fr[SWAP] = 29;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Skill))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Ritual DMG", tag::ELEMENTAL_BURST, Element::Electro).with_nightsoul();
                ai.durability = 25.0;
                ai.mult = T::BURST[t];
                ai.hitlag_factor = 0.05;
                let area = sim.pat_circle_on_player(Some(Point::new(0.0, 2.3)), 6.5);
                sim.queue_attack(ai, area.clone(), BURST_HITMARK, BURST_HITMARK, vec![c2_cb(idx)]);
                if sim.chars[idx].cons >= 4 {
                    sim.queue_char_task(idx, Box::new(move |s| s.add_energy(idx, C4_KEY, 8.0)), BURST_HITMARK);
                }
                let src = sim.f;
                sim.set_var(idx, "ororon_burst_src", src as f64);
                sim.add_status(idx, BURST_STATUS, 9 * 60, false);
                burst_tick(sim, idx, src, area);

                if sim.chars[idx].cons >= 2 {
                    sim.chars[idx].tags.insert(C2_KEY.to_string(), 1);
                    let amt: StatFn = Box::new(move |s, ci| {
                        let v = *s.chars[ci].tags.get(C2_KEY).unwrap_or(&0) as f64;
                        let mut st = new_stats();
                        st[ELECTRO_P] = (0.08 * v).min(0.32);
                        Some(st)
                    });
                    sim.add_stat_mod(idx, C2_KEY, 9 * 60, true, ELECTRO_P, false, amt, None);
                }
                if sim.chars[idx].cons >= 6 && sim.chars[idx].ascension >= 1 {
                    let pe = sim.primary_enemy_idx();
                    let pos = sim.enemies[pe].pos;
                    hypersense(sim, idx, 3.2, "Hypersense (C6)", pos);
                }
                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 22);
                let mut fr = init_abil_slice(62);
                fr[DASH] = 59;
                fr[JUMP] = 60;
                fr[SWAP] = 61;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
