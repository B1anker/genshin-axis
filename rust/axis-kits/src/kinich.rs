use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::kinich as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct KinichKit;

const ATTACK_HITMARKS: [i32; 3] = [21, 22, 44];
const SKILL_ATTACK_HITMARKS: [[i32; 2]; 2] = [[30, 38], [31, 38]];
const CHARGE_HITMARKS: [i32; 3] = [71, 95, 119];
const SKILL_CD: i32 = 18 * 60;
const SKILL_START: i32 = 9;
const GEN_NS_DELAY: i32 = 30;
const BURST_HITMARK: i32 = 161;
const AJAW_FIRST_HM: i32 = 253;
const AJAW_DURATION: i32 = 15 * 60 + BURST_HITMARK;
const AJAW_HITMARKS: [i32; 2] = [145, 150];
const ANGULAR_VEL: f64 = 70.0 / 40.0;
const BLIND_SPOT_BOUND: f64 = 35.0;

const DESOLATION_KEY: &str = "desolation";
const A1_ICD_KEY: &str = "a1-icd";
const A4_STACK_KEY: &str = "hunters-experience";
const BURST_KEY: &str = "ajaw";
const C4_ICD_KEY: &str = "kinich-c4-icd-key";

fn attack_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 3] = {
        let mut t = [
            init_normal_cancel_slice(ATTACK_HITMARKS[0], 47),
            init_normal_cancel_slice(ATTACK_HITMARKS[1], 48),
            init_normal_cancel_slice(ATTACK_HITMARKS[2], 79),
        ];
        t[0][ATTACK] = 30;
        t[1][ATTACK] = 41;
        t[2][ATTACK] = 75;
        t
    };
    &TABLE
}

fn norm180(mut a: f64) -> f64 {
    while a < -180.0 { a += 360.0; }
    while a >= 180.0 { a -= 360.0; }
    a
}

fn norm360(mut a: f64) -> f64 {
    while a < 0.0 { a += 360.0; }
    while a >= 360.0 { a -= 360.0; }
    a
}

fn next_move_blind_spot(char_ang: f64, blind_ang: f64, direction: i32) -> (bool, f64) {
    if blind_ang < 0.0 {
        return (false, -1.0);
    }
    let mut lo = norm360(char_ang);
    let mut hi = norm360(char_ang + direction as f64 * 70.0);
    let mut b_lo = norm360(blind_ang - BLIND_SPOT_BOUND);
    let mut b_hi = norm360(blind_ang + BLIND_SPOT_BOUND);
    if direction == -1 {
        std::mem::swap(&mut lo, &mut hi);
        std::mem::swap(&mut b_lo, &mut b_hi);
    }
    let in_sector = |ang: f64| if lo < hi { ang >= lo && ang <= hi } else { ang >= lo || ang <= hi };
    if in_sector(b_lo) {
        return (true, b_lo);
    }
    if in_sector(b_hi) {
        return (true, b_hi);
    }
    (false, -1.0)
}

fn create_blind_spot(sim: &mut Sim, idx: usize) {
    let cur = sim.var(idx, "kinich_ang");
    let step = (sim.rng.intn(2) * 2 - 1) as f64 * 90.0;
    sim.set_var(idx, "kinich_blind", norm360(cur + step));
}

fn cancel_nightsoul(sim: &mut Sim, idx: usize) {
    sim.ns_clear(idx);
    sim.ns_exit_blessing(idx);
    sim.set_var(idx, "kinich_ns_src", -1.0);
    sim.set_var(idx, "kinich_blind", -1.0);
    for ei in 0..sim.enemies.len() {
        sim.delete_enemy_mod(ei, DESOLATION_KEY);
    }
}

fn time_pass_gen_ns(sim: &mut Sim, idx: usize, src: i32) {
    sim.add_task(
        Box::new(move |s| {
            if s.ivar(idx, "kinich_ns_src") != src {
                return;
            }
            s.ns_generate(idx, 1.0);
            time_pass_gen_ns(s, idx, src);
        }),
        GEN_NS_DELAY,
    );
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.ivar(idx, "kinich_particles") != 0 {
            return;
        }
        sim.set_var(idx, "kinich_particles", 1.0);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("kinich", 5.0, Element::Dendro, delay);
    }))
}

