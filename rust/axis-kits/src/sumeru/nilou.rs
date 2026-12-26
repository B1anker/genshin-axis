use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_data::talents::nilou as T;

use crate::kit::*;

const PIROUETTE: &str = "pirouette";
const LUNAR_PRAYER: &str = "lunarprayer";
const TRANQUILITY_AURA: &str = "tranquilityaura";
const SKILL_STEP: &str = "dancestep";
const SKILL_HITMARK: i32 = 16;
// Estimated from dance hits, including pickups after swapping out.
const DANCE_PARTICLE_DELAY: i32 = 68;
const DELAY_DANCE: i32 = 30;
const DELAY_STEPS: i32 = 40;
const SKILL_CD: i32 = 18 * 60;
// Measured reaction-to-damage median over 88 Bountiful Cores: 52.2f.
// Spawn already takes 30f, and damage resolves one frame after expiry.
const BOUNTIFUL_CORE_DURATION: i32 = 21;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(12, 24);
    t[0][ATTACK] = 20;
    t[1] = init_normal_cancel_slice(9, 27);
    t[1][ATTACK] = 21;
    t[2] = init_normal_cancel_slice(17, 58);
    t
};
const ATTACK_HITMARKS: [i32; 3] = [12, 9, 17];
const ATTACK_HITLAG: [f64; 3] = [0.03, 0.03, 0.06];
const ATTACK_OFFSETS: [f64; 3] = [0.0, 0.5, 0.5];
const ATTACK_HITBOXES: [[f64; 2]; 3] = [[1.5, 2.2], [1.5, 0.0], [2.1, 0.0]];

const SWORD_DANCE_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(14, 20);
    t[0][ATTACK] = 18;
    t[1] = init_normal_cancel_slice(12, 23);
    t[2] = init_normal_cancel_slice(35, 60);
    t[2][ATTACK] = 55;
    t
};
const SWORD_DANCE_HITMARKS: [i32; 3] = [14, 12, 35];
const SWORD_DANCE_HITBOXES: [[f64; 2]; 3] = [[1.75, 2.2], [1.8, 0.0], [2.0, 0.0]];
const SWORD_DANCE_OFFSETS: [f64; 3] = [0.0, 0.5, 0.0];

const WHIRLING_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_abil_slice(33);
    t[0][ATTACK] = 27;
    t[0][SKILL] = 27;
    t[0][DASH] = 26;
    t[0][JUMP] = 27;
    t[0][SWAP] = 31;
    t[1] = init_abil_slice(62);
    t[1][ATTACK] = 40;
    t[1][SKILL] = 32;
    t[1][BURST] = 40;
    t[1][DASH] = 36;
    t[1][JUMP] = 37;
    t[2] = init_abil_slice(63);
    t[2][DASH] = 57;
    t[2][JUMP] = 57;
    t[2][SWAP] = 61;
    t
};
const WHIRLING_HITMARKS: [i32; 3] = [21, 29, 43];
const WHIRLING_HITBOXES: [[f64; 2]; 3] = [[2.7, 0.0], [2.7, 0.0], [2.7, 5.2]];
const WHIRLING_OFFSETS: [[f64; 2]; 3] = [[0.0, 0.3], [0.0, 0.6], [0.2, -2.0]];

const CHARGE_HITMARKS: [i32; 2] = [26, 27];

fn initial_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, "nilou-initial-particle-icd") {
            return;
        }
        sim.add_status(idx, "nilou-initial-particle-icd", 6, true);
        let mut count = 1.0;
        if sim.rng.float64() < 0.5 {
            count = 2.0;
        }
        let delay = sim.chars[idx].skill_particle_delay(DANCE_PARTICLE_DELAY);
        sim.queue_particle("nilou", count, Element::Hydro, delay);
    }))
}

fn pirouette_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, "nilou-pirouette-particle-icd") {
            return;
        }
        sim.add_status(idx, "nilou-pirouette-particle-icd", 6, true);
        let delay = sim.chars[idx].skill_particle_delay(DANCE_PARTICLE_DELAY);
        sim.queue_particle("nilou", 1.0, Element::Hydro, delay);
    }))
}

fn set_step(sim: &mut Sim, idx: usize, s: i32) {
    sim.chars[idx].tags.insert(SKILL_STEP.to_string(), s);
}

