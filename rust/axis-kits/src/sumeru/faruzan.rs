use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::faruzan as T;
use axis_gcsl::attr::*;

use crate::kit::*;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(14, 26);
    t[1] = init_normal_cancel_slice(10, 21);
    t[2] = init_normal_cancel_slice(24, 39);
    t[3] = init_normal_cancel_slice(29, 86);
    t
};
const ATTACK_HITMARKS: [i32; 4] = [14, 10, 24, 29];

const BURST_START: i32 = 54;
const BURST_BUFF_KEY: &str = "faruzan-q-dmg-bonus";
const A4_ICD_KEY: &str = "faruzan-a4-icd";
const AIMED_HITMARKS: [i32; 2] = [15, 86];
const AIMED_E_HITMARK: i32 = 49;
const AIMED_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(26);
    t[0][DASH] = 15;
    t[0][JUMP] = 15;
    t[1] = init_abil_slice(96);
    t[1][DASH] = 86;
    t[1][JUMP] = 86;
    t
};
const AIMED_E_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(60);
    t[DASH] = 49;
    t[JUMP] = 49;
    t
};

pub fn init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons >= 6 {
        on_any_dmg(sim, "faruzan-c6-hook", move |sim, h| {
            if h.dmg != 0.0 && h.actor == sim.active && on(sim, h.actor, BURST_BUFF_KEY) && !on(sim, idx, "faruzan-c6-icd") {
                sim.add_status(idx, "faruzan-c6-icd", 180, false);
                pressurized_collapse(sim, idx, sim.enemies[h.enemy].pos);
            }
        });
        sim.events.subscribe_special_contrib(
            "faruzan-c6-on-stellar-swirl-anemo",
            Rc::new(move |s, _, ae| {
                if ae.info.element == Element::Anemo && s.mod_active(ae.info.actor_index, "faruzan-c6") {
                    ae.snapshot.stats[CD] += 0.4;
                }
            }),
        );
    }
    if sim.chars[idx].ascension < 4 {
        return;
    }
    sim.subscribe_enemy_hit("faruzan-a4-hook", move |sim, _enemy, ae| {
        if ae.info.element != Element::Anemo {
            return;
        }
        if !matches!(
            ae.info.attack_tag,
            tag::NORMAL
                | tag::EXTRA
                | tag::PLUNGE
                | tag::ELEMENTAL_ART
                | tag::ELEMENTAL_ART_HOLD
                | tag::ELEMENTAL_BURST
        ) {
            return;
        }
        let actor = ae.info.actor_index;
        let f = sim.f;
        if actor >= sim.chars.len() || !sim.chars[actor].has_mod_active(BURST_BUFF_KEY, f) {
            return;
        }
        if sim.mod_active(idx, A4_ICD_KEY) {
            return;
        }
        let amt = 0.32 * sim.stat(idx, BASE_ATK);
        ae.info.flat_dmg += amt;
        sim.add_status(idx, A4_ICD_KEY, 48, false);
    });
}

fn queue_anemo_with_snap(
    sim: &mut Sim,
    _idx: usize,
    ai: AttackInfo,
    snapshot: Snapshot,
    pat: AttackPattern,
    delay: i32,
    callbacks: Vec<AttackCallback>,
) {
    sim.add_task(
        Box::new(move |sim: &mut Sim| {
            let source_frame = sim.f;
            let ae = AttackEvent {
                info: ai,
                pattern: pat,
                snapshot,
                source_frame,
                callbacks,
                reacted: false,
                trace_reactions: Vec::new(),
                attack_sequence: 0,
                attack_id: 0,
                special_reaction: None,
            };
            sim.queue_dmg(ae, 0);
        }),
        delay,
    );
}

fn queue_anemo_attack(
    sim: &mut Sim,
    idx: usize,
    mut ai: AttackInfo,
    pat: AttackPattern,
    delay: i32,
    callbacks: Vec<AttackCallback>,
) {
    let source_frame = sim.f;
    sim.add_task(
        Box::new(move |sim: &mut Sim| {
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
            sim.queue_dmg(ae, 0);
        }),
        delay,
    );
}

fn normal(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    let travel = params.get("travel").copied().unwrap_or(10);
    let hm = ATTACK_HITMARKS[n];
    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = T::ATTACK[n][talent];
    let ap = arrow(sim);
    sim.queue_attack(ai, ap, hm, hm + travel, Vec::new());
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
    advance_normal(sim, idx);
    Ok(info)
}

