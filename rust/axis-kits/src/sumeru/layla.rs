use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::layla as T;
use axis_gcsl::attr::*;

use crate::kit::*;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(13, 33);
    t[0][ATTACK] = 19;
    t[0][CHARGE] = 31;
    t[1] = init_normal_cancel_slice(12, 50);
    t[1][ATTACK] = 36;
    t[1][CHARGE] = 37;
    t[2] = init_normal_cancel_slice(31, 74);
    t[2][ATTACK] = 65;
    t
};
const ATTACK_HITMARKS: [i32; 3] = [13, 12, 31];
const ATTACK_OFFSETS: [f64; 3] = [0.5, -0.6, 0.0];
const ATTACK_HITLAG_HALT: [f64; 3] = [0.03, 0.03, 0.06];
const CHARGE_HITMARKS: [i32; 2] = [16, 27];
const STARS_TRAVEL: [i32; 4] = [35, 33, 30, 28];

#[derive(Clone, Copy)]
enum NightStarIcd {
    Skill,
    Burst,
}

pub fn init(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "layla-stars", 0.0);
    sim.set_var(idx, "layla-shooting", 0.0);
    sim.set_var(idx, "layla-star-tick-src", -1.0);
    sim.set_var(idx, "layla-shoot-src", -1.0);
    sim.set_var(idx, "layla-particle-switch", 0.0);
    sim.set_var(idx, "layla-a1-stacks", 0.0);
    if sim.chars[idx].cons >= 4 {
        sim.subscribe_enemy_hit("layla-c4", move |sim, _, ae| {
            let actor = ae.info.actor_index;
            if ae.info.attack_tag != tag::NORMAL && ae.info.attack_tag != tag::EXTRA || !on(sim, actor, "layla-c4") {
                return;
            }
            ae.info.flat_dmg += 0.05 * sim.char_max_hp(idx);
            later(sim, idx, 3, move |sim| {
                sim.delete_mod(actor, "layla-c4");
            });
        });
    }
    if sim.chars[idx].cons >= 6 {
        atk_fn(sim, idx, "layla-c6", -1, |_, ai, _| {
            (ai.attack_tag == tag::ELEMENTAL_BURST || ai.abil == "Shooting Star").then(|| sv(&[(DMG_P, 0.4)]))
        });
    }
    sim.subscribe(
        EV_SKILL,
        &format!("layla-stars-skill-{idx}"),
        move |sim, _ev| {
            if shield_active(sim, idx) {
                add_night_stars(sim, idx, 2, NightStarIcd::Skill);
            }
        },
    );
    sim.subscribe(
        EV_SHIELD_BREAK,
        &format!("layla-shield-break-{idx}"),
        move |sim, ev| {
            if let Event::ShieldBreak { typ } = ev {
                if *typ == shield_type::LAYLA_SKILL {
                    if sim.ivar(idx, "layla-shooting") == 0 {
                        sim.set_var(idx, "layla-stars", 0.0);
                    }
                    sim.set_var(idx, "layla-a1-stacks", 0.0);
                    sim.shield_bonus_mods.retain(|m| m.key != "layla-a1");
                }
            }
        },
    );
}

fn shield_active(sim: &Sim, _idx: usize) -> bool {
    sim.shield_of_type(shield_type::LAYLA_SKILL)
        .map(|s| s.expiry > sim.f && s.hp > 0.0)
        .unwrap_or(false)
}

fn refresh_a1_shield_mod(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    if sim.shield_of_type(shield_type::LAYLA_SKILL).is_none() {
        sim.shield_bonus_mods.retain(|m| m.key != "layla-a1");
        return;
    }
    let val = sim.ivar(idx, "layla-a1-stacks") as f64 * 0.06;
    sim.add_shield_bonus_mod("layla-a1", -1, Box::new(move || (val, false)));
}

