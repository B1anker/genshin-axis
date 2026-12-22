use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::alhaitham as T;
use axis_gcsl::attr::*;

use super::particle_cb;
use crate::kit::*;

const MIRROR_INTERVAL: i32 = 233;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(11, 29);
    t[0][ATTACK] = 15;
    t[0][CHARGE] = 23;
    t[1] = init_normal_cancel_slice(13, 31);
    t[1][ATTACK] = 22;
    t[1][CHARGE] = 25;
    t[2] = init_normal_cancel_slice(29, 55);
    t[2][ATTACK] = 44;
    t[2][CHARGE] = 45;
    t[3] = init_normal_cancel_slice(21, 51);
    t[3][ATTACK] = 30;
    t[3][CHARGE] = 37;
    t[4] = init_normal_cancel_slice(35, 90);
    t[4][ATTACK] = 67;
    t
};

const ATTACK_HITMARKS: [&[i32]; 5] = [&[11], &[13], &[15, 29], &[21], &[35]];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.02], &[0.02], &[0.0, 0.02], &[0.0], &[0.02]];
const ATTACK_DEFHALT: [&[bool]; 5] = [&[true], &[true], &[false, true], &[false], &[true]];

fn set_mirrors(sim: &mut Sim, idx: usize, count: i32) {
    sim.set_var(idx, "mirrors", count as f64);
}

fn snapshot(sim: &Sim, idx: usize, ai: &mut AttackInfo) {
    if sim.ivar(idx, "mirrors") > 0
        && matches!(ai.attack_tag, tag::NORMAL | tag::PLUNGE | tag::EXTRA)
    {
        ai.element = Element::Dendro;
    }
}

fn mirror_loss(sim: &mut Sim, idx: usize, src: i32, consumed: i32) {
    if consumed <= 0 {
        return;
    }
    if sim.ivar(idx, "last_infusion_src") != src {
        return;
    }
    let count = sim.ivar(idx, "mirrors");
    if count == 0 {
        return;
    }
    let new_count = (count - consumed).max(0);
    set_mirrors(sim, idx, new_count);
    if new_count > 0 {
        sim.add_task(
            Box::new(move |sim| mirror_loss(sim, idx, src, 1)),
            MIRROR_INTERVAL,
        );
    }
}

fn mirror_gain(sim: &mut Sim, idx: usize, generated: i32) {
    if generated == 0 {
        return;
    }
    if sim.ivar(idx, "mirrors") == 0 {
        let src = sim.f;
        sim.set_var(idx, "last_infusion_src", src as f64);
        sim.add_task(
            Box::new(move |sim| mirror_loss(sim, idx, src, 1)),
            MIRROR_INTERVAL,
        );
    }
    let count = sim.ivar(idx, "mirrors") + generated;
    if sim.chars[idx].cons >= 2 {
        for _ in 0..generated {
            let n = sim.ivar(idx, "c2_counter");
            stat(sim, idx, &format!("alhaitham-c2-{}-stack", n + 1), 480, &[(EM, 50.0)]);
            sim.set_var(idx, "c2_counter", ((n + 1) % 4) as f64);
        }
    }
    if count > 3 {
        if sim.chars[idx].cons >= 6 {
            for _ in 0..count - 3 {
                if sim.mod_active(idx, "alhaitham-c6") {
                    sim.extend_status(idx, "alhaitham-c6", 360);
                } else {
                    stat(sim, idx, "alhaitham-c6", 360, &[(CR, 0.1), (CD, 0.7)]);
                }
            }
        }
        let f = sim.f;
        if f != sim.ivar(idx, "last_infusion_src") {
            sim.set_var(idx, "last_infusion_src", f as f64);
            sim.add_task(
                Box::new(move |sim| mirror_loss(sim, idx, f, 1)),
                MIRROR_INTERVAL,
            );
        }
        set_mirrors(sim, idx, 3);
        return;
    }
    set_mirrors(sim, idx, count);
}

