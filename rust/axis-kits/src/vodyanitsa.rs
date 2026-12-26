use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::{Event, EV_STELLAR_VORTEX, EV_STELLAR_VORTEX_DETONATE};
use axis_core::geometry::Point;
use axis_core::sim::*;
use axis_core::stellar::{gadget_typ, STELLAR_SWIRL_BONUS_DUR_KEY};
use axis_data::talents::vodyanitsa as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct VodyanitsaKit;

const SKILL_KEY: &str = "vodyanitsa-skill";
const PARTICLE_ICD_KEY: &str = "vodyanitsa-particle-icd";
const A1_KEY: &str = "vodyanitsa-a1";
const A4_KEY: &str = "vodyanitsa-a4";
const C1_KEY: &str = "vodyanitsa-c1";
const C2_KEY: &str = "vodyanitsa-c2";
const C4_KEY: &str = "vodyanitsa-c4";
const C6_KEY: &str = "vodyanitsa-c6";

const SKILL_HITMARK: i32 = 34;
const SKILL_FIRST_TICK: i32 = 190;
const HORN_INTERVAL: i32 = 176;
const HORN_TRAVEL: i32 = SKILL_FIRST_TICK - HORN_INTERVAL;
// First heal about 95 frames after skill contact, then every 88 frames.
const SKILL_FIRST_HEAL: i32 = SKILL_HITMARK + 95;
const SKILL_DUR: i32 = 1042;
const BURST_HITMARK: i32 = 95;
const IDLE_WINDUP: i32 = 15;
const CHARGE_HITMARK: i32 = 52 - IDLE_WINDUP;

const ATTACK_HITMARKS: [i32; 4] = [13, 13, 23, 34];
const ATTACK_SIZE: [&[f64]; 4] = [&[0.7], &[0.7], &[0.7], &[2.0, 10.0]];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(13, 26);
    t[0][ATTACK] = 20;
    t[0][WALK] = 24;
    t[1] = init_normal_cancel_slice(13, 34);
    t[1][ATTACK] = 30;
    t[1][CHARGE] = 28;
    t[2] = init_normal_cancel_slice(23, 48);
    t[2][ATTACK] = 37;
    t[2][CHARGE] = 36;
    t[3] = init_normal_cancel_slice(34, 105);
    t[3][ATTACK] = 67;
    t[3][WALK] = 99;
    t
};
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(75 - IDLE_WINDUP);
    t[CHARGE] = 78 - 32;
    t[SKILL] = 56 - IDLE_WINDUP;
    t[BURST] = 54 - IDLE_WINDUP;
    t[DASH] = CHARGE_HITMARK;
    t[JUMP] = CHARGE_HITMARK;
    t[WALK] = 68 - IDLE_WINDUP;
    t[SWAP] = 45;
    t
};
const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(59);
    t[ATTACK] = 57;
    t[CHARGE] = 57;
    t[SKILL] = 58;
    t[BURST] = 58;
    t[DASH] = 57;
    t[WALK] = 57;
    t[SWAP] = 57;
    t
};
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(102);
    t[ATTACK] = 101;
    t[CHARGE] = 114 - IDLE_WINDUP;
    t[DASH] = 101;
    t[JUMP] = 101;
    t[WALK] = 100;
    t[SWAP] = 99;
    t
};

fn skill_src(sim: &Sim, idx: usize) -> i32 {
    sim.ivar(idx, "vodyanitsa-skill-src")
}

fn c2_skill_dur_bonus(sim: &Sim, idx: usize) -> i32 {
    if sim.chars[idx].cons < 2 {
        0
    } else {
        9 * 60
    }
}

fn recent_wandering(sim: &Sim, idx: usize) -> bool {
    if sim.f < sim.ivar(idx, "vodyanitsa-wandering-exp") {
        return true;
    }
    for g in &sim.gadgets {
        if g.alive && g.typ == gadget_typ::WANDERING_VORTEX {
            return true;
        }
    }
    false
}

