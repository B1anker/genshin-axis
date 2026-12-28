use axis_data::talents::mavuika as T;

use axis_core::trace::BurstState;
use crate::kit::*;

/// `charge_cancel`: a dash that has to be followed by a biked charge.
#[derive(Default)]
pub struct MavuikaKit {
    charge_cancel: Var<bool>,
}

const RING: i32 = 0;
const BIKE: i32 = 1;

const SKILL_HITMARK: i32 = 16;
const PARTICLE_ICD_KEY: &str = "mavuika-particle-icd";
const SKILL_RECAST_CD: i32 = 60;
const SKILL_RECAST_CD_KEY: &str = "mavuika-skill-recast-cd";
const BURST_KEY: &str = "mavuika-burst";
const ENERGY_NA_ICD_KEY: &str = "mavuika-fighting-spirit-na-icd";
const BURST_DURATION: i32 = 420;
const BURST_HITMARK: i32 = 106;
const MAX_FIGHTING_SPIRIT: f64 = 200.0;
const A1_KEY: &str = "mavuika-a1";
const A4_KEY: &str = "mavuika-a4";
const A4_BUF_KEY: &str = "mavuika-a4-buff";
const A4_DUR: i32 = 1200;
const C1_KEY: &str = "mavuika-c1";
const C6_ICD_KEY: &str = "mavuika-c6-icd";
const CDC_LOCKOUT_KEY: &str = "mavuika-cdc-lockout";

const ATTACK_HITMARKS: [i32; 4] = [21, 26, 39, 30];
const BIKE_ATTACK_HITMARKS: [i32; 5] = [19, 24, 31, 13, 37];
const CHARGE_HITMARK: i32 = 79;
const BIKE_CA_MIN_DUR: i32 = 50;
const BIKE_CA_STARTUP_HM: i32 = 35;
const BIKE_CA_MAX_DUR: i32 = 375;
const BIKE_CAF_HM: i32 = 45;
const BIKE_CA_ICD: i32 = 42;
const BIKE_CA_SPIN_FRAMES: i32 = 45;
const BIKE_CA_RADIUS: f64 = 3.0;
const BIKE_CA_OFFSET: f64 = 4.0;
const MAX_BUFFERED_CA_FRAMES: i32 = 15;
const CORE_HOOK: &str = "mav_ca_core_hook";
const BIKE_PLUNGE_READY: &str = "mav_bike_plunge";

static LOW_BIKE_PLUNGE: [i32; FRAMES_LEN] =
    abil_frames(77, [(ATTACK, 60), (CHARGE, 60), (SKILL, 41), (BURST, 61), (DASH, 41), (JUMP, 76), (SWAP, 75)]);
static HIGH_BIKE_PLUNGE: [i32; FRAMES_LEN] =
    abil_frames(80, [(ATTACK, 63), (CHARGE, 63), (SKILL, 44), (BURST, 64), (DASH, 45), (JUMP, 79), (SWAP, 78)]);

// Exact Go integer-division values from []float64{-90/9, -90/7, -90/15, -90/14}.
const SPIN_QUAD_VEL: [f64; 4] = [-10.0, -12.0, -6.0, -6.0];
const SPIN_QUAD_FRAMES: [i32; 4] = [9, 7, 15, 14];

fn attack_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 4] = {
        let mut t = [
            init_normal_cancel_slice(ATTACK_HITMARKS[0], 40),
            init_normal_cancel_slice(ATTACK_HITMARKS[1], 50),
            init_normal_cancel_slice(ATTACK_HITMARKS[2], 59),
            init_normal_cancel_slice(ATTACK_HITMARKS[3], 61),
        ];
        t[0][ATTACK] = 31;
        t[0][CHARGE] = 31;
        t[1][ATTACK] = 42;
        t[1][CHARGE] = 42;
        t[2][ATTACK] = 46;
        t[2][CHARGE] = 47;
        t[3][ATTACK] = 60;
        t[3][CHARGE] = 61;
        t
    };
    &TABLE
}

fn bike_attack_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 5] = {
        let mut t = [
            init_normal_cancel_slice(BIKE_ATTACK_HITMARKS[0], 39),
            init_normal_cancel_slice(BIKE_ATTACK_HITMARKS[1], 46),
            init_normal_cancel_slice(BIKE_ATTACK_HITMARKS[2], 50),
            init_normal_cancel_slice(BIKE_ATTACK_HITMARKS[3], 44),
            init_normal_cancel_slice(BIKE_ATTACK_HITMARKS[4], 70),
        ];
        t[0][ATTACK] = 23;
        t[0][CHARGE] = 33;
        t[1][ATTACK] = 32;
        t[1][CHARGE] = 35;
        t[2][ATTACK] = 35;
        t[2][CHARGE] = 40;
        t[3][ATTACK] = 27;
        t[3][CHARGE] = 29;
        t[4][ATTACK] = 68;
        t[4][CHARGE] = 64;
        t
    };
    &TABLE
}

fn is_bike(sim: &Sim, idx: usize) -> bool {
    sim.ivar(idx, "mav_state") == BIKE
}

fn ns_cons_mul(sim: &Sim, idx: usize) -> f64 {
    if sim.mod_active(idx, BURST_KEY) { 0.0 } else { 1.0 }
}

fn remaining_ns_dur(sim: &Sim, idx: usize) -> i32 {
    let cur = sim.ns_points(idx);
    let ns_src = sim.ivar(idx, "mav_ns_src");
    let since = (sim.f - ns_src).rem_euclid(6);
    let mut dur = (cur / 1.1).ceil() as i32 * 6 - since;
    if sim.mod_active(idx, BURST_KEY) {
        dur += sim.mod_duration(idx, BURST_KEY);
    }
    dur
}

fn caf_delay(spin_f: i32) -> i32 {
    if spin_f < 10 {
        10 - spin_f
    } else if spin_f >= 35 {
        55 - spin_f
    } else {
        0
    }
}

fn skipped_windup(sim: &Sim, idx: usize, buffered: i32, charge_cancel: &Var<bool>) -> i32 {
    if sim.anim_state == AnimState::Dash && charge_cancel.replace(false) {
        return MAX_BUFFERED_CA_FRAMES;
    }
    let mut skip = match sim.anim_state {
        AnimState::Dash => MAX_BUFFERED_CA_FRAMES,
        AnimState::NormalAttack => MAX_BUFFERED_CA_FRAMES,
        AnimState::ChargeAttack if sim.ivar(idx, "mav_ca_start") == sim.f => MAX_BUFFERED_CA_FRAMES,
        AnimState::Burst => {
            if buffered == 0 { 0 } else { MAX_BUFFERED_CA_FRAMES }
        }
        AnimState::Skill if sim.mod_active(idx, SKILL_RECAST_CD_KEY) => {
            if sim.mod_duration(idx, SKILL_RECAST_CD_KEY) > 45 { 13 } else { MAX_BUFFERED_CA_FRAMES }
        }
        AnimState::PlungeAttack => 13,
        _ => 0,
    };
    if skip > buffered {
        skip = buffered;
    }
    skip
}