fn get_step(sim: &Sim, idx: usize) -> i32 {
    sim.chars[idx].tags.get(SKILL_STEP).copied().unwrap_or(0)
}

fn advance_step(sim: &mut Sim, idx: usize) {
    let mut s = get_step(sim, idx) + 1;
    if s == 3 {
        s = 0;
    }
    set_step(sim, idx, s);
}

fn nilou_a4_update(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "a4_src") != src {
        return;
    }
    if !sim.mod_active(idx, "nilou-a4") {
        return;
    }
    let max_hp = sim.char_max_hp(idx);
    let bonus = ((max_hp - 30000.0) * 0.001 * 0.09).clamp(0.0, 4.0);
    sim.set_var(idx, "a4_bonus", bonus);
    sim.queue_char_task(idx, Box::new(move |sim| nilou_a4_update(sim, idx, src)), 30);
}

fn nilou_a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    for ci in 0..sim.chars.len() {
        let amount: ReactFn = Box::new(move |sim, _actor, ai| {
            if ai.attack_tag != tag::BLOOM || ai.icd_tag != icd_tag::BOUNTIFUL_CORE_DAMAGE {
                return 0.0;
            }
            sim.var(idx, "a4_bonus")
        });
        sim.add_react_bonus_mod(ci, "nilou-a4", 30 * 60, true, amount);
    }
    let src = sim.f;
    sim.set_var(idx, "a4_src", src as f64);
    sim.queue_char_task(idx, Box::new(move |sim| nilou_a4_update(sim, idx, src)), 30);
}

fn nilou_a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 || sim.ivar(idx, "only_bloom_team") == 0 {
        return;
    }
    for ci in 0..sim.chars.len() {
        sim.add_status(ci, "nilou-a1", 30 * 60, true);
    }
    nilou_a4(sim, idx);
}

fn finish_dance(sim: &mut Sim, idx: usize, dance: bool) {
    nilou_a1(sim, idx);
    sim.delete_mod(idx, PIROUETTE);
    if dance {
        sim.add_status(idx, LUNAR_PRAYER, 8 * 60, true);
    } else {
        let mut dur = 12 * 60;
        if sim.chars[idx].cons >= 1 {
            dur += 6 * 60;
        }
        sim.add_status(idx, TRANQUILITY_AURA, dur, true);
        let src = sim.f;
        sim.set_var(idx, "aura_src", src as f64);
        tranquility_aura(sim, idx, src, 0);
    }
}

fn tranquility_aura(sim: &mut Sim, idx: usize, src: i32, pulse: i32) {
    if sim.ivar(idx, "aura_src") != src {
        return;
    }
    if !sim.mod_active(idx, TRANQUILITY_AURA) {
        return;
    }
    let mut ai = AttackInfo::new(idx, "Tranquility Aura", tag::NONE, Element::Hydro);
    ai.icd_tag = icd_tag::NILOU_TRANQUILITY_AURA;
    ai.icd_group = icd_group::NILOU;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    let ap = sim.pat_circle_on_player(None, 2.5);
    sim.queue_attack(ai, ap, -1, 1, Vec::new());
    // Six pulses span about 179 frames across the recorded dance cycles.
    // Rounding each interval to 30 drops the final pulse before expiry,
    // which also changes the shared Hydro ICD on the next cast.
    let offset = |n| (179 * n + 3) / 6;
    sim.queue_char_task(
        idx,
        Box::new(move |sim| tranquility_aura(sim, idx, src, pulse + 1)),
        offset(pulse + 1) - offset(pulse),
    );
}