fn projection_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.mod_active(idx, "alhaitham-projection-icd") {
            return;
        }
        if sim.active != idx {
            return;
        }
        let mirrors = sim.ivar(idx, "mirrors");
        if mirrors == 0 {
            return;
        }
        if cb.attack_tag != tag::NORMAL
            && cb.attack_tag != tag::EXTRA
            && cb.attack_tag != tag::PLUNGE
        {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        let snapshot_timing = [20, 22, 26][(mirrors - 1) as usize];
        let strike_type = if mirrors == 3 {
            StrikeType::Spear
        } else {
            StrikeType::Slash
        };
        let talent = char_talent(sim, idx, 1);
        let mut ai = AttackInfo::new(
            idx,
            &format!("Chisel-Light Mirror: Projection Attack {mirrors}"),
            tag::ELEMENTAL_ART,
            Element::Dendro,
        );
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.icd_group = icd_group::ALHAITHAM_PROJECTION_ATTACK;
        ai.strike_type = strike_type;
        ai.durability = 25.0;
        ai.mult = T::MIRRORATK[talent];
        ai.flat_dmg = T::MIRROREM[talent] * sim.stat(idx, EM);

        let (ap, hitmarks): (AttackPattern, &'static [i32]) = match mirrors {
            3 => (
                sim.pat_circle_on_player(Some(Point::new(0.0, 4.0)), 4.0),
                &[32, 41, 51],
            ),
            2 => {
                let hm: &'static [i32] = if sim.rng.float64() < 0.5 {
                    &[26, 35]
                } else {
                    &[28, 37]
                };
                (
                    sim.pat_circle_fan_on_player(Some(Point::new(0.0, -0.1)), 5.5, 180.0),
                    hm,
                )
            }
            _ => {
                let hm: &'static [i32] = if sim.rng.float64() < 0.5 {
                    &[40]
                } else {
                    &[39]
                };
                (sim.pat_box_on_player(None, 7.0, 3.0), hm)
            }
        };

        for i in 0..mirrors as usize {
            let hm = hitmarks[i];
            let pc = particle_cb(
                "alhaitham",
                Element::Dendro,
                "alhaitham-particle-icd",
                90,
                true,
                1.0,
                0.0,
                0.0,
            );
            let mut cbs = Vec::new();
            if sim.chars[idx].cons >= 1 {
                cbs.push(on_land(move |sim, _, _| {
                    if icd(sim, idx, "alhaitham-c1-icd", 60) {
                        sim.reduce_action_cooldown(idx, Action::Skill, 72);
                    }
                }));
            }
            cbs.push(pc);
            sim.queue_attack(ai.clone(), ap.clone(), snapshot_timing, hm, cbs);
        }
        sim.add_status(idx, "alhaitham-projection-icd", 96, true);
    }))
}

fn a1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let active = sim
            .statuses
            .get("alhaitham-a1-icd")
            .map(|s| s.expiry > sim.f)
            .unwrap_or(false);
        if active {
            return;
        }
        sim.add_core_status("alhaitham-a1-icd", 720);
        mirror_gain(sim, idx, 1);
    }))
}

fn pat_circle_on_primary_with_offset(sim: &Sim, offset: Option<Point>, r: f64) -> AttackPattern {
    let ei = sim.primary_enemy_idx();
    let epos = sim.enemies[ei].pos;
    let dir = calc_direction(sim.player_pos, epos);
    let center = match offset {
        Some(off) if off.x != 0.0 || off.y != 0.0 => calc_offset_point(epos, off, dir),
        _ => epos,
    };
    AttackPattern::new_circle(center, r, dir, 360.0)
}