fn dir_offset_to_primary(sim: &Sim) -> f64 {
    let ei = sim.primary_target();
    let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
    let def = default_direction();
    if dir.x == def.x && dir.y == def.y {
        return 0.0;
    }
    let angle = dir.x.atan2(dir.y) * (180.0 / std::f64::consts::PI);
    (360.0 - angle + 360.0) % 360.0
}

fn convert_angle_to_frame(theta_in: f64) -> i32 {
    let theta = (theta_in + 360.0) % 360.0;
    let (quad, spin_quad, mut acc) = if theta >= 270.0 || theta < 0.0 {
        (3, 0, 0)
    } else if theta >= 180.0 {
        (2, 1, SPIN_QUAD_FRAMES[0])
    } else if theta >= 90.0 {
        (1, 2, SPIN_QUAD_FRAMES[1] + SPIN_QUAD_FRAMES[0])
    } else {
        (0, 3, SPIN_QUAD_FRAMES[2] + SPIN_QUAD_FRAMES[1] + SPIN_QUAD_FRAMES[0])
    };
    if acc > 0 {
        acc -= 1;
    }
    let q_start = quad as f64 * 90.0;
    let off = SPIN_QUAD_FRAMES[spin_quad] as f64 + (theta - q_start) / SPIN_QUAD_VEL[spin_quad];
    acc + off.round() as i32
}

fn bike_hitbox_coll_frames(sim: &Sim, pos: Point, radius: f64, offset_angle: f64) -> Option<[i32; 2]> {
    let ri = BIKE_CA_OFFSET - BIKE_CA_RADIUS;
    let ro = BIKE_CA_OFFSET + BIKE_CA_RADIUS;
    let dx = pos.x - sim.player_pos.x;
    let dy = pos.y - sim.player_pos.y;
    let dist = (dx * dx + dy * dy).sqrt();
    if dist + radius <= ri || dist - radius >= ro {
        return None;
    }
    if radius - dist > ri {
        return Some([0, BIKE_CA_SPIN_FRAMES]);
    }
    let sum_r = BIKE_CA_RADIUS + radius;
    let cos_tm = (BIKE_CA_OFFSET * BIKE_CA_OFFSET + dist * dist - sum_r * sum_r)
        / (2.0 * BIKE_CA_OFFSET * dist);
    let mut e_angle = dy.atan2(dx) * (180.0 / std::f64::consts::PI);
    let tm = cos_tm.acos() * (180.0 / std::f64::consts::PI);
    e_angle = (e_angle - offset_angle + 360.0) % 360.0;
    Some([
        convert_angle_to_frame(e_angle + tm),
        convert_angle_to_frame(e_angle - tm),
    ])
}

fn calc_valid_coll_frames(
    sim: &Sim,
    idx: usize,
    dur_ca: i32,
    coll: [i32; 2],
    last_hit: i32,
) -> Vec<i32> {
    let mut out = Vec::new();
    let mut cur = BIKE_CA_STARTUP_HM;
    let ca_start = sim.ivar(idx, "mav_ca_start");
    let skip = sim.ivar(idx, "mav_ca_skip");
    let c_atk = sim.ivar(idx, "mav_ca_frames");
    let since_start = sim.f - (ca_start - skip);
    let since_last = since_start - last_hit;
    if since_start >= cur {
        cur = since_start;
        if since_last < BIKE_CA_ICD {
            cur += BIKE_CA_ICD - since_last;
        }
    }
    let mut total = cur;
    cur %= BIKE_CA_SPIN_FRAMES;
    let (cs, ce) = (coll[0], coll[1]);
    while total <= dur_ca + c_atk {
        let mut valid = -1;
        if cs <= ce {
            if cur > ce {
                cur -= BIKE_CA_SPIN_FRAMES;
                total += cs - cur;
                cur = cs;
            } else if cur < cs {
                total += cs - cur;
                cur = cs;
            }
            if cur >= cs && cur <= ce {
                valid = total - since_start;
            }
        } else {
            if cur < cs && cur > ce {
                total += cs - cur;
                cur = cs;
            }
            if cur >= cs || cur <= ce {
                valid = total - since_start;
            }
        }
        if sim.f == ca_start {
            valid += skip;
        }
        if valid >= 0 && valid <= dur_ca {
            out.push(valid);
        }
        total += BIKE_CA_ICD;
        cur = (cur + BIKE_CA_ICD) % BIKE_CA_SPIN_FRAMES;
    }
    out
}

fn bike_ca_attack_info(sim: &Sim, idx: usize) -> AttackInfo {
    let ts = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Flamestrider Charged Attack (Cyclic)", tag::EXTRA, Element::Pyro).with_nightsoul();
    ai.trace_spin_start = sim.ivar(idx, "mav_ca_start");
    ai.icd_tag = icd_tag::MAVUIKA_FLAMESTRIDER;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 60.0;
    ai.durability = 25.0;
    ai.mult = T::SKILLCHARGE[ts];
    ai.hitlag_factor = 0.01;
    ai.is_deployable = true;
    ai.ignore_infusion = true;
    ai.flat_dmg = burst_buff_ca(sim, idx, &mut ai) + c2_bike_ca(sim, idx, &mut ai);
    ai
}

fn burst_buff_ca(sim: &Sim, idx: usize, ai: &mut AttackInfo) -> f64 {
    if !sim.mod_active(idx, BURST_KEY) { return 0.0; }
    ai.trace_scale(sim.tracing, "mavuika-burst-fs-ca", "skill", idx, "atk", sim.char_total_atk(idx), T::BURSTCABONUS[char_talent(sim, idx, 2)], Some(sim.var(idx, "mav_burst_stacks")))
}

fn burst_buff_na(sim: &Sim, idx: usize, ai: &mut AttackInfo) -> f64 {
    if !sim.mod_active(idx, BURST_KEY) { return 0.0; }
    ai.trace_scale(sim.tracing, "mavuika-burst-fs-na", "skill", idx, "atk", sim.char_total_atk(idx), T::BURSTNABONUS[char_talent(sim, idx, 2)], Some(sim.var(idx, "mav_burst_stacks")))
}

fn burst_buff_q(sim: &Sim, idx: usize, ai: &mut AttackInfo) -> f64 {
    if !sim.mod_active(idx, BURST_KEY) { return 0.0; }
    ai.trace_scale(sim.tracing, "mavuika-burst-fs-q", "skill", idx, "atk", sim.char_total_atk(idx), T::BURSTQBONUS[char_talent(sim, idx, 2)], Some(sim.var(idx, "mav_burst_stacks")))
}

fn c2_bike_na(sim: &Sim, idx: usize, ai: &mut AttackInfo) -> f64 {
    if sim.chars[idx].cons < 2 || !is_bike(sim, idx) { return 0.0; }
    ai.trace_scale(sim.tracing, "mavuika-c2-na", "skill", idx, "atk", sim.char_total_atk(idx), 0.6, None)
}

