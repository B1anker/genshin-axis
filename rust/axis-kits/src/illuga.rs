use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::illuga as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct IllugaKit;

const ATTACK_HITMARKS: [&[i32]; 4] = [&[13], &[16], &[20, 32], &[43]];
const ATTACK_HALT: [&[f64]; 4] = [&[0.03], &[0.03], &[0.06, 0.0], &[0.09]];
const ATTACK_DEF_HALT: [&[bool]; 4] = [&[true], &[true], &[true, false], &[true]];
const ATTACK_OFFSETS: [&[f64]; 4] = [&[0.5], &[0.0], &[0.3, 0.4], &[0.6]];
const ATTACK_RADII: [&[f64]; 4] = [&[1.5], &[1.5], &[1.7, 1.5], &[2.0]];

const CHARGE_HITMARK: i32 = 23;
// Timed from the tap icon dimming to contact. The A1 and CD start earlier.
const SKILL_TAP_HITMARK: i32 = 32;
const SKILL_HOLD_HITMARK: i32 = 36;
const PARTICLE_ICD_KEY: &str = "illuga-particle-icd";
const BURST_KEY: &str = "haunted-night-oriole-song";
// The three recorded cooldown starts preceded the opening damage by ~0.9 s.
const BURST_HITMARK: i32 = 54;

const A1_CRIT_KEY: &str = "illuga-a1-crit";
const A1_CR: f64 = 0.05;
const A1_CD: f64 = 0.1;
const A1_EM: f64 = 50.0;
const A4_GEO_BUFF: [f64; 4] = [0.0, 0.07, 0.14, 0.24];
const A4_LCR_BUFF: [f64; 4] = [0.0, 0.48, 0.96, 1.6];

const C1_ENERGY_KEY: &str = "illuga-c1-energy";
const C1_ICD_KEY: &str = "illuga-c1-icd";
const C2_QUILL_THRESHOLD: i32 = 7;
// Observed time from the seventh Song consumption to impact (mean 25.4f).
const C2_IMPACT_DELAY: i32 = 25;
const C6_CR: f64 = 0.1;
const C6_CD: f64 = 0.3;
const C6_EM: f64 = 80.0;

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut a = [[0; FRAMES_LEN]; 4];
    a[0] = init_normal_cancel_slice(13, 30);
    a[0][Action::Attack as usize] = 14;
    a[0][Action::Charge as usize] = 21;
    a[1] = init_normal_cancel_slice(16, 33);
    a[1][Action::Attack as usize] = 21;
    a[1][Action::Charge as usize] = 21;
    a[2] = init_normal_cancel_slice(32, 57);
    a[2][Action::Attack as usize] = 45;
    a[2][Action::Charge as usize] = 52;
    a[3] = init_normal_cancel_slice(43, 80);
    a[3][Action::Attack as usize] = 66;
    a
};

static CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(66);
    a[Action::Attack as usize] = 63;
    a[Action::Skill as usize] = 64;
    a[Action::Burst as usize] = 64;
    a[Action::Dash as usize] = CHARGE_HITMARK;
    a[Action::Jump as usize] = CHARGE_HITMARK;
    a[Action::Swap as usize] = 61;
    a
};

static SKILL_TAP_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(47);
    a[Action::Attack as usize] = 38;
    a[Action::Burst as usize] = 38;
    a[Action::Dash as usize] = 37;
    a[Action::Jump as usize] = 39;
    a[Action::Swap as usize] = 36;
    a
};

static SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(58);
    a[Action::Attack as usize] = 50;
    a[Action::Burst as usize] = 50;
    a[Action::Dash as usize] = 50;
    a[Action::Jump as usize] = 49;
    a[Action::Swap as usize] = 49;
    a
};

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(65);
    a[Action::Dash as usize] = 64;
    a[Action::Jump as usize] = 64;
    a[Action::Walk as usize] = 64;
    a[Action::Swap as usize] = 62;
    a
};

fn a4_count(sim: &Sim, idx: usize) -> usize {
    if sim.chars[idx].ascension < 4 {
        return 0;
    }
    let mut cnt = 0;
    for c in &sim.chars {
        if matches!(c.element, Element::Geo | Element::Hydro) {
            cnt += 1;
        }
    }
    cnt.min(3)
}