fn sword_dance(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> ActionInfo {
    let s = get_step(sim, idx) as usize;
    let talent = char_talent(sim, idx, 1);
    let mut travel = 0;
    let abil = if s == 2 {
        travel = *params.get("travel").unwrap_or(&0);
        "Luminous Illusion".to_string()
    } else {
        format!("Sword Dance {s}")
    };
    let mut ai = AttackInfo::new(idx, &abil, tag::ELEMENTAL_ART, Element::Hydro);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = if s == 2 {
        StrikeType::Pierce
    } else {
        StrikeType::Slash
    };
    ai.durability = 25.0;
    ai.flat_dmg = T::SWORDDANCE[s][talent] * sim.char_max_hp(idx);
    let off = Point::new(0.0, SWORD_DANCE_OFFSETS[s]);
    let ap = if s == 2 {
        sim.pat_circle_player_to_primary(SWORD_DANCE_HITBOXES[s][0])
    } else if s == 0 {
        sim.pat_box_on_player(
            Some(off),
            SWORD_DANCE_HITBOXES[s][0],
            SWORD_DANCE_HITBOXES[s][1],
        )
    } else {
        sim.pat_circle_on_player(Some(off), SWORD_DANCE_HITBOXES[s][0])
    };
    let mut cbs = Vec::new();
    if sim.mod_active(idx, PIROUETTE) {
        cbs.push(pirouette_particle_cb(idx));
    }
    let hm = SWORD_DANCE_HITMARKS[s] + travel;
    c4_cb(sim, idx, &mut cbs);
    sim.queue_attack(ai, ap, hm, hm, cbs);
    advance_step(sim, idx);
    normal_attack_info(sim, idx, &SWORD_DANCE_FRAMES, s, SWORD_DANCE_HITMARKS[s])
}

fn whirling_steps(sim: &mut Sim, idx: usize) -> ActionInfo {
    let s = get_step(sim, idx) as usize;
    let talent = char_talent(sim, idx, 1);
    let abil = if s == 2 {
        "Water Wheel".to_string()
    } else {
        format!("Whirling Steps {s}")
    };
    let mut ai = AttackInfo::new(idx, &abil, tag::ELEMENTAL_ART, Element::Hydro);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 25.0;
    ai.flat_dmg = T::WHIRLINGSTEPS[s][talent] * sim.char_max_hp(idx);
    let off = Point::new(WHIRLING_OFFSETS[s][0], WHIRLING_OFFSETS[s][1]);
    let ap = if s == 2 {
        sim.pat_box_on_player(Some(off), WHIRLING_HITBOXES[s][0], WHIRLING_HITBOXES[s][1])
    } else {
        sim.pat_circle_on_player(Some(off), WHIRLING_HITBOXES[s][0])
    };
    let mut cbs = Vec::new();
    if sim.mod_active(idx, PIROUETTE) {
        cbs.push(pirouette_particle_cb(idx));
    }
    let hm = WHIRLING_HITMARKS[s];
    c4_cb(sim, idx, &mut cbs);
    sim.queue_attack(ai, ap, hm, hm, cbs);
    advance_step(sim, idx);
    let mut fr = WHIRLING_FRAMES[s];
    let can_queue_after = if s == 1 { fr[SKILL] } else { fr[DASH] };
    let _ = &mut fr;
    ActionInfo::abil(fr, can_queue_after, AnimState::Skill)
}

/// C4 runs before the particle callback.
fn c4_cb(sim: &Sim, idx: usize, cbs: &mut Vec<AttackCallback>) {
    if sim.chars[idx].cons < 4 || get_step(sim, idx) != 2 || !on(sim, idx, PIROUETTE) {
        return;
    }
    let done = var(false);
    let cb = on_enemy_cb(move |s| {
        if !done.replace(true) {
            energy(s, idx, "nilou-c4", 15.0);
            atk(s, idx, "nilou-c4", 8 * 60, &[tag::ELEMENTAL_BURST], &[(DMG_P, 0.5)]);
        }
    });
    cbs.insert(0, cb);
}

fn c2(sim: &mut Sim) {
    on_any_dmg(sim, "nilou-c2", |s, h| {
        if h.dmg == 0.0 || !on(s, h.actor, "nilou-a1") {
            return;
        }
        if h.ele == Element::Hydro {
            s.add_enemy_resist_mod(h.enemy, "nilou-c2-hydro", Element::Hydro, -0.35, 600, true);
        } else if h.is(&[tag::BLOOM, tag::DIRECT_LUNAR_BLOOM]) {
            s.add_enemy_resist_mod(h.enemy, "nilou-c2-dendro", Element::Dendro, -0.35, 600, true);
        }
    });
}

fn c6(sim: &mut Sim, idx: usize) {
    stat_extra(sim, idx, "nilou-c6-cr", -1, CR, move |s| (s.char_max_hp(idx) * 0.001 * 0.006).min(0.3));
    stat_extra(sim, idx, "nilou-c6-cd", -1, CD, move |s| (s.char_max_hp(idx) * 0.001 * 0.012).min(0.6));
    later(sim, idx, 60, move |s| c6(s, idx));
}

fn pirouette(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>, dance: bool) -> ActionInfo {
    let info = if dance {
        sword_dance(sim, idx, params)
    } else {
        whirling_steps(sim, idx)
    };
    if get_step(sim, idx) == 0 {
        let delay = if dance { DELAY_DANCE } else { DELAY_STEPS };
        sim.queue_char_task(
            idx,
            Box::new(move |sim| finish_dance(sim, idx, dance)),
            delay,
        );
    }
    info
}

fn lingering_aeon_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let Some(e) = sim.enemies.iter().position(|en| en.key == cb.target_key) else {
            return;
        };
        sim.add_enemy_status(e, "lingeringaeon", 121, false);
        let key = sim.enemies[e].key;
        sim.queue_enemy_task(
            e,
            Box::new(move |sim| {
                let talent = char_talent(sim, idx, 2);
                let mut ai =
                    AttackInfo::new(idx, "Lingering Aeon", tag::ELEMENTAL_BURST, Element::Hydro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.flat_dmg = sim.char_max_hp(idx) * T::BURSTAEON[talent];
                let ap = AttackPattern::single_target(key);
                sim.queue_attack(ai, ap, 0, 0, Vec::new());
            }),
            121,
        );
    }))
}