fn a1_apply_shred(sim: &mut Sim, _idx: usize, center: Point) {
    let ap = pat_circle_on_pos(center, 5.0);
    for e in sim.enemies_within_area(&ap) {
        sim.add_enemy_resist_mod(e, A1_KEY, Element::Anemo, -0.35, 6 * 60, true);
    }
}

fn a1_on_skill(sim: &mut Sim, idx: usize, src: i32) {
    if sim.chars[idx].ascension < 1 {
        return;
    }

    let mut convert = Vec::new();
    for gi in 0..sim.gadgets.len() {
        if !sim.gadgets[gi].alive || sim.gadgets[gi].typ != gadget_typ::STELLAR_VORTEX {
            continue;
        }
        convert.push((gi, sim.gadgets[gi].pos));
    }
    for (gi, pos) in convert {
        sim.set_gadget_typ(gi, gadget_typ::WANDERING_VORTEX);
        sim.log_stellar_vortex(gi, "convert");
        a1_apply_shred(sim, idx, pos);
    }

    sim.set_custom(STELLAR_SWIRL_BONUS_DUR_KEY, (4 * 60) as f64);
    sim.add_task(
        Box::new(move |sim| {
            if skill_src(sim, idx) != src {
                return;
            }
            // assumes no one else uses this flag
            sim.set_custom(STELLAR_SWIRL_BONUS_DUR_KEY, 0.0);
        }),
        SKILL_DUR + c2_skill_dur_bonus(sim, idx),
    );
}

fn apply_shred(sim: &mut Sim, idx: usize, e: usize) {
    let value = -T::SKILLSHRED[char_talent(sim, idx, 1)];
    sim.add_enemy_resist_mod(e, &format!("{SKILL_KEY}-hydro"), Element::Hydro, value, 6 * 60, true);
    sim.add_enemy_resist_mod(e, &format!("{SKILL_KEY}-cryo"), Element::Cryo, value, 6 * 60, true);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 12, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("vodyanitsa", 1.0, Element::Hydro, delay);
    }))
}

fn horn_launch(sim: &mut Sim, idx: usize, src: i32) {
    let end = src + SKILL_DUR + c2_skill_dur_bonus(sim, idx);
    if !sim.mod_active(idx, SKILL_KEY) || sim.f >= end {
        return;
    }
    let current = skill_src(sim, idx);
    if current != src && sim.f >= current + SKILL_HITMARK {
        // The previous horn stops transferring C2 on replacement. In
        // the independent Swirl recording the holder still has it 30f
        // after this missed launch and loses it within 95f. Estimate 1s
        // of residual coverage, never extending the original 5s expiry.
        if (2..6).contains(&sim.chars[idx].cons) {
            for ci in 0..sim.chars.len() {
                if ci != sim.active {
                    sim.delete_mod(ci, C2_KEY);
                } else {
                    let left = sim.mod_duration(ci, C2_KEY);
                    if left > 60 {
                        sim.extend_mod(ci, C2_KEY, 60 - left);
                    }
                }
            }
        }
        return;
    }
    // A projectile already in flight can land after the replacement.
    // Snapshot stats on launch while retaining impact-time targeting.
    if sim.f + HORN_TRAVEL < end {
        let talent = char_talent(sim, idx, 1);
        let mut ai = AttackInfo::new(idx, "Horn of Spring's Call", tag::ELEMENTAL_ART, Element::Hydro);
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = T::SKILL[talent];
        ai.use_hp = true;
        let snap = sim.make_snapshot(idx, &mut ai);
        sim.add_task(Box::new(move |sim| horn_impact(sim, idx, ai, snap)), HORN_TRAVEL);
    }
    sim.add_task(Box::new(move |sim| horn_launch(sim, idx, src)), HORN_INTERVAL);
}

