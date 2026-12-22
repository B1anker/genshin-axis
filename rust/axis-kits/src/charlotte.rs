use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::charlotte as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub struct CharlotteKit;
const MARK_TAG: u32 = 101;
const KAMERA_TAG: u32 = 102;
const FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(13, 32);
    t[0][ATTACK] = 23;
    t[0][CHARGE] = 25;
    t[0][SKILL] = 5;
    t[0][BURST] = 5;
    t[0][DASH] = 5;
    t[0][JUMP] = 6;
    t[0][SWAP] = 12;
    t[1] = init_normal_cancel_slice(25, 45);
    t[1][ATTACK] = 35;
    t[1][CHARGE] = 26;
    t[1][SKILL] = 15;
    t[1][BURST] = 17;
    t[1][DASH] = 16;
    t[1][JUMP] = 16;
    t[1][SWAP] = 16;
    t[2] = init_normal_cancel_slice(31, 74);
    t[2][CHARGE] = 66;
    t[2][SKILL] = 14;
    t[2][BURST] = 7;
    t[2][DASH] = 8;
    t[2][JUMP] = 7;
    t[2][WALK] = 70;
    t[2][SWAP] = 4;
    t
};
fn mark_tick(sim: &mut Sim, idx: usize, enemy: usize, source: i32, expiry: i32, hold: bool) {
    if sim.f >= expiry || sim.enemies[enemy].tags.get("charlotte-mark") != Some(&source) {
        return;
    }
    let mut ai = AttackInfo::new(
        idx,
        if hold {
            "Focused Impression Mark"
        } else {
            "Snappy Silhouette Mark"
        },
        tag::ELEMENTAL_ART,
        Element::Cryo,
    );
    ai.icd_tag = MARK_TAG;
    ai.icd_group = icd_group::CHARLOTTE_MARK;
    ai.durability = 25.0;
    ai.mult = if hold {
        t::SKILLHOLDMARK[char_talent(sim, idx, 1)]
    } else {
        t::SKILLPRESSMARK[char_talent(sim, idx, 1)]
    };
    let pat = AttackPattern::single_target(sim.enemies[enemy].key);
    sim.queue_attack(ai, pat, 0, 0, Vec::new());
    sim.add_task(
        Box::new(move |sim| mark_tick(sim, idx, enemy, source, expiry, hold)),
        90,
    );
}

fn c1_tick(sim: &mut Sim, idx: usize, target: usize) {
    if !sim.mod_active(target, "charlotte-c1") {
        return;
    }
    let atk = stats_total_atk(&sim.snapshot_stats(idx));
    sim.heal(idx, target, "Verification", atk * 0.8, sim.stat(idx, HEAL));
    sim.queue_char_task(target, Box::new(move |sim| c1_tick(sim, idx, target)), 120);
}

fn charlotte_heal(
    sim: &mut Sim,
    idx: usize,
    target: usize,
    message: &str,
    amount: f64,
    bonus: f64,
    party: bool,
) {
    if party { sim.heal_party_member(idx, target, message, amount, bonus); }
    else { sim.heal(idx, target, message, amount, bonus); }
    if sim.chars[idx].cons >= 1 && !sim.mod_active(target, "charlotte-c1") {
        sim.add_status(target, "charlotte-c1", 360, true);
        c1_tick(sim, idx, target);
    }
}