pub fn init(sim: &mut Sim, idx: usize) {
    let cons = sim.chars[idx].cons;
    if cons >= 1 {
        atk_fn(sim, idx, "nilou-c1", -1, |_, ai, _| (ai.abil == "Luminous Illusion").then(|| sv(&[(DMG_P, 0.65)])));
    }
    if cons >= 2 {
        c2(sim);
    }
    if cons >= 6 {
        c6(sim, idx);
    }
    let mut dendro = 0;
    let mut hydro = 0;
    for c in sim.chars.iter() {
        match c.element {
            Element::Dendro => dendro += 1,
            Element::Hydro => hydro += 1,
            _ => {}
        }
    }
    let only = dendro > 0 && hydro + dendro == sim.chars.len();
    sim.set_var(idx, "only_bloom_team", if only { 1.0 } else { 0.0 });
    sim.set_var(idx, "a4_bonus", 0.0);
    sim.set_var(idx, "a4_src", -1.0);
    if only && sim.chars[idx].ascension >= 1 {
        sim.subscribe(EV_DENDRO_CORE, "nilou-a1-cores", move |sim, ev| {
            let (g, actor) = match ev {
                Event::DendroCore { gadget, actor } => (*gadget, *actor),
                _ => return,
            };
            if actor >= sim.chars.len() || !sim.mod_active(actor, "nilou-a1") {
                return;
            }
            if let Some(gd) = sim.gadgets.get_mut(g) {
                if gd.kind == 1 {
                    gd.bountiful = true;
                    gd.duration = BOUNTIFUL_CORE_DURATION;
                }
            }
        });
        sim.subscribe(EV_PLAYER_HIT, "nilou-a1", move |sim, ev| {
            let (target, element) = match ev {
                Event::PlayerHit {
                    target, element, ..
                } => (*target, *element),
                _ => return,
            };
            if target >= sim.chars.len() || !sim.mod_active(target, "nilou-a1") {
                return;
            }
            if element != Element::Dendro {
                return;
            }
            for ci in 0..sim.chars.len() {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[EM] = 100.0;
                    Some(st)
                });
                sim.add_stat_mod(ci, "nilou-a1-em", 10 * 60, true, EM, false, amount, None);
            }
        });
    }
    sim.subscribe(EV_CHARACTER_SWAP, "nilou-exit", move |sim, _ev| {
        sim.delete_mod(idx, PIROUETTE);
        sim.delete_mod(idx, LUNAR_PRAYER);
        set_step(sim, idx, 0);
    });
}