fn c2_bike_ca(sim: &Sim, idx: usize, ai: &mut AttackInfo) -> f64 {
    if sim.chars[idx].cons < 2 || !is_bike(sim, idx) { return 0.0; }
    ai.trace_scale(sim.tracing, "mavuika-c2-ca", "skill", idx, "atk", sim.char_total_atk(idx), 0.9, None)
}

fn c2_bike_q(sim: &Sim, idx: usize, ai: &mut AttackInfo) -> f64 {
    if sim.chars[idx].cons < 2 || !is_bike(sim, idx) { return 0.0; }
    ai.trace_scale(sim.tracing, "mavuika-c2-q", "skill", idx, "atk", sim.char_total_atk(idx), 1.2, None)
}

fn gain_fighting_spirit(sim: &mut Sim, idx: usize, val: f64, actor: usize, source: &'static str) {
    let eff = if sim.chars[idx].cons >= 1 { 1.25 } else { 1.0 };
    let pre = sim.var(idx, "mav_fs");
    let added = val * eff;
    let next = (pre + added).min(MAX_FIGHTING_SPIRIT);
    sim.set_var(idx, "mav_fs", next);
    let l = sim.log_new("character", idx as i32, "fighting spirit gained");
    sim.log_w(l, "actor", actor);
    sim.log_w(l, "source", source);
    sim.log_w(l, "pre", pre);
    sim.log_w(l, "added", added);
    sim.log_w(l, "post", next);
    if sim.chars[idx].cons >= 1 {
        let amt: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[ATKP] = 0.4;
            Some(st)
        });
        sim.add_stat_mod(idx, C1_KEY, 600, true, NO_STAT, false, amt, None);
    }
}

fn reduce_ns_points(sim: &mut Sim, idx: usize, val: f64) {
    let amt = val * ns_cons_mul(sim, idx);
    if amt == 0.0 {
        return;
    }
    sim.ns_consume(idx, amt);
    if sim.ns_points(idx) < 0.001 {
        exit_nightsoul(sim, idx);
    }
}

fn exit_nightsoul(sim: &mut Sim, idx: usize) {
    if !sim.ns_has_blessing(idx) {
        return;
    }
    sim.ns_exit_blessing(idx);
    sim.ns_clear(idx);
    sim.set_var(idx, "mav_ns_src", -1.0);
    if is_bike(sim, idx) && sim.anim_state == AnimState::NormalAttack {
        sim.chars[idx].normal_counter = sim.ivar(idx, "mav_saved_nc").min(3);
    } else {
        sim.chars[idx].normal_counter = 0;
    }
    sim.chars[idx].normal_hit_num = 4;
}

fn ns_reduce_task(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, "mav_ns_src") != src {
                return;
            }
            let mut val = 0.5;
            if is_bike(s, idx) {
                val += 0.4;
                if s.anim_state == AnimState::ChargeAttack {
                    val += 0.2;
                }
            }
            reduce_ns_points(s, idx, val);
            ns_reduce_task(s, idx, src);
        }),
        6,
    );
}

fn enter_ns_or_regen(sim: &mut Sim, idx: usize, points: f64) {
    if !sim.ns_has_blessing(idx) {
        sim.ns_enter_blessing(idx, points);
        let src = sim.f;
        sim.set_var(idx, "mav_ns_src", src as f64);
        ns_reduce_task(sim, idx, src);
        return;
    }
    sim.ns_generate(idx, points);
}

fn c2_ring_task(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    let following = if sim.chars[idx].cons >= 6 { true } else { !is_bike(sim, idx) && sim.ns_has_blessing(idx) };
    if !following {
        return;
    }
    let area = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 6.0);
    for ei in sim.enemies_within_area(&area) {
        sim.add_enemy_def_mod(ei, "mavuika-c2", -0.2, 30, true);
    }
    sim.queue_char_task(idx, Box::new(move |s| c2_ring_task(s, idx)), 18);
}

fn c6_ring_atk(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, "mav_c6_src") != src || !is_bike(s, idx) || !s.ns_has_blessing(idx) {
                return;
            }
            let mut ai = AttackInfo::new(idx, "Rings of Searing Radiance (C6)", tag::ELEMENTAL_ART, Element::Pyro).with_nightsoul();
            ai.mult = 4.0;
            ai.strike_type = StrikeType::Pierce;
            let pat = s.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 6.0);
            s.queue_attack(ai, pat, 0, 0, Vec::new());
            c6_ring_atk(s, idx, src);
        }),
        180,
    );
}

fn enter_bike(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "mav_state", BIKE as f64);
    sim.chars[idx].normal_hit_num = 5;
    sim.chars[idx].normal_counter = 0;
    if sim.chars[idx].cons >= 6 {
        let src = sim.f;
        sim.set_var(idx, "mav_c6_src", src as f64);
        c6_ring_atk(sim, idx, src);
    }
}

fn exit_bike(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "mav_state", RING as f64);
    sim.chars[idx].normal_hit_num = 4;
    let src = sim.f;
    sim.set_var(idx, "mav_ring_src", src as f64);
    skill_ring_task(sim, idx, src);
    c2_ring_task(sim, idx);
}

fn skill_ring_task(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, "mav_ring_src") != src || is_bike(s, idx) || !s.ns_has_blessing(idx) {
                return;
            }
            let t = char_talent(s, idx, 1);
            let mut ai = AttackInfo::new(idx, "Rings of Searing Radiance", tag::ELEMENTAL_ART, Element::Pyro).with_nightsoul();
            ai.icd_tag = icd_tag::NONE;
            ai.icd_group = icd_group::DEFAULT;
            ai.durability = 25.0;
            ai.mult = T::SKILLRING[t];
            let pat = s.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 6.0);
            let mut cbs = Vec::new();
            if s.chars[idx].cons >= 6 {
                cbs.push(Rc::new(RefCell::new(move |s2: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || s2.mod_active(idx, C6_ICD_KEY) {
                        return;
                    }
                    s2.add_status(idx, C6_ICD_KEY, 30, true);
                    let mut c6ai = AttackInfo::new(idx, "Flamestrider (C6)", tag::ELEMENTAL_ART, Element::Pyro).with_nightsoul();
                    c6ai.strike_type = StrikeType::Blunt;
                    c6ai.poise_dmg = 75.0;
                    c6ai.mult = 2.0;
                    let e = (cb.target_key - 1).max(0) as usize;
                    let pat = s2.pat_circle_on_enemy(e, 6.0);
                    s2.queue_attack(c6ai, pat, 3, 3, Vec::new());
                })) as AttackCallback);
            }
            s.queue_attack(ai, pat, 0, 0, cbs);
            reduce_ns_points(s, idx, 3.0);
            skill_ring_task(s, idx, src);
        }),
        120,
    );
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 30, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("mavuika", 5.0, Element::Pyro, delay);
    }))
}

