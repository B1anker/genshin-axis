use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::citlali as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct CitlaliKit;

const ATTACK_HITMARKS: [i32; 3] = [16, 16, 36];
const CHARGE_HITMARK: i32 = 50;
const SKILL_HITMARK: i32 = 20;
const ITZPAPA_INTERVAL: i32 = 59;
const PARTICLE_ICD_KEY: &str = "citlali-particle-icd";
const OPAL_FIRE_KEY: &str = "opal-fire-state";
const A1_NS_ICD_KEY: &str = "citlali-a1-ns-icd";
const C4_SKULL_ICD_KEY: &str = "c4-skull-icd";
const ICE_STORM_HITMARK: i32 = 118;
const SKULL_HITMARK: i32 = 57;
const MAX_C6_STACKS: f64 = 40.0;

fn attack_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 3] = {
        let mut t = [
            init_normal_cancel_slice(ATTACK_HITMARKS[0], 38),
            init_normal_cancel_slice(ATTACK_HITMARKS[1], 39),
            init_normal_cancel_slice(ATTACK_HITMARKS[2], 52),
        ];
        t[0][ATTACK] = 34;
        t[0][CHARGE] = 33;
        t[1][ATTACK] = 37;
        t[1][CHARGE] = 37;
        t[2][ATTACK] = 49;
        t[2][CHARGE] = 50;
        t
    };
    &TABLE
}

fn exit_nightsoul(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "citlali_c6_stacks", 0.0);
    sim.set_var(idx, "citlali_blades", 0.0);
    sim.set_var(idx, "citlali_opal_src", -1.0);
    sim.delete_mod(idx, OPAL_FIRE_KEY);
    sim.ns_exit_blessing(idx);
}

fn a4_dmg(sim: &Sim, idx: usize, ai: &mut AttackInfo, mult: f64) -> f64 {
    if sim.chars[idx].ascension < 4 {
        return 0.0;
    }
    ai.trace_scale(sim.tracing, "citlali-a4", "skill", idx, "em", sim.stat(idx, EM), mult, None)
}

fn generate_ns_points(sim: &mut Sim, idx: usize, amount: f64) {
    sim.ns_generate(idx, amount);
    try_enter_opal_fire(sim, idx);
}

fn try_enter_opal_fire(sim: &mut Sim, idx: usize) {
    if !sim.ns_has_blessing(idx) {
        return;
    }
    if sim.ns_points(idx) < 50.0 && sim.chars[idx].cons < 6 {
        return;
    }
    if sim.mod_active(idx, OPAL_FIRE_KEY) {
        return;
    }
    sim.add_status(idx, OPAL_FIRE_KEY, -1, false);
    let src = sim.f;
    sim.set_var(idx, "citlali_opal_src", src as f64);
    itzpapa_hit_task(sim, idx, src);
    ns_reduce_task(sim, idx, src);
}

fn ns_reduce_task(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, "citlali_opal_src") != src {
                return;
            }
            if !s.mod_active(idx, OPAL_FIRE_KEY) {
                return;
            }
            let prev = s.ns_points(idx);
            s.ns_consume(idx, 0.8);
            if s.chars[idx].cons >= 6 {
                let diff = prev - s.ns_points(idx);
                let cur = s.var(idx, "citlali_c6_stacks");
                s.set_var(idx, "citlali_c6_stacks", MAX_C6_STACKS.min(cur + diff));
            }
            if s.ns_points(idx) < 0.001 && s.chars[idx].cons < 6 {
                s.set_var(idx, "citlali_opal_src", -1.0);
                s.delete_mod(idx, OPAL_FIRE_KEY);
                return;
            }
            ns_reduce_task(s, idx, src);
        }),
        6,
    );
}

