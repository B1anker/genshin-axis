use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::reaction::{LUNAR_BLOOM_ENABLE_KEY, LUNAR_CHARGE_ENABLE_KEY, LUNAR_CRYSTALLIZE_ENABLE_KEY};
use axis_core::sim::*;
use axis_data::talents::columbina as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ColumbinaKit;

const ATTACK_HITMARKS: [i32; 3] = [23, 20, 41];
// N2 has left the caster before its impact. Swapping after launch
// keeps the hit but evaluates on-field bonuses at contact.
const N2_SWAP: i32 = 10;
const ATTACK_RADIUS: [f64; 3] = [1.0, 1.0, 2.5];
const CHARGE_HITMARK: i32 = 57;
const VERDANT_DEW_FRAME: i32 = 43;
// The short N1 animation ends at 36f, but a charge at 40f still chains.
const NORMAL_CHARGE_WINDOW: i32 = 40;
const CHARGE_HITMARK_BLOOM: [i32; 3] = [50, 58, 80];

const SKILL_HITMARK: i32 = 21;
const PARTICLE_ICD_KEY: &str = "columbina-particle-icd";
const SKILL_KEY: &str = "columbina-skill";
const GRAVITY_KEY: &str = "columbina-gravity";
const GRAVITY_MAX: f64 = 60.0;
// The observed C2 cadence is ~4.39 s across sustained Lunar-Bloom and
// Lunar-Crystallize. Use the same 117-frame period as the skill's pulses.
const GRAVITY_WINDOW: i32 = 117;
const GRAVITY_TICKS: i32 = 40;
const GRAVITY_PER_WINDOW: f64 = 20.0;
// Estimate the effective overlap from gaps between lunar hits. A single
// trigger still gives exactly 20 base Gravity, including on multi-target hits.
const GRAVITY_REFRESH: i32 = 126;
// Contact offsets measured from a natural discharge and a C1 skill hit.
// These include projectile flight. Stats are read on contact.
const SKILL_HITMARKS_LB: [i32; 5] = [63, 68, 74, 77, 94];
const C1_HITMARKS_LB: [i32; 5] = [72, 77, 83, 87, 103];

const BURST_KEY: &str = "columbina-q";
const BURST_BUFF_KEY: &str = "columbina-q-buff";
const WITHIN_TIMER: i32 = 72;
const BURST_DUR: i32 = 1200;
const BURST_HITMARK: i32 = 114;
// The domain can already buff an Interference during the cast animation.
const BURST_FIELD: i32 = 86;

const LUNAR_BONUS_KEY: &str = "columbina-lunar-bonus";
const A1_KEY: &str = "columbina-a1";
const MOONRIDGE_DEW_ICD_KEY: &str = "moonridge-dew-icd";
const MOONRIDGE_DEW_TIMER_KEY: &str = "moonridge-dew-timer";

const ELEVATION: [f64; 7] = [0.0, 0.015, 0.085, 0.1, 0.115, 0.13, 0.20];
const C1_KEY: &str = "columbina-c1";
const C1_ICD_KEY: &str = "columbina-c1-icd";
const C2_KEY: &str = "columbina-c2";
const C2_LC_KEY: &str = "columbina-c2-lc";
const C2_LB_KEY: &str = "columbina-c2-lb";
const C2_LCR_KEY: &str = "columbina-c2-lcr";
const C4_KEY: &str = "columbina-c4";
const C4_ICD_KEY: &str = "columbina-c4-icd";
const C6_LC_KEY: &str = "columbina-c6-lc";
const C6_LB_KEY: &str = "columbina-c6-lb";
const C6_LCR_KEY: &str = "columbina-c6-lcr";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut a = [[0; FRAMES_LEN]; 3];
    a[0] = init_normal_cancel_slice(23, 36);
    a[0][Action::Attack as usize] = 24;
    a[0][Action::Charge as usize] = 24;
    a[1] = init_normal_cancel_slice(20, 37);
    a[1][Action::Swap as usize] = N2_SWAP;
    a[1][Action::Attack as usize] = 20;
    a[1][Action::Charge as usize] = 33;
    a[2] = init_normal_cancel_slice(41, 76);
    a[2][Action::Attack as usize] = 74;
    a[2][Action::Charge as usize] = 71;
    a
};

static CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(101);
    a[Action::Attack as usize] = 94;
    a[Action::Skill as usize] = CHARGE_HITMARK;
    a[Action::Burst as usize] = CHARGE_HITMARK;
    a[Action::Dash as usize] = CHARGE_HITMARK;
    a[Action::Jump as usize] = CHARGE_HITMARK;
    a[Action::Walk as usize] = 99;
    a[Action::Swap as usize] = CHARGE_HITMARK;
    a
};

static CHARGE_LB_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(136);
    a[Action::Attack as usize] = 82;
    a[Action::Charge as usize] = 80;
    a[Action::Skill as usize] = VERDANT_DEW_FRAME;
    a[Action::Burst as usize] = VERDANT_DEW_FRAME;
    a[Action::Dash as usize] = VERDANT_DEW_FRAME;
    a[Action::Jump as usize] = VERDANT_DEW_FRAME;
    a[Action::Swap as usize] = VERDANT_DEW_FRAME;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(41);
    a[Action::Charge as usize] = 40;
    a[Action::Skill as usize] = 28;
    a[Action::Burst as usize] = 28;
    a[Action::Dash as usize] = 27;
    a[Action::Jump as usize] = 32;
    a[Action::Swap as usize] = 26;
    a
};

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(131);
    a[Action::Charge as usize] = 130;
    a[Action::Skill as usize] = 122;
    a[Action::Dash as usize] = 122;
    a[Action::Jump as usize] = 124;
    a[Action::Swap as usize] = 122;
    a
};

fn total_gravity(sim: &Sim, idx: usize) -> f64 {
    sim.var(idx, "grav_0") + sim.var(idx, "grav_1") + sim.var(idx, "grav_2")
}

fn clear_gravity(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "grav_0", 0.0);
    sim.set_var(idx, "grav_1", 0.0);
    sim.set_var(idx, "grav_2", 0.0);
}

fn refresh_gravity(sim: &mut Sim, idx: usize, reaction: i32) {
    if !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    // A new accumulation window credits its first tick immediately.
    sim.set_var(idx, "grav_last", reaction as f64);
    if !sim.mod_active(idx, GRAVITY_KEY) {
        // The last task of a previous window may still be queued.
        sim.set_var(idx, "grav_start", sim.f as f64);
        sim.add_status(idx, GRAVITY_KEY, GRAVITY_WINDOW, false);
        gravity_accum(sim, idx, sim.f, 0);
    } else if sim.ivar(idx, "grav_start") != sim.f {
        sim.add_status(idx, GRAVITY_KEY, GRAVITY_REFRESH, false);
    }
}

fn gravity_accum(sim: &mut Sim, idx: usize, start: i32, tick: i32) {
    if sim.ivar(idx, "grav_start") != start {
        return;
    }
    if !sim.mod_active(idx, GRAVITY_KEY) || !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    let rate = if sim.chars[idx].cons >= 2 { 0.34 } else { 0.0 };
    let amt = GRAVITY_PER_WINDOW / GRAVITY_TICKS as f64 * (1.0 + rate);
    match sim.ivar(idx, "grav_last") {
        1 => sim.add_var(idx, "grav_0", amt),
        2 => sim.add_var(idx, "grav_1", amt),
        3 => sim.add_var(idx, "grav_2", amt),
        _ => {}
    }
    if total_gravity(sim, idx) >= GRAVITY_MAX {
        gravity_tick(sim, idx, true);
    }
    // Round each offset from the start of the window; refresh only its expiry.
    let offset = |n| (n * GRAVITY_WINDOW + GRAVITY_TICKS - 1) / GRAVITY_TICKS;
    let delay = offset(tick + 1) - offset(tick);
    let next = (tick + 1) % GRAVITY_TICKS;
    sim.queue_char_task(idx, Box::new(move |sim| gravity_accum(sim, idx, start, next)), delay);
}