fn a4_decay_task(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, "mav_a4_src") != src || !s.mod_active(idx, A4_KEY) {
                return;
            }
            let st = s.ivar(idx, "mav_a4_stacks");
            if st <= 0 {
                return;
            }
            let decay = if s.chars[idx].cons >= 4 { 0 } else { 1 };
            s.set_var(idx, "mav_a4_stacks", (st - decay) as f64);
            a4_decay_task(s, idx, src);
        }),
        60,
    );
}

fn cdc_lockout_task(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "mav_ca_start") != src {
        return;
    }
    sim.add_status(idx, CDC_LOCKOUT_KEY, 9, true);
    sim.queue_char_task(idx, Box::new(move |s| cdc_lockout_task(s, idx, src)), BIKE_CA_SPIN_FRAMES);
}

fn reset_ca_state(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "mav_ca_start", 0.0);
    sim.set_var(idx, "mav_ca_frames", 0.0);
    sim.set_var(idx, "mav_ca_skip", 0.0);
    sim.set_var(idx, "mav_ca_src", 0.0);
    sim.set_var(idx, "mav_ca_facing", 0.0);
    // Last hits belong to one charge: a new epoch forgets them.
    sim.add_var(idx, "mav_ca_epoch", 1.0);
}

fn last_hit_var(sim: &Sim, idx: usize, key: i32) -> String {
    format!("mav_ca_last_{}_{key}", sim.ivar(idx, "mav_ca_epoch"))
}

/// What a spin can hit: the target's key, the spin frames it is hit on and whether one hit is all
/// it takes.
type Hittable = (i32, [i32; 2], bool);

fn hittable(sim: &mut Sim, idx: usize, key: i32, pos: Point, radius: f64, one_hit: bool) -> Option<Hittable> {
    if sim.ivar(idx, "mav_ca_frames") == 0 {
        let facing = dir_offset_to_primary(sim);
        sim.set_var(idx, "mav_ca_facing", facing);
    }
    let facing = sim.var(idx, "mav_ca_facing");
    bike_hitbox_coll_frames(sim, pos, radius, facing).map(|coll| (key, coll, one_hit))
}

/// The Lea Lotus Lamp takes more than one hit.
fn gadget_hittable(sim: &mut Sim, idx: usize, g: usize) -> Option<Hittable> {
    let gd = &sim.gadgets[g];
    let (key, pos, radius, one_hit) = (gd.key, gd.pos, gd.radius, gd.typ != 3);
    hittable(sim, idx, key, pos, radius, one_hit)
}

/// A Dendro Core that spawns while the bike spins can still be run over.
fn on_dendro_core(sim: &mut Sim, idx: usize, g: usize) {
    if sim.var(idx, CORE_HOOK) == 0.0 || !is_bike(sim, idx) && !sim.ns_has_blessing(idx) {
        return;
    }
    let Some((key, coll, _)) = gadget_hittable(sim, idx, g) else { return };
    let left = sim.ivar(idx, "mav_ca_frames") - (sim.f - sim.ivar(idx, "mav_ca_start"));
    for f in calc_valid_coll_frames(sim, idx, left, coll, 0) {
        queue_spin_hit(sim, idx, key, f);
    }
    let last = last_hit_var(sim, idx, key);
    let f = sim.f as f64;
    sim.add_var(idx, &last, f);
}

fn queue_spin_hit(sim: &mut Sim, idx: usize, key: i32, delay: i32) {
    core_later(sim, delay, move |s| {
        let ai = bike_ca_attack_info(s, idx);
        s.queue_attack(ai, AttackPattern::single_target(key), 0, 0, Vec::new());
    });
}

fn bike_plunge(sim: &mut Sim, idx: usize, frames: [i32; FRAMES_LEN], hitmark: i32) -> ActionInfo {
    let mult = T::SKILLPLUNGE[char_talent(sim, idx, 1)];
    let mut ai = attack_info(idx, "Flamestrider Plunge", tag::PLUNGE, Element::Pyro, mult).with_nightsoul();
    ai.icd_tag = icd_tag::MAVUIKA_FLAMESTRIDER;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 150.0;
    ai.hitlag_factor = 0.1;
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 5.0);
    sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
    ActionInfo::abil(frames, frames[DASH], AnimState::PlungeAttack)
}

fn build_hittable(sim: &mut Sim, idx: usize) -> Vec<Hittable> {
    let area = sim.pat_circle_on_player(None, 8.0);
    let mut out = Vec::new();
    for e in sim.enemies_within_area(&area) {
        let en = &sim.enemies[e];
        let (key, pos, radius) = (en.key, en.pos, en.radius);
        out.extend(hittable(sim, idx, key, pos, radius, false));
    }
    for g in gadgets_within(sim, &area) {
        out.extend(gadget_hittable(sim, idx, g));
    }
    out
}

fn spin(sim: &mut Sim, idx: usize, dur_ca: i32, skip: i32, targets: &[Hittable]) {
    for &(key, coll, _) in targets {
        let last_key = last_hit_var(sim, idx, key);
        let last = sim.ivar(idx, &last_key);
        let frames = calc_valid_coll_frames(sim, idx, dur_ca, coll, last);
        for &f in &frames {
            queue_spin_hit(sim, idx, key, f - skip);
        }
        if let Some(f) = frames.last() {
            let at = f + sim.ivar(idx, "mav_ca_frames");
            sim.set_var(idx, &last_key, at as f64);
        }
    }
}

fn hold_bike_ca(sim: &mut Sim, idx: usize, dur_ca: i32, skip: i32, targets: &[Hittable]) {
    let fresh: Vec<Hittable> =
        targets.iter().copied().filter(|t| !t.2 || sim.ivar(idx, &last_hit_var(sim, idx, t.0)) <= 0).collect();
    spin(sim, idx, dur_ca, skip, &fresh);
}

fn count_bike_ca(sim: &mut Sim, idx: usize, max_hits: i32, skip: i32, targets: &[Hittable], ns_dur: i32) -> i32 {
    let c_atk = sim.ivar(idx, "mav_ca_frames");
    let mut dur = (ns_dur + skip).min(BIKE_CA_MAX_DUR - c_atk);
    if sim.ivar(idx, "mav_ca_start") == sim.f {
        dur = dur.max(BIKE_CA_MIN_DUR);
    }
    let pk = sim.primary_target_key();
    let mut hit_count = 0;
    for &(ekey, coll, _) in targets {
        if ekey != pk {
            continue;
        }
        let last = sim.ivar(idx, &last_hit_var(sim, idx, ekey));
        let frames = calc_valid_coll_frames(sim, idx, dur, coll, last);
        for f in frames {
            hit_count += 1;
            if hit_count >= max_hits {
                dur = f;
                break;
            }
        }
        if hit_count >= max_hits {
            break;
        }
    }
    spin(sim, idx, dur, skip, targets);
    dur
}

