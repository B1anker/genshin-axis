//! What the Travelers of every element share (Go `internal/characters/traveler`).
pub mod anemo;
pub mod cryo;
pub mod dendro;
pub mod electro;
pub mod geo;
pub mod hydro;
pub mod pyro;

use crate::kit::*;
use axis_data::talents::travelerpyro as t;

/// Row of every table that differs between the twins: 0 Aether, 1 Lumine.
pub fn gender(s: &Sim, i: usize) -> usize {
    s.chars[i].key.starts_with("lumine") as usize
}

const HITMARKS: [[i32; 5]; 2] = [[13, 13, 16, 30, 25], [16, 10, 19, 23, 14]];
static NORMAL: [[[i32; FRAMES_LEN]; 5]; 2] = [
    [
        normal_frames(13, 28, [(ATTACK, 17)]),
        normal_frames(13, 28, [(ATTACK, 26)]),
        normal_frames(16, 36, [(ATTACK, 32)]),
        normal_frames(30, 45, [(ATTACK, 39)]),
        normal_frames(25, 69, []),
    ],
    [
        normal_frames(16, 32, [(ATTACK, 24)]),
        normal_frames(10, 23, [(ATTACK, 21)]),
        normal_frames(19, 39, [(ATTACK, 27)]),
        normal_frames(23, 45, [(ATTACK, 38)]),
        normal_frames(14, 64, []),
    ],
];

/// The current normal attack; `tweak` may change the hit before it is queued.
pub fn attack(s: &mut Sim, i: usize, tweak: impl FnOnce(&Sim, &mut AttackInfo), cbs: Vec<AttackCallback>) -> ActionInfo {
    let (g, n) = (gender(s, i), s.chars[i].normal_counter as usize);
    let hit = HITMARKS[g][n];
    let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, t::ATTACK[n][char_talent(s, i, 0)]);
    ai.strike_type = StrikeType::Slash;
    hitlag(&mut ai, [[0.03, 0.03, 0.06, 0.09, 0.12], [0.03, 0.03, 0.06, 0.06, 0.10]][g][n], 0.01, true);
    tweak(s, &mut ai);
    let off = Some(Point::new(0.0, [[0.0, 0.6, 0.4, 0.6, 0.6], [1.0, 0.0, 0.7, 0.7, 1.0]][g][n]));
    let r = [[1.4, 1.7, 1.5, 1.7, 1.75], [1.6, 1.4, 1.5, 1.5, 1.6]][g][n];
    let ap = match (g, n) {
        (0, 0 | 2) | (1, 1) => s.pat_box_on_player(off, r, 2.2),
        (0, 1) => s.pat_circle_fan_on_player(off, r, 180.0),
        (0, 4) => s.pat_circle_fan_on_player(off, r, 240.0),
        _ => s.pat_circle_on_player(off, r),
    };
    s.queue_attack(ai, ap, hit, hit, cbs);
    let info = normal_attack_info(s, i, &NORMAL[g], n, hit);
    advance_normal(s, i);
    info
}

/// Whether the attack about to be thrown is the last of the string.
pub fn last_normal(s: &Sim, i: usize) -> bool {
    s.chars[i].normal_counter == s.chars[i].normal_hit_num - 1
}

pub const CHARGE_HITMARKS: [[i32; 2]; 2] = [[9, 20], [14, 25]];

/// The two hits of the charged attack; `tweak` may change each of them.
pub fn charge(s: &mut Sim, i: usize, tweak: impl Fn(&Sim, &mut AttackInfo, &mut AttackPattern), cbs: Vec<AttackCallback>) -> ActionInfo {
    const FRAMES: [[i32; FRAMES_LEN]; 2] = [
        abil_frames(55, [(SKILL, 37), (BURST, 36), (DASH, 20), (JUMP, 20), (SWAP, 44)]),
        abil_frames(58, [(SKILL, 34), (BURST, 35), (DASH, 25), (JUMP, 25), (SWAP, 25)]),
    ];
    let g = gender(s, i);
    let mut base = attack_info(i, "", tag::EXTRA, Element::Physical, 0.0);
    base.icd_tag = icd_tag::NORMAL_ATTACK;
    base.strike_type = StrikeType::Slash;
    for (n, hit) in CHARGE_HITMARKS[g].into_iter().enumerate() {
        let mut ai = base.clone();
        ai.mult = t::CHARGE[g][n][char_talent(s, i, 0)];
        ai.abil = format!("Charge {n}");
        let mut ap = s.pat_circle_on_player(None, 2.2);
        tweak(s, &mut ai, &mut ap);
        s.queue_attack(ai, ap, hit, hit, cbs.clone());
    }
    ActionInfo::abil(FRAMES[g], CHARGE_HITMARKS[g][1], AnimState::ChargeAttack)
}