fn normal(sim: &mut Sim, idx: usize) -> ActionInfo {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 25.0;
    ai.mult = T::AUTO[n][talent];
    ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;
    let off = Point::new(0.0, ATTACK_OFFSETS[n]);
    let ap = if n == 0 {
        sim.pat_box_on_player(Some(off), ATTACK_HITBOXES[n][0], ATTACK_HITBOXES[n][1])
    } else {
        sim.pat_circle_on_player(Some(off), ATTACK_HITBOXES[n][0])
    };
    let hm = ATTACK_HITMARKS[n];
    sim.queue_attack(ai, ap, hm, hm, Vec::new());
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
    advance_normal(sim, idx);
    info
}

fn charge(sim: &mut Sim, idx: usize) -> ActionInfo {
    let talent = char_talent(sim, idx, 0);
    for i in 0..2 {
        let mut ai = AttackInfo::new(idx, &format!("Charge {i}"), tag::EXTRA, Element::Physical);
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Slash;
        ai.durability = 25.0;
        ai.mult = T::CHARGE[i][talent];
        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.5)), 2.3);
        let hm = CHARGE_HITMARKS[i];
        sim.queue_attack(ai, ap, hm, hm, Vec::new());
    }
    let mut fr = init_abil_slice(43);
    fr[ATTACK] = 42;
    fr[DASH] = 27;
    fr[JUMP] = 27;
    fr[SWAP] = 27;
    ActionInfo::abil(fr, 27, AnimState::ChargeAttack)
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => {
            if sim.mod_active(idx, PIROUETTE) {
                return Ok(pirouette(sim, idx, params, true));
            }
            if sim.mod_active(idx, LUNAR_PRAYER) {
                return Ok(sword_dance(sim, idx, params));
            }
            Ok(normal(sim, idx))
        }
        Action::Charge => Ok(charge(sim, idx)),
        Action::Skill => {
            if sim.mod_active(idx, PIROUETTE) {
                return Ok(pirouette(sim, idx, params, false));
            }
            let talent = char_talent(sim, idx, 1);
            let mut ai = AttackInfo::new(
                idx,
                "Dance of Haftkarsvar",
                tag::ELEMENTAL_ART,
                Element::Hydro,
            );
            ai.icd_tag = icd_tag::ELEMENTAL_ART;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Default;
            ai.durability = 25.0;
            ai.flat_dmg = T::SKILL[talent] * sim.char_max_hp(idx);
            let ap = sim.pat_circle_on_player(None, 2.5);
            sim.queue_attack(
                ai,
                ap,
                SKILL_HITMARK,
                SKILL_HITMARK,
                vec![initial_particle_cb(idx)],
            );
            set_step(sim, idx, 0);
            sim.add_status(idx, PIROUETTE, 10 * 60, true);
            sim.set_cd(idx, Action::Skill, SKILL_CD);
            let mut fr = init_abil_slice(22);
            fr[ATTACK] = 19;
            fr[SKILL] = 19;
            fr[DASH] = 17;
            fr[JUMP] = 17;
            fr[SWAP] = 21;
            Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Skill))
        }
        Action::Burst => {
            let talent = char_talent(sim, idx, 2);
            let mut ai = AttackInfo::new(
                idx,
                "Dance of Abzendegi: Distant Dreams, Listening Spring",
                tag::ELEMENTAL_BURST,
                Element::Hydro,
            );
            ai.icd_tag = icd_tag::NONE;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Slash;
            ai.durability = 25.0;
            ai.flat_dmg = sim.char_max_hp(idx) * T::BURST[talent];
            let ap = sim.pat_circle_on_player(None, 3.0);
            sim.queue_attack(ai, ap, 91, 91, vec![lingering_aeon_cb(idx)]);
            sim.consume_energy(idx, 4);
            sim.set_cd(idx, Action::Burst, 18 * 60);
            let mut fr = init_abil_slice(110);
            fr[ATTACK] = 108;
            fr[SKILL] = 108;
            fr[JUMP] = 109;
            fr[SWAP] = 107;
            Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
        }
        other => make_ability(other),
    }
}

pub fn action_ready(
    sim: &Sim,
    idx: usize,
    action: Action,
    _params: &HashMap<String, i32>,
) -> Option<(bool, Failure)> {
    if action == Action::Skill && sim.mod_active(idx, PIROUETTE) {
        return Some((true, Failure::NoFailure));
    }
    None
}
