use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_core::stellar::{
    POLESTAR_FIELD_KEY, RADIANCE_SWIRL_KEY, STELLAR_CONDUCT_ENABLE_KEY, STELLAR_SWIRL_ENABLE_KEY,
};
use axis_data::talents::sandrone as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct SandroneKit;

const STELLAR_BONUS_KEY: &str = "sandrone-stellar-bonus";
const STELLAR_BONUS_REACTION_KEY: &str = "sandrone-stellar-bonus-reaction";

const MAX_DECODE: f64 = 100.0;
const A1_MAX_STACKS: i32 = 10;
const A4_SCALE: f64 = 0.08;
const A4_MAX: f64 = 160.0;

// fagio states
const FAGIO_IDLE: i32 = 0;
const FAGIO_DECODING: i32 = 1;
const FAGIO_OD_CHARGE: i32 = 2;
const FAGIO_OD_IDLE: i32 = 3;

// radiance states
const R_NONE: i32 = 0;
const R_SSC: i32 = 1;
const R_SSW: i32 = 2;

// kit vars
const V_DECODE: &str = "sandrone_decode";
const V_FAGIO: &str = "sandrone_fagio";
const V_CA_SRC: &str = "sandrone_ca_src";
const V_DR_SRC: &str = "sandrone_dr_src";
const V_CA_LEN: &str = "sandrone_ca_len";
const V_CA_MAX: &str = "sandrone_ca_max";
const V_A1_DEC: &str = "sandrone_a1_dec";
const V_A1_STACKS: &str = "sandrone_a1_stacks";
const V_C2: &str = "sandrone_c2stacks";
const V_C6: &str = "sandrone_c6stacks";

const SKILL_PARTICLE_ICD_KEY: &str = "sandrone-particle-icd";
const C4_ICD_KEY: &str = "sandrone-c4-icd";
const C2_BUFF: [f64; 4] = [0.4, 0.6, 0.8, 1.0];
const C6_HITMARK: i32 = 5;

const STELLAR_CONDUCT_TEXT: &str = " (Stellar-Conduct)";
const STELLAR_SWIRL_TEXT: &str = " (Stellar-Swirl)";

const ATTACK_HITMARKS: [i32; 3] = [24, 25, 49];
const ATTACK_POISE_DMG: [f64; 3] = [93.33, 92.72, 143.17];
const ATTACK_HITLAG_HALT_FRAME: [f64; 3] = [0.09, 0.10, 0.12];
const ATTACK_OFFSETS: [f64; 3] = [0.5, -1.3, -0.8];

const CHARGE_FIRST_TICK: i32 = 18;
const OVERDRIVE_FIRST_TICK: i32 = 21;
const BEAM_TICK_RATE: i32 = 60;
const SWEEP_INTERVAL: i32 = 20;
const SWEEP_TRAVEL: i32 = 10;

const BURST_HITMARKS: [i32; 3] = [123, 135, 147];
const RAY_HITMARK: i32 = 177;

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut a = [[0; FRAMES_LEN]; 3];
    a[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 38);
    a[0][Action::Attack as usize] = 30;
    a[0][Action::Charge as usize] = ATTACK_HITMARKS[0];
    a[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 46);
    a[1][Action::Attack as usize] = 31;
    a[1][Action::Charge as usize] = ATTACK_HITMARKS[1];
    a[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 79);
    a[2][Action::Attack as usize] = 69;
    a[2][Action::Charge as usize] = ATTACK_HITMARKS[2];
    a
};

static CHARGE_END_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(20); // CA -> N1/CA
    a[Action::Attack as usize] = 2;
    a[Action::Charge as usize] = 28;
    a[Action::Skill as usize] = 0;
    a[Action::Burst as usize] = 0;
    a[Action::Dash as usize] = 0;
    a[Action::Jump as usize] = 0;
    a[Action::Swap as usize] = 1;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(600); // need to full exit E before actual walk occurs
    a[Action::Attack as usize] = 10;
    a[Action::Charge as usize] = 46;
    a[Action::Skill as usize] = 46;
    a[Action::Burst as usize] = 6;
    a[Action::Dash as usize] = 26;
    a[Action::Swap as usize] = 28;
    a
};

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(128); // Q -> CA
    a[Action::Attack as usize] = 101;
    a[Action::Skill as usize] = 100;
    a[Action::Dash as usize] = 103;
    a[Action::Jump as usize] = 103;
    a[Action::Walk as usize] = 105;
    a[Action::Swap as usize] = 102;
    a
};