pub fn init(sim: &mut Sim, idx: usize) {
    sim.chars[idx].on_snapshot = Some(Rc::new(move |s, ai, _| snapshot(s, idx, ai)));
    if sim.chars[idx].ascension >= 4 {
        let amount: AttackFn = Box::new(|sim, ci, ai, _target, _is_enemy| {
            if ai.attack_tag != tag::ELEMENTAL_BURST
                && ai.icd_group != icd_group::ALHAITHAM_PROJECTION_ATTACK
            {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = (sim.stat(ci, EM) * 0.001).min(1.0);
            Some(st)
        });
        sim.add_attack_mod(idx, "alhaitham-a4", -1, false, amount);
    }
    sim.subscribe(EV_CHARACTER_SWAP, "alhaitham-exit", move |sim, ev| {
        if let Event::CharacterSwap { prev, .. } = ev {
            if *prev == idx {
                sim.set_var(idx, "last_infusion_src", -1.0);
                if sim.ivar(idx, "mirrors") > 0 {
                    set_mirrors(sim, idx, 0);
                }
            }
        }
    });
}

fn normal(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    let strike = if n == 1 {
        StrikeType::Spear
    } else {
        StrikeType::Slash
    };
    for (i, &hm) in ATTACK_HITMARKS[n].iter().enumerate() {
        let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = strike;
        ai.durability = 25.0;
        ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = ATTACK_DEFHALT[n][i];
        ai.mult = T::ATTACK[n][i][talent];
        let ap = match n {
            0 => sim.pat_circle_fan_on_player(Some(Point::new(0.0, -0.1)), 2.5, 180.0),
            1 => sim.pat_box_on_player(Some(Point::new(0.0, -0.1)), 2.0, 2.5),
            2 => sim.pat_box_on_player(None, 2.0, 3.0),
            3 => sim.pat_box_on_player(None, 3.0, 4.5),
            _ => sim.pat_circle_on_player(Some(Point::new(0.0, 2.2)), 2.5),
        };
        sim.queue_attack(ai, ap, hm, hm, vec![projection_cb(idx)]);
    }
    let last = *ATTACK_HITMARKS[n].last().unwrap();
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
    advance_normal(sim, idx);
    Ok(info)
}

fn charge(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 0);
    let hitmarks = [19, 27];
    for i in 0..2 {
        let hm = hitmarks[i];
        let mut ai = AttackInfo::new(idx, &format!("Charge {i}"), tag::EXTRA, Element::Physical);
        ai.icd_tag = icd_tag::EXTRA_ATTACK;
        ai.icd_group = icd_group::ALHAITHAM_EXTRA_ATTACK;
        ai.strike_type = StrikeType::Slash;
        ai.durability = 25.0;
        ai.mult = T::CHARGE[i][talent];
        let ap = sim.pat_circle_on_player(None, 2.5);
        let mut cbs = Vec::new();
        if sim.chars[idx].ascension >= 1 {
            cbs.push(a1_cb(idx));
        }
        cbs.push(projection_cb(idx));
        sim.queue_attack(ai, ap, hm, hm, cbs);
    }
    let mut fr = init_abil_slice(64);
    fr[ATTACK] = 50;
    fr[SKILL] = 50;
    fr[BURST] = 50;
    fr[DASH] = 27;
    fr[JUMP] = 27;
    fr[SWAP] = 48;
    Ok(ActionInfo::abil(fr, 27, AnimState::ChargeAttack))
}