fn a1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].ascension < 1 || !sim.ns_has_blessing(idx) || !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        sim.add_enemy_status(e, DESOLATION_KEY, 12 * 60, true);
    }))
}

fn c2_shred_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 || cb.damage == 0.0 || !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        sim.add_enemy_resist_mod(e, "kinich-c2", Element::Dendro, -0.3, 6 * 60, true);
    }))
}

fn trigger_c4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 || sim.mod_active(idx, C4_ICD_KEY) {
        return;
    }
    sim.add_status(idx, C4_ICD_KEY, 168, true);
    sim.add_energy(idx, "kinich-c4", 5.0);
    let amt: AttackFn = Box::new(|_, _, info, _, _| {
        if info.attack_tag == tag::ELEMENTAL_BURST {
            let mut st = new_stats();
            st[DMG_P] = 0.7;
            Some(st)
        } else {
            None
        }
    });
    sim.add_attack_mod(idx, "kinich-c4-dmgp", -1, false, amt);
}

fn queue_laser(sim: &mut Sim, idx: usize, step: i32, src: i32) {
    if sim.ivar(idx, "kinich_ajaw_src") != src || !sim.mod_active(idx, BURST_KEY) {
        return;
    }
    if step == 7 {
        sim.delete_mod(idx, BURST_KEY);
        return;
    }
    let t = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Hail to the Almighty Dragonlord (Dragon Breath DMG)", tag::ELEMENTAL_BURST, Element::Dendro).with_nightsoul();
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.durability = 25.0;
    ai.mult = T::DRAGONBREATH[t];
    ai.hitlag_factor = 0.05;
    ai.is_deployable = true;
    let pe = sim.primary_enemy_idx();
    let pat = AttackPattern::new_box(sim.enemies[pe].pos, 1.0, 10.0, default_direction());
    sim.queue_attack(ai, pat, 0, 0, Vec::new());
    let delay = AJAW_HITMARKS[sim.rng.intn(2) as usize];
    sim.add_task(Box::new(move |s| queue_laser(s, idx, step + 1, src)), delay);
}