fn create_or_refresh_shield(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 1);
    if sim.shield_of_type(shield_type::LAYLA_SKILL).is_some() {
        if let Some(sh) = sim
            .shields
            .iter_mut()
            .find(|s| s.typ == shield_type::LAYLA_SKILL)
        {
            sh.expiry = sim.f + 12 * 60;
        }
    } else {
        let mut strength = T::SHIELDBASE[talent] + T::SHIELDPER[talent] * sim.char_max_hp(idx);
        if sim.chars[idx].cons >= 1 {
            strength *= 1.2;
        }
        sim.add_typed_shield(Shield {
            key: "Curtain of Slumber (Shield)".to_string(),
            target: -1,
            owner: idx,
            typ: shield_type::LAYLA_SKILL,
            hp: strength,
            expiry: sim.f + 12 * 60,
            ele: Element::Cryo,
            em_bonus: 0.0,
        });
    }
    refresh_a1_shield_mod(sim, idx);
}

fn closest_enemy_point_circle(sim: &Sim, center: Point, radius: f64) -> Option<usize> {
    let mut best: Option<(usize, f64)> = None;
    for (i, e) in sim.enemies.iter().enumerate() {
        if !e.alive {
            continue;
        }
        let d2 = e.pos.sub(center).mag_sq();
        if d2 > radius * radius {
            continue;
        }
        if best.map(|(_, bd)| d2 < bd).unwrap_or(true) {
            best = Some((i, d2));
        }
    }
    best.map(|(i, _)| i)
}

fn make_particle_cb(sim: &mut Sim, idx: usize) -> AttackCallback {
    let sw = sim.ivar(idx, "layla-particle-switch");
    sim.set_var(
        idx,
        "layla-particle-switch",
        if sw == 0 { 1.0 } else { 0.0 },
    );
    let key = if sw == 0 {
        "layla-particle-icd-1"
    } else {
        "layla-particle-icd-2"
    };
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, key) {
            return;
        }
        sim.add_status(idx, key, 210, false);
        let mut count = 1.0;
        if sim.rng.float64() < 0.33 {
            count = 2.0;
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("layla", count, Element::Cryo, delay);
    }))
}

fn add_night_stars(sim: &mut Sim, idx: usize, count: i32, icd: NightStarIcd) {
    if sim.ivar(idx, "layla-shooting") > 0 {
        return;
    }
    match icd {
        NightStarIcd::Skill => {
            if sim.mod_active(idx, "nightstar-skill-icd") {
                return;
            }
            sim.add_status(idx, "nightstar-skill-icd", 18, false);
        }
        NightStarIcd::Burst => {
            if sim.mod_active(idx, "nightstar-burst-icd") {
                return;
            }
            sim.add_status(idx, "nightstar-burst-icd", 30, false);
        }
    }
    let stacks = (sim.ivar(idx, "layla-a1-stacks") + 1).min(4);
    sim.set_var(idx, "layla-a1-stacks", stacks as f64);
    let cur = sim.ivar(idx, "layla-stars");
    let stars = (count + cur).min(4);
    sim.set_var(idx, "layla-stars", stars as f64);
    refresh_a1_shield_mod(sim, idx);
    if stars == 4 && sim.ivar(idx, "layla-shooting") == 0 {
        sim.set_var(idx, "layla-shooting", 1.0);
        let src = sim.f;
        sim.set_var(idx, "layla-shoot-src", src as f64);
        let pcb = make_particle_cb(sim, idx);
        sim.add_task(
            Box::new(move |sim: &mut Sim| {
                shoot_stars(sim, idx, src, None, pcb.clone());
            }),
            6,
        );
    }
}

fn queue_star_attack(
    sim: &mut Sim,
    idx: usize,
    mut ai: AttackInfo,
    pat: AttackPattern,
    travel: i32,
    callbacks: Vec<AttackCallback>,
) {
    let source_frame = sim.f;
    let snap = sim.make_snapshot(idx, &mut ai);
    let ae = AttackEvent {
        info: ai,
        pattern: pat,
        snapshot: snap,
        source_frame,
        callbacks,
        reacted: false,
        trace_reactions: Vec::new(),
        attack_sequence: 0,
        attack_id: 0,
        special_reaction: None,
    };
    sim.add_task(
        Box::new(move |sim: &mut Sim| {
            sim.queue_dmg(ae, 0);
        }),
        travel,
    );
}