fn fagio(sim: &Sim, idx: usize) -> i32 {
    sim.var(idx, V_FAGIO) as i32
}

/// Go `getRadiance`: polestar field -> stellar conduct, stellar-swirl status -> stellar swirl.
fn radiance(sim: &Sim, idx: usize) -> i32 {
    if sim.mod_active(idx, POLESTAR_FIELD_KEY) {
        return R_SSC;
    }
    if sim.mod_active(idx, RADIANCE_SWIRL_KEY) {
        return R_SSW;
    }
    R_NONE
}

/// Each 100 ATK grants 0.7% base damage to the party's Stellar hits, up to 14%.
fn stellar_base_dmg(sim: &mut Sim, idx: usize, atk: &mut AttackInfo) {
    const RATE: f64 = 0.007;
    const CAP: f64 = 0.14;
    let val = atk.trace_base_stat(sim.tracing, idx, "atk", total_atk(sim, idx), 100.0, RATE, CAP);
    let bonus = (val / 100.0 * RATE).min(CAP);
    if sim.debug {
        let e = sim.log_new("character", idx as i32, "sandrone adding stellar base damage");
        sim.log_w(e, "bonus", bonus);
    }
    atk.base_dmg_bonus += bonus;
    if sim.tracing {
        atk.trace_base_mods[idx] += bonus;
    }
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, SKILL_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, SKILL_PARTICLE_ICD_KEY, 150, true);
        let key = sim.chars[idx].key.clone();
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle(&key, 1.0, Element::Cryo, delay);
    }))
}

fn exit_ca(sim: &mut Sim, idx: usize) {
    match fagio(sim, idx) {
        FAGIO_DECODING => sim.set_var(idx, V_FAGIO, FAGIO_IDLE as f64),
        FAGIO_OD_CHARGE => sim.set_var(idx, V_FAGIO, FAGIO_OD_IDLE as f64),
        _ => {}
    }
    sim.set_var(idx, V_CA_SRC, -1.0);
    let src = sim.f;
    sim.set_var(idx, V_DR_SRC, src as f64);
    sim.add_task(Box::new(move |s| heat_reduce_ticker(s, idx, src)), 30);
}

fn add_decode(sim: &mut Sim, idx: usize, amt: f64) {
    let amt = if sim.chars[idx].cons >= 1 { amt * 0.5 } else { amt };
    let d = sim.var(idx, V_DECODE) + amt;
    sim.set_var(idx, V_DECODE, d);
    if d < MAX_DECODE {
        return;
    }
    sim.set_var(idx, V_DECODE, MAX_DECODE);
    // delay on entering overdrive state
    sim.add_task(
        Box::new(move |s| {
            if s.var(idx, V_DECODE) < MAX_DECODE {
                return;
            }
            if fagio(s, idx) == FAGIO_DECODING {
                s.set_var(idx, V_FAGIO, FAGIO_OD_CHARGE as f64);
                if s.var(idx, V_CA_MAX) != 0.0 {
                    exit_ca(s, idx);
                } else {
                    enter_overdrive_charge(s, idx);
                }
            }
            if fagio(s, idx) == FAGIO_IDLE {
                s.set_var(idx, V_FAGIO, FAGIO_OD_IDLE as f64);
            }
        }),
        19,
    );
}

fn reduce_decode(sim: &mut Sim, idx: usize, amt: f64) {
    let start = sim.var(idx, V_DECODE);
    let mut d = start - amt;
    if d < 50.0 {
        sim.set_var(idx, V_FAGIO, FAGIO_IDLE as f64);
    }
    if d < 0.0 {
        d = 0.0;
    }
    sim.set_var(idx, V_DECODE, d);
    let actual = start - d;
    a1_on_decrease_decode(sim, idx, actual);
}