fn skill(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let hold = *params.get("hold").unwrap_or(&0) == 1;
    sim.set_var(idx, "skill_hold", hold as i32 as f64);
    let talent = char_talent(sim, idx, 1);
    let (hitmark, mirror_delay, offset, abil, frames, can_queue): (
        i32,
        i32,
        f64,
        &str,
        [i32; FRAMES_LEN],
        i32,
    ) = if hold {
        let mut fr = init_abil_slice(87);
        fr[ATTACK] = 86;
        fr[LOW_PLUNGE] = 35;
        fr[SKILL] = 80;
        fr[WALK] = 86;
        fr[SWAP] = 85;
        (
            28,
            23,
            2.0,
            "Universality: An Elaboration on Form (Hold)",
            fr,
            35,
        )
    } else {
        let mut fr = init_abil_slice(44);
        fr[ATTACK] = 27;
        fr[SKILL] = 28;
        fr[BURST] = 28;
        fr[DASH] = 33;
        fr[JUMP] = 33;
        fr[SWAP] = 36;
        (19, 15, 1.0, "Universality: An Elaboration on Form", fr, 27)
    };
    sim.add_task(
        Box::new(move |sim| {
            if sim.ivar(idx, "mirrors") == 0 {
                mirror_gain(sim, idx, 2);
            } else {
                mirror_gain(sim, idx, 1);
            }
        }),
        mirror_delay,
    );
    let mut ai = AttackInfo::new(idx, abil, tag::ELEMENTAL_ART, Element::Dendro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::RUSHATK[talent];
    ai.flat_dmg = T::RUSHEM[talent] * sim.stat(idx, EM);
    ai.hitlag_halt_frames = 0.04 * 60.0;
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;
    let ap = pat_circle_on_primary_with_offset(sim, Some(Point::new(0.0, offset)), 2.25);
    sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
    sim.set_cd_with_delay(idx, Action::Skill, 18 * 60, mirror_delay);
    Ok(ActionInfo::abil(frames, can_queue, AnimState::Skill))
}

fn burst(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent_burst = char_talent(sim, idx, 2);
    let talent_skill = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Particular Field: Fetters of Phenomena",
        tag::ELEMENTAL_BURST,
        Element::Dendro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURSTATK[talent_burst];
    ai.flat_dmg = T::BURSTEM[talent_skill] * sim.stat(idx, EM);
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 7.1)), 6.8);
    let mirrors = sim.ivar(idx, "mirrors");
    for i in 0..(4 + 2 * mirrors) {
        sim.queue_attack(ai.clone(), ap.clone(), 67, 94 + i * 21, Vec::new());
    }
    sim.consume_energy(idx, 6);
    sim.set_cd(idx, Action::Burst, 18 * 60);
    let last_src = sim.ivar(idx, "last_infusion_src");
    let c4 = sim.chars[idx].cons >= 4;
    let generated = if sim.chars[idx].cons >= 6 { 3 } else { 3 - mirrors };
    mirror_loss(sim, idx, last_src, mirrors);
    if c4 && mirrors > 0 {
        for c in (0..sim.chars.len()).filter(|&c| c != idx) {
            stat(sim, c, "alhaitham-c4-loss", 900, &[(EM, 30.0 * mirrors as f64)]);
        }
    }
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            if sim.active != idx {
                return;
            }
            mirror_gain(sim, idx, generated);
            if c4 && generated > 0 {
                stat(sim, idx, "alhaitham-c4-gain", 900, &[(DENDRO_P, 0.1 * generated as f64)]);
            }
        }),
        184,
    );
    let mut fr = init_abil_slice(91);
    fr[ATTACK] = 88;
    fr[SKILL] = 89;
    fr[DASH] = 89;
    fr[WALK] = 89;
    fr[SWAP] = 87;
    Ok(ActionInfo::abil(fr, 87, AnimState::Burst))
}

fn plunge_cbs(sim: &Sim, idx: usize) -> Vec<AttackCallback> {
    let mut cbs = Vec::new();
    if sim.chars[idx].ascension >= 1 {
        cbs.push(a1_cb(idx));
    }
    cbs.push(projection_cb(idx));
    cbs
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => normal(sim, idx),
        Action::Charge => charge(sim, idx),
        Action::Skill => skill(sim, idx, params),
        Action::Burst => burst(sim, idx),
        Action::LowPlunge if sim.last_action.kind == Action::Skill && sim.ivar(idx, "skill_hold") == 1 => {
            let skip = if arg(params, "short", 0) > 0 { 20 } else { 0 };
            let mult = T::LOWPLUNGE[char_talent(sim, idx, 0)];
            let mut ai = attack_info(idx, "Low Plunge Attack", tag::PLUNGE, Element::Dendro, mult);
            ai.icd_tag = icd_tag::NONE;
            ai.strike_type = StrikeType::Blunt;
            ai.poise_dmg = 100.0;
            let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 3.0);
            let cbs = plunge_cbs(sim, idx);
            sim.queue_attack(ai, ap, 38 - skip, 38 - skip, cbs);
            let set = [(ATTACK, 49), (SKILL, 50), (BURST, 50), (DASH, 40), (SWAP, 58)];
            Ok(ActionInfo::abil(abil_frames(70, set).map(|f| f - skip), 40 - skip, AnimState::PlungeAttack))
        }
        Action::LowPlunge | Action::HighPlunge => {
            let cbs = plunge_cbs(sim, idx);
            sim.plunge_with(idx, "alhaitham", action, params, |_, _| {}, cbs)
        }
        other => make_ability(other),
    }
}