fn shoot_stars(sim: &mut Sim, idx: usize, src: i32, last: Option<usize>, pcb: AttackCallback) {
    if sim.ivar(idx, "layla-shoot-src") != src {
        return;
    }
    if sim.ivar(idx, "layla-shooting") == 0 {
        return;
    }
    let center = sim.player_pos;
    let found = closest_enemy_point_circle(sim, center, 10.0);
    if last.is_none() {
        match found {
            None => {
                let pcb2 = pcb.clone();
                sim.add_task(
                    Box::new(move |sim: &mut Sim| shoot_stars(sim, idx, src, None, pcb2.clone())),
                    6,
                );
                return;
            }
            Some(e) => {
                let pcb2 = pcb.clone();
                sim.add_task(
                    Box::new(move |sim: &mut Sim| {
                        shoot_stars(sim, idx, src, Some(e), pcb2.clone())
                    }),
                    30,
                );
                return;
            }
        }
    }
    let enemy = match found {
        Some(e) => e,
        None => last.unwrap(),
    };
    let stars = sim.ivar(idx, "layla-stars");
    if stars == 4 && sim.chars[idx].cons >= 4 {
        for c in all(sim) {
            st(sim, c, "layla-c4", 180);
        }
    }
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Shooting Star", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::LAYLA;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::STARDMG[talent];
    if sim.chars[idx].ascension >= 4 {
        ai.flat_dmg = 0.015 * sim.char_max_hp(idx);
    }
    let enemy_pos = sim.enemies[enemy].pos;
    let dir = calc_direction(sim.player_pos, enemy_pos);
    let pat = AttackPattern::new_circle(enemy_pos, 0.8, dir, 360.0);
    let travel = STARS_TRAVEL[4 - stars as usize];
    let mut cbs = Vec::new();
    if sim.chars[idx].cons >= 2 {
        let done = var(false);
        cbs.push(Rc::new(RefCell::new(move |sim: &mut Sim, _: &AttackCB| {
            if !done.replace(true) {
                sim.add_energy(idx, "layla-c2", 1.0);
            }
        })) as AttackCallback);
    }
    cbs.push(pcb.clone());
    queue_star_attack(sim, idx, ai, pat, travel, cbs);

    let stars = stars - 1;
    sim.set_var(idx, "layla-stars", stars as f64);
    if stars != 0 {
        let pcb2 = pcb.clone();
        sim.add_task(
            Box::new(move |sim: &mut Sim| shoot_stars(sim, idx, src, Some(enemy), pcb2.clone())),
            27,
        );
        return;
    }
    sim.set_var(idx, "layla-shooting", 0.0);
    let src2 = sim.f;
    sim.set_var(idx, "layla-star-tick-src", src2 as f64);
    tick_night_star(sim, idx, src2, false);
}

fn tick_night_star(sim: &mut Sim, idx: usize, src: i32, star: bool) {
    if sim.ivar(idx, "layla-star-tick-src") != src {
        return;
    }
    if !shield_active(sim, idx) {
        return;
    }
    if star {
        add_night_stars(sim, idx, 1, NightStarIcd::Skill);
    }
    sim.queue_char_task(
        idx,
        Box::new(move |sim: &mut Sim| tick_night_star(sim, idx, src, true)),
        if sim.chars[idx].cons >= 6 { 72 } else { 90 },
    );
}

fn attack(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    let hm = ATTACK_HITMARKS[n];
    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 25.0;
    ai.mult = T::AUTO[n][talent];
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = ATTACK_HITLAG_HALT[n] * 60.0;
    ai.can_be_defense_halted = true;
    let offset = Point::new(0.0, ATTACK_OFFSETS[n]);
    let ap = match n {
        0 => sim.pat_circle_on_player(Some(offset), 1.5),
        1 => sim.pat_box_on_player(Some(offset), 2.2, 3.0),
        _ => sim.pat_box_on_player(Some(offset), 3.0, 4.5),
    };
    sim.queue_attack(ai, ap, hm, hm, Vec::new());
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
    advance_normal(sim, idx);
    Ok(info)
}