fn c6_cr(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons >= 6 { C6_CR - A1_CR } else { 0.0 }
}
fn c6_cd(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons >= 6 { C6_CD - A1_CD } else { 0.0 }
}
fn c6_em(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons >= 6 { C6_EM - A1_EM } else { 0.0 }
}

fn apply_a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let mut a1_buff = new_stats();
    a1_buff[CR] = A1_CR + c6_cr(sim, idx);
    a1_buff[CD] = A1_CD + c6_cd(sim, idx);
    let mut a1_gleam = new_stats();
    let gleam = sim.get_moonsign_level() >= 2;
    if gleam {
        a1_gleam[EM] = A1_EM + c6_em(sim, idx);
    }
    for i in 0..sim.chars.len() {
        if i == idx {
            continue;
        }
        let b = a1_buff;
        sim.add_attack_mod(
            i,
            A1_CRIT_KEY,
            1200,
            true,
            Box::new(move |_, _, ai, _, _| {
                if ai.element == Element::Geo { Some(b) } else { None }
            }),
        );
        if gleam {
            let g = a1_gleam;
            sim.add_stat_mod(i, "illuga-a1-em", 1200, true, NO_STAT, false, Box::new(move |_, _| Some(g)), None);
        }
    }
}

fn c4_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "c4_src") != src || !sim.mod_active(idx, BURST_KEY) {
        return;
    }
    let active = sim.active;
    let mut buff = new_stats();
    buff[DEF] = 200.0;
    sim.add_stat_mod(active, "illuga-c4", 66, true, NO_STAT, false, Box::new(move |_, _| Some(buff)), None);
    sim.queue_char_task(idx, Box::new(move |sim| c4_ticker(sim, idx, src)), 60);
}

fn summon_aedon(sim: &mut Sim, idx: usize) {
    let mut ai = AttackInfo::new(idx, "Aedon C2 Hit", tag::ELEMENTAL_BURST, Element::Geo);
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 75.0;
    ai.durability = 25.0;
    // Capture the scaling and the rest of the snapshot together. Serenade can
    // expire in flight. On-hit effects (including Song) still run on arrival.
    let snap = snap_for(sim, idx, &mut ai);
    ai.flat_dmg = ai.trace_scale(sim.tracing, "skill-flat", "skill", idx, "em", snap.stats[EM], 4.0, None)
        + ai.trace_scale(sim.tracing, "skill-flat", "skill", idx, "def", stats_total_def(&snap.stats), 2.0, None);
    let target = AttackPattern::single_target(sim.enemies[sim.primary_target()].key);
    sim.queue_attack_with_snap(ai, snap, target, C2_IMPACT_DELAY, Vec::new());
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 30, true);
        let count = if sim.rng.float64() < 0.5 { 5.0 } else { 4.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("illuga", count, Element::Geo, delay);
    }))
}