fn horn_impact(sim: &mut Sim, idx: usize, ai: AttackInfo, snap: Snapshot) {
    let e = sim.primary_target();
    let ap = sim.pat_circle_on_enemy(e, 3.0);
    sim.queue_attack_with_snap(ai, snap, ap, 0, vec![particle_cb(idx)]);

    c2_on_skill_attack(sim, idx);
}

fn skill_heal_task(sim: &mut Sim, idx: usize, src: i32) {
    if !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    if skill_src(sim, idx) != src {
        return;
    }

    let maxhp = sim.char_max_hp(idx);
    let heal_extra = c4_before_heal(sim, idx);
    let talent = char_talent(sim, idx, 1);
    let amount = T::SKILLHEALRATIO[talent] * maxhp + T::SKILLHEALFLAT[talent];
    let bonus = sim.stat(idx, HEAL) + heal_extra;
    let target = sim.active;
    sim.heal(idx, target, "Song of Ages Past", amount, bonus);
    c1_on_heal(sim, idx);

    sim.add_task(Box::new(move |sim| skill_heal_task(sim, idx, src)), 88);
}

fn c1_on_heal(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    // This buff is NOT an Extra buff
    for ci in 0..sim.chars.len() {
        sim.add_stat_mod(
            ci,
            C1_KEY,
            5 * 60,
            true,
            ATK,
            false,
            Box::new(move |sim, _ci| {
                let mut m = new_stats();
                m[ATK] = sim.char_max_hp(idx) * 0.008;
                Some(m)
            }),
            None,
        );
    }
}

fn c2_on_skill_attack(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    for ci in 0..sim.chars.len() {
        sim.add_attack_mod(
            ci,
            C2_KEY,
            5 * 60,
            false,
            Box::new(move |sim, _ci, info: &AttackInfo, _tk: i32, _is_enemy: bool| {
                if sim.chars[idx].cons < 6 && info.actor_index != sim.active {
                    return None;
                }
                if recent_wandering(sim, idx) {
                    if info.attack_tag == tag::DIRECT_STELLAR_SWIRL {
                        let mut m = new_stats();
                        m[CD] = 0.6;
                        return Some(m);
                    }
                } else if info.element == Element::Cryo || info.element == Element::Hydro {
                    let mut m = new_stats();
                    m[CD] = 0.5;
                    return Some(m);
                }
                None
            }),
        );
    }
}

fn c4_before_heal(sim: &mut Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 4 {
        return 0.0;
    }
    if sim.chars[sim.active].hp_ratio < 0.4 {
        return 0.5;
    }

    let stacks = sim.ivar(idx, "vodyanitsa-c4-stacks") + 1;
    sim.set_var(idx, "vodyanitsa-c4-stacks", stacks as f64);
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let v = (sim.ivar(idx, "vodyanitsa-c4-stacks") - 1).max(0);
            sim.set_var(idx, "vodyanitsa-c4-stacks", v as f64);
        }),
        6 * 60,
    );

    sim.add_stat_mod(
        idx,
        C4_KEY,
        6 * 60,
        true,
        HPP,
        false,
        Box::new(move |sim, ci| {
            let mut m = new_stats();
            m[HPP] = sim.ivar(ci, "vodyanitsa-c4-stacks").min(3) as f64 * 0.2;
            Some(m)
        }),
        None,
    );

    0.0
}

fn a4_on_skill(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    sim.set_var(idx, "vodyanitsa-lead-vocal", 25.0);
    sim.set_var(idx, "vodyanitsa-chorus", 10.0);
    sim.add_status(idx, A4_KEY, 30 * 60, true);
}

fn a4_stacks_check(sim: &Sim, idx: usize, actor: usize) -> bool {
    if actor == sim.active {
        sim.ivar(idx, "vodyanitsa-lead-vocal") > 0
    } else {
        sim.ivar(idx, "vodyanitsa-chorus") > 0
    }
}