fn charge(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 0);
    for (i, &hm) in CHARGE_HITMARKS.iter().enumerate() {
        let mut ai = AttackInfo::new(idx, &format!("Charge {i}"), tag::EXTRA, Element::Physical);
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Slash;
        ai.durability = 25.0;
        ai.mult = T::CHARGE[i][talent];
        if i == 1 {
            ai.hitlag_factor = 0.01;
            ai.hitlag_halt_frames = 0.06 * 60.0;
            ai.can_be_defense_halted = true;
        }
        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.3)), 2.8);
        sim.queue_attack(ai, ap, hm, hm, Vec::new());
    }
    let mut fr = init_abil_slice(49);
    fr[SKILL] = 34;
    fr[BURST] = 34;
    fr[DASH] = 27;
    fr[JUMP] = 27;
    fr[SWAP] = 29;
    Ok(ActionInfo::abil(fr, 27, AnimState::ChargeAttack))
}

fn skill(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Nights of Formal Focus",
        tag::ELEMENTAL_ART,
        Element::Cryo,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILL[talent];
    let ap = sim.pat_circle_on_player(None, 2.5);
    sim.queue_attack(ai, ap, 0, 32, Vec::new());

    sim.queue_char_task(
        idx,
        Box::new(move |sim: &mut Sim| {
            create_or_refresh_shield(sim, idx);
            sim.apply_self_infusion(Element::Cryo, 25.0, 6);
            let src = sim.f;
            sim.set_var(idx, "layla-star-tick-src", src as f64);
            tick_night_star(sim, idx, src, false);
        }),
        19,
    );
    sim.set_cd_with_delay(idx, Action::Skill, 12 * 60, 19);

    let mut fr = init_abil_slice(43);
    fr[ATTACK] = 41;
    fr[SKILL] = 42;
    fr[WALK] = 42;
    fr[SWAP] = 41;
    Ok(ActionInfo::abil(fr, 41, AnimState::Skill))
}

fn burst(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 2);
    let travel = *params.get("travel").unwrap_or(&22);
    let mut ai = AttackInfo::new(idx, "Starlight Slug", tag::ELEMENTAL_BURST, Element::Cryo);
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.flat_dmg = T::BURST[talent] * sim.char_max_hp(idx);
    sim.add_core_status("laylaburst", 12 * 60 + 36);

    let burst_center = calc_offset_point(sim.player_pos, Point::new(0.0, 1.0), sim.player_dir);
    let mut delay = 36;
    while delay < 12 * 60 + 36 {
        let ai_tpl = ai.clone();
        sim.add_task(
            Box::new(move |sim: &mut Sim| {
                let enemy = match closest_enemy_point_circle(sim, burst_center, 12.0) {
                    Some(e) => e,
                    None => return,
                };
                let done = Rc::new(Cell::new(false));
                let cb: AttackCallback =
                    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
                        if done.get() {
                            return;
                        }
                        done.set(true);
                        if shield_active(sim, idx) {
                            add_night_stars(sim, idx, 1, NightStarIcd::Burst);
                        }
                    }));
                let enemy_pos = sim.enemies[enemy].pos;
                let dir = calc_direction(sim.player_pos, enemy_pos);
                let pat = AttackPattern::new_circle(enemy_pos, 1.5, dir, 360.0);
                sim.queue_attack(ai_tpl.clone(), pat, 56, 56 + travel, vec![cb]);
            }),
            delay,
        );
        delay += 90;
    }

    sim.set_cd(idx, Action::Burst, 12 * 60);
    sim.consume_energy(idx, 6);

    let mut fr = init_abil_slice(79);
    fr[ATTACK] = 65;
    fr[SKILL] = 66;
    fr[DASH] = 67;
    fr[JUMP] = 66;
    fr[SWAP] = 65;
    Ok(ActionInfo::abil(fr, 65, AnimState::Burst))
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => attack(sim, idx),
        Action::Charge => charge(sim, idx),
        Action::Skill => skill(sim, idx),
        Action::Burst => burst(sim, idx, params),
        other => make_ability(other),
    }
}