impl CharacterKit for KinichKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.chars[idx].nightsoul_max = 20.0;
        sim.set_var(idx, "kinich_ang", 0.0);
        sim.set_var(idx, "kinich_blind", -1.0);
        sim.set_var(idx, "kinich_ns_src", -1.0);

        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_ENEMY_DAMAGE, "kinich-a1", move |s, ev| {
                let Event::EnemyDamage { enemy, attack_tag, .. } = ev else { return };
                if !matches!(*attack_tag, tag::BURNING_DAMAGE | tag::BURGEON) {
                    return;
                }
                if !s.enemy_has_mod(*enemy, DESOLATION_KEY) || s.mod_active(idx, A1_ICD_KEY) {
                    return;
                }
                s.ns_generate(idx, 7.0);
                s.add_status(idx, A1_ICD_KEY, 48, false);
            });
        }

        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_NIGHTSOUL_BURST, "kinich-a4", move |s, _ev| {
                let st = (*s.chars[idx].tags.get(A4_STACK_KEY).unwrap_or(&0) + 1).min(2);
                s.add_status(idx, A4_STACK_KEY, 15 * 60, true);
                s.chars[idx].tags.insert(A4_STACK_KEY.to_string(), st);
            });
        }

        if sim.chars[idx].cons >= 1 {
            let amt: AttackFn = Box::new(|_, _, info, _, _| {
                if matches!(info.attack_tag, tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD)
                    && info.has_tag(tag::KINICH_CANNON)
                {
                    let mut st = new_stats();
                    st[CD] = 1.0;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "kinich-c1", -1, false, amt);
        }

        trigger_c4(sim, idx);

        sim.subscribe(EV_CHARACTER_SWAP, "kinich-exit", move |s, _ev| {
            s.set_var(idx, "kinich_snc", 0.0);
            if s.ns_has_blessing(idx) {
                cancel_nightsoul(s, idx);
            }
        });

        sim.subscribe(EV_ACTION_EXEC, "kinich-reset-snc", move |s, ev| {
            if let Event::ActionExec { char_idx, action } = ev {
                if *char_idx == idx && *action != Action::Attack {
                    s.set_var(idx, "kinich_snc", 0.0);
                }
            }
        });

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }

    fn next_queue_item_is_valid(&self, sim: &Sim, idx: usize, action: Action) -> Option<Result<(), String>> {
        let grounded = matches!(action, Action::Charge | Action::LowPlunge | Action::HighPlunge);
        (grounded && sim.ns_has_blessing(idx)).then(|| Err(NEEDS_ATTACK.into()))
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.ns_has_blessing(idx) {
            return Some((true, Failure::NoFailure));
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields[0].as_str() {
            "nightsoul" => sim.ns_condition(idx, fields),
            "blind_spot" => {
                let b = sim.var(idx, "kinich_blind");
                if b < 0.0 {
                    Some(Ok(0.0))
                } else {
                    let diff = norm180(b - sim.var(idx, "kinich_ang"));
                    Some(Ok(if diff == 0.0 { 0.0 } else { diff / diff.abs() }))
                }
            }
            _ => None,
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
                if sim.ns_has_blessing(idx) {
                    let snc = sim.ivar(idx, "kinich_snc") as usize;
                    let ts = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(idx, &format!("Loop Shot {snc}"), tag::ELEMENTAL_ART, Element::Dendro).with_nightsoul();
                    ai.icd_tag = icd_tag::KINICH_LOOP_SHOT;
                    ai.icd_group = icd_group::KINICH_LOOP_SHOT;
                    ai.durability = 25.0;
                    ai.mult = T::LOOPSHOT[ts];
                    ai.ignore_infusion = true;
                    sim.ns_generate(idx, 3.0);
                    let pat = sim.pat_circle_player_to_primary(0.5);
                    let hm0 = SKILL_ATTACK_HITMARKS[snc][0];
                    let hm1 = SKILL_ATTACK_HITMARKS[snc][1];
                    sim.queue_attack(ai.clone(), pat.clone(), hm0, hm0, vec![a1_cb(idx), c2_shred_cb(idx)]);
                    sim.queue_attack(ai, pat, hm1, hm1, vec![a1_cb(idx), c2_shred_cb(idx)]);
                    sim.add_task(Box::new(move |s| trigger_c4(s, idx)), hm0);

                    let direction = *params.get("direction").unwrap_or(&-1);
                    if direction != 1 && direction != -1 {
                        return Err(format!("invalid direction {direction}"));
                    }
                    let char_ang = sim.var(idx, "kinich_ang");
                    let blind_ang = sim.var(idx, "kinich_blind");
                    let (cross, boundary) = next_move_blind_spot(char_ang, blind_ang, direction);
                    if cross {
                        let delay = (norm180(boundary - char_ang).abs() / ANGULAR_VEL) as i32;
                        sim.queue_char_task(
                            idx,
                            Box::new(move |s| {
                                s.ns_generate(idx, 4.0);
                                s.set_var(idx, "kinich_blind", -1.0);
                            }),
                            delay,
                        );
                    }
                    let dash_f = if snc == 0 { 26 } else { 21 };
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            let cur = s.var(idx, "kinich_ang");
                            s.set_var(idx, "kinich_ang", norm360(cur + direction as f64 * 70.0));
                        }),
                        dash_f,
                    );
                    sim.set_var(idx, "kinich_snc", ((snc + 1) % 2) as f64);

                    let mut fr = init_normal_cancel_slice(hm1, 53);
                    fr[ATTACK] = 40;
                    fr[SKILL] = 33;
                    fr[BURST] = if snc == 0 { 35 } else { 32 };
                    fr[DASH] = dash_f;
                    fr[JUMP] = if snc == 0 { 32 } else { 34 };
                    fr[WALK] = if snc == 0 { 50 } else { 51 };
                    return Ok(ActionInfo::abil(fr, dash_f, AnimState::NormalAttack));
                }
                let nc = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = [131.0, 117.0, 160.0][nc];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][t];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = [0.06, 0.09, 0.12][nc] * 60.0;
                ai.can_be_defense_halted = true;
                let (w, h) = [(3.0, 3.0), (2.0, 3.9), (2.2, 4.3)][nc];
                let off = Some(Point::new(0.0, [-0.7, -1.0, 0.0][nc]));
                let pat = sim.pat_box_on_player(off, w, h);
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, pat, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, attack_table(), nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let t = char_talent(sim, idx, 0);
                for i in 0..3 {
                    let mut ai = AttackInfo::new(idx, &format!("Charge {i}"), tag::EXTRA, Element::Physical);
                    ai.poise_dmg = 40.0;
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.durability = 25.0;
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = 0.6;
                    ai.mult = T::CHARGE[t];
                    let pat = sim.pat_box_on_player(Some(Point::new(0.0, 0.45)), 3.0, 5.0);
                    let hm = CHARGE_HITMARKS[i];
                    sim.queue_attack(ai, pat, hm, hm, Vec::new());
                }
                let mut fr = init_abil_slice(87);
                fr[DASH] = CHARGE_HITMARKS[0];
                fr[JUMP] = CHARGE_HITMARKS[0];
                fr[SWAP] = CHARGE_HITMARKS[0];
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::ChargeAttack))
            }
            Action::Skill => {
                if sim.ns_has_blessing(idx) {
                    if sim.ns_points(idx) != sim.chars[idx].nightsoul_max {
                        return Err(format!(
                            "kinich: Cannot use Scalespiker Cannon with {} Nightsoul points, should be {}",
                            sim.ns_points(idx), sim.chars[idx].nightsoul_max
                        ));
                    }
                    let mut hold = (*params.get("hold").unwrap_or(&0)).clamp(0, 181);
                    let travel = *params.get("travel").unwrap_or(&12);
                    let c6_travel = *params.get("c6_travel").unwrap_or(&50);
                    let (rel, bs_delay) = if hold > 0 {
                        hold -= 1;
                        (17, 30)
                    } else {
                        (35, 5)
                    };
                    let ts = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(idx, "Scalespiker Cannon", tag::ELEMENTAL_ART, Element::Dendro).with_nightsoul();
                    ai.additional_tags.push(tag::KINICH_CANNON);
                    ai.icd_tag = icd_tag::KINICH_SCALESPIKER_CANNON;
                    ai.icd_group = icd_group::KINICH_SCALESPIKER_CANNON;
                    ai.durability = 25.0;
                    ai.mult = T::SCALESPIKERCANNON[ts];
                    if sim.chars[idx].ascension >= 4 {
                        let st = *sim.chars[idx].tags.get(A4_STACK_KEY).unwrap_or(&0);
                        sim.chars[idx].tags.insert(A4_STACK_KEY.to_string(), 0);
                        sim.delete_mod(idx, A4_STACK_KEY);
                        ai.flat_dmg = 3.2 * st as f64 * sim.char_total_atk(idx);
                    }
                    let pe = sim.primary_enemy_idx();
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            let pts = s.ns_points(idx);
                            s.ns_consume(idx, pts);
                            let mut snap = snap_for(s, idx, &mut ai);
                            s.add_task(Box::new(move |s2| create_blind_spot(s2, idx)), bs_delay);
                            s.add_task(
                                Box::new(move |s2| {
                                    let mut radius = 3.0;
                                    if s2.chars[idx].cons >= 2 && s2.ivar(idx, "kinich_c2_aoe") == 0 {
                                        s2.set_var(idx, "kinich_c2_aoe", 1.0);
                                        radius = 5.0;
                                        snap.stats[DMG_P] += 1.0;
                                    }
                                    let pat = s2.pat_circle_on_enemy(pe, radius);
                                    s2.queue_attack_with_snap(ai.clone(), snap.clone(), pat, 0, vec![particle_cb(idx), a1_cb(idx), c2_shred_cb(idx)]);
                                    trigger_c4(s2, idx);
                                    if s2.chars[idx].cons >= 6 {
                                        let mut c6ai = ai;
                                        c6ai.abil = "Scalespiker Cannon (C6)".into();
                                        c6ai.mult = 7.0;
                                        let ppos = s2.enemies[pe].pos;
                                        let mut others = Vec::new();
                                        for ei in 0..s2.enemies.len() {
                                            if ei != pe && s2.enemies[ei].alive && ppos.distance(s2.enemies[ei].pos) <= radius + s2.enemies[ei].radius {
                                                others.push(ei);
                                            }
                                        }
                                        let next_e = if others.is_empty() { pe } else { others[s2.rng.intn(others.len() as i32) as usize] };
                                        let c6pat = s2.pat_circle_on_enemy(next_e, radius);
                                        s2.queue_attack_with_snap(c6ai, snap, c6pat, c6_travel, vec![particle_cb(idx), a1_cb(idx), c2_shred_cb(idx)]);
                                    }
                                }),
                                travel,
                            );
                        }),
                        rel + hold + 1,
                    );
                    let mut fr = init_abil_slice(rel + hold + 100);
                    fr[ATTACK] = rel + hold + 59 - 35;
                    fr[BURST] = rel + hold + 59 - 35;
                    fr[DASH] = rel + hold + 67 - 35;
                    fr[JUMP] = rel + hold + 67 - 35;
                    fr[WALK] = rel + hold + 71 - 35;
                    fr[SWAP] = rel + hold + 100 - 35;
                    return Ok(ActionInfo::abil(fr, fr[ATTACK], AnimState::Skill));
                }

                let mut hold = (*params.get("hold").unwrap_or(&0)).clamp(0, 301);
                if hold > 0 {
                    hold -= 1;
                }
                sim.add_task(
                    Box::new(move |s| {
                        let src = s.f;
                        s.set_var(idx, "kinich_ns_src", src as f64);
                        s.ns_enter_timed(idx, 0.0, 10 * 60 + 10, Some(Box::new(move |s2| cancel_nightsoul(s2, idx))));
                        s.set_var(idx, "kinich_c2_aoe", 0.0);
                        s.set_var(idx, "kinich_particles", 0.0);
                        s.set_cd(idx, Action::Skill, SKILL_CD);
                        time_pass_gen_ns(s, idx, src);
                        s.add_task(Box::new(move |s2| create_blind_spot(s2, idx)), 30 - SKILL_START);
                    }),
                    SKILL_START + hold,
                );
                let mut fr = init_abil_slice(42 + hold);
                fr[ATTACK] = 29 + hold;
                fr[BURST] = 27 + hold;
                fr[WALK] = 41 + hold;
                Ok(ActionInfo::abil(fr, fr[BURST], AnimState::Skill))
            }
            Action::Burst => {
                let src = sim.f;
                sim.set_var(idx, "kinich_ajaw_src", src as f64);
                sim.add_status(idx, BURST_KEY, AJAW_DURATION, false);
                if sim.ns_has_blessing(idx) {
                    let dur = sim.ns_duration(idx);
                    if dur > 0 {
                        sim.ns_set_exit_timer(idx, dur + 102, Box::new(move |s| cancel_nightsoul(s, idx)));
                    }
                }
                let t = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Hail to the Almighty Dragonlord (Skill DMG)", tag::ELEMENTAL_BURST, Element::Dendro).with_nightsoul();
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.durability = 25.0;
                ai.mult = T::BURST[t];
                let pat = sim.pat_circle_on_primary(4.0);
                sim.queue_attack(ai, pat, BURST_HITMARK, BURST_HITMARK, Vec::new());
                sim.add_task(Box::new(move |s| queue_laser(s, idx, 1, src)), AJAW_FIRST_HM);
                sim.consume_energy(idx, 5);
                sim.set_cd_with_delay(idx, Action::Burst, 18 * 60, 1);
                let mut fr = init_abil_slice(126);
                fr[ATTACK] = 125;
                fr[DASH] = 124;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Burst))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