impl CharacterKit for CharlotteKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].ascension >= 4 {
            let mut fontaine = 0;
            let mut other = 0;
            for (i, c) in sim.chars.iter().enumerate() {
                if i == idx {
                    continue;
                }
                if axis_data::character(&c.key).map(|x| x.region) == Some("ASSOC_TYPE_FONTAINE") {
                    fontaine += 1
                } else {
                    other += 1
                }
            }
            let amount: StatFn = Box::new(move |_, _| {
                let mut s = new_stats();
                s[HEAL] = fontaine as f64 * 0.05;
                s[CRYO_P] = other as f64 * 0.05;
                Some(s)
            });
            sim.add_stat_mod(idx, "charlotte-a4", -1, false, NO_STAT, false, amount, None);
        }
        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_TARGET_DIED, "charlotte-a1", move |sim, event| {
                let Event::TargetDied { enemy, .. } = event else {
                    return;
                };
                if sim.enemies[*enemy]
                    .tags
                    .get("charlotte-hold-expiry")
                    .copied()
                    .unwrap_or(0)
                    <= sim.f
                {
                    return;
                }
                let count = sim.ivar(idx, "charlotte-a1-count");
                if count >= 4 {
                    return;
                }
                if count == 0 {
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.set_var(idx, "charlotte-a1-count", 0.0)),
                        720,
                    );
                }
                sim.set_var(idx, "charlotte-a1-count", (count + 1) as f64);
                sim.reduce_action_cooldown(idx, Action::Skill, 120);
            });
        }
        if sim.chars[idx].cons >= 6 {
            sim.subscribe(EV_ENEMY_DAMAGE, "charlotte-c6", move |sim, event| {
                let Event::EnemyDamage {
                    enemy,
                    actor,
                    attack_tag,
                    ..
                } = event
                else {
                    return;
                };
                if *actor != sim.active
                    || !matches!(*attack_tag, tag::NORMAL | tag::EXTRA)
                    || sim.mod_active(idx, "charlotte-c6-icd")
                    || sim.enemies[*enemy]
                        .tags
                        .get("charlotte-hold-expiry")
                        .copied()
                        .unwrap_or(0)
                        <= sim.f
                {
                    return;
                }
                sim.add_status(idx, "charlotte-c6-icd", 360, true);
                let pos = sim.enemies[*enemy].pos;
                sim.add_task(
                    Box::new(move |sim| {
                        let mut ai = AttackInfo::new(
                            idx,
                            "A Summation of Interest (C6)",
                            tag::ELEMENTAL_BURST,
                            Element::Cryo,
                        );
                        ai.durability = 25.0;
                        ai.mult = 1.8;
                        ai.hitlag_factor = 0.02;
                        ai.can_be_defense_halted = true;
                        ai.is_deployable = true;
                        let pat = AttackPattern::new_circle(pos, 3.5, default_direction(), 360.0);
                        sim.queue_attack(ai, pat, 0, 0, Vec::new());
                        let healpat =
                            AttackPattern::new_circle(pos, 5.0, default_direction(), 360.0);
                        if sim.player_in_shape(&healpat) {
                            let heal = stats_total_atk(&sim.snapshot_stats(idx)) * 0.42;
                            charlotte_heal(
                                sim,
                                idx,
                                sim.active,
                                "charlotte-c6-heal",
                                heal,
                                sim.stat(idx, HEAL),
                                false,
                            );
                        }
                    }),
                    14,
                );
            });
        }
        Ok(())
    }
    fn on_enemy_hit_event(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        attack: &mut AttackEvent,
        enemy: usize,
    ) {
        if sim.chars[idx].cons < 4
            || !matches!(
                attack.info.abil.as_str(),
                "Still Photo: Comprehensive Confirmation" | "Still Photo: Kamera"
            )
        {
            return;
        }
        let marked = sim.enemies[enemy]
            .tags
            .get("charlotte-mark-expiry")
            .copied()
            .unwrap_or(0)
            > sim.f;
        let count = sim.ivar(idx, "charlotte-c4-count");
        if !marked || count >= 5 {
            return;
        }
        if count == 0 {
            sim.add_task(
                Box::new(move |sim| sim.set_var(idx, "charlotte-c4-count", 0.0)),
                1200,
            );
        }
        sim.set_var(idx, "charlotte-c4-count", (count + 1) as f64);
        attack.snapshot.stats[DMG_P] += 0.1;
        if attack.snapshot.tracing {
            let mut source = TraceSource::base("charlotte-c4", "event", 0.1);
            source.column = DMG_P;
            attack.snapshot.trace_bonuses.push(source);
        }
        sim.add_energy(idx, "charlotte-c4", 2.0);
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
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
                let n = sim.chars[idx].normal_counter as usize;
                let hm = [13, 25, 31][n];
                let mut ai =
                    AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Cryo);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.durability = 25.0;
                ai.mult = t::ATTACK[n][char_talent(sim, idx, 0)];
                let pat = sim.pat_circle_player_to_primary([1.0, 1.0, 2.0][n]);
                sim.queue_attack(ai, pat, hm, hm, Vec::new());
                let mut info = normal_attack_info(sim, idx, &FRAMES, n, hm);
                info.can_queue_after = [5, 15, 4][n];
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let hold = (*params.get("hold").unwrap_or(&0)).clamp(0, 809);
                let holding = hold > 0;
                sim.set_var(idx, "charlotte-last-hold", if holding { 1.0 } else { 0.0 });
                let mut ai = AttackInfo::new(
                    idx,
                    if holding {
                        "Framing: Freezing Point Composition (Hold)"
                    } else {
                        "Framing: Freezing Point Composition"
                    },
                    tag::ELEMENTAL_ART,
                    Element::Cryo,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.durability = 25.0;
                ai.mult = if holding {
                    t::SKILLHOLD[char_talent(sim, idx, 1)]
                } else {
                    t::SKILLPRESS[char_talent(sim, idx, 1)]
                };
                let cb: AttackCallback =
                    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                        if !cb.target_is_enemy {
                            return;
                        }
                        let Some(e) = sim.enemies.iter().position(|en| en.key == cb.target_key)
                        else {
                            return;
                        };
                        let delay = sim.chars[idx].particle_delay;
                        sim.queue_particle(
                            "charlotte",
                            if holding { 5.0 } else { 3.0 },
                            Element::Cryo,
                            delay,
                        );
                        let count = sim.ivar(idx, "charlotte_marks");
                        if count >= 5 {
                            return;
                        }
                        sim.set_var(idx, "charlotte_marks", (count + 1) as f64);
                        let f = sim.f;
                        sim.enemies[e].tags.insert("charlotte-mark".into(), f);
                        let expiry = f + if holding { 774 } else { 408 };
                        sim.enemies[e]
                            .tags
                            .insert("charlotte-mark-expiry".into(), expiry);
                        sim.enemies[e].tags.insert(
                            "charlotte-hold-expiry".into(),
                            if holding { expiry } else { 0 },
                        );
                        sim.queue_enemy_task(
                            e,
                            Box::new(move |sim| mark_tick(sim, idx, e, f, expiry, holding)),
                            90,
                        );
                        if sim.chars[idx].cons >= 2 {
                            let hits = sim.ivar(idx, "charlotte-c2-hits");
                            if hits < 3 {
                                let hits = hits + 1;
                                sim.set_var(idx, "charlotte-c2-hits", hits as f64);
                                let amount: StatFn = Box::new(move |_, _| {
                                    let mut stats = new_stats();
                                    stats[ATKP] = 0.1 * hits as f64;
                                    Some(stats)
                                });
                                sim.add_stat_mod(
                                    idx,
                                    "charlotte-c2",
                                    720,
                                    true,
                                    ATKP,
                                    false,
                                    amount,
                                    None,
                                );
                            }
                        }
                    }));
                sim.set_var(idx, "charlotte_marks", 0.0);
                sim.set_var(idx, "charlotte-c2-hits", 0.0);
                let (hm, pat, cd, delay) = if holding {
                    (
                        hold + 111,
                        sim.pat_box_on_player(Some(Point::new(1.3, 0.0)), 4.5, 30.0),
                        1080,
                        hold + 109,
                    )
                } else {
                    (31, sim.pat_box_on_player(None, 4.0, 8.0), 720, 29)
                };
                sim.queue_attack(ai, pat, 0, hm, vec![cb]);
                sim.set_cd_with_delay(idx, Action::Skill, cd, delay);
                let mut fr = init_abil_slice(if holding { hold + 137 } else { 49 });
                if holding {
                    fr[ATTACK] = hold + 132;
                    fr[CHARGE] = hold + 132;
                    fr[SKILL] = hold + 130;
                    fr[BURST] = hold + 130;
                    fr[WALK] = hold + 136;
                    fr[SWAP] = hold + 134;
                } else {
                    fr[ATTACK] = 42;
                    fr[SKILL] = 48;
                    fr[BURST] = 42;
                    fr[DASH] = 42;
                    fr[JUMP] = 42;
                    fr[WALK] = 42;
                    fr[SWAP] = 41;
                }
                Ok(ActionInfo::abil(
                    fr,
                    if holding { fr[BURST] } else { fr[SWAP] },
                    AnimState::Skill,
                ))
            }
            Action::Charge => {
                let windup = match sim.anim_state {
                    AnimState::NormalAttack => 14,
                    AnimState::Skill if sim.ivar(idx, "charlotte-last-hold") == 0 => 8,
                    AnimState::Burst => 3,
                    _ => 0,
                };
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Cryo);
                ai.durability = 25.0;
                ai.mult = t::CHARGE[talent];
                let pos = sim.enemies[sim.primary_enemy_idx()].pos;
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let pat = AttackPattern::new_circle(pos, 2.5, default_direction(), 360.0);
                        sim.queue_attack(ai, pat, 0, 0, Vec::new());
                        sim.queue_char_task(
                            idx,
                            Box::new(move |sim| {
                                if sim.mod_active(idx, "spiritbreath-thorn-icd") {
                                    return;
                                }
                                sim.add_status(idx, "spiritbreath-thorn-icd", 360, true);
                                let mut arkhe = AttackInfo::new(
                                    idx,
                                    "Spiritbreath Thorn (charlotte)",
                                    tag::EXTRA,
                                    Element::Cryo,
                                );
                                arkhe.strike_type = StrikeType::Pierce;
                                arkhe.mult = t::ARKHE[talent];
                                arkhe.ignore_infusion = true;
                                let pat =
                                    AttackPattern::new_circle(pos, 2.5, default_direction(), 360.0);
                                sim.queue_attack(arkhe, pat, 0, 0, Vec::new());
                            }),
                            30,
                        );
                    }),
                    67 - windup,
                );
                let mut fr = init_abil_slice(84 - windup);
                fr[ATTACK] = 79 - windup;
                fr[SKILL] = 71 - windup;
                fr[BURST] = 71 - windup;
                fr[DASH] = 21 - windup;
                fr[JUMP] = 21 - windup;
                fr[WALK] = 74 - windup;
                fr[SWAP] = 60 - windup;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::ChargeAttack))
            }
            Action::LowPlunge | Action::HighPlunge => {
                if sim.airborne != AirborneSource::Xianyun {
                    return Err(format!("{} can only be used while airborne", action.name()));
                }
                let high = action == Action::HighPlunge;
                let talent = char_talent(sim, idx, 0);
                if *params.get("collision").unwrap_or(&0) > 0 {
                    let mut ai =
                        AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Cryo);
                    ai.mult = t::COLLISION[talent];
                    let pat = sim.pat_circle_on_player(None, 1.5);
                    sim.queue_attack(ai, pat, 38, 38, Vec::new());
                }
                let hitmark = if high { 46 } else { 44 };
                let mut ai = AttackInfo::new(
                    idx,
                    if high { "High Plunge" } else { "Low Plunge" },
                    tag::PLUNGE,
                    Element::Cryo,
                );
                ai.durability = 25.0;
                ai.mult = if high {
                    t::HIGHPLUNGE[talent]
                } else {
                    t::LOWPLUNGE[talent]
                };
                let pat = sim.pat_circle_on_player(None, if high { 3.5 } else { 3.0 });
                sim.queue_attack(ai, pat, hitmark, hitmark, Vec::new());
                let mut frames = init_abil_slice(if high { 67 } else { 65 });
                frames[ATTACK] = if high { 59 } else { 57 };
                frames[CHARGE] = if high { 50 } else { 47 };
                frames[SKILL] = if high { 58 } else { 57 };
                frames[BURST] = if high { 59 } else { 56 };
                frames[DASH] = hitmark;
                frames[WALK] = if high { 66 } else { 64 };
                frames[SWAP] = if high { 50 } else { 48 };
                Ok(ActionInfo::abil(frames, hitmark, AnimState::PlungeAttack))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "Still Photo: Comprehensive Confirmation",
                    tag::ELEMENTAL_BURST,
                    Element::Cryo,
                );
                ai.durability = 50.0;
                ai.mult = t::BURST[talent];
                let snap = snap_for(sim, idx, &mut ai);
                let atk = stats_total_atk(&snap.stats);
                let bonus = snap.stats[HEAL];
                let heal = t::BURSTINITIALHEALFLAT[talent] + atk * t::BURSTINITIALHEALPER[talent];
                let dotheal = t::BURSTDOTHEALFLAT[talent] + atk * t::BURSTDOTHEALPER[talent];
                let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 4.5)), 6.0);
                let healpat = sim.pat_circle_on_player(Some(Point::new(0.0, 4.5)), 7.0);
                sim.queue_attack(ai.clone(), pat.clone(), 0, 53, Vec::new());
                ai.abil = "Still Photo: Kamera".into();
                ai.mult = t::BURSTDOT[talent];
                ai.icd_tag = KAMERA_TAG;
                ai.icd_group = icd_group::CHARLOTTE_KAMERA;
                ai.durability = 25.0;
                sim.add_task(
                    Box::new(move |sim| {
                        for i in 0..sim.chars.len() {
                            charlotte_heal(
                                sim,
                                idx,
                                i,
                                "Still Photo: Comprehensive Confirmation",
                                heal,
                                bonus,
                                true,
                            )
                        }
                        for hm in [95, 119, 143, 166, 179, 203, 226, 249] {
                            let (ai, snap, pat, healpat) =
                                (ai.clone(), snap.clone(), pat.clone(), healpat.clone());
                            sim.add_task(
                                Box::new(move |sim| {
                                    sim.queue_attack_with_snap(ai, snap, pat, 0, Vec::new());
                                    if sim.player_in_shape(&healpat) {
                                        charlotte_heal(
                                            sim,
                                            idx,
                                            sim.active,
                                            "Still Photo: Kamera",
                                            dotheal,
                                            bonus,
                                            false,
                                        )
                                    }
                                }),
                                hm - 53,
                            );
                        }
                    }),
                    53,
                );
                sim.consume_energy(idx, 7);
                sim.set_cd(idx, Action::Burst, 1200);
                let mut fr = init_abil_slice(70);
                fr[ATTACK] = 68;
                fr[CHARGE] = 68;
                fr[SKILL] = 69;
                fr[DASH] = 57;
                fr[JUMP] = 58;
                fr[SWAP] = 68;
                Ok(ActionInfo::abil(fr, 57, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