fn bike_ca_final(sim: &mut Sim, idx: usize, mut ca_frames: i32, skip: i32) -> ActionInfo {
    let elapsed = sim.ivar(idx, "mav_ca_frames") + ca_frames;
    let min_spin = if elapsed > 0 {
        caf_delay(elapsed % BIKE_CA_SPIN_FRAMES)
    } else {
        BIKE_CA_MIN_DUR
    };
    ca_frames += min_spin;
    let adj_hm = BIKE_CAF_HM + ca_frames;
    let targets = build_hittable(sim, idx);
    hold_bike_ca(sim, idx, min_spin, skip, &targets);

    let src = sim.ivar(idx, "mav_ca_src");
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.active != idx || s.ivar(idx, "mav_ca_src") != src || !is_bike(s, idx) {
                return;
            }
            let ts = char_talent(s, idx, 1);
            let mut ai = AttackInfo::new(idx, "Flamestrider Charged Attack (Final)", tag::EXTRA, Element::Pyro).with_nightsoul();
            ai.trace_spin_start = s.ivar(idx, "mav_ca_start");
            ai.icd_tag = icd_tag::MAVUIKA_FLAMESTRIDER;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Blunt;
            ai.poise_dmg = 120.0;
            ai.durability = 25.0;
            ai.mult = T::SKILLCHARGEFINAL[ts];
            ai.hitlag_factor = 0.01;
            ai.hitlag_halt_frames = 0.04 * 60.0;
            ai.ignore_infusion = true;
            ai.flat_dmg = burst_buff_ca(s, idx, &mut ai) + c2_bike_ca(s, idx, &mut ai);
            let r = if s.mod_active(idx, BURST_KEY) { 4.5 } else { 4.0 };
            let pat = s.pat_circle_on_player(Some(Point::new(0.0, 2.0)), r);
            s.queue_attack(ai, pat, 0, 0, Vec::new());
            reset_ca_state(s, idx);
            s.delete_mod(idx, CDC_LOCKOUT_KEY);
        }),
        adj_hm,
    );

    let ns_dur = remaining_ns_dur(sim, idx);
    if ns_dur <= adj_hm {
        sim.queue_char_task(
            idx,
            Box::new(move |s| {
                let pts = s.ns_points(idx);
                s.ns_consume(idx, pts);
                exit_nightsoul(s, idx);
            }),
            ns_dur.max(0),
        );
    }

    // The spin is over once the finisher starts.
    core_later(sim, ca_frames, move |s| s.set_var(idx, CORE_HOOK, 0.0));

    let mut fr = init_abil_slice(74 + ca_frames);
    fr[WALK] = 73 + ca_frames;
    fr[BURST] = BIKE_CAF_HM + ca_frames;
    fr[DASH] = BIKE_CAF_HM + ca_frames;
    fr[JUMP] = BIKE_CAF_HM + ca_frames;
    fr[SWAP] = BIKE_CAF_HM + ca_frames;
    fr[SKILL] = BIKE_CAF_HM + ca_frames;
    ActionInfo::abil(fr, BIKE_CAF_HM + ca_frames, AnimState::ChargeAttack)
}

impl CharacterKit for MavuikaKit {
    fn trace_burst(&self, sim: &Sim, idx: usize, burst: &mut BurstState) {
        burst.value = sim.var(idx, "mav_fs");
        burst.max = 200.0;
        burst.need = 100.0;
        burst.mode = "spirit";
    }

    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let start_fs = *sim.chars[idx].params.get("start_energy").unwrap_or(&(MAX_FIGHTING_SPIRIT as i32));
        let fs = start_fs.clamp(0, MAX_FIGHTING_SPIRIT as i32) as f64;
        sim.set_var(idx, "mav_fs", fs);
        sim.set_var(idx, "mav_state", RING as f64);
        sim.set_var(idx, "mav_ns_src", -1.0);
        sim.chars[idx].nightsoul_max = if sim.chars[idx].cons >= 1 { 120.0 } else { 80.0 };

        sim.subscribe(EV_CHARACTER_SWAP, "mavuika-exit", move |s, _ev| {
            s.delete_mod(idx, BURST_KEY);
            if is_bike(s, idx) && s.ns_has_blessing(idx) {
                exit_bike(s, idx);
            }
        });

        sim.subscribe(EV_STATE_CHANGE, "mavuika-ca-state", move |s, ev| {
            if let Event::StateChange { prev, next, .. } = ev {
                if *prev == AnimState::ChargeAttack && *next != AnimState::ChargeAttack && s.ivar(idx, "mav_ca_start") != 0 {
                    reset_ca_state(s, idx);
                    s.set_var(idx, CORE_HOOK, 0.0);
                }
            }
        });

        sim.on(EV_DENDRO_CORE, "mavuika-bike-gadget-check", move |s, ev| {
            if let Event::DendroCore { gadget, .. } = ev {
                on_dendro_core(s, idx, *gadget);
            }
        });

        sim.subscribe(EV_NIGHTSOUL_CONSUME, "mavuika-fighting-spirit-ns", move |s, ev| {
            if let Event::NightsoulConsume { char_idx, amount } = ev {
                if *amount >= 0.0000001 {
                    gain_fighting_spirit(s, idx, *amount, *char_idx, "nightsoul");
                }
            }
        });