fn c4_skull_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if sim.chars[idx].cons < 4 || sim.mod_active(idx, C4_SKULL_ICD_KEY) {
            return;
        }
        sim.add_status(idx, C4_SKULL_ICD_KEY, 8 * 60, true);
        generate_ns_points(sim, idx, 16.0);
        sim.add_energy(idx, "citlali-c4", 8.0);
        let mut ai = AttackInfo::new(idx, "Spiritvessel Skull DMG (C4)", tag::NONE, Element::Cryo).with_nightsoul();
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.durability = 25.0;
        ai.flat_dmg = ai.trace_scale(sim.tracing, "citlali-c4", "skill", idx, "em", sim.stat(idx, EM), 18.0, None);
        let pat = sim.pat_circle_on_primary(3.5);
        sim.queue_attack(ai, pat, SKULL_HITMARK, SKULL_HITMARK, Vec::new());
    }))
}

fn itzpapa_hit_task(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, "citlali_opal_src") != src {
                return;
            }
            if !s.mod_active(idx, OPAL_FIRE_KEY) {
                return;
            }
            let t = char_talent(s, idx, 1);
            let mut ai = AttackInfo::new(idx, "Frostfall Storm DMG", tag::ELEMENTAL_ART, Element::Cryo).with_nightsoul();
            ai.icd_tag = icd_tag::CITLALI_FROSTFALL_STORM;
            ai.icd_group = icd_group::CITLALI_FROSTFALL_STORM;
            ai.durability = 25.0;
            ai.mult = T::FROSTFALL[t];
            ai.hitlag_factor = 0.01;
            ai.flat_dmg = a4_dmg(s, idx, &mut ai, 0.9);
            let pat = s.pat_circle_on_player(None, 6.0);
            s.queue_attack(ai, pat, 0, 0, vec![c4_skull_cb(idx)]);
            itzpapa_hit_task(s, idx, src);
        }),
        ITZPAPA_INTERVAL,
    );
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 18, false);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("citlali", 5.0, Element::Cryo, delay);
    }))
}