fn queue_anemo_attack_timed(
    sim: &mut Sim,
    idx: usize,
    mut ai: AttackInfo,
    pat: AttackPattern,
    snapshot_delay: i32,
    dmg_delay: i32,
    callbacks: Vec<AttackCallback>,
) {
    let source_frame = sim.f;
    let rem = dmg_delay - snapshot_delay;
    sim.add_task(
        Box::new(move |sim: &mut Sim| {
            let snap = sim.make_snapshot(idx, &mut ai);
            if rem <= 0 {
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
                sim.queue_dmg(ae, 0);
                return;
            }
            sim.add_task(
                Box::new(move |sim: &mut Sim| {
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
                    sim.queue_dmg(ae, 0);
                }),
                rem,
            );
        }),
        snapshot_delay,
    );
}

fn pressurized_collapse(sim: &mut Sim, idx: usize, pos: Point) {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Pressurized Collapse",
        tag::ELEMENTAL_ART,
        Element::Anemo,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::VORTEXDMG[talent];
    let snap = sim.make_snapshot(idx, &mut ai);
    let pat = AttackPattern::new_circle(pos, 6.0, default_direction(), 360.0);
    let mut cbs: Vec<AttackCallback> = Vec::new();
    if sim.chars[idx].cons >= 4 {
        let count = var(0);
        cbs.push(Rc::new(RefCell::new(move |sim: &mut Sim, _: &AttackCB| {
            if count.get() <= 4 {
                let amt = if count.get() == 0 { 2.0 } else { 0.5 };
                count.set(count.get() + 1);
                sim.add_energy(idx, "faruzan-c4", amt);
            }
        })));
    }
    if sim.chars[idx].ascension >= 1 {
        cbs.push(burst_shred_cb());
    }
    cbs.push(super::particle_cb(
        "faruzan",
        Element::Anemo,
        "faruzan-particle-icd",
        330,
        true,
        2.0,
        0.0,
        0.0,
    ));
    queue_anemo_with_snap(sim, idx, ai, snap, pat, 33, cbs);
}

fn aimed(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let hold = *params.get("hold").unwrap_or(&1);
    if hold != 0 && hold != 1 {
        return Err(format!("invalid hold param supplied, got {hold}"));
    }
    let hold_usize = hold as usize;
    let travel = *params.get("travel").unwrap_or(&10);
    let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
    let skill_active = sim.mod_active(idx, "faruzan-e") && sim.ivar(idx, "faruzan-hurricane") > 0;
    let short_aim = skill_active && sim.chars[idx].ascension >= 1;
    if skill_active {
        let left = sim.ivar(idx, "faruzan-hurricane") - 1;
        sim.set_var(idx, "faruzan-hurricane", left as f64);
        if left <= 0 {
            sim.delete_mod(idx, "faruzan-e");
            sim.set_var(idx, "faruzan-hurricane", 0.0);
        }
    }
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Fully-Charged Aimed Shot", tag::EXTRA, Element::Anemo);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = T::FULLAIM[talent];
    ai.hit_weak_point = weakspot;
    ai.hitlag_halt_frames = 0.12 * 60.0;
    ai.hitlag_on_headshot_only = true;
    ai.is_deployable = true;
    if hold == 0 {
        ai.abil = "Aimed Shot".to_string();
        ai.element = Element::Physical;
        ai.mult = T::AIM[talent];
    }
    let (frames, hitmark) = if skill_active && hold == 1 {
        ai.abil = format!("{} (Hurricane Arrow)", ai.abil);
        if short_aim {
            (AIMED_E_FRAMES, AIMED_E_HITMARK)
        } else {
            (AIMED_FRAMES[hold_usize], AIMED_HITMARKS[hold_usize])
        }
    } else {
        (AIMED_FRAMES[hold_usize], AIMED_HITMARKS[hold_usize])
    };
    let ap = arrow(sim);
    let cbs: Vec<AttackCallback> = if skill_active && hold == 1 {
        vec![Rc::new(RefCell::new(
            move |sim: &mut Sim, cb: &AttackCB| {
                if !cb.target_is_enemy {
                    return;
                }
                if let Some(e) = sim.enemies.iter().position(|en| en.key == cb.target_key) {
                    let pos = sim.enemies[e].pos;
                    pressurized_collapse(sim, idx, pos);
                }
            },
        ))]
    } else {
        Vec::new()
    };
    queue_anemo_attack_timed(sim, idx, ai, ap, hitmark, hitmark + travel, cbs);
    Ok(ActionInfo::abil(frames, hitmark, AnimState::Aim))
}

fn skill(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let arrows = if sim.chars[idx].cons >= 1 { 2.0 } else { 1.0 };
    sim.set_var(idx, "faruzan-hurricane", arrows);
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        "Wind Realm of Nasamjnin",
        tag::ELEMENTAL_ART,
        Element::Anemo,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILL[talent];
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 3.0)), 3.0);
    queue_anemo_attack(sim, idx, ai, ap, 14, Vec::new());

    sim.add_task(
        Box::new(move |sim| {
            sim.add_status(idx, "faruzan-e", 1080, true);
            sim.set_cd(idx, Action::Skill, 360);
        }),
        12,
    );

    let mut fr = init_abil_slice(35);
    fr[SKILL] = 34;
    fr[BURST] = 34;
    fr[DASH] = 28;
    fr[JUMP] = 27;
    fr[WALK] = 34;
    fr[SWAP] = 33;
    Ok(ActionInfo::abil(fr, 27, AnimState::Skill))
}