fn a1_on_decrease_decode(sim: &mut Sim, idx: usize, amt: f64) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let mut dec = sim.var(idx, V_A1_DEC) + amt;
    let mut stacks = sim.var(idx, V_A1_STACKS) as i32 + (dec / 10.0) as i32;
    if stacks > A1_MAX_STACKS {
        stacks = A1_MAX_STACKS;
    }
    dec -= (dec / 10.0).floor() * 10.0;
    sim.set_var(idx, V_A1_STACKS, stacks as f64);
    sim.set_var(idx, V_A1_DEC, dec);
}

fn a1_on_skill(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 1 {
        return 1.0;
    }
    if sim.var(idx, V_DECODE) > 50.0 && radiance(sim, idx) != R_NONE {
        return 4.0;
    }
    1.0
}

fn a1_on_burst_ray_stellar(sim: &mut Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 1 {
        return 1.0;
    }
    let stacks = sim.var(idx, V_A1_STACKS) as i32;
    sim.set_var(idx, V_A1_STACKS, 0.0);
    1.0 + stacks as f64 * 0.1
}

fn enter_overdrive_charge(sim: &mut Sim, idx: usize) {
    if fagio(sim, idx) != FAGIO_OD_CHARGE {
        return;
    }
    let src = sim.var(idx, V_CA_SRC) as i32;
    sim.add_task(Box::new(move |s| overdrive_ticker(s, idx, src)), OVERDRIVE_FIRST_TICK);
}

fn sweeping_fire_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.var(idx, V_CA_SRC) as i32 != src {
        return;
    }
    if fagio(sim, idx) != FAGIO_DECODING {
        return;
    }
    if sim.var(idx, V_CA_LEN) + sim.var(idx, V_CA_SRC) < sim.f as f64 {
        return;
    }

    sweeping_fire(sim, idx, 0);
    // In all seven recorded strings the last round survives the change
    // to Overdrive. Check the same charge at launch, before release.
    // Estimate its travel using the other cannon shots (see stellar-windows.md).
    sim.add_task(
        Box::new(move |s| {
            if s.var(idx, V_CA_SRC) as i32 != src || fagio(s, idx) != FAGIO_DECODING {
                return;
            }
            if s.var(idx, V_DECODE) >= MAX_DECODE {
                sweeping_fire(s, idx, SWEEP_TRAVEL);
            } else {
                s.add_task(Box::new(move |s| sweeping_fire_ticker(s, idx, src)), SWEEP_TRAVEL);
            }
        }),
        SWEEP_INTERVAL - SWEEP_TRAVEL,
    );
}

fn sweeping_fire(sim: &mut Sim, idx: usize, travel: i32) {
    let t = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Sweeping Fire", tag::EXTRA, Element::Cryo);
    ai.icd_tag = icd_tag::SANDRONE_EXTRA_ATTACK_SWEEPING_FIRE;
    ai.icd_group = icd_group::SANDRONE_SWEEPING_FIRE;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::CHARGESWEEP[t];

    let pat = sim.pat_box_on_player(Some(Point::new(0.0, -7.5)), 3.0, 15.0);
    sim.queue_attack(ai, pat, 0, travel, Vec::new());
}

fn overdrive_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.var(idx, V_CA_SRC) as i32 != src {
        return;
    }
    if fagio(sim, idx) != FAGIO_OD_CHARGE {
        return;
    }
    if sim.var(idx, V_CA_LEN) + sim.var(idx, V_CA_SRC) < sim.f as f64 {
        return;
    }

    let t = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Power Overdrive", tag::EXTRA, Element::Cryo);
    ai.icd_tag = icd_tag::SANDRONE_EXTRA_ATTACK_SWEEPING_FIRE;
    ai.icd_group = icd_group::SANDRONE_SWEEPING_FIRE;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::CHARGEOVERDRIVE[t];

    let e = sim.primary_target();
    let pat = sim.pat_circle_on_enemy(e, 0.5);
    sim.queue_attack(ai, pat, 0, 10, Vec::new());

    sim.add_task(Box::new(move |s| overdrive_ticker(s, idx, src)), 24);
}

