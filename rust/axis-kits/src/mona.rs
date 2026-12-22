use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::mona as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct MonaKit;

const BUBBLE_KEY: &str = "mona-bubble";
const OMEN_KEY: &str = "omen-debuff";
const PARTICLE_ICD_KEY: &str = "mona-particle-icd";

const ASTRAL_GLOW_KEY: &str = "mona-astral-glow";
const ASTRAL_GLOW_ICD_KEY: &str = "mona-astral-glow-icd";
const OMEN_REFRESH_ICD_KEY: &str = "mona-omen-refresh-icd";
const OMEN_REFRESH_CAP: i32 = 4;

const C2_ICD_KEY: &str = "mona-c2-icd";
const C2_HEXEREI_POST_BURST_CA_KEY: &str = "mona-c2-hexerei-post-burst-ca";
const C4_KEY: &str = "mona-c4";
const C6_KEY: &str = "mona-c6";

const ATTACK_HITMARKS: [i32; 4] = [11, 14, 25, 27];
const ATTACK_RADIUS: [f64; 4] = [1.0, 1.0, 1.0, 2.0];
const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 29);
    t[0][ATTACK] = 18;
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 30);
    t[1][ATTACK] = 23;
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 54);
    t[2][ATTACK] = 39;
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 67);
    t
};

const CHARGE_HITMARK: i32 = 66;
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(113);
    t[CHARGE] = 105;
    t[SKILL] = 92;
    t[BURST] = 68;
    t[DASH] = 72;
    t[JUMP] = 64;
    t[SWAP] = 54;
    t
};

const DASH_HITMARK: i32 = 20;
const DASH_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(500);
    t[ATTACK] = 42;
    t[CHARGE] = 36;
    t[SKILL] = 35;
    t[BURST] = 21;
    t[DASH] = 30;
    t[SWAP] = 34;
    t
};

const SKILL_HITMARKS: [i32; 2] = [86, 101];
const SKILL_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(50);
    t[0][CHARGE] = 46;
    t[0][BURST] = 28;
    t[0][DASH] = 36;
    t[0][JUMP] = 28;
    t[0][SWAP] = 43;

    t[1] = init_abil_slice(80);
    t[1][CHARGE] = 76;
    t[1][BURST] = 58;
    t[1][DASH] = 66;
    t[1][JUMP] = 59;
    t[1][SWAP] = 73;
    t
};

const BURST_HITMARK: i32 = 107;
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(127);
    t[ATTACK] = 121;
    t[CHARGE] = 118;
    t[SKILL] = 115;
    t[DASH] = 115;
    t[JUMP] = 104;
    t
};

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 60, false);

        let count = if sim.rng.float64() < 0.33 { 4.0 } else { 3.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("mona", count, Element::Hydro, delay);
    }))
}

fn astral_glow_gain_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if !sim.chars[idx].is_hexerei {
            return;
        }
        if sim.get_hexerei_count() < 2 {
            return;
        }
        if sim.mod_active(idx, ASTRAL_GLOW_ICD_KEY) {
            return;
        }

        sim.add_status(idx, ASTRAL_GLOW_ICD_KEY, 6, false);

        let mut stacks = sim.ivar(idx, "astral_glow_stacks");
        if stacks < 3 {
            stacks += 1;
            sim.set_var(idx, "astral_glow_stacks", stacks as f64);
        }
        let gen = sim.ivar(idx, "astral_glow_gen") + 1;
        sim.set_var(idx, "astral_glow_gen", gen as f64);

        let src = sim.f;
        sim.set_var(idx, "astral_glow_src", src as f64);
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                if sim.ivar(idx, "astral_glow_src") != src {
                    return;
                }
                if sim.ivar(idx, "astral_glow_stacks") == 0 {
                    return;
                }
                sim.set_var(idx, "astral_glow_stacks", 0.0);
            }),
            60 * 8,
        );
        sim.add_status(idx, ASTRAL_GLOW_KEY, 8 * 60, true);
    }))
}

fn c2_hexerei_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 || !sim.chars[idx].is_hexerei {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        for ci in 0..sim.chars.len() {
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[EM] = 80.0;
                Some(st)
            });
            sim.add_stat_mod(ci, "mona-hexerei-c2-em", 12 * 60, true, EM, false, amount, None);
        }
    }))
}

fn make_c6_ca_reset_cb(idx: usize) -> Option<AttackCallback> {
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 6 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if !sim.mod_active(idx, C6_KEY) {
            return;
        }
        sim.delete_mod(idx, C6_KEY);
        sim.set_var(idx, "c6_stacks", 0.0);
    })))
}