fn gravity_tick(sim: &mut Sim, idx: usize, do_clear: bool) {
    let mut electro = 0;
    let mut dendro = 0;
    let mut geo = 0;
    for c in &sim.chars {
        match c.element {
            Element::Electro => electro += 1,
            Element::Dendro => dendro += 1,
            Element::Geo => geo += 1,
            _ => {}
        }
    }
    let mut max_r = if dendro > electro && dendro >= geo {
        1
    } else if geo > electro && geo > dendro {
        2
    } else {
        0
    };
    let gs = [sim.var(idx, "grav_0"), sim.var(idx, "grav_1"), sim.var(idx, "grav_2")];
    let mut max_g = 0.0;
    for (i, &g) in gs.iter().enumerate() {
        if g > max_g {
            max_g = g;
            max_r = i;
        }
    }
    if do_clear {
        clear_gravity(sim, idx);
    }
    let talent = char_talent(sim, idx, 1);
    let (mult, atk_tag, elem, abil, radius, delays): (f64, i32, Element, &str, f64, &[i32]) = match max_r {
        0 => (T::SKILLLC[talent], tag::DIRECT_LUNAR_CHARGED, Element::Electro, "Gravity Interference (Lunar-Charged)", 6.0, &[43]),
        1 => (T::SKILLLB[talent], tag::DIRECT_LUNAR_BLOOM, Element::Dendro, "Gravity Interference (Lunar-Bloom)", 0.5, if do_clear { &SKILL_HITMARKS_LB } else { &C1_HITMARKS_LB }),
        _ => (T::SKILLLCR[talent], tag::DIRECT_LUNAR_CRYSTALLIZE, Element::Geo, "Gravity Interference (Lunar-Crystallize)", 6.0, &[43]),
    };

    // A1
    if sim.chars[idx].ascension >= 1 {
        let stacks = if !sim.mod_active(idx, A1_KEY) {
            1
        } else {
            (sim.ivar(idx, "a1_stacks") + 1).min(3)
        };
        sim.set_var(idx, "a1_stacks", stacks as f64);
        sim.add_stat_mod(
            idx,
            A1_KEY,
            600,
            true,
            CR,
            false,
            Box::new(move |sim, ci| {
                let mut m = new_stats();
                m[CR] = 0.05 * sim.var(ci, "a1_stacks");
                Some(m)
            }),
            None,
        );
    }

    // Ascendant Gleam gates the extra effects, not the free Interference on cast.
    if sim.chars[idx].cons >= 1 && sim.get_moonsign_level() >= 2 {
        match max_r {
            0 => {
                let active = sim.active;
                sim.add_energy(active, C1_KEY, 6.0);
            }
            2 => {
                let hp = 0.12 * sim.char_max_hp(idx);
                // Resolve already queued damage before granting the active character
                // a shield. The skill that created it cannot retroactively shred RES.
                sim.add_task(Box::new(move |sim| {
                    sim.add_shield(idx, shield_type::COLUMBINA_C1, "Rainsea Shield", -1, hp, 480, Element::Hydro);
                }), 0);
            }
            _ => {}
        }
    }

    // C2 on gravity tick
    if sim.chars[idx].cons >= 2 {
        let mut hpp = new_stats();
        hpp[HPP] = 0.4;
        sim.add_stat_mod(idx, C2_KEY, 480, false, HPP, false, Box::new(move |_, _| Some(hpp)), None);
        if sim.get_moonsign_level() >= 2 {
            let n = sim.chars.len();
            for ci in 0..n {
                match max_r {
                    0 => {
                        sim.delete_mod(ci, C2_LCR_KEY);
                        sim.delete_mod(ci, C2_LB_KEY);
                        sim.add_stat_mod(
                            ci,
                            C2_LC_KEY,
                            480,
                            false,
                            ATK,
                            false,
                            Box::new(move |sim, c| {
                                if sim.active != c {
                                    return None;
                                }
                                let mut m = new_stats();
                                m[ATK] = 0.01 * sim.char_max_hp(idx);
                                Some(m)
                            }),
                            None,
                        );
                    }
                    2 => {
                        sim.delete_mod(ci, C2_LC_KEY);
                        sim.delete_mod(ci, C2_LB_KEY);
                        sim.add_stat_mod(
                            ci,
                            C2_LCR_KEY,
                            480,
                            false,
                            DEF,
                            false,
                            Box::new(move |sim, c| {
                                if sim.active != c {
                                    return None;
                                }
                                let mut m = new_stats();
                                m[DEF] = 0.01 * sim.char_max_hp(idx);
                                Some(m)
                            }),
                            None,
                        );
                    }
                    _ => {
                        sim.delete_mod(ci, C2_LC_KEY);
                        sim.delete_mod(ci, C2_LCR_KEY);
                        sim.add_stat_mod(
                            ci,
                            C2_LB_KEY,
                            480,
                            false,
                            EM,
                            false,
                            Box::new(move |sim, c| {
                                if sim.active != c {
                                    return None;
                                }
                                let mut m = new_stats();
                                m[EM] = 0.0035 * sim.char_max_hp(idx);
                                Some(m)
                            }),
                            None,
                        );
                    }
                }
            }
        }
    }

    let ap = pat_circle_on_primary(sim, None, radius);
    let mut ai = AttackInfo::new(idx, abil, atk_tag, elem);
    ai.use_hp = true;
    ai.ignore_def_percent = 1.0;
    ai.mult = mult;
    // C4 refunds once per Interference. Its bonus covers every sigil of
    // the same volley and has a separate cooldown from the refund.
    if sim.chars[idx].cons >= 4 {
        sim.add_energy(idx, C4_KEY, 4.0);
        if !sim.mod_active(idx, C4_ICD_KEY) {
            sim.add_status(idx, C4_ICD_KEY, 900, true);
            let factor = if max_r == 1 { 0.025 } else { 0.125 };
            ai.flat_dmg = factor * sim.char_max_hp(idx);
        }
    }
    for &delay in delays {
        let mut a = ai.clone();
        let p = ap.clone();
        // The cast-triggered Geo strike retains its on-field stats across
        // a swap between the skill hit and the delayed impact.
        let cast_snap = (!do_clear && max_r == 2).then(|| snap_for(sim, idx, &mut a));
        sim.queue_char_task(
            idx,
            Box::new(move |sim: &mut Sim| {
                if let Some(snap) = cast_snap {
                    sim.queue_attack_with_snap(a, snap, p, 0, Vec::new());
                } else {
                    sim.queue_attack(a, p, 0, 0, Vec::new());
                }
            }),
            delay,
        );
    }
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 180, false);
        let cnt = if sim.rng.float64() < 0.67 { 1.0 } else { 2.0 };
        // Close-range delay from a ripple hit to the energy gauge rising.
        let delay = sim.chars[idx].skill_particle_delay(64);
        sim.queue_particle("columbina", cnt, Element::Hydro, delay);
    }))
}