fn burst_shred_cb() -> AttackCallback {
    Rc::new(RefCell::new(|sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if let Some(e) = sim.enemies.iter().position(|en| en.key == cb.target_key) {
            sim.add_enemy_resist_mod(e, "faruzan-q-shred", Element::Anemo, -0.3, 240, true);
        }
    }))
}

fn apply_burst_buff(sim: &mut Sim, ci: usize, val: f64, c6: bool) {
    if c6 {
        atk_fn(sim, ci, "faruzan-c6", 240, |_, ai, _| (ai.element == Element::Anemo).then(|| sv(&[(CD, 0.4)])));
    }
    let amount: StatFn = Box::new(move |_, _| {
        let mut st = new_stats();
        st[ANEMO_P] = val;
        Some(st)
    });
    sim.add_stat_mod(ci, BURST_BUFF_KEY, 240, true, ANEMO_P, false, amount, None);
}

fn burst(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "The Wind's Secret Ways",
        tag::ELEMENTAL_BURST,
        Element::Anemo,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURST[talent];
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.5)), 6.3);
    queue_anemo_attack(sim, idx, ai, ap, BURST_START, vec![burst_shred_cb()]);

    let c6 = sim.chars[idx].cons >= 6;
    let duration = if sim.chars[idx].cons >= 2 { 1105 } else { 745 };
    let curr_src = sim.f;
    sim.set_var(idx, "faruzan-burst-src", curr_src as f64);

    let player_pos = sim.player_pos;
    let dir = sim.player_dir;
    let gadget_positions = [
        calc_offset_point(player_pos, Point::new(5.19, 10.5), dir),
        calc_offset_point(player_pos, Point::new(-5.19, 10.5), dir),
        calc_offset_point(player_pos, Point::new(0.0, 1.5), dir),
    ];
    let mut count = 0usize;
    let mut i = 137;
    while i <= duration {
        let delay = 43 + i;
        let gadget_pos = gadget_positions[count % 3];
        sim.add_task(
            Box::new(move |sim: &mut Sim| {
                if sim.ivar(idx, "faruzan-burst-src") != curr_src {
                    return;
                }
                let pat = AttackPattern::new_circle(gadget_pos, 6.0, default_direction(), 360.0);
                for e in 0..sim.enemies.len() {
                    if !sim.enemies[e].alive {
                        continue;
                    }
                    if pat.shape.point_in_shape(sim.enemies[e].pos) {
                        sim.add_enemy_resist_mod(
                            e,
                            "faruzan-q-shred",
                            Element::Anemo,
                            -0.3,
                            240,
                            true,
                        );
                    }
                }
            }),
            delay,
        );
        count += 1;
        i += 120;
    }

    let burst_area = sim.pat_circle_on_player(None, 40.0);
    let buff_val = T::BURSTBUFF[talent];
    let mut bi = 0;
    while bi <= duration {
        let delay = 43 + bi;
        let area = burst_area.clone();
        sim.add_task(
            Box::new(move |sim: &mut Sim| {
                if sim.ivar(idx, "faruzan-burst-src") != curr_src {
                    return;
                }
                if !sim.player_in_shape(&area) {
                    return;
                }
                for ci in 0..sim.chars.len() {
                    apply_burst_buff(sim, ci, buff_val, c6);
                }
            }),
            delay,
        );
        bi += 239;
    }
    {
        let area = burst_area.clone();
        sim.add_task(
            Box::new(move |sim: &mut Sim| {
                if sim.ivar(idx, "faruzan-burst-src") != curr_src {
                    return;
                }
                if !sim.player_in_shape(&area) {
                    return;
                }
                for ci in 0..sim.chars.len() {
                    apply_burst_buff(sim, ci, buff_val, c6);
                }
            }),
            43 + duration,
        );
    }

    sim.set_cd(idx, Action::Burst, 1200);
    sim.consume_energy(idx, 3);

    let mut fr = init_abil_slice(71);
    fr[ATTACK] = 61;
    fr[AIM] = 61;
    fr[SKILL] = 61;
    fr[DASH] = 61;
    fr[JUMP] = 63;
    fr[SWAP] = 60;
    Ok(ActionInfo::abil(fr, 60, AnimState::Burst))
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => normal(sim, idx, params),
        Action::Aim => aimed(sim, idx, params),
        Action::Skill => skill(sim, idx),
        Action::Burst => burst(sim, idx),
        other => make_ability(other),
    }
}