fn a4_stacks_remove(sim: &mut Sim, idx: usize, actor: usize) {
    if actor == sim.active {
        let v = (sim.ivar(idx, "vodyanitsa-lead-vocal") - 1).max(0);
        sim.set_var(idx, "vodyanitsa-lead-vocal", v as f64);
    } else {
        let v = (sim.ivar(idx, "vodyanitsa-chorus") - 1).max(0);
        sim.set_var(idx, "vodyanitsa-chorus", v as f64);
    }
}

fn a4_stacks_remove_reaction(sim: &mut Sim, idx: usize, lead: bool, chorus: bool) {
    if lead {
        let v = (sim.ivar(idx, "vodyanitsa-lead-vocal") - 1).max(0);
        sim.set_var(idx, "vodyanitsa-lead-vocal", v as f64);
    }
    if chorus {
        let v = (sim.ivar(idx, "vodyanitsa-chorus") - 1).max(0);
        sim.set_var(idx, "vodyanitsa-chorus", v as f64);
    }
}

impl CharacterKit for VodyanitsaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // initShred
        sim.subscribe_enemy_hit("vodyanitsa-pre-shred", move |sim, enemy, ae: &mut AttackEvent| {
            if ae.info.actor_index != idx
                || (ae.info.abil != "Rechitativ: Sonorous Dawn" && ae.info.abil != "Horn of Spring's Call")
            {
                return;
            }
            apply_shred(sim, idx, enemy);
        });

        // a1Init
        if sim.chars[idx].ascension >= 1 {
            sim.set_var(idx, "vodyanitsa-wandering-exp", -1.0);
            sim.subscribe(EV_STELLAR_VORTEX, A1_KEY, move |sim, ev| {
                let g = match ev {
                    Event::StellarVortex { gadget } => *gadget,
                    _ => return,
                };
                if !sim.mod_active(idx, SKILL_KEY) {
                    return;
                }
                sim.set_gadget_typ(g, gadget_typ::WANDERING_VORTEX);
                let pos = sim.gadgets[g].pos;
                // The creating Anemo hit still sees the old resistance. The
                // subsequent Stellar Swirl damage already benefits from A1.
                sim.add_task(Box::new(move |s| a1_apply_shred(s, idx, pos)), 1);
            });
            sim.subscribe(EV_STELLAR_VORTEX_DETONATE, "vodyanitsa-ssw", move |sim, ev| {
                let g = match ev {
                    Event::StellarVortexDetonate { gadget, .. } => *gadget,
                    _ => return,
                };
                if sim.gadgets[g].typ != gadget_typ::WANDERING_VORTEX {
                    return;
                }
                sim.set_var(idx, "vodyanitsa-wandering-exp", (sim.f + 5 * 60) as f64);
                let pos = sim.gadgets[g].pos;
                a1_apply_shred(sim, idx, pos);
            });
        }

        // a4Init
        if sim.chars[idx].ascension >= 4 {
            // Add to each contribution, then consume once per target on the final hit.
            sim.subscribe_special_contrib(A4_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
                let owner = ae.info.actor_index;
                if !sim.mod_active(idx, A4_KEY) {
                    return;
                }
                if ae.info.attack_tag != tag::REACTION_STELLAR_SWIRL {
                    return;
                }
                if !a4_stacks_check(sim, idx, owner) {
                    return;
                }
                if !recent_wandering(sim, idx) {
                    return;
                }
                let amt = (((sim.char_max_hp(idx) - 40000.0) * 260.0 / 1000.0).min(6500.0)).max(0.0);
                ae.info.flat_dmg += amt;
            });
            sim.subscribe_enemy_hit(A4_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
                if !sim.mod_active(idx, A4_KEY) {
                    return;
                }
                let amt;
                match ae.info.attack_tag {
                    t if t == tag::NORMAL
                        || t == tag::EXTRA
                        || t == tag::PLUNGE
                        || t == tag::ELEMENTAL_ART
                        || t == tag::ELEMENTAL_ART_HOLD
                        || t == tag::ELEMENTAL_BURST =>
                    {
                        if ae.info.element != Element::Cryo && ae.info.element != Element::Hydro {
                            return;
                        }
                        if recent_wandering(sim, idx) {
                            return;
                        }
                        if !a4_stacks_check(sim, idx, ae.info.actor_index) {
                            return;
                        }
                        amt = (((sim.char_max_hp(idx) - 40000.0) * 140.0 / 1000.0).min(3500.0)).max(0.0);
                    }
                    t if t == tag::DIRECT_STELLAR_SWIRL => {
                        if !recent_wandering(sim, idx) {
                            return;
                        }
                        if !a4_stacks_check(sim, idx, ae.info.actor_index) {
                            return;
                        }
                        amt = (((sim.char_max_hp(idx) - 40000.0) * 260.0 / 1000.0).min(6500.0)).max(0.0);
                    }
                    t if t == tag::REACTION_STELLAR_SWIRL => {
                        if !recent_wandering(sim, idx) {
                            return;
                        }
                        // Based on testing, even if there are multiple off field contributors, only 1 stack
                        // of Chorus is consumed per reaction attack
                        let mut active = false;
                        let mut off_field = false;
                        if let Some(sr) = &ae.special_reaction {
                            for (i, contributes) in sr.contributors.iter().enumerate() {
                                if !contributes {
                                    continue;
                                }
                                if i == sim.active {
                                    active = true;
                                } else {
                                    off_field = true;
                                }
                            }
                        }
                        a4_stacks_remove_reaction(sim, idx, active, off_field);
                        return;
                    }
                    _ => return,
                }
                a4_stacks_remove(sim, idx, ae.info.actor_index);
                ae.info.flat_dmg += amt;
            });
        }

        // c2Init
        if sim.chars[idx].cons >= 2 {
            sim.subscribe_special_contrib(C2_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
                if sim.chars[idx].cons < 6 && ae.info.actor_index != sim.active {
                    return;
                }
                if ae.info.attack_tag != tag::REACTION_STELLAR_SWIRL {
                    return;
                }
                if !sim.mod_active(ae.info.actor_index, C2_KEY) {
                    return;
                }
                if !recent_wandering(sim, idx) {
                    return;
                }
                ae.snapshot.stats[CD] += 0.6;
            });
        }

        // c6Init
        if sim.chars[idx].cons >= 6 {
            sim.subscribe_apply_attack(C6_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
                if !sim.mod_active(idx, SKILL_KEY) {
                    return;
                }
                // do not apply elevation to Reaction damage here because the elevation is already applied at the contributor level
                if ae.info.attack_tag == tag::DIRECT_STELLAR_SWIRL {
                    ae.info.elevation += 0.25;
                }
            });
            sim.subscribe_special_contrib(C6_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
                if !sim.mod_active(idx, SKILL_KEY) {
                    return;
                }
                if ae.info.attack_tag == tag::REACTION_STELLAR_SWIRL {
                    ae.info.elevation += 0.25;
                }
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

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields[0].as_str() {
            "lead-vocal" => {
                if !sim.mod_active(idx, A4_KEY) {
                    Some(Ok(0.0))
                } else {
                    Some(Ok(sim.ivar(idx, "vodyanitsa-lead-vocal") as f64))
                }
            }
            "chorus" => {
                if !sim.mod_active(idx, A4_KEY) {
                    Some(Ok(0.0))
                } else {
                    Some(Ok(sim.ivar(idx, "vodyanitsa-chorus") as f64))
                }
            }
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
                let travel = *params.get("travel").unwrap_or(&10);
                let nc = sim.chars[idx].normal_counter as usize;
                let mut windup = 0;
                if nc == 0 {
                    match sim.anim_state {
                        AnimState::ChargeAttack | AnimState::NormalAttack | AnimState::Skill => windup = 9,
                        AnimState::Burst => windup = 2,
                        _ => {}
                    }
                }

                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Hydro);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                let ap = if nc == 3 {
                    pat_box_player_to_primary(sim, None, ATTACK_SIZE[3][0], ATTACK_SIZE[3][1])
                } else {
                    sim.pat_circle_player_to_primary(ATTACK_SIZE[nc][0])
                };
                sim.queue_attack(
                    ai,
                    ap,
                    ATTACK_HITMARKS[nc] + windup,
                    ATTACK_HITMARKS[nc] + windup + travel,
                    Vec::new(),
                );

                let atk_spd = sim.stat(idx, ATK_SPD);
                let info = ActionInfo {
                    frames: Frames::NormalWindup { table: &ATTACK_FRAMES, row: nc, atk_spd, windup },
                    animation_length: ATTACK_FRAMES[nc][INVALID] + windup,
                    can_queue_after: ATTACK_HITMARKS[nc] + windup,
                    state: AnimState::NormalAttack,
                    queued: Vec::new(),
                    paused_char: None,
                };
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let travel = *params.get("travel").unwrap_or(&10);
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Hydro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];

                let windup = match sim.anim_state {
                    AnimState::Idle | AnimState::Burst => IDLE_WINDUP,
                    AnimState::Skill => 17,
                    AnimState::ChargeAttack => 32,
                    _ => 0,
                };

                let e = sim.primary_target();
                let ap = sim.pat_circle_on_enemy(e, 2.0);
                sim.queue_attack(ai, ap, CHARGE_HITMARK + windup, CHARGE_HITMARK + windup + travel, Vec::new());

                let w = windup;
                let info = ActionInfo {
                    frames: Frames::Dynamic(Rc::new(move |_s: &Sim, next: Action| CHARGE_FRAMES[next.index()] + w)),
                    animation_length: CHARGE_FRAMES[INVALID] + w,
                    can_queue_after: CHARGE_HITMARK + w,
                    state: AnimState::ChargeAttack,
                    queued: Vec::new(),
                    paused_char: None,
                };
                Ok(info)
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Rechitativ: Sonorous Dawn", tag::ELEMENTAL_ART, Element::Hydro);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                ai.use_hp = true;

                let ap = sim.pat_circle_on_player(None, 5.5);
                sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, vec![particle_cb(idx)]);

                let src = sim.f;
                sim.set_var(idx, "vodyanitsa-skill-src", src as f64);
                let dur = SKILL_DUR + c2_skill_dur_bonus(sim, idx);
                sim.add_task(Box::new(move |sim| skill_heal_task(sim, idx, src)), SKILL_FIRST_HEAL);
                sim.add_task(
                    Box::new(move |sim| horn_launch(sim, idx, src)),
                    SKILL_HITMARK + SKILL_FIRST_TICK - HORN_TRAVEL,
                );

                sim.add_status(idx, SKILL_KEY, dur, false);
                sim.set_cd(idx, Action::Skill, 16 * 60);

                a1_on_skill(sim, idx, src);
                sim.add_task(Box::new(move |sim| a4_on_skill(sim, idx)), SKILL_HITMARK + 1);
                // c6OnSkill
                if sim.chars[idx].cons >= 6 {
                    for ci in 0..sim.chars.len() {
                        sim.add_stat_mod(
                            ci,
                            C6_KEY,
                            dur,
                            false,
                            NO_STAT,
                            false,
                            Box::new(|_, _| {
                                let mut m = new_stats();
                                m[CRYO_P] = 0.6;
                                m[HYDRO_P] = 0.6;
                                Some(m)
                            }),
                            None,
                        );
                    }
                }

                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_HITMARK, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut mult = T::BURST[talent];
                if sim.mod_active(idx, SKILL_KEY) {
                    mult += T::BURSTBONUS[talent];
                }

                let mut ai = AttackInfo::new(idx, "Sink With Thee", tag::ELEMENTAL_BURST, Element::Hydro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = mult;
                ai.use_hp = true;

                let ap = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());

                sim.consume_energy(idx, 8);
                sim.set_cd(idx, Action::Burst, 15 * 60);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