impl CharacterKit for IllugaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // Burst song buff on enemy hit
        sim.subscribe_enemy_hit("illuga-burst-song", move |sim, _e, atk| {
            if atk.info.element != Element::Geo || atk.info.actor_index != sim.active {
                return;
            }
            if !sim.mod_active(idx, BURST_KEY) {
                return;
            }
            let song = sim.ivar(idx, "song");
            if song <= 0 {
                return;
            }
            let talent = char_talent(sim, idx, 2);
            let cnt = a4_count(sim, idx);
            let em = sim.stat(idx, EM);
            let rate = match atk.info.attack_tag {
                tag::ELEMENTAL_BURST
                | tag::ELEMENTAL_ART
                | tag::ELEMENTAL_ART_HOLD
                | tag::NORMAL
                | tag::EXTRA
                | tag::PLUNGE => T::BURSTBUFFGEO[talent] + A4_GEO_BUFF[cnt],
                tag::DIRECT_LUNAR_CRYSTALLIZE => T::BURSTBUFFLCR[talent] + A4_LCR_BUFF[cnt],
                _ => return,
            };
            let new_song = song - 1;
            sim.set_var(idx, "song", new_song as f64);
            atk.info.flat_dmg += atk.info.trace_scale(sim.tracing, "illuga-burst-song", "event", idx, "em", em, rate, None);

            if sim.chars[idx].cons >= 2 {
                let q = sim.ivar(idx, "c2_quill") + 1;
                if q >= C2_QUILL_THRESHOLD {
                    sim.set_var(idx, "c2_quill", (q - C2_QUILL_THRESHOLD) as f64);
                    summon_aedon(sim, idx);
                } else {
                    sim.set_var(idx, "c2_quill", q as f64);
                }
            }
            if new_song <= 0 {
                sim.delete_mod(idx, BURST_KEY);
            }
        });

        sim.subscribe(EV_CONSTRUCT_SPAWNED, "illuga-burst-gain-quills-on-construct", move |sim, _ev| {
            let extra = sim.ivar(idx, "song_extra");
            if extra <= 0 || !sim.mod_active(idx, BURST_KEY) {
                return;
            }
            if let Some(c) = sim.constructs.last() {
                if sim.player_pos.distance(c.pos) <= 30.0 {
                    sim.set_var(idx, "song_extra", (extra - 5) as f64);
                    sim.add_var(idx, "song", 5.0);
                }
            }
        });

        if sim.chars[idx].ascension >= 1 {
            let cr_add = A1_CR + c6_cr(sim, idx);
            let cd_add = A1_CD + c6_cd(sim, idx);
            sim.subscribe_special_contrib("illuga-a1-lunarcrystallize", move |sim, _e, atk| {
                if atk.info.attack_tag != tag::REACTION_LUNAR_CRYSTALLIZE {
                    return;
                }
                if !sim.mod_active(atk.info.actor_index, A1_CRIT_KEY) {
                    return;
                }
                atk.snapshot.stats[CR] += cr_add;
                atk.snapshot.stats[CD] += cd_add;
            });
        }

        if sim.chars[idx].cons >= 1 {
            for &ev_id in &[
                EV_CRYSTALLIZE_CRYO,
                EV_CRYSTALLIZE_ELECTRO,
                EV_CRYSTALLIZE_HYDRO,
                EV_CRYSTALLIZE_PYRO,
                EV_LUNAR_CRYSTALLIZE,
            ] {
                sim.subscribe(ev_id, "illuga-c1", move |sim, ev| {
                    if sim.active != idx || sim.mod_active(idx, C1_ICD_KEY) {
                        return;
                    }
                    let actor = match ev {
                        Event::CrystallizeCryo { actor, .. }
                        | Event::CrystallizeElectro { actor, .. }
                        | Event::CrystallizeHydro { actor, .. }
                        | Event::CrystallizePyro { actor, .. }
                        | Event::LunarCrystallize { actor, .. } => *actor,
                        _ => return,
                    };
                    if actor != idx {
                        return;
                    }
                    sim.add_status(idx, C1_ICD_KEY, 900, true);
                    sim.add_energy(idx, C1_ENERGY_KEY, 12.0);
                });
            }
        }
        Ok(())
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
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                for (i, row) in T::ATTACK[nc].iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = row[talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let off = Some(Point::new(0.0, ATTACK_OFFSETS[nc][i]));
                    let pat = if nc == 1 {
                        sim.pat_box_on_player(off, 1.5, 3.8)
                    } else {
                        sim.pat_circle_on_player(off, ATTACK_RADII[nc][i])
                    };
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.queue_attack(ai, pat, 0, 0, Vec::new())),
                        ATTACK_HITMARKS[nc][i],
                    );
                }
                let hitmark = *ATTACK_HITMARKS[nc].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Spear;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let pat = sim.pat_circle_player_to_primary(0.8);
                sim.queue_attack(ai, pat, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let hold = *params.get("hold").unwrap_or(&0) == 1;
                let talent = char_talent(sim, idx, 1);
                if hold {
                    sim.add_task(
                        Box::new(move |sim: &mut Sim| {
                            let mut ai = AttackInfo::new(idx, "Dawnbearing Songbird (Hold)", tag::ELEMENTAL_ART, Element::Geo);
                            ai.strike_type = StrikeType::Blunt;
                            ai.poise_dmg = 100.0;
                            ai.durability = 25.0;
                            let snap = snap_for(sim, idx, &mut ai);
                            ai.flat_dmg = T::SKILLHOLDEM[talent] * snap.stats[EM]
                                + T::SKILLHOLDDEF[talent] * stats_total_def(&snap.stats);
                            let pat = pat_box_on_primary(sim, Some(Point::new(0.0, -0.3)), 2.0, 35.0);
                            sim.queue_attack_with_snap(ai, snap, pat, 0, vec![particle_cb(idx)]);
                        }),
                        SKILL_HOLD_HITMARK,
                    );
                    sim.add_task(Box::new(move |sim| apply_a1(sim, idx)), 33);
                    sim.set_cd_with_delay(idx, Action::Skill, 900, 33);
                    Ok(ActionInfo::abil(SKILL_HOLD_FRAMES, SKILL_HOLD_FRAMES[Action::Swap as usize], AnimState::Skill))
                } else {
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim: &mut Sim| {
                            let mut ai = AttackInfo::new(idx, "Dawnbearing Songbird (Tap)", tag::ELEMENTAL_ART, Element::Geo);
                            ai.strike_type = StrikeType::Blunt;
                            ai.poise_dmg = 75.0;
                            ai.durability = 25.0;
                            let snap = snap_for(sim, idx, &mut ai);
                            ai.flat_dmg = T::SKILLTAPEM[talent] * snap.stats[EM]
                                + T::SKILLTAPDEF[talent] * stats_total_def(&snap.stats);
                            let pat = pat_box_on_primary(sim, Some(Point::new(0.0, -0.3)), 2.0, 12.0);
                            sim.queue_attack_with_snap(ai, snap, pat, 0, vec![particle_cb(idx)]);
                        }),
                        SKILL_TAP_HITMARK,
                    );
                    sim.add_task(Box::new(move |sim| apply_a1(sim, idx)), 24);
                    sim.set_cd_with_delay(idx, Action::Skill, 900, 24);
                    Ok(ActionInfo::abil(SKILL_TAP_FRAMES, SKILL_TAP_FRAMES[Action::Swap as usize], AnimState::Skill))
                }
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let ap = sim.pat_circle_on_player(None, 6.5);
                sim.add_task(
                    Box::new(move |sim: &mut Sim| {
                        let mut ai = AttackInfo::new(idx, "Shadowless Reflection", tag::ELEMENTAL_BURST, Element::Geo);
                        ai.strike_type = StrikeType::Blunt;
                        ai.poise_dmg = 150.0;
                        ai.durability = 25.0;
                        let snap = snap_for(sim, idx, &mut ai);
                        ai.flat_dmg += T::BURSTEM[talent] * snap.stats[EM];
                        ai.flat_dmg += T::BURSTDEF[talent] * stats_total_def(&snap.stats);

                        // Resolve the opening AoE before granting the new Song. Its hits
                        // cannot consume the new stacks or advance the new C2 counter.
                        sim.queue_attack_with_snap(ai, snap, ap, 0, Vec::new());
                        sim.add_status(idx, BURST_KEY, 1200, true);
                        sim.set_var(idx, "c2_quill", 0.0);
                        let mut song = 21;
                        let mut extra = 15;
                        let ppos = sim.player_pos;
                        let f = sim.f;
                        for c in sim.all_constructs() {
                            if extra <= 0 {
                                break;
                            }
                            if c.expiry <= f || ppos.distance(c.pos) > 30.0 {
                                continue;
                            }
                            extra -= 5;
                            song += 5;
                        }
                        sim.set_var(idx, "song", song as f64);
                        sim.set_var(idx, "song_extra", extra as f64);

                        if sim.chars[idx].cons >= 4 {
                            let src = sim.f;
                            sim.set_var(idx, "c4_src", src as f64);
                            c4_ticker(sim, idx, src);
                        }
                    }),
                    BURST_HITMARK,
                );
                apply_a1(sim, idx);
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 6);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[Action::Swap as usize], AnimState::Burst))
            }
            _ => make_ability(action),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
}