        sim.subscribe(EV_ENEMY_DAMAGE, "mavuika-fighting-spirit-na", move |s, ev| {
            if let Event::EnemyDamage { actor, attack_tag, .. } = ev {
                if *attack_tag == tag::NORMAL && !s.mod_active(idx, ENERGY_NA_ICD_KEY) {
                    s.add_status(idx, ENERGY_NA_ICD_KEY, 6, true);
                    gain_fighting_spirit(s, idx, 1.5, *actor, "normal");
                }
            }
        });

        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_NIGHTSOUL_BURST, A1_KEY, move |s, _ev| {
                let amt: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ATKP] = 0.3;
                    Some(st)
                });
                s.add_stat_mod(idx, A1_KEY, 600, true, NO_STAT, false, amt, None);
            });
        }

        if sim.chars[idx].ascension >= 4 {
            for ch in 0..sim.chars.len() {
                let amt: AttackFn = Box::new(move |s, ci, _, _, _| {
                    if s.active != ci || !s.mod_active(idx, A4_KEY) {
                        return None;
                    }
                    let extra = if s.chars[idx].cons >= 4 { 0.1 } else { 0.0 };
                    let dmg = (s.var(idx, "mav_burst_stacks") * 0.002 + extra) * (s.ivar(idx, "mav_a4_stacks") as f64 / 20.0);
                    let mut st = new_stats();
                    st[DMG_P] = dmg;
                    Some(st)
                });
                sim.add_attack_mod_owned(ch, idx, A4_BUF_KEY, -1, false, amt);
                let trace = move |s: &Sim, src: &mut TraceSource| {
                    if src.column == DMG_P {
                        src.stacks = s.var(idx, "mav_burst_stacks");
                        src.rate = 0.002;
                        src.extra = if s.chars[idx].cons >= 4 { 0.1 } else { 0.0 };
                        src.factor = s.ivar(idx, "mav_a4_stacks") as f64 / 20.0;
                    }
                };
                sim.set_mod_hooks(ch, A4_BUF_KEY, ModHooks { trace: Some(Rc::new(trace)), ..Default::default() });
            }
        }

        if sim.chars[idx].cons >= 2 {
            let amt: StatFn = Box::new(move |s, ci| {
                if !s.ns_has_blessing(ci) {
                    return None;
                }
                let mut st = new_stats();
                st[BASE_ATK] = 200.0;
                Some(st)
            });
            sim.add_stat_mod(idx, "mavuika-c2-base-atk", -1, false, NO_STAT, false, amt, None);
        }

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        match action {
            Action::Burst => {
                if !sim.flags.ignore_burst_energy && sim.var(idx, "mav_fs") < 100.0 {
                    return Some((false, Failure::InsufficientEnergy));
                }
                if sim.charges(idx, Action::Burst) <= 0 {
                    return Some((false, Failure::BurstCD));
                }
                Some((true, Failure::NoFailure))
            }
            Action::Skill if *p.get("recast").unwrap_or(&0) != 0 && !sim.mod_active(idx, SKILL_RECAST_CD_KEY) => {
                Some((true, Failure::NoFailure))
            }
            Action::Charge if sim.ns_has_blessing(idx) && is_bike(sim, idx) => {
                if sim.anim_state != AnimState::ChargeAttack || sim.ivar(idx, "mav_ca_start") == 0 {
                    let buf = *p.get("buffered").unwrap_or(&MAX_BUFFERED_CA_FRAMES);
                    let req = MAX_BUFFERED_CA_FRAMES - skipped_windup(sim, idx, buf, &self.charge_cancel);
                    if remaining_ns_dur(sim, idx) < req {
                        return Some((false, Failure::InsufficientStamina));
                    }
                }
                Some((true, Failure::NoFailure))
            }
            _ => None,
        }
    }

    fn next_queue_item_is_valid(&self, sim: &Sim, idx: usize, action: Action) -> Option<Result<(), String>> {
        if !self.charge_cancel.get() {
            return None;
        }
        Some(Err(if action == Action::Swap {
            "cannot swap, Mavuika must perform a Biked charge attack after a dash cancel".into()
        } else if !sim.ns_has_blessing(idx) {
            "nightsoul blessing expired before Mavuika could perform charge cancel".into()
        } else if sim.anim_state != AnimState::Dash {
            "cannot allow Mavuika to go into idle during charge-cancelled dash".into()
        } else if action != Action::Charge {
            format!("cannot perform action {}, Mavuika must perform a Biked charge attack after a dash cancel", action.name())
        } else {
            return None;
        }))
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if is_bike(sim, idx) && sim.ns_has_blessing(idx) && matches!(action, Action::Charge | Action::Dash) {
            return Some(0.0);
        }
        if action == Action::Charge {
            return Some(50.0);
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields[0].as_str() {
            "fightingspirit" => Some(Ok(sim.var(idx, "mav_fs"))),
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
                if is_bike(sim, idx) && sim.ns_has_blessing(idx) {
                    let nc = sim.chars[idx].normal_counter as usize;
                    let delay = BIKE_ATTACK_HITMARKS[nc];
                    let t = char_talent(sim, idx, 0);
                    let mut ai = AttackInfo::new(idx, &format!("Flamestrider Normal {nc}"), tag::NORMAL, Element::Pyro).with_nightsoul();
                    ai.icd_tag = icd_tag::MAVUIKA_FLAMESTRIDER;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = [76.6, 79.1, 93.6, 93.2, 121.7][nc];
                    ai.durability = 25.0;
                    ai.mult = T::SKILLATTACK[nc][t];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = [0.09, 0.08, 0.04, 0.03, 0.0][nc] * 60.0;
                    ai.ignore_infusion = true;
                    let in_q = sim.mod_active(idx, BURST_KEY);
                    let off = Some(Point::new(0.0, [1.5, 1.85, 0.5, -0.8, 1.0][nc]));
                    let pat = match (nc, in_q) {
                        (0, false) => sim.pat_circle_on_player(off, 3.2),
                        (0, true) => sim.pat_circle_on_player(off, 3.7),
                        (1, false) => sim.pat_circle_on_player(off, 3.5),
                        (1, true) => sim.pat_circle_on_player(off, 4.0),
                        (2, false) => sim.pat_circle_on_player(off, 3.0),
                        (2, true) => sim.pat_circle_on_player(off, 3.7),
                        (3, false) => sim.pat_box_on_player(off, 3.5, 4.5),
                        (3, true) => sim.pat_box_on_player(off, 4.5, 5.5),
                        (_, false) => sim.pat_circle_on_player(off, 4.0),
                        (_, true) => sim.pat_circle_on_player(off, 4.7),
                    };
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            ai.flat_dmg = burst_buff_na(s, idx, &mut ai) + c2_bike_na(s, idx, &mut ai);
                            s.queue_attack(ai, pat, 0, 0, Vec::new());
                            reduce_ns_points(s, idx, 1.0);
                        }),
                        delay,
                    );
                    let info = normal_attack_info(sim, idx, bike_attack_table(), nc, delay);
                    advance_normal(sim, idx);
                    sim.set_var(idx, "mav_saved_nc", sim.chars[idx].normal_counter as f64);
                    return Ok(info);
                }
                let nc = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = [107.0, 48.8, 44.43, 155.4][nc];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][t];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = [0.09, 0.05, 0.0, 0.1][nc] * 60.0;
                ai.can_be_defense_halted = true;
                let off = Some(Point::new(0.0, [0.5, -1.3, 0.5, -0.8][nc]));
                let pat = match nc {
                    0 => sim.pat_circle_on_player(off, 2.2),
                    1 => sim.pat_box_on_player(off, 3.3, 4.3),
                    2 => sim.pat_box_on_player(off, 2.8, 5.0),
                    _ => sim.pat_circle_on_player(off, 3.2),
                };
                let hms: &[i32] = match nc {
                    0 => &[21],
                    1 => &[14, 26],
                    2 => &[28, 33, 39],
                    _ => &[30],
                };
                for &hm in hms {
                    sim.queue_attack(ai.clone(), pat.clone(), hm, hm, Vec::new());
                }
                let info = normal_attack_info(sim, idx, attack_table(), nc, ATTACK_HITMARKS[nc]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                if is_bike(sim, idx) && sim.ns_has_blessing(idx) {
                    let hold = *params.get("hold").unwrap_or(&0);
                    let final_hit = *params.get("final").unwrap_or(&0);
                    let buffered = *params.get("buffered").unwrap_or(&MAX_BUFFERED_CA_FRAMES);
                    let targets = build_hittable(sim, idx);
                    let mut skip = 0;
                    sim.next_segmented = true;
                    if sim.anim_state != AnimState::ChargeAttack || sim.ivar(idx, "mav_ca_start") == 0 {
                        sim.next_segmented = false;
                        reset_ca_state(sim, idx);
                        let sf = sim.f;
                        sim.set_var(idx, "mav_ca_start", sf as f64);
                        sim.set_var(idx, CORE_HOOK, 1.0);
                        skip = skipped_windup(sim, idx, buffered, &self.charge_cancel);
                        sim.set_var(idx, "mav_ca_skip", skip as f64);
                        // With some windup left, the charge counts as a normal attack for coordinated attacks.
                        if skip < 15 {
                            let na = AnimState::NormalAttack;
                            sim.emit(Event::StateChange { prev: na, next: na, segmented: false });
                        }
                        sim.delete_mod(idx, CDC_LOCKOUT_KEY);
                        sim.queue_char_task(idx, Box::new(move |s| cdc_lockout_task(s, idx, sf)), 79 - skip);
                    }
                    let src = sim.f;
                    sim.set_var(idx, "mav_ca_src", src as f64);
                    let ns_dur = remaining_ns_dur(sim, idx);
                    if final_hit == 1 {
                        return Ok(bike_ca_final(sim, idx, 0, skip));
                    }
                    let c_atk_prev = sim.ivar(idx, "mav_ca_frames");
                    let pk = sim.primary_target_key();
                    let can_hit = targets.iter().any(|(k, _, _)| *k == pk);
                    let mut dur_ca = if hold > 0 && c_atk_prev > 0 {
                        let d = hold.min(BIKE_CA_SPIN_FRAMES).min(ns_dur).min(BIKE_CA_MAX_DUR - c_atk_prev);
                        hold_bike_ca(sim, idx, d, skip, &targets);
                        d
                    } else if !can_hit {
                        let d = MAX_BUFFERED_CA_FRAMES + 2;
                        hold_bike_ca(sim, idx, d, skip, &targets);
                        d
                    } else {
                        count_bike_ca(sim, idx, 1, skip, &targets, ns_dur)
                    };
                    sim.set_var(idx, "mav_ca_frames", (c_atk_prev + dur_ca) as f64);
                    dur_ca -= skip;
                    if dur_ca >= ns_dur || sim.ivar(idx, "mav_ca_frames") >= BIKE_CA_MAX_DUR {
                        return Ok(bike_ca_final(sim, idx, dur_ca, skip));
                    }
                    let min_spin = caf_delay(sim.ivar(idx, "mav_ca_frames") % BIKE_CA_SPIN_FRAMES);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            if s.ivar(idx, "mav_ca_src") != src {
                                return;
                            }
                            let _ = bike_ca_final(s, idx, 0, 0);
                        }),
                        dur_ca + 1,
                    );
                    let mut fr = init_abil_slice(dur_ca + min_spin + 74);
                    fr[WALK] = dur_ca + min_spin + 73;
                    fr[CHARGE] = dur_ca;
                    fr[BURST] = dur_ca;
                    fr[SKILL] = dur_ca;
                    fr[DASH] = dur_ca;
                    fr[JUMP] = dur_ca;
                    fr[SWAP] = dur_ca;
                    return Ok(ActionInfo::abil(fr, dur_ca, AnimState::ChargeAttack));
                }
                if sim.anim_state == AnimState::Dash && self.charge_cancel.get() {
                    return Err("can only cancel a dash with a biked charge".into());
                }
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 120.0;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[t];
                ai.hitlag_halt_frames = 0.15 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 0.3)), 3.3);
                sim.queue_attack(ai, pat, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                let mut fr = init_abil_slice(99);
                fr[ATTACK] = 98;
                fr[CHARGE] = 98;
                fr[DASH] = CHARGE_HITMARK;
                fr[JUMP] = CHARGE_HITMARK;
                fr[SKILL] = 98;
                fr[WALK] = 98;
                Ok(ActionInfo::abil(fr, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let h = *params.get("hold").unwrap_or(&0);
                let recast = *params.get("recast").unwrap_or(&0);
                if recast != 0 {
                    if h > 0 {
                        return Err("cannot hold E while recasting".into());
                    }
                    if !sim.ns_has_blessing(idx) {
                        return Err("cannot recast E while not in nightsoul blessing".into());
                    }
                    if sim.chars[idx].cooldowns[Action::Skill.index()].charges >= 1 {
                        return Err("cannot recast E while skill is available".into());
                    }
                    sim.add_status(idx, SKILL_RECAST_CD_KEY, SKILL_RECAST_CD, false);
                    if !is_bike(sim, idx) {
                        enter_bike(sim, idx);
                        let mut fr = init_abil_slice(24);
                        fr[ATTACK] = 13;
                        fr[CHARGE] = 13;
                        fr[BURST] = 13;
                        fr[SKILL] = 13;
                        fr[DASH] = 12;
                        fr[JUMP] = 13;
                        return Ok(ActionInfo::abil(fr, 13, AnimState::Skill));
                    } else {
                        exit_bike(sim, idx);
                        let mut fr = init_abil_slice(38);
                        fr[ATTACK] = 27;
                        fr[CHARGE] = 28;
                        fr[BURST] = 28;
                        fr[SKILL] = 28;
                        fr[DASH] = 37;
                        fr[SWAP] = 24;
                        return Ok(ActionInfo::abil(fr, 27, AnimState::Skill));
                    }
                }
                let t = char_talent(sim, idx, 1);
                let after_plunge = sim.anim_state == AnimState::PlungeAttack;
                let mut info = if is_bike(sim, idx) && sim.ns_has_blessing(idx) {
                    let mut ai = AttackInfo::new(idx, "The Named Moment (Flamestrider)", tag::ELEMENTAL_ART, Element::Pyro).with_nightsoul();
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 75.0;
                    ai.durability = 25.0;
                    ai.mult = T::SKILL[t];
                    ai.hitlag_factor = 0.05;
                    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 6.0);
                    sim.queue_attack(ai, pat, SKILL_HITMARK, SKILL_HITMARK, vec![particle_cb(idx)]);
                    sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, 18);
                    sim.add_status(idx, SKILL_RECAST_CD_KEY, SKILL_RECAST_CD, false);
                    let mut fr = init_abil_slice(39);
                    fr[ATTACK] = 27;
                    fr[CHARGE] = 27;
                    fr[BURST] = 27;
                    fr[DASH] = 25;
                    fr[JUMP] = 27;
                    fr[SWAP] = 24;
                    ActionInfo::abil(fr, 24, AnimState::Skill)
                } else if h > 0 {
                    let mut ai = AttackInfo::new(idx, "The Named Moment (Flamestrider)", tag::ELEMENTAL_ART, Element::Pyro).with_nightsoul();
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 75.0;
                    ai.durability = 25.0;
                    ai.mult = T::SKILL[t];
                    ai.hitlag_factor = 0.05;
                    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 6.0);
                    sim.queue_attack(ai, pat, SKILL_HITMARK, SKILL_HITMARK, vec![particle_cb(idx)]);
                    enter_bike(sim, idx);
                    sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, 18);
                    sim.add_task(Box::new(move |s| s.add_status(idx, SKILL_RECAST_CD_KEY, SKILL_RECAST_CD, false)), 24);
                    let mut fr = init_abil_slice(43);
                    fr[DASH] = 42;
                    fr[JUMP] = 42;
                    fr[SWAP] = 34;
                    ActionInfo::abil(fr, 34, AnimState::Skill)
                } else {
                    let mut ai = AttackInfo::new(idx, "The Named Moment", tag::ELEMENTAL_ART, Element::Pyro).with_nightsoul();
                    ai.durability = 25.0;
                    ai.mult = T::SKILL[t];
                    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 0.5)), 5.0);
                    sim.queue_attack(ai, pat, SKILL_HITMARK, SKILL_HITMARK, vec![particle_cb(idx)]);
                    exit_bike(sim, idx);
                    sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, 18);
                    let mut fr = init_abil_slice(28);
                    fr[ATTACK] = 18;
                    fr[CHARGE] = 19;
                    fr[SKILL] = 19;
                    fr[BURST] = 18;
                    fr[SWAP] = 24;
                    ActionInfo::abil(fr, 18, AnimState::Skill)
                };
                if after_plunge {
                    let extra = if is_bike(sim, idx) { 19 } else { 14 };
                    if let Frames::Abil(frames) = &mut info.frames {
                        *frames = frames.map(|f| f + extra);
                    }
                    info.can_queue_after += extra;
                    info.animation_length += extra;
                }
                let max_pts = sim.chars[idx].nightsoul_max;
                enter_ns_or_regen(sim, idx, max_pts);
                Ok(info)
            }
            Action::Burst => {
                let fs = sim.var(idx, "mav_fs");
                sim.set_var(idx, "mav_burst_stacks", fs);
                sim.set_var(idx, "mav_fs", 0.0);
                let l = sim.log_new("character", idx as i32, "fighting spirit consumed");
                sim.log_w(l, "amount", fs);
                enter_bike(sim, idx);
                sim.queue_char_task(idx, Box::new(move |s| enter_ns_or_regen(s, idx, 10.0)), 87);
                sim.queue_char_task(idx, Box::new(move |s| s.add_status(idx, BURST_KEY, BURST_DURATION, true)), BURST_HITMARK - 1);
                sim.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        if s.chars[idx].ascension >= 4 {
                            s.add_status(idx, A4_KEY, A4_DUR, true);
                            s.set_var(idx, "mav_a4_stacks", 20.0);
                            let src = s.f;
                            s.set_var(idx, "mav_a4_src", src as f64);
                            a4_decay_task(s, idx, src);
                        }
                        let t = char_talent(s, idx, 2);
                        let mut ai = AttackInfo::new(idx, "Sunfell Slice", tag::ELEMENTAL_BURST, Element::Pyro).with_nightsoul();
                        ai.strike_type = StrikeType::Blunt;
                        ai.poise_dmg = 150.0;
                        ai.durability = 25.0;
                        ai.mult = T::BURST[t];
                        ai.hitlag_factor = 0.01;
                        ai.flat_dmg = burst_buff_q(s, idx, &mut ai) + c2_bike_q(s, idx, &mut ai);
                        let pat = s.pat_circle_on_player(Some(Point::new(0.0, 2.5)), 7.0);
                        s.queue_attack(ai, pat, 0, 0, Vec::new());
                    }),
                    BURST_HITMARK,
                );
                sim.set_cd(idx, Action::Burst, 18 * 60);
                let mut fr = init_abil_slice(141);
                fr[SWAP] = 116;
                fr[ATTACK] = 116;
                fr[CHARGE] = 116;
                fr[SKILL] = 116;
                fr[DASH] = 116;
                fr[JUMP] = 116;
                Ok(ActionInfo::abil(fr, 116, AnimState::Burst))
            }
            Action::Dash => {
                if !is_bike(sim, idx) || !sim.ns_has_blessing(idx) {
                    return Ok(sim.default_dash(idx, params));
                }
                let collision = *params.get("collision").unwrap_or(&1);
                let mut travel = *params.get("travel").unwrap_or(&6).min(&24);
                travel = travel.max(6);
                if collision == 0 {
                    travel = 2;
                }
                let mut fr = init_abil_slice(24);
                fr[CHARGE] = 20.max(travel);
                fr[ATTACK] = 18.max(travel);
                fr[SKILL] = 20.max(travel);
                fr[BURST] = 20.max(travel);
                fr[SWAP] = travel;
                fr[JUMP] = travel;
                let cancel = *params.get("charge_cancel").unwrap_or(&0) != 0 && !sim.mod_active(idx, CDC_LOCKOUT_KEY);
                self.charge_cancel.set(cancel);
                if cancel {
                    fr[CHARGE] = travel;
                }
                if collision != 0 {
                    let t = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(idx, "Flamestrider Sprint", tag::NONE, Element::Pyro).with_nightsoul();
                    ai.icd_tag = icd_tag::MAVUIKA_FLAMESTRIDER;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 75.0;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLDASH[t];
                    ai.is_deployable = true;
                    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 1.2);
                    sim.queue_char_task(idx, Box::new(move |s| s.queue_attack(ai, pat, 0, 0, Vec::new())), travel);
                }
                reduce_ns_points(sim, idx, 10.0);
                if sim.anim_state == AnimState::NormalAttack {
                    sim.set_var(idx, "mav_saved_nc", sim.chars[idx].normal_counter as f64);
                }
                sim.apply_dash_cd(idx);
                Ok(ActionInfo::abil(fr, travel, AnimState::Dash))
            }
            Action::Jump => {
                let riding = is_bike(sim, idx) && sim.ns_has_blessing(idx) && sim.anim_state == AnimState::Walk;
                if riding && !sim.mod_active(idx, XIANYUN_AIRBORNE_KEY) {
                    sim.set_var(idx, BIKE_PLUNGE_READY, 1.0);
                    later(sim, idx, 42, move |s| s.set_var(idx, BIKE_PLUNGE_READY, 0.0));
                    return Ok(ActionInfo::abil(abil_frames(42, [(LOW_PLUNGE, 16)]), 16, AnimState::Jump));
                }
                Ok(sim.default_jump(idx))
            }
            Action::LowPlunge => {
                if sim.airborne != AirborneSource::Xianyun && sim.var(idx, BIKE_PLUNGE_READY) == 0.0 {
                    return Err("low_plunge can only be used while airborne".into());
                }
                if sim.ns_has_blessing(idx) {
                    return Ok(bike_plunge(sim, idx, LOW_BIKE_PLUNGE, 37));
                }
                // Also the plunge of a bike jump that outlived the blessing.
                sim.airborne = AirborneSource::Xianyun;
                make_ability(action)
            }
            Action::HighPlunge if sim.airborne == AirborneSource::Xianyun && is_bike(sim, idx) && sim.ns_has_blessing(idx) => {
                Ok(bike_plunge(sim, idx, HIGH_BIKE_PLUNGE, 41))
            }
            other => make_ability(other),
        }
    }
}