fn skill_tick_task(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "skill_src") != src || !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Skill (DoT)", tag::ELEMENTAL_ART, Element::Hydro);
    ai.durability = 25.0;
    ai.use_hp = true;
    ai.mult = T::SKILLDOT[talent];
    let radius = if sim.get_moonsign_level() >= 2 { 6.0 } else { 4.0 };
    let ap = sim.pat_circle_on_player(None, radius);
    sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
    sim.add_task(Box::new(move |sim| skill_tick_task(sim, idx, src)), 117);
}

fn apply_burst_buff(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, BURST_BUFF_KEY) {
        sim.set_var(idx, "a4_lc", 0.0);
        sim.set_var(idx, "a4_lcr", 0.0);
    }
    let talent = char_talent(sim, idx, 2);
    let bonus = T::BURSTBUFF[talent];
    for i in 0..sim.chars.len() {
        sim.add_react_bonus_mod(
            i,
            BURST_BUFF_KEY,
            WITHIN_TIMER,
            true,
            Box::new(move |_, _, ai| if tag::is_lunar(ai.attack_tag) { bonus } else { 0.0 }),
        );
    }
}

impl CharacterKit for ColumbinaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // Skill gravity hooks
        for &(ev_id, r_id, key) in &[
            (EV_LUNAR_CHARGED, 1, "columbina-gravity-lc"),
            (EV_LUNAR_BLOOM, 2, "columbina-gravity-lb"),
            (EV_LUNAR_CRYSTALLIZE, 3, "columbina-gravity-lcr"),
        ] {
            sim.subscribe(ev_id, key, move |sim, _ev| refresh_gravity(sim, idx, r_id));
        }
        sim.subscribe(EV_ENEMY_DAMAGE, "columbina-gravity-on-dmg", move |sim, ev| {
            let Event::EnemyDamage { attack_tag, .. } = ev else { return };
            let r_id = match *attack_tag {
                tag::DIRECT_LUNAR_CHARGED | tag::REACTION_LUNAR_CHARGE => 1,
                tag::DIRECT_LUNAR_BLOOM => 2,
                tag::DIRECT_LUNAR_CRYSTALLIZE | tag::REACTION_LUNAR_CRYSTALLIZE => 3,
                _ => return,
            };
            refresh_gravity(sim, idx, r_id);
        });

        // A4
        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_LUNAR_CHARGED, "columbina-a4-lc", move |sim, _ev| {
                let on = if sim.mod_active(idx, BURST_BUFF_KEY) { 1.0 } else { 0.0 };
                sim.set_var(idx, "a4_lc", on);
            });
            sim.subscribe(EV_LUNAR_CRYSTALLIZE, "columbina-a4-lcr", move |sim, _ev| {
                let on = if sim.mod_active(idx, BURST_BUFF_KEY) { 1.0 } else { 0.0 };
                sim.set_var(idx, "a4_lcr", on);
            });
            sim.subscribe(EV_LUNAR_BLOOM, "columbina-a4-lb", move |sim, _ev| {
                if !sim.mod_active(idx, BURST_BUFF_KEY) || sim.mod_active(idx, MOONRIDGE_DEW_ICD_KEY) {
                    return;
                }
                let cnt = sim.ivar(idx, "a4_moondew");
                if cnt < 3 {
                    sim.add_status(idx, MOONRIDGE_DEW_ICD_KEY, 3, true);
                    sim.set_var(idx, "a4_moondew", (cnt + 1) as f64);
                    sim.add_moonridge_dew();
                    if !sim.mod_active(idx, MOONRIDGE_DEW_TIMER_KEY) {
                        sim.add_status(idx, MOONRIDGE_DEW_TIMER_KEY, 1080, true);
                        sim.queue_char_task(idx, Box::new(move |sim| sim.set_var(idx, "a4_moondew", 0.0)), 1080);
                    }
                }
            });
        }

        // Moonsign: enables all 3 lunar reactions + HP->BaseDmgBonus
        sim.custom_flags.insert(LUNAR_CHARGE_ENABLE_KEY.to_string(), 1.0);
        sim.custom_flags.insert(LUNAR_BLOOM_ENABLE_KEY.to_string(), 1.0);
        sim.custom_flags.insert(LUNAR_CRYSTALLIZE_ENABLE_KEY.to_string(), 1.0);
        sim.subscribe_enemy_hit(LUNAR_BONUS_KEY, move |sim, _e, atk| {
            if !tag::is_lunar_direct(atk.info.attack_tag) {
                return;
            }
            let val = sim.char_max_hp(idx);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "hp", val, 1000.0, 0.002, 0.07);
        });
        sim.subscribe_special_contrib("columbina-lunar-bonus-lunar-atk", move |sim, _e, atk| {
            if !tag::is_lunar_react(atk.info.attack_tag) {
                return;
            }
            let val = sim.char_max_hp(idx);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "hp", val, 1000.0, 0.002, 0.07);
        });

        // Cons elevation
        let cons = sim.chars[idx].cons;
        if cons >= 1 {
            let amt = ELEVATION[(cons as usize).min(6)];
            sim.subscribe_apply_attack("columbina-elevation-direct", move |_sim, _e, atk| {
                if tag::is_lunar_direct(atk.info.attack_tag) {
                    atk.info.elevation += amt;
                }
            });
            sim.subscribe_special_contrib("columbina-elevation-reaction", move |_sim, _e, atk| {
                if tag::is_lunar_react(atk.info.attack_tag) {
                    atk.info.elevation += amt;
                }
            });
        }

        // C6
        if cons >= 6 {
            let mut c6_buff = new_stats();
            c6_buff[CD] = 0.8;
            sim.subscribe_special_contrib("columbina-c6-reaction-attack", move |sim, _e, atk| {
                let ci = atk.info.actor_index;
                let add = match atk.info.element {
                    Element::Electro => sim.mod_active(ci, C6_LC_KEY),
                    Element::Hydro => sim.mod_active(ci, C6_LC_KEY) || sim.mod_active(ci, C6_LCR_KEY) || sim.mod_active(ci, C6_LB_KEY),
                    Element::Geo => sim.mod_active(ci, C6_LCR_KEY),
                    Element::Dendro => sim.mod_active(ci, C6_LB_KEY),
                    _ => false,
                };
                if add {
                    atk.snapshot.stats[CD] += 0.8;
                }
            });
            for &(ev_id, key, ele1) in &[
                (EV_LUNAR_CHARGED, C6_LC_KEY, Element::Electro),
                (EV_LUNAR_BLOOM, C6_LB_KEY, Element::Dendro),
                (EV_LUNAR_CRYSTALLIZE, C6_LCR_KEY, Element::Geo),
            ] {
                sim.subscribe(ev_id, key, move |sim, _ev| {
                    if !sim.mod_active(idx, BURST_BUFF_KEY) {
                        return;
                    }
                    for ci in 0..sim.chars.len() {
                        let b = c6_buff;
                        sim.add_attack_mod(
                            ci,
                            key,
                            480,
                            true,
                            Box::new(move |_, _, ai, _, _| {
                                if ai.element == ele1 || ai.element == Element::Hydro {
                                    Some(b)
                                } else {
                                    None
                                }
                            }),
                        );
                    }
                });
            }
        }
        Ok(())
    }

    fn action_stam(&self, sim: &Sim, _idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge && sim.dew() > 0 {
            return Some(0.0);
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("gravity") => Some(Ok(if sim.mod_active(idx, SKILL_KEY) { total_gravity(sim, idx) } else { 0.0 })),
            Some("a1-stacks") => {
                if !sim.mod_active(idx, A1_KEY) {
                    Some(Ok(0.0))
                } else {
                    Some(Ok(sim.var(idx, "a1_stacks")))
                }
            }
            _ => None,
        }
    }

    fn lunar_extra_hit_chance(&self, sim: &Sim, idx: usize, reaction: &str) -> f64 {
        if !sim.mod_active(idx, BURST_BUFF_KEY) {
            return 0.0;
        }
        let ok = match reaction {
            reaction_type::LUNAR_CHARGED => sim.ivar(idx, "a4_lc") == 1,
            reaction_type::LUNAR_CRYSTALLIZE => sim.ivar(idx, "a4_lcr") == 1,
            _ => false,
        };
        if ok { 0.33 } else { 0.0 }
    }

    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let nc = sim.chars[idx].normal_counter as usize;
                let windup = if nc == 0 && matches!(sim.anim_state, AnimState::NormalAttack | AnimState::ChargeAttack) {
                    2
                } else {
                    0
                };
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Hydro);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                let pat = sim.pat_circle_player_to_primary(ATTACK_RADIUS[nc]);
                let d = ATTACK_HITMARKS[nc] + windup;
                sim.queue_attack(ai, pat, d, d, Vec::new());
                let atk_spd = sim.stat(idx, ATK_SPD);
                let info = ActionInfo {
                    frames: Frames::NormalWindup { table: &ATTACK_FRAMES, row: nc, atk_spd, windup },
                    animation_length: ATTACK_FRAMES[nc][INVALID] + windup,
                    can_queue_after: if nc == 1 { N2_SWAP } else { d },
                    state: AnimState::NormalAttack,
                    queued: Vec::new(),
                    paused_char: None,
                };
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                if sim.dew() > 0 {
                    let windup = match sim.anim_state {
                        AnimState::ChargeAttack => 3,
                        AnimState::NormalAttack => -5,
                        AnimState::Idle if sim.last_action.char_idx == idx
                            && sim.last_action.kind == Action::Attack
                            && sim.f - sim.last_action.used_at <= NORMAL_CHARGE_WINDOW => -5,
                        _ => 12,
                    };
                    let talent = char_talent(sim, idx, 0);
                    let mut ai = AttackInfo::new(idx, "Moondew Cleanse", tag::DIRECT_LUNAR_BLOOM, Element::Dendro);
                    ai.mult = T::CHARGELB[talent];
                    ai.use_hp = true;
                    ai.ignore_def_percent = 1.0;
                    let pat = sim.pat_circle_player_to_primary(3.3);
                    for &hm in &CHARGE_HITMARK_BLOOM {
                        let d = hm + windup;
                        sim.queue_attack(ai.clone(), pat.clone(), d, d, Vec::new());
                    }
                    sim.queue_char_task(idx, Box::new(|sim| { sim.consume_dew(1); }), VERDANT_DEW_FRAME + windup);
                    let frames = Frames::Dynamic(Rc::new(|sim: &Sim, next: Action| {
                        if next == Action::Charge && sim.dew() <= 0 {
                            return 89;
                        }
                        CHARGE_LB_FRAMES[next.index()]
                    }));
                    return Ok(ActionInfo {
                        frames,
                        animation_length: CHARGE_LB_FRAMES[INVALID],
                        can_queue_after: CHARGE_LB_FRAMES[Action::Dash as usize],
                        state: AnimState::ChargeAttack,
                        queued: Vec::new(),
                        paused_char: None,
                    });
                }
                let windup = match sim.anim_state {
                    AnimState::ChargeAttack => 3,
                    AnimState::NormalAttack => -2,
                    _ if sim.last_action.kind == Action::Dash && sim.last_action.char_idx == idx
                        && sim.f - sim.last_action.used_at <= sim.dash_length(idx) + 2 => 3,
                    _ => 15,
                };
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Hydro);
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                let pat = sim.pat_circle_player_to_primary(3.5);
                let d = CHARGE_HITMARK + windup;
                sim.queue_attack(ai, pat, d, d, Vec::new());
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_FRAMES[Action::Dash as usize], AnimState::ChargeAttack))
            }
            Action::Jump => {
                if sim.mod_active(idx, "xianyun-airborne-buff") {
                    return Err("xianyun jump not implemented".to_string());
                }
                let f = if sim.anim_state == AnimState::Dash { 52 } else { 48 };
                Ok(ActionInfo {
                    frames: Frames::Constant(f),
                    animation_length: f,
                    can_queue_after: f,
                    state: AnimState::Jump,
                    queued: Vec::new(),
                    paused_char: None,
                })
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim: &mut Sim| {
                        let mut ai = AttackInfo::new(idx, "Skill", tag::ELEMENTAL_ART, Element::Hydro);
                        ai.durability = 25.0;
                        ai.use_hp = true;
                        ai.mult = T::SKILL[talent];
                        let pat = sim.pat_circle_on_player(None, 6.0);
                        if !sim.mod_active(idx, SKILL_KEY) {
                            clear_gravity(sim, idx);
                            // The old tick task can have stopped before its
                            // status expired. A new ripple must start its own.
                            sim.delete_mod(idx, GRAVITY_KEY);
                            let src = sim.f;
                            sim.set_var(idx, "skill_src", src as f64);
                            sim.queue_char_task(idx, Box::new(move |sim| skill_tick_task(sim, idx, src)), 117);
                        }
                        // The initial hit resolves immediately and can itself trigger a Lunar reaction.
                        sim.add_status(idx, SKILL_KEY, 1500, true);
                        sim.queue_attack(ai, pat, 0, 0, Vec::new());
                        if sim.chars[idx].cons >= 1 && !sim.mod_active(idx, C1_ICD_KEY) {
                            gravity_tick(sim, idx, false);
                            sim.add_status(idx, C1_ICD_KEY, 900, true);
                        }
                    }),
                    SKILL_HITMARK,
                );
                sim.set_cd_with_delay(idx, Action::Skill, 1020, 20);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[Action::Swap as usize], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Burst", tag::ELEMENTAL_BURST, Element::Hydro);
                ai.durability = 50.0;
                ai.use_hp = true;
                ai.mult = T::BURST[talent];
                let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 0.5)), 6.5);
                sim.queue_attack(ai, pat, BURST_HITMARK, BURST_HITMARK, Vec::new());
                let field_center = calc_offset_point(sim.player_pos, Point::new(0.0, 0.5), sim.player_dir);
                sim.add_task(
                    Box::new(move |sim: &mut Sim| {
                        let src = sim.f;
                        sim.set_var(idx, "burst_src", src as f64);
                        sim.status_add(BURST_KEY, BURST_DUR);
                        let mut i = 0;
                        // No fresh aura pulse at the instant the field expires.
                        while i < BURST_DUR {
                            sim.add_task(
                                Box::new(move |sim: &mut Sim| {
                                    if sim.ivar(idx, "burst_src") != src {
                                        return;
                                    }
                                    if sim.player_pos.distance(field_center) > 20.0 + sim.player_radius {
                                        return;
                                    }
                                    apply_burst_buff(sim, idx);
                                }),
                                i,
                            );
                            i += 48;
                        }
                    }),
                    BURST_FIELD,
                );
                sim.consume_energy(idx, 6);
                sim.set_cd(idx, Action::Burst, 900);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[Action::Swap as usize], AnimState::Burst))
            }
            _ => make_ability(action),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
}