fn do_ca(sim: &mut Sim, idx: usize, target_enemy: usize, delay: i32) {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Hydro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::CHARGE[talent];

    let target_pos = sim.enemies[target_enemy].pos;
    let dir = calc_direction(sim.player_pos, target_pos);
    let ap = AttackPattern::new_circle(target_pos, 3.0, dir, 360.0);

    let mut cbs = Vec::new();
    if sim.chars[idx].cons >= 6 {
        if let Some(cb) = make_c6_ca_reset_cb(idx) {
            cbs.push(cb);
        }
    }
    cbs.push(astral_glow_gain_cb(idx));
    cbs.push(c2_hexerei_cb(idx));

    sim.queue_attack(ai, ap, delay, delay, cbs);
}

fn trigger_omen_refresh(sim: &mut Sim, idx: usize, e: usize) {
    if !sim.chars[idx].is_hexerei {
        return;
    }
    if sim.get_hexerei_count() < 2 {
        return;
    }
    if !sim.enemy_status_active(e, OMEN_KEY) {
        return;
    }
    let count = sim.enemies[e].tags.get(OMEN_KEY).copied().unwrap_or(0);
    if count <= 0 {
        return;
    }
    if sim.enemy_status_active(e, OMEN_REFRESH_ICD_KEY) {
        return;
    }

    sim.enemies[e].tags.insert(OMEN_KEY.to_string(), count - 1);
    sim.add_enemy_status(e, OMEN_REFRESH_ICD_KEY, 30, true);

    let omen_exp = sim.enemies[e]
        .mods
        .iter()
        .find(|m| m.key == OMEN_KEY)
        .map(|m| m.exp())
        .unwrap_or(0);
    let new_dur = omen_exp - sim.f + 2 * 60;
    sim.add_enemy_status(e, OMEN_KEY, new_dur, true);
}