impl CharacterKit for CitlaliKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.chars[idx].nightsoul_max = 100.0;
        sim.set_var(idx, "citlali_opal_src", -1.0);
        sim.set_var(idx, "citlali_c6_stacks", 0.0);
        sim.set_var(idx, "citlali_blades", 0.0);

        if sim.chars[idx].ascension >= 1 {
            let a1_fn = move |s: &mut Sim, enemy: usize| {
                if !s.ns_has_blessing(idx) {
                    return;
                }
                if !s.mod_active(idx, A1_NS_ICD_KEY) {
                    s.add_status(idx, A1_NS_ICD_KEY, 8 * 60, true);
                    generate_ns_points(s, idx, 16.0);
                    if s.chars[idx].cons >= 1 {
                        let b = s.var(idx, "citlali_blades");
                        s.set_var(idx, "citlali_blades", b + 3.0);
                    }
                }
                let amt = if s.chars[idx].cons >= 2 { -0.4 } else { -0.2 };
                s.add_enemy_resist_mod(enemy, "citlali-a1-hydro", Element::Hydro, amt, 12 * 60, true);
                s.add_enemy_resist_mod(enemy, "citlali-a1-pyro", Element::Pyro, amt, 12 * 60, true);
            };
            sim.subscribe(EV_MELT, "citlali-a1-onmelt", move |s, ev| {
                if let Event::Melt { enemy, .. } = ev {
                    a1_fn(s, *enemy);
                }
            });
            sim.subscribe(EV_FROZEN, "citlali-a1-onfrozen", move |s, ev| {
                if let Event::Frozen { enemy, .. } = ev {
                    a1_fn(s, *enemy);
                }
            });
        }

        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_NIGHTSOUL_BURST, "citlali-a4-ns-gain", move |s, _ev| {
                generate_ns_points(s, idx, 4.0);
            });
        }

        if sim.chars[idx].cons >= 2 {
            let amt: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[EM] = 125.0;
                Some(st)
            });
            sim.add_stat_mod(idx, "citlali-c2-em", -1, false, EM, false, amt, None);
            for other in 0..sim.chars.len() {
                if other == idx {
                    continue;
                }
                let amt_o: StatFn = Box::new(move |s, ci| {
                    if s.active != ci {
                        return None;
                    }
                    if s.shield_of_type(shield_type::CITLALI_SKILL).is_none() && !s.ns_has_blessing(idx) {
                        return None;
                    }
                    let mut st = new_stats();
                    st[EM] = 250.0;
                    Some(st)
                });
                sim.add_stat_mod(other, "citlali-c2-em", -1, false, EM, false, amt_o, None);
            }
        }

        if sim.chars[idx].cons >= 6 {
            for other in 0..sim.chars.len() {
                if other == idx {
                    continue;
                }
                let amt_o: StatFn = Box::new(move |s, _| {
                    let stacks = s.var(idx, "citlali_c6_stacks");
                    let mut st = new_stats();
                    st[PYRO_P] = 0.015 * stacks;
                    st[HYDRO_P] = 0.015 * stacks;
                    Some(st)
                });
                sim.add_stat_mod(other, "citlali-c6", -1, true, NO_STAT, false, amt_o, None);
            }
            let amt_self: AttackFn = Box::new(move |s, ci, _, _, _| {
                let stacks = s.var(ci, "citlali_c6_stacks");
                let mut st = new_stats();
                st[DMG_P] = 0.025 * stacks;
                Some(st)
            });
            sim.add_attack_mod(idx, "citlali-c6", -1, true, amt_self);
        }

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
    fn on_team_enemy_hit(&mut self, sim: &mut Sim, owner: usize, actor: usize, atk: &mut AttackInfo, _enemy: usize) {
        if sim.chars[owner].cons < 1 || owner == actor || sim.active != actor {
            return;
        }
        match atk.attack_tag {
            tag::NORMAL
            | tag::EXTRA
            | tag::ELEMENTAL_ART
            | tag::ELEMENTAL_ART_HOLD
            | tag::ELEMENTAL_BURST
            | tag::PLUNGE => {}
            _ => return,
        }
        let blades = sim.var(owner, "citlali_blades");
        if blades > 0.0 {
            atk.flat_dmg += atk.trace_scale(sim.tracing, "citlali-c1", "event", owner, "em", sim.stat(owner, EM), 2.0, None);
            sim.set_var(owner, "citlali_blades", blades - 1.0);
        }
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields[0].as_str() {
            "stellar-blade" => Some(Ok(sim.var(idx, "citlali_blades"))),
            "opal-fire" => Some(Ok(if sim.mod_active(idx, OPAL_FIRE_KEY) { 1.0 } else { 0.0 })),
            "c6-stacks" => Some(Ok(sim.var(idx, "citlali_c6_stacks"))),
            "nightsoul" => sim.ns_condition(idx, fields),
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
                let travel = *params.get("travel").unwrap_or(&10);
                let nc = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Cryo);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][t];
                ai.hitlag_factor = 0.05;
                ai.is_deployable = true;
                let pat = sim.pat_circle_player_to_primary(0.8);
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());
                let info = normal_attack_info(sim, idx, attack_table(), nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let travel = *params.get("travel").unwrap_or(&10);
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[t];
                ai.hitlag_factor = 0.05;
                ai.is_deployable = true;
                let pat = sim.pat_circle_player_to_primary(0.8);
                sim.queue_char_task(
                    idx,
                    Box::new(move |s| s.queue_attack(ai, pat, 0, travel, Vec::new())),
                    CHARGE_HITMARK,
                );
                let mut fr = init_abil_slice(56);
                fr[ATTACK] = 49;
                fr[CHARGE] = 52;
                fr[SKILL] = 52;
                fr[BURST] = 51;
                fr[DASH] = 45;
                fr[JUMP] = 46;
                fr[SWAP] = 50;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::ChargeAttack))
            }
            Action::Skill => {
                let t = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Obsidian Tzitzimitl DMG", tag::ELEMENTAL_ART, Element::Cryo).with_nightsoul();
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.durability = 25.0;
                ai.mult = T::SKILL[t];
                ai.hitlag_factor = 0.01;
                let pat = sim.pat_circle_on_player(None, 6.0);
                sim.queue_attack(ai, pat, SKILL_HITMARK, SKILL_HITMARK, vec![particle_cb(idx)]);

                sim.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        s.set_cd(idx, Action::Skill, 16 * 60);
                        let pts = s.ns_points(idx) + 24.0;
                        s.ns_enter_timed(idx, pts, 20 * 60, Some(Box::new(move |s2| exit_nightsoul(s2, idx))));
                        try_enter_opal_fire(s, idx);
                        s.apply_self_infusion(Element::Cryo, 25.0, 6);
                    }),
                    18,
                );
                sim.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let t = char_talent(s, idx, 1);
                        let hp = T::SHIELDEM[t] * s.stat(idx, EM) + T::SHIELDFLAT[t];
                        s.add_shield(idx, shield_type::CITLALI_SKILL, "Dawnfrost Darkstar (Shield)", -1, hp, 20 * 60, Element::Cryo);
                    }),
                    37,
                );

                if sim.chars[idx].cons >= 1 {
                    sim.set_var(idx, "citlali_blades", 10.0);
                }
                if sim.chars[idx].cons >= 6 {
                    let cur = sim.ns_points(idx);
                    sim.ns_consume(idx, cur);
                    sim.set_var(idx, "citlali_c6_stacks", MAX_C6_STACKS.min(cur));
                }

                let mut fr = init_abil_slice(50);
                fr[ATTACK] = 42;
                fr[CHARGE] = 42;
                fr[BURST] = 41;
                fr[DASH] = 49;
                fr[JUMP] = 49;
                fr[SWAP] = 41;
                Ok(ActionInfo::abil(fr, fr[BURST], AnimState::Skill))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut ai_storm = AttackInfo::new(idx, "Ice Storm DMG", tag::ELEMENTAL_BURST, Element::Cryo).with_nightsoul();
                ai_storm.icd_tag = icd_tag::NONE;
                ai_storm.icd_group = icd_group::DEFAULT;
                ai_storm.durability = 50.0;
                ai_storm.mult = T::ICESTORM[t];
                ai_storm.flat_dmg = a4_dmg(sim, idx, &mut ai_storm, 12.0);

                let mut ai_skull = AttackInfo::new(idx, "Spiritvessel Skull DMG", tag::ELEMENTAL_BURST, Element::Cryo).with_nightsoul();
                ai_skull.icd_tag = icd_tag::CITLALI_SPIRIT_VESSEL;
                ai_skull.icd_group = icd_group::DEFAULT;
                ai_skull.durability = 25.0;
                ai_skull.mult = T::SPIRITVESSEL[t];

                sim.consume_energy(idx, 8);
                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.queue_char_task(idx, Box::new(move |s| generate_ns_points(s, idx, 24.0)), 115);

                let pat_storm = sim.pat_circle_on_primary(6.5);
                sim.queue_attack(ai_storm, pat_storm, ICE_STORM_HITMARK, ICE_STORM_HITMARK, Vec::new());

                let mut skull_positions = Vec::new();
                for en in &sim.enemies {
                    if !en.alive {
                        continue;
                    }
                    if sim.player_pos.distance(en.pos) <= 7.0 + en.radius {
                        skull_positions.push(en.pos);
                        if skull_positions.len() >= 3 {
                            break;
                        }
                    }
                }
                for epos in skull_positions {
                    let rand_delay = SKULL_HITMARK + 30 + sim.rng.intn(31);
                    let skull_c = ai_skull.clone();
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            generate_ns_points(s, idx, 3.0);
                            let pat = AttackPattern::new_circle(epos, 3.5, default_direction(), 360.0);
                            s.queue_attack(skull_c, pat, 0, 0, Vec::new());
                        }),
                        ICE_STORM_HITMARK + rand_delay,
                    );
                }

                let mut fr = init_abil_slice(113);
                fr[ATTACK] = 112;
                fr[CHARGE] = 112;
                fr[SKILL] = 111;
                fr[DASH] = 112;
                fr[WALK] = 112;
                fr[SWAP] = 110;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