fn beam_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.var(idx, V_CA_SRC) as i32 != src {
        return;
    }
    if fagio(sim, idx) != FAGIO_DECODING {
        return;
    }
    if sim.var(idx, V_CA_LEN) + sim.var(idx, V_CA_SRC) < sim.f as f64 {
        return;
    }

    let t = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Condensed Beam", tag::EXTRA, Element::Cryo);
    ai.additional_tags.push(tag::SANDRONE_BEAM);
    ai.icd_tag = icd_tag::SANDRONE_EXTRA_ATTACK_LASER;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::CHARGEBEAM[t];

    match radiance(sim, idx) {
        R_SSC => {
            ai.abil += STELLAR_CONDUCT_TEXT;
            ai.attack_tag = tag::DIRECT_STELLAR_CONDUCT;
            ai.icd_tag = icd_tag::NONE;
            ai.durability = 0.0;
            ai.ignore_def_percent = 1.0;
            ai.mult = T::CHARGEBEAMSSC[t];
        }
        R_SSW => {
            ai.abil += STELLAR_SWIRL_TEXT;
            ai.attack_tag = tag::DIRECT_STELLAR_SWIRL;
            ai.icd_tag = icd_tag::NONE;
            ai.durability = 0.0;
            ai.ignore_def_percent = 1.0;
            ai.mult = T::CHARGEBEAMSSW[t];
        }
        _ => {}
    }

    let pat = sim.pat_box_on_player(Some(Point::new(0.0, -7.5)), 3.0, 15.0);

    // stack gain before beam hits
    if sim.chars[idx].cons >= 2 {
        let stacks = (sim.var(idx, V_C2) as i32 + 1).min(3);
        sim.set_var(idx, V_C2, stacks as f64);
    }
    c6_on_beam(sim, idx);
    sim.queue_attack(ai, pat, 0, 0, vec![particle_cb(idx)]);

    add_decode(sim, idx, 17.0);

    if fagio(sim, idx) != FAGIO_DECODING {
        return;
    }

    sim.add_task(Box::new(move |s| beam_ticker(s, idx, src)), BEAM_TICK_RATE);
}

fn heat_reduce_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.var(idx, V_DR_SRC) as i32 != src {
        return;
    }
    match fagio(sim, idx) {
        FAGIO_IDLE | FAGIO_OD_IDLE => {}
        _ => return,
    }
    let mut amt = 2.5;
    if sim.active != idx {
        amt *= 3.0;
    }
    reduce_decode(sim, idx, amt);
    if sim.var(idx, V_DECODE) > 0.0 {
        sim.add_task(Box::new(move |s| heat_reduce_ticker(s, idx, src)), 30);
    }
}

fn gain_heat_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.var(idx, V_CA_SRC) as i32 != src {
        return;
    }
    if fagio(sim, idx) != FAGIO_DECODING {
        return;
    }
    add_decode(sim, idx, 3.2);
    if fagio(sim, idx) != FAGIO_DECODING {
        return;
    }
    let delay = 12;
    if sim.var(idx, V_CA_MAX) != 0.0 {
        sim.set_var(idx, V_CA_LEN, (sim.f - src + delay) as f64);
    }
    sim.add_task(Box::new(move |s| gain_heat_ticker(s, idx, src)), delay);
}

fn c2_on_ca_start(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    sim.set_var(idx, V_C2, 0.0);
}

fn c6_on_ca_start(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    sim.set_var(idx, V_C6, 0.0);
}

// stack gain before beam hits
fn c6_on_beam(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    let stacks = sim.var(idx, V_C6) as i32 + 1;
    sim.set_var(idx, V_C6, stacks as f64);
    if stacks < 3 {
        return;
    }

    let mut ai = AttackInfo::new(idx, "Condensed Cluster Beam (C6)", tag::EXTRA, Element::Cryo);
    ai.additional_tags.push(tag::SANDRONE_BEAM);
    ai.icd_tag = icd_tag::SANDRONE_EXTRA_ATTACK_LASER;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = 1.0;

    match radiance(sim, idx) {
        R_SSC => {
            ai.abil += STELLAR_CONDUCT_TEXT;
            ai.attack_tag = tag::DIRECT_STELLAR_CONDUCT;
            ai.icd_tag = icd_tag::NONE;
            ai.durability = 0.0;
            ai.ignore_def_percent = 1.0;
            ai.mult = 0.8;
        }
        R_SSW => {
            ai.abil += STELLAR_SWIRL_TEXT;
            ai.attack_tag = tag::DIRECT_STELLAR_SWIRL;
            ai.icd_tag = icd_tag::NONE;
            ai.durability = 0.0;
            ai.ignore_def_percent = 1.0;
            ai.mult = 1.2;
        }
        _ => {}
    }

    let pat = sim.pat_box_on_player(Some(Point::new(0.0, -7.5)), 3.0, 15.0);
    sim.queue_attack(ai, pat, C6_HITMARK, C6_HITMARK, Vec::new());
}