fn trigger_bubble_burst(sim: &mut Sim, idx: usize, e: usize) {
    sim.delete_enemy_mod(e, BUBBLE_KEY);
    let tq = char_talent(sim, idx, 2);
    let dur = (T::OMENDURATION[tq] * 60.0) as i32;
    sim.add_enemy_status(e, OMEN_KEY, dur, true);
    if sim.chars[idx].is_hexerei {
        sim.enemies[e].tags.insert(OMEN_KEY.to_string(), OMEN_REFRESH_CAP);
    }

    let mut ai = AttackInfo::new(
        idx,
        "Illusory Bubble (Explosion)",
        tag::ELEMENTAL_BURST,
        Element::Hydro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 50.0;
    ai.mult = T::EXPLOSION[tq];

    let target_key = sim.enemies[e].key;
    sim.queue_attack(ai, AttackPattern::single_target(target_key), 1, 1, Vec::new());
}

fn a1_check(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    if sim.active != idx {
        return;
    }
    if sim.anim_state != AnimState::Dash {
        return;
    }

    let check_area = sim.pat_circle_on_player(None, 15.0);
    let has_nearby = (0..sim.enemies.len())
        .any(|e| sim.enemies[e].alive && sim.attack_will_land_enemy(e, &check_area));
    if has_nearby {
        let phantom_pos = sim.player_pos;
        sim.add_task(
            Box::new(move |sim| {
                let mut ai = AttackInfo::new(
                    idx,
                    "Mirror Reflection of Doom (A1 Explode)",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = 0.5 * T::SKILL[char_talent(sim, idx, 1)];
                let ap = pat_circle_on_pos(phantom_pos, 5.0);
                sim.queue_attack(ai, ap, 0, 0, Vec::new());
            }),
            120,
        );
    }

    sim.add_task(Box::new(move |sim| a1_check(sim, idx)), 120);
}

fn a4_tick(sim: &mut Sim, idx: usize) {
    let val = 0.2 * sim.non_extra_stat(idx, ER);
    sim.set_var(idx, "a4_hydro_p", val);
    sim.queue_char_task(idx, Box::new(move |sim| a4_tick(sim, idx)), 60);
}

fn add_c6_atk_mod(sim: &mut Sim, idx: usize) {
    sim.add_attack_mod(
        idx,
        C6_KEY,
        8 * 60,
        true,
        Box::new(move |sim, _, ai, _, _| {
            if ai.attack_tag != tag::EXTRA {
                return None;
            }
            let stacks = sim.ivar(idx, "c6_stacks");
            if stacks == 0 {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = 0.60 * stacks as f64;
            Some(st)
        }),
    );
}

fn c6_start_ticker(sim: &mut Sim, idx: usize) {
    if sim.ivar(idx, "c6_src") >= 0 {
        return;
    }
    let src = sim.f;
    sim.set_var(idx, "c6_src", src as f64);
    sim.queue_char_task(idx, Box::new(move |sim| c6_ticker(sim, idx, src)), 59);
}

fn c6_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "c6_src") != src {
        return;
    }
    let is_mona_dashing = sim.active == idx && sim.anim_state == AnimState::Dash;
    let nearby_omen = sim.ivar(idx, "c6_nearby_omen") != 0;
    if !is_mona_dashing && !nearby_omen {
        sim.set_var(idx, "c6_src", -1.0);
        return;
    }
    if !sim.mod_active(idx, C6_KEY) {
        sim.set_var(idx, "c6_stacks", 0.0);
    }

    sim.queue_char_task(idx, Box::new(move |sim| c6_ticker(sim, idx, src)), 60);

    if sim.active != idx {
        return;
    }

    let stacks = (sim.ivar(idx, "c6_stacks") + 1).min(3);
    sim.set_var(idx, "c6_stacks", stacks as f64);
    add_c6_atk_mod(sim, idx);
}

fn c6_nearby_omen_ticker(sim: &mut Sim, idx: usize) {
    sim.queue_char_task(idx, Box::new(move |sim| c6_nearby_omen_ticker(sim, idx)), 18);

    let ap = sim.pat_circle_on_player(None, 15.0);
    let has_omen_nearby = (0..sim.enemies.len()).any(|e| {
        sim.enemies[e].alive
            && sim.attack_will_land_enemy(e, &ap)
            && (sim.enemy_status_active(e, OMEN_KEY) || sim.enemy_status_active(e, BUBBLE_KEY))
    });

    if has_omen_nearby {
        sim.set_var(idx, "c6_nearby_omen", 1.0);
        c6_start_ticker(sim, idx);
        return;
    }

    sim.set_var(idx, "c6_nearby_omen", 0.0);
    if sim.active != idx || sim.anim_state != AnimState::Dash {
        sim.set_var(idx, "c6_src", -1.0);
    }
}

fn hex_init(sim: &mut Sim, idx: usize) {
    if !sim.chars[idx].is_hexerei {
        return;
    }
    if sim.get_hexerei_count() < 2 {
        return;
    }

    let consumed_gen = Rc::new(Cell::new(-1i32));
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let consumed = consumed_gen.clone();
        sim.add_react_bonus_mod(
            ci,
            "mona-hexerei-astral-glow-vaporize",
            -1,
            false,
            Box::new(move |sim, _, ai| {
                let stacks = sim.ivar(idx, "astral_glow_stacks");
                if stacks <= 0 {
                    return 0.0;
                }
                let gen = sim.ivar(idx, "astral_glow_gen");
                if !ai.trace_preview && consumed.get() == gen {
                    return 0.0;
                }
                if ai.amped && ai.amp_type == reaction_type::VAPORIZE {
                    if !ai.trace_preview {
                        consumed.set(gen);
                    }
                    return 0.05 * stacks as f64;
                }
                0.0
            }),
        );
    }

    sim.subscribe(EV_ENEMY_DAMAGE, "mona-hexerei-astral-glow-clear", move |sim, ev| {
        let Event::EnemyDamage { actor, amped, amp_type, .. } = ev else {
            return;
        };
        if *actor != idx && *amped && *amp_type == reaction_type::VAPORIZE {
            sim.set_var(idx, "astral_glow_stacks", 0.0);
        }
    });
}