/// Lumine's plunge after Xianyun's jump. Go has none for Aether yet, nor for the older elements.
pub fn plunge(
    s: &mut Sim,
    i: usize,
    a: Action,
    p: &Params,
    tweak: impl Fn(&Sim, &mut AttackInfo),
    cbs: Vec<AttackCallback>,
) -> Acted {
    if gender(s, i) == 0 {
        return Err(format!("{}: action {} not implemented", s.chars[i].key, a.name()));
    }
    if s.airborne != AirborneSource::Xianyun {
        return Err(format!("{} can only be used while airborne", a.name()));
    }
    let lvl = char_talent(s, i, 0);
    if arg(p, "collision", 0) > 0 {
        let mut ai = attack_info(i, "Plunge Collision", tag::PLUNGE, Element::Physical, t::COLLISION[lvl]);
        ai.strike_type = StrikeType::Slash;
        ai.durability = 0.0;
        tweak(s, &mut ai);
        let ap = s.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 1.0);
        s.queue_attack(ai, ap, 41, 41, cbs.clone());
    }
    let (abil, mult, poise, r, hit, frames) = if a == Action::LowPlunge {
        let f = abil_frames(74, [(ATTACK, 58), (SKILL, 58), (BURST, 58), (DASH, 47), (SWAP, 61)]);
        ("Low Plunge", t::LOWPLUNGE[lvl], 100.0, 3.0, 47, f)
    } else {
        let f = abil_frames(75, [(ATTACK, 58), (SKILL, 60), (BURST, 59), (DASH, 48), (SWAP, 62)]);
        ("High Plunge", t::HIGHPLUNGE[lvl], 150.0, 5.0, 48, f)
    };
    let mut ai = attack_info(i, abil, tag::PLUNGE, Element::Physical, mult);
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = poise;
    tweak(s, &mut ai);
    let ap = s.pat_circle_on_player(Some(Point::new(0.0, 1.0)), r);
    s.queue_attack(ai, ap, hit, hit, cbs);
    Ok(ActionInfo::abil(frames, hit, AnimState::PlungeAttack))
}

/// Go's per-cast `makeParticleCB`: the first enemy hit decides, `count` may roll.
fn particle_once(i: usize, ele: Element, count: impl Fn(&mut Sim) -> f64 + 'static) -> AttackCallback {
    let done = var(false);
    on_enemy_cb(move |s| {
        if !done.replace(true) {
            let n = count(s);
            particle(s, i, n, ele);
        }
    })
}
fn particle(s: &mut Sim, i: usize, n: f64, ele: Element) {
    let key = s.chars[i].key.clone();
    s.queue_particle(&key, n, ele, s.chars[i].particle_delay);
}
/// `lo` particles, or one more with probability `p`.
fn roll(s: &mut Sim, p: f64, lo: f64) -> f64 {
    if s.rng.float64() < p {
        lo + 1.0
    } else {
        lo
    }
}

/// What finished story quests give; all of them unless a param says otherwise.
fn register_story(s: &mut Sim, i: usize) {
    let done = |key: &str| char_param(s, i, key).unwrap_or(1) == 1;
    let mut v = Vec::new();
    if done("base_atk_buff") {
        v.push((BASE_ATK, 3.0));
    }
    if done("skirk_story_buff") {
        v.extend([(BASE_ATK, 7.0), (EM, 15.0), (BASE_HP, 50.0)]);
    }
    if done("true_moon_story_buff") {
        v.extend([(CR, 0.1), (DEFP, 0.2), (ER, 0.2), (EM, 60.0), (HPP, 0.2), (ATKP, 0.2), (CD, 0.2)]);
    }
    stat_v(s, i, "traveler-story-quest-buffs", -1, sv(&v));
}

/// `Init` for whichever element `ele` is: energy, constellation order and the kit itself.
pub fn build(s: &mut Sim, i: usize, ele: &str) {
    register_story(s, i);
    let c = &mut s.chars[i];
    c.normal_hit_num = 5;
    c.particle_delay = 100;
    let (energy, skill_con, burst_con, kit): (f64, i32, i32, Box<dyn CharacterKit>) = match ele {
        "anemo" => (60.0, 5, 3, Box::<anemo::Kit>::default()),
        "geo" => (60.0, 5, 3, Box::<geo::Kit>::default()),
        "electro" => (80.0, 5, 3, Box::<electro::Kit>::default()),
        "cryo" => (60.0, 5, 3, Box::<cryo::Kit>::default()),
        "pyro" => (70.0, 3, 5, Box::<pyro::Kit>::default()),
        "dendro" => (80.0, 3, 5, Box::<dendro::Kit>::default()),
        _ => (80.0, 3, 5, Box::new(hydro::Kit)),
    };
    (c.energy_max, c.skill_con, c.burst_con) = (energy, skill_con, burst_con);
    c.kit = Some(kit);
}