impl CharacterKit for SandroneKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_custom(STELLAR_CONDUCT_ENABLE_KEY, 1.0);
        sim.set_custom(STELLAR_SWIRL_ENABLE_KEY, 1.0);
        sim.subscribe_enemy_hit(STELLAR_BONUS_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
            if tag::is_stellar_direct(ae.info.attack_tag) {
                stellar_base_dmg(sim, idx, &mut ae.info);
            }
        });
        sim.subscribe_special_contrib(STELLAR_BONUS_REACTION_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
            if tag::is_stellar_react(ae.info.attack_tag) {
                stellar_base_dmg(sim, idx, &mut ae.info);
            }
        });

        // A4: EM equal to 8% of total ATK, capped at 160
        if sim.chars[idx].ascension >= 4 {
            let amt: StatFn = Box::new(move |s, ci| {
                let mut st = new_stats();
                st[EM] = (total_atk_non_extra(s, ci) * A4_SCALE).min(A4_MAX);
                Some(st)
            });
            sim.add_stat_mod(idx, "sandrone-a4", -1, false, EM, true, amt, None);
        }

        // C1 applies to both direct and shared Stellar damage while decoding.
        if sim.chars[idx].cons >= 1 {
            let n = sim.chars.len();
            for i in 0..n {
                let amount: ReactFn = Box::new(move |s, _ci, ai: &AttackInfo| {
                    if fagio(s, idx) != FAGIO_DECODING {
                        return 0.0;
                    }
                    if !tag::is_stellar(ai.attack_tag) {
                        return 0.0;
                    }
                    0.3
                });
                sim.add_react_bonus_mod(i, "sandrone-c1", -1, false, amount);
            }
        }

        // C2: crit dmg based on beam count since the last CA start, on beam hits while in radiance
        if sim.chars[idx].cons >= 2 {
            let amount: AttackFn = Box::new(move |s, ci, info: &AttackInfo, _, _| {
                if radiance(s, ci) == R_NONE {
                    return None;
                }
                if !info.additional_tags.contains(&tag::SANDRONE_BEAM) {
                    return None;
                }
                let mut st = new_stats();
                st[CD] = C2_BUFF[s.var(ci, V_C2) as usize];
                Some(st)
            });
            sim.add_attack_mod(idx, "sandrone-c2", -1, false, amount);
        }

        // C4: after a direct stellar hit, fire a follow-up cannon every 4s
        if sim.chars[idx].cons >= 4 {
            sim.subscribe(EV_ENEMY_DAMAGE, "sandrone-c4", move |s, ev| {
                if let Event::EnemyDamage { actor, attack_tag, .. } = ev {
                    if *actor != idx {
                        return;
                    }
                    let mult = match *attack_tag {
                        t if t == tag::DIRECT_STELLAR_CONDUCT => 1.25,
                        t if t == tag::DIRECT_STELLAR_SWIRL => 1.875,
                        _ => return,
                    };
                    if s.mod_active(idx, C4_ICD_KEY) {
                        return;
                    }
                    s.add_status(idx, C4_ICD_KEY, 4 * 60, true);
                    let mut ai = AttackInfo::new(idx, "Prismatic Resonance Cannon (C4)", *attack_tag, Element::Cryo);
                    ai.strike_type = StrikeType::Default;
                    ai.mult = mult;
                    let pat = s.pat_box_on_player(Some(Point::new(0.0, -5.0)), 14.0, 12.0);
                    s.queue_attack(ai, pat, 15, 15, Vec::new());
                }
            });
        }

        // C6: elevation on her own stellar hits and a cluster beam on every 3rd beam tick
        if sim.chars[idx].cons >= 6 {
            sim.subscribe_apply_attack("sandrone-c6", move |_s, _enemy, ae: &mut AttackEvent| {
                match ae.info.attack_tag {
                    t if t == tag::DIRECT_STELLAR_CONDUCT || t == tag::DIRECT_STELLAR_SWIRL => {}
                    _ => return,
                }
                if ae.info.actor_index != idx {
                    return;
                }
                ae.info.elevation += 0.2;
            });
            sim.subscribe_special_contrib("sandrone-c6-stellar-atk", move |_s, _enemy, ae: &mut AttackEvent| {
                if ae.info.attack_tag != tag::REACTION_STELLAR_SWIRL {
                    return;
                }
                if ae.info.actor_index != idx {
                    return;
                }
                ae.info.elevation += 0.2;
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

    fn next_queue_item_is_valid(&self, sim: &Sim, _idx: usize, action: Action) -> Option<Result<(), String>> {
        if action == Action::Jump && sim.last_action.kind == Action::Skill {
            return Some(Err("cannot jump during skill".into()));
        }
        None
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
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE_DMG[nc];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][t];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG_HALT_FRAME[nc] * 60.0;
                ai.can_be_defense_halted = true;
                let pat = if nc == 0 {
                    sim.pat_circle_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[0])), 2.2)
                } else {
                    sim.pat_box_on_player(
                        Some(Point::new(0.0, ATTACK_OFFSETS[nc])),
                        if nc == 1 { 2.3 } else { 3.0 },
                        4.3,
                    )
                };
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, pat, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let windup = match sim.anim_state {
                    AnimState::Idle | AnimState::Jump | AnimState::Dash | AnimState::Swap => 25,
                    _ => 0,
                };

                sim.set_var(idx, V_CA_LEN, 0.0);

                let frames = params.get("frames").copied();
                let ca_to_max = frames.is_none();
                sim.set_var(idx, V_CA_MAX, if ca_to_max { 1.0 } else { 0.0 });
                if let Some(mut f) = frames {
                    f = f.min(735 - 26 - CHARGE_FIRST_TICK);
                    sim.set_var(idx, V_CA_LEN, f as f64);
                    sim.add_task(Box::new(move |s| exit_ca(s, idx)), windup + CHARGE_FIRST_TICK + f);
                }

                c2_on_ca_start(sim, idx);
                c6_on_ca_start(sim, idx);

                if fagio(sim, idx) == FAGIO_OD_IDLE {
                    sim.set_var(idx, V_FAGIO, FAGIO_OD_CHARGE as f64);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            let src = s.f;
                            s.set_var(idx, V_CA_SRC, src as f64);
                            s.set_var(idx, V_DR_SRC, -1.0);
                            overdrive_ticker(s, idx, src);
                            // Charging until full cannot gain more Decode while already in
                            // overdrive. Finish after the opening shot unless frames were set.
                            if s.var(idx, V_CA_MAX) != 0.0 {
                                exit_ca(s, idx);
                            }
                        }),
                        windup + CHARGE_FIRST_TICK,
                    );
                } else {
                    // heat starts ticking from windup + first tick
                    sim.set_var(idx, V_FAGIO, FAGIO_DECODING as f64);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            let src = s.f;
                            s.set_var(idx, V_CA_SRC, src as f64);
                            s.set_var(idx, V_DR_SRC, -1.0);
                            gain_heat_ticker(s, idx, src);
                            sweeping_fire_ticker(s, idx, src);
                            s.add_task(Box::new(move |s| beam_ticker(s, idx, src)), 60);
                        }),
                        windup + CHARGE_FIRST_TICK,
                    );
                }

                let info = ActionInfo {
                    frames: Frames::Dynamic(Rc::new(move |s: &Sim, next: Action| {
                        windup + CHARGE_FIRST_TICK + s.var(idx, V_CA_LEN) as i32
                            + CHARGE_END_FRAMES[next.index()] + 1
                    })),
                    animation_length: i32::MAX, // there is no upper limit on the duration of the CA
                    can_queue_after: windup + CHARGE_FIRST_TICK + CHARGE_END_FRAMES[Action::Dash as usize],
                    state: AnimState::ChargeAttack,
                    queued: Vec::new(),
                    paused_char: None,
                };
                Ok(info)
            }
            Action::Skill => {
                let travel = params.get("travel").copied().unwrap_or(10);
                let pcb = particle_cb(idx);
                sim.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let t = char_talent(s, idx, 1);
                        let mut ai = AttackInfo::new(idx, "Prism Shot", tag::ELEMENTAL_ART, Element::Cryo);
                        ai.icd_tag = icd_tag::NONE;
                        ai.icd_group = icd_group::DEFAULT;
                        ai.strike_type = StrikeType::Default;
                        ai.durability = 25.0;
                        ai.mult = T::SKILL[t];
                        let pat = pat_circle_on_primary(s, None, 0.5);
                        s.queue_attack(ai.clone(), pat.clone(), 5, 5 + travel, vec![pcb.clone()]);

                        match radiance(s, idx) {
                            R_SSC => {
                                ai.abil += STELLAR_CONDUCT_TEXT;
                                ai.attack_tag = tag::DIRECT_STELLAR_CONDUCT;
                                ai.durability = 0.0;
                                ai.mult = T::SKILLSSC[t];
                                ai.ignore_def_percent = 1.0;
                            }
                            R_SSW => {
                                ai.abil += STELLAR_SWIRL_TEXT;
                                ai.attack_tag = tag::DIRECT_STELLAR_SWIRL;
                                ai.durability = 0.0;
                                ai.mult = T::SKILLSSW[t];
                                ai.ignore_def_percent = 1.0;
                            }
                            _ => {}
                        }

                        ai.mult *= a1_on_skill(s, idx);
                        // The second round leaves the cannon about 0.30 s later.
                        // Keep the pre-consumption heat bonus, but snapshot at launch.
                        let second = 5 + 18;
                        s.queue_attack(ai, pat, second, second + travel, vec![pcb]);

                        reduce_decode(s, idx, 100.0);
                    }),
                    15,
                );
                sim.set_cd(idx, Action::Skill, 4 * 60);
                Ok(ActionInfo::abil(
                    SKILL_FRAMES,
                    SKILL_FRAMES[Action::Burst as usize],
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Bombardment", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[t];
                let pat = sim.pat_box_on_player(Some(Point::new(0.0, -5.0)), 14.0, 12.0);
                for delay in BURST_HITMARKS {
                    let ai = ai.clone();
                    let pat = pat.clone();
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            s.queue_attack(ai, pat, 0, 0, Vec::new());
                        }),
                        delay,
                    );
                }
                let pat2 = pat.clone();
                sim.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let t = char_talent(s, idx, 2);
                        let mut ai =
                            AttackInfo::new(idx, "Convective Inhibition Ray", tag::ELEMENTAL_BURST, Element::Cryo);
                        ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                        ai.icd_group = icd_group::DEFAULT;
                        ai.strike_type = StrikeType::Default;
                        ai.durability = 25.0;
                        ai.mult = T::BURSTRAY[t];
                        match radiance(s, idx) {
                            R_SSC => {
                                ai.abil += STELLAR_CONDUCT_TEXT;
                                ai.attack_tag = tag::DIRECT_STELLAR_CONDUCT;
                                ai.durability = 0.0;
                                ai.mult = T::BURSTRAYSSC[t] * a1_on_burst_ray_stellar(s, idx);
                                ai.ignore_def_percent = 1.0;
                            }
                            R_SSW => {
                                ai.abil += STELLAR_SWIRL_TEXT;
                                ai.attack_tag = tag::DIRECT_STELLAR_SWIRL;
                                ai.durability = 0.0;
                                ai.mult = T::BURSTRAYSSW[t] * a1_on_burst_ray_stellar(s, idx);
                                ai.ignore_def_percent = 1.0;
                            }
                            _ => {}
                        }
                        s.queue_attack(ai, pat2, 0, 0, Vec::new());
                    }),
                    RAY_HITMARK,
                );
                sim.consume_energy(idx, 7);
                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, 0);
                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[Action::Skill as usize],
                    AnimState::Burst,
                ))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