impl CharacterKit for MonaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hex = *sim.chars[idx].params.get("hexerei").unwrap_or(&1);
        sim.chars[idx].is_hexerei = hex != 0;

        sim.set_var(idx, "c6_src", -1.0);
        sim.set_var(idx, "c6_stacks", 0.0);
        sim.set_var(idx, "c6_nearby_omen", 0.0);
        sim.set_var(idx, "astral_glow_stacks", 0.0);
        sim.set_var(idx, "astral_glow_src", -1.0);
        sim.set_var(idx, "astral_glow_gen", 0.0);
        sim.set_var(idx, "a4_hydro_p", 0.0);

        // Track attacks that have NoImpulse (explicitly or due to hitting a Frozen enemy).
        let no_impulse_hits: Rc<RefCell<Vec<(usize, usize, i32, i32)>>> =
            Rc::new(RefCell::new(Vec::new()));
        let ni_track = no_impulse_hits.clone();
        sim.subscribe_enemy_hit("mona-no-impulse-track", move |sim, e, ae| {
            if ae.info.no_impulse || sim.enemies[e].aura_dura(mod_key::FROZEN) > ZERO_DUR {
                ni_track.borrow_mut().push((
                    e,
                    ae.info.actor_index,
                    ae.info.attack_tag,
                    ae.source_frame,
                ));
            }
        });

        // burstHook
        sim.subscribe(EV_ENEMY_DAMAGE, "mona-bubble-check", move |sim, ev| {
            let Event::EnemyDamage {
                enemy,
                actor,
                attack_tag,
                source_frame,
                ..
            } = ev
            else {
                return;
            };
            let is_no_impulse = {
                let mut list = no_impulse_hits.borrow_mut();
                if let Some(pos) = list
                    .iter()
                    .position(|&(e, a, t, sf)| e == *enemy && a == *actor && t == *attack_tag && sf == *source_frame)
                {
                    list.remove(pos);
                    true
                } else {
                    false
                }
            };

            if *actor == idx && (*attack_tag == tag::NORMAL || *attack_tag == tag::EXTRA) {
                trigger_omen_refresh(sim, idx, *enemy);
            }

            if !sim.enemy_status_active(*enemy, BUBBLE_KEY) {
                return;
            }
            if *attack_tag == tag::MONA_BUBBLE_BREAK {
                trigger_bubble_burst(sim, idx, *enemy);
                return;
            }
            if is_no_impulse {
                return;
            }
            trigger_bubble_burst(sim, idx, *enemy);
        });

        // burstDamageBonus
        let dmg_bonus = T::DMGBONUS[char_talent(sim, idx, 2)];
        for ci in 0..sim.chars.len() {
            sim.add_attack_mod(
                ci,
                "mona-omen",
                -1,
                false,
                Box::new(move |sim, _, _, target_key, is_enemy| {
                    if !is_enemy {
                        return None;
                    }
                    let e = sim.enemies.iter().position(|en| en.key == target_key)?;
                    if sim.enemy_status_active(e, BUBBLE_KEY) || sim.enemy_status_active(e, OMEN_KEY) {
                        let mut st = new_stats();
                        st[DMG_P] = dmg_bonus;
                        Some(st)
                    } else {
                        None
                    }
                }),
            );
        }

        // A4
        if sim.chars[idx].ascension >= 4 {
            let amount: StatFn = Box::new(move |sim, ci| {
                let mut st = new_stats();
                st[HYDRO_P] = sim.var(ci, "a4_hydro_p");
                Some(st)
            });
            sim.add_stat_mod(idx, "mona-a4", -1, false, HYDRO_P, true, amount, None);
            a4_tick(sim, idx);
        }

        // Hexerei Astral Glow Vaporize mod (deferred until all chars set is_hexerei)
        sim.subscribe(EV_INITIALIZE, "mona-hex-init", move |sim, _| {
            hex_init(sim, idx);
        });

        // C1
        if sim.chars[idx].cons >= 1 {
            sim.subscribe(EV_ENEMY_DAMAGE, "mona-c1-check", move |sim, ev| {
                let Event::EnemyDamage { enemy, actor, .. } = ev else {
                    return;
                };
                if !sim.enemy_status_active(*enemy, OMEN_KEY) {
                    return;
                }
                let actor_idx = *actor;
                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_react_bonus_mod(
                            actor_idx,
                            "mona-c1",
                            8 * 60,
                            true,
                            Box::new(move |sim, ci, ai| {
                                let mut m = 0.15;
                                if sim.chars[idx].is_hexerei && sim.active != ci {
                                    m *= 1.6;
                                }
                                match ai.attack_tag {
                                    tag::SWIRL_HYDRO
                                    | tag::EC_DAMAGE
                                    | tag::REACTION_LUNAR_CHARGE
                                    | tag::DIRECT_LUNAR_CHARGED
                                    | tag::REACTION_LUNAR_CRYSTALLIZE
                                    | tag::DIRECT_LUNAR_CRYSTALLIZE => return m,
                                    _ => {}
                                }
                                if ai.amped && ai.amp_type == reaction_type::VAPORIZE {
                                    return m;
                                }
                                0.0
                            }),
                        );
                    }),
                    1,
                );
            });
        }

        // C2
        if sim.chars[idx].cons >= 2 {
            sim.subscribe(EV_ENEMY_DAMAGE, "mona-c2-followup", move |sim, ev| {
                let Event::EnemyDamage {
                    enemy,
                    actor,
                    attack_tag,
                    ..
                } = ev
                else {
                    return;
                };
                if *actor != idx || *attack_tag != tag::NORMAL {
                    return;
                }
                if !sim.mod_active(idx, C2_HEXEREI_POST_BURST_CA_KEY) && sim.rng.float64() > 0.2 {
                    return;
                }
                if sim.mod_active(idx, C2_ICD_KEY) {
                    return;
                }
                sim.delete_mod(idx, C2_HEXEREI_POST_BURST_CA_KEY);
                sim.add_status(idx, C2_ICD_KEY, 5 * 60, true);
                do_ca(sim, idx, *enemy, 53);
            });
        }

        // C4
        if sim.chars[idx].cons >= 4 {
            for ci in 0..sim.chars.len() {
                sim.add_attack_mod(
                    ci,
                    C4_KEY,
                    -1,
                    false,
                    Box::new(move |sim, char_idx, _, target_key, is_enemy| {
                        if !is_enemy {
                            return None;
                        }
                        let e = sim.enemies.iter().position(|en| en.key == target_key)?;
                        if sim.enemy_status_active(e, BUBBLE_KEY) || sim.enemy_status_active(e, OMEN_KEY) {
                            let mut st = new_stats();
                            st[CR] = 0.15;
                            if sim.chars[idx].is_hexerei && sim.chars[char_idx].is_hexerei {
                                st[CD] = 0.15;
                            }
                            Some(st)
                        } else {
                            None
                        }
                    }),
                );
            }

            sim.subscribe_special_contrib("mona-c4-lunar-reaction", move |sim, e, ae| {
                if !sim.enemy_status_active(e, BUBBLE_KEY) && !sim.enemy_status_active(e, OMEN_KEY) {
                    return;
                }
                ae.snapshot.stats[CR] += 0.15;
                if sim.chars[idx].is_hexerei && sim.chars[ae.info.actor_index].is_hexerei {
                    ae.snapshot.stats[CD] += 0.15;
                }
            });
        }

        // C6
        if sim.chars[idx].cons >= 6 {
            sim.subscribe(EV_STATE_CHANGE, "mona-c6-dash-end", move |sim, ev| {
                let Event::StateChange { prev, .. } = ev else {
                    return;
                };
                if *prev == AnimState::Dash && sim.anim_state_char == idx as i32 {
                    if sim.ivar(idx, "c6_nearby_omen") == 0 {
                        sim.set_var(idx, "c6_src", -1.0);
                    }
                }
            });

            if sim.chars[idx].is_hexerei {
                sim.subscribe_enemy_hit("mona-hexerei-c6-ca-buff", move |sim, e, ae| {
                    if ae.info.actor_index != idx || ae.info.attack_tag != tag::EXTRA {
                        return;
                    }
                    if !sim.enemy_status_active(e, OMEN_KEY) && !sim.enemy_status_active(e, BUBBLE_KEY) {
                        return;
                    }
                    ae.info.mult *= 2.0;
                });

                c6_nearby_omen_ticker(sim, idx);
            }
        }

        Ok(())
    }

    fn next_queue_item_is_valid(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
    ) -> Option<Result<(), String>> {
        if action == Action::Charge
            && sim.last_action.kind == Action::Attack
            && sim.chars[idx].normal_counter == 0
        {
            return Some(Err("invalid charge action".to_string()));
        }
        None
    }

    fn condition(
        &mut self,
        sim: &Sim,
        idx: usize,
        fields: &[String],
    ) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("astral-glow") => Some(Ok(sim.ivar(idx, "astral_glow_stacks") as f64)),
            Some("c6-stacks") => {
                if !sim.mod_active(idx, C6_KEY) {
                    Some(Ok(0.0))
                } else {
                    Some(Ok(sim.ivar(idx, "c6_stacks") as f64))
                }
            }
            _ => None,
        }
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
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hm = ATTACK_HITMARKS[n];

                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Hydro,
                );
                ai.icd_tag = icd_tag::MONA_WATER_DAMAGE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];

                let ap = sim.pat_circle_player_to_primary(ATTACK_RADIUS[n]);
                sim.queue_attack(ai, ap, hm, hm, vec![astral_glow_gain_cb(idx)]);

                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let windup = if matches!(sim.anim_state, AnimState::Idle | AnimState::Swap) {
                    0
                } else {
                    14
                };

                let target = sim.primary_enemy_idx();
                do_ca(sim, idx, target, CHARGE_HITMARK - windup);

                let mut fr = CHARGE_FRAMES;
                if windup != 0 {
                    for v in fr.iter_mut() {
                        *v -= windup;
                    }
                }
                Ok(ActionInfo::abil(
                    fr,
                    CHARGE_FRAMES[SWAP] - windup,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Dash => {
                let f = params.get("f").copied().unwrap_or(0);

                let mut ai = AttackInfo::new(idx, "Dash", tag::NONE, Element::Hydro);
                ai.icd_tag = icd_tag::DASH;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;

                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.1)), 2.0);
                sim.queue_attack(ai, ap, DASH_HITMARK + f, DASH_HITMARK + f, Vec::new());

                // A1
                sim.add_task(Box::new(move |sim| a1_check(sim, idx)), 120);

                // C6
                if sim.chars[idx].cons >= 6 {
                    c6_start_ticker(sim, idx);
                }

                // QueueDashStaminaConsumption without ApplyDashCD
                let len = sim.dash_length(idx);
                let p = params.clone();
                sim.add_task(
                    Box::new(move |s| {
                        let req = s.abil_stam_cost(idx, Action::Dash, &p);
                        s.use_stam(req, Action::Dash);
                    }),
                    len - 1,
                );

                let mut fr = DASH_FRAMES;
                if f != 0 {
                    for v in fr.iter_mut() {
                        *v += f;
                    }
                }
                Ok(ActionInfo::abil(fr, DASH_HITMARK + f, AnimState::Dash))
            }
            Action::Skill => {
                let hold = if params.get("hold").copied().unwrap_or(0) != 0 {
                    1
                } else {
                    0
                };
                let talent = char_talent(sim, idx, 1);

                let mut ai = AttackInfo::new(
                    idx,
                    "Mirror Reflection of Doom (Tick)",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILLDOT[talent];

                let snap = snap_for(sim, idx, &mut ai);
                let ap = sim.pat_circle_on_player(None, 5.0);

                let mut i = SKILL_HITMARKS[hold];
                while i < 300 {
                    sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), i, Vec::new());
                    i += 59;
                }

                let mut ai_explode = AttackInfo::new(
                    idx,
                    "Mirror Reflection of Doom (Explode)",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                );
                ai_explode.icd_tag = icd_tag::NONE;
                ai_explode.icd_group = icd_group::DEFAULT;
                ai_explode.strike_type = StrikeType::Default;
                ai_explode.durability = 25.0;
                ai_explode.mult = T::SKILL[talent];

                sim.queue_attack(
                    ai_explode,
                    ap,
                    0,
                    SKILL_HITMARKS[hold] + 243,
                    vec![particle_cb(idx)],
                );

                sim.set_cd_with_delay(idx, Action::Skill, 12 * 60, 24);

                Ok(ActionInfo::abil(
                    SKILL_FRAMES[hold],
                    SKILL_FRAMES[hold][BURST],
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                let mut ai = AttackInfo::new(
                    idx,
                    "Illusory Bubble (Initial)",
                    tag::NONE,
                    Element::Hydro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = 0.0;

                let cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy {
                        return;
                    }
                    let Some(e) = sim.enemies.iter().position(|en| en.key == cb.target_key) else {
                        return;
                    };
                    sim.add_enemy_status(e, BUBBLE_KEY, 481, true);
                }));

                let ap = sim.pat_circle_on_player(None, 10.0);
                sim.queue_attack(ai, ap.clone(), -1, BURST_HITMARK, vec![cb]);

                if sim.chars[idx].is_hexerei {
                    sim.add_status(idx, C2_HEXEREI_POST_BURST_CA_KEY, 60 * 5, false);
                }

                let mut ai_break = AttackInfo::new(
                    idx,
                    "Illusory Bubble (Break)",
                    tag::MONA_BUBBLE_BREAK,
                    Element::Physical,
                );
                ai_break.icd_tag = icd_tag::NONE;
                ai_break.icd_group = icd_group::DEFAULT;
                ai_break.strike_type = StrikeType::Default;
                ai_break.durability = 0.0;
                ai_break.mult = 0.0;

                sim.queue_attack(ai_break, ap, -1, BURST_HITMARK + 480, Vec::new());

                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 5);

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[JUMP],
                    AnimState::Burst,
                ))
            }
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
