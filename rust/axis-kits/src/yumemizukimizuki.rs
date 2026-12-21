use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::AttackPattern;
use axis_core::sim::*;
use axis_core::stellar::RADIANCE_SWIRL_KEY;
use axis_data::talents::yumemizukimizuki as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct YumemizukiMizukiKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(7, 34);
    t[0][ATTACK] = 18;
    t[0][CHARGE] = 20;
    t[0][SKILL] = 10;
    t[0][BURST] = 9;
    t[0][DASH] = 10;
    t[0][SWAP] = 13;
    t[1] = init_normal_cancel_slice(19, 38);
    t[1][ATTACK] = 37;
    t[1][CHARGE] = 36;
    t[1][SKILL] = 21;
    t[1][BURST] = 20;
    t[1][DASH] = 21;
    t[1][JUMP] = 21;
    t[1][SWAP] = 21;
    t[2] = init_normal_cancel_slice(37, 98);
    t[2][ATTACK] = 73;
    t[2][SKILL] = 41;
    t[2][BURST] = 40;
    t[2][DASH] = 41;
    t[2][JUMP] = 41;
    t[2][WALK] = 72;
    t[2][SWAP] = 41;
    t
};
const ATTACK_HITMARKS: [i32; 3] = [7, 19, 37];

fn attack_info(idx: usize, name: impl Into<String>, attack_tag: i32, element: Element, mult: f64) -> AttackInfo {
    let name = name.into();
    let mut ai = AttackInfo::new(idx, &name, attack_tag, element);
    ai.icd_tag = match attack_tag {
        tag::NORMAL => icd_tag::NORMAL_ATTACK,
        tag::EXTRA => icd_tag::EXTRA_ATTACK,
        tag::ELEMENTAL_ART => icd_tag::ELEMENTAL_ART,
        tag::ELEMENTAL_BURST => icd_tag::ELEMENTAL_BURST,
        _ => icd_tag::NONE,
    };
    ai.durability = 25.0;
    ai.mult = mult;
    ai
}

fn simple_ability_frames(animation: i32, earliest: i32) -> [i32; FRAMES_LEN] {
    let mut frames = init_abil_slice(animation);
    frames[DASH] = earliest;
    frames[JUMP] = earliest;
    frames
}

fn add_stat(sim: &mut Sim, idx: usize, key: &str, duration: i32, stat: usize, value: f64) {
    let amount: StatFn = Box::new(move |_, _| {
        let mut stats = new_stats();
        stats[stat] = value;
        Some(stats)
    });
    sim.add_stat_mod(idx, key, duration, true, stat, false, amount, None);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy
            || sim.mod_active(idx, "mizuki-particle-icd")
            || sim.ivar(idx, "particles_remaining") <= 0
        {
            return;
        }
        sim.add_status(idx, "mizuki-particle-icd", 30, false);
        let remaining = sim.ivar(idx, "particles_remaining") - 1;
        sim.set_var(idx, "particles_remaining", remaining as f64);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("yumemizukimizuki", 1.0, Element::Anemo, delay);
    }))
}

#[allow(clippy::too_many_arguments)]
fn queue_cloud_task(
    sim: &mut Sim,
    idx: usize,
    src: i32,
    hitmark: i32,
    ai: AttackInfo,
    snap: Snapshot,
    travel: i32,
) {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            if sim.ivar(idx, "cloud_src") != src || !sim.mod_active(idx, "dreamdrifter-state") {
                return;
            }
            let skipped = sim.ivar(idx, "cloud_skip_ticks");
            if skipped > 0 {
                sim.set_var(idx, "cloud_skip_ticks", 0.0);
                queue_cloud_task(sim, idx, src, 15 * skipped, ai, snap, travel);
                return;
            }
            let ap = sim.pat_circle_player_to_primary(4.0);
            sim.queue_attack_with_snap(
                ai.clone(),
                snap.clone(),
                ap,
                travel,
                vec![particle_cb(idx)],
            );
            queue_cloud_task(sim, idx, src, 44, ai, snap, travel);
        }),
        hitmark,
    );
}

fn revelation_share_em(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "cloud_src") != src || !sim.mod_active(idx, "dreamdrifter-state") {
        return;
    }
    let em = sim.non_extra_stat(idx, EM) * 0.1;
    sim.set_var(idx, "revelation_em", em);
    sim.queue_char_task(
        idx,
        Box::new(move |sim| revelation_share_em(sim, idx, src)),
        30,
    );
}

fn revelation(sim: &Sim, idx: usize) -> bool {
    *sim.chars[idx].params.get("revelation").unwrap_or(&1) > 0
}

fn a1_extend(sim: &mut Sim, idx: usize, actor: usize) {
    if actor != idx
        || !sim.mod_active(idx, "dreamdrifter-state")
        || sim.ivar(idx, "a1_extensions") <= 0
        || sim.mod_active(idx, "mizuki-a1-icd")
    {
        return;
    }
    sim.add_status(idx, "mizuki-a1-icd", 18, true);
    if let Some(m) = sim.chars[idx]
        .mods
        .iter_mut()
        .find(|m| m.key == "dreamdrifter-state" && m.active(sim.f))
    {
        m.expiry += 150;
    }
    let remaining = sim.ivar(idx, "a1_extensions") - 1;
    sim.set_var(idx, "a1_extensions", remaining as f64);
}

fn revelation_swirl(sim: &mut Sim, idx: usize, actor: usize) {
    if actor != idx
        || !sim.mod_active(idx, "dreamdrifter-state")
        || sim.mod_active(idx, "dreamdrifter-buff-icd")
        || sim.mod_active(idx, "dreamdrifter-buff")
    {
        return;
    }
    sim.add_status(idx, "dreamdrifter-buff-icd", 150, true);
    let src = sim.ivar(idx, "cloud_src");
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            if sim.ivar(idx, "cloud_src") != src || !sim.mod_active(idx, "dreamdrifter-state") {
                return;
            }
            sim.add_status(idx, "dreamdrifter-buff", -1, false);
        }),
        15,
    );
}

fn revelation_skill_hit(sim: &mut Sim, idx: usize, enemy: usize, ae: &mut AttackEvent) {
    if ae.info.abil != "Dreamdrifter Continuous Attack"
        || ae.info.actor_index != idx
        || !sim.mod_active(idx, "dreamdrifter-state")
        || !sim.mod_active(idx, "dreamdrifter-buff")
    {
        return;
    }
    sim.queue_char_task(idx, Box::new(move |sim| sim.delete_mod(idx, "dreamdrifter-buff")), 15);
    let em = sim.stat(idx, EM);
    let flat = 10.0 * em;
    ae.info.flat_dmg += flat;
    if sim.tracing {
        ae.info.trace_flat.push(TraceSource::base("mizuki-on-skill-hit", "event", flat));
    }
    if !sim.mod_active(idx, RADIANCE_SWIRL_KEY) {
        return;
    }
    let mut extra = AttackInfo::new(idx, "Dreamdrifter (Stellar Swirl)", tag::DIRECT_STELLAR_SWIRL, Element::Anemo);
    extra.use_em = true;
    extra.mult = 10.0;
    extra.ignore_def_percent = 1.0;
    extra.poise_dmg = 30.0;
    let key = sim.enemies[enemy].key;
    sim.queue_attack(extra, AttackPattern::single_target(key), 12, 12, Vec::new());
}

fn snack_effect(sim: &mut Sim, idx: usize, ai: AttackInfo, snap: Snapshot) {
    let active = sim.active;
    let c4 = sim.chars[idx].cons >= 4;
    let damage = sim.chars[active].hp_ratio > 0.7 || c4;
    let heal = sim.chars[active].hp_ratio <= 0.7 || c4;
    if damage {
        let ap = sim.pat_circle_player_to_primary(4.0);
        sim.queue_attack_with_snap(ai, snap, ap, 0, Vec::new());
    }
    if heal {
        let talent = char_talent(sim, idx, 2);
        let src = sim.stat(idx, EM) * T::SNACKHEALEM[talent] + T::SNACKHEALFLAT[talent];
        let bonus = sim.stat(idx, HEAL) + if active == idx { 1.0 } else { 0.0 };
        sim.heal(idx, active, "Snack Pick-Up", src, bonus);
    }
    if c4 && sim.ivar(idx, "c4_remaining") > 0 {
        let remaining = sim.ivar(idx, "c4_remaining") - 1;
        sim.set_var(idx, "c4_remaining", remaining as f64);
        sim.add_energy(idx, "mizuki-c4", 5.0);
    }
}

impl CharacterKit for YumemizukiMizukiKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if *sim.chars[idx].params.get("revelation").unwrap_or(&1) > 0 {
            let em = sim.non_extra_stat(idx, EM) * 0.1;
            sim.set_var(idx, "revelation_em", em);
            for ci in 0..sim.chars.len() {
                sim.add_stat_mod(
                    ci,
                    "mizuki-revelation-share-em",
                    -1,
                    false,
                    EM,
                    true,
                    Box::new(move |sim, _| {
                        if !sim.mod_active(idx, "dreamdrifter-state") {
                            return None;
                        }
                        let mut stats = new_stats();
                        stats[EM] = sim.var(idx, "revelation_em");
                        Some(stats)
                    }),
                    None,
                );
            }
        }
        if revelation(sim, idx) {
            sim.subscribe_enemy_hit("mizuki-on-skill-hit", move |sim, enemy, ae| {
                revelation_skill_hit(sim, idx, enemy, ae);
            });
            sim.subscribe(EV_STELLAR_SWIRL, "mizuki-ssw", move |sim, ev| {
                if let Event::StellarSwirl { actor, .. } = ev {
                    revelation_swirl(sim, idx, *actor);
                }
            });
            sim.subscribe(EV_ENEMY_DAMAGE, "mizuki-revelation-swirl", move |sim, ev| {
                let Event::EnemyDamage { actor, attack_tag, .. } = ev else {
                    return;
                };
                if matches!(*attack_tag, tag::SWIRL_PYRO | tag::SWIRL_HYDRO | tag::SWIRL_ELECTRO | tag::SWIRL_CRYO) {
                    revelation_swirl(sim, idx, *actor);
                }
            });
        }
        for ci in 0..sim.chars.len() {
            sim.add_react_bonus_mod(
                ci,
                "mizuki-swirl-buff",
                -1,
                false,
                Box::new(move |sim, _actor, ai| {
                    if !sim.mod_active(idx, "dreamdrifter-state") || ai.amped || ai.catalyzed {
                        return 0.0;
                    }
                    let talent = char_talent(sim, idx, 1);
                    let mult = match ai.attack_tag {
                        tag::SWIRL_PYRO | tag::SWIRL_HYDRO | tag::SWIRL_ELECTRO | tag::SWIRL_CRYO => T::SWIRLDMG[talent],
                        tag::DIRECT_STELLAR_SWIRL | tag::REACTION_STELLAR_SWIRL => T::STELLARSWIRLDMG[talent],
                        _ => return 0.0,
                    };
                    mult * sim.stat(idx, EM) * 0.01
                }),
            );
        }
        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_ENEMY_DAMAGE, "mizuki-a1", move |sim, ev| {
                let Event::EnemyDamage { actor, attack_tag, .. } = ev else {
                    return;
                };
                if matches!(*attack_tag, tag::SWIRL_PYRO | tag::SWIRL_HYDRO | tag::SWIRL_ELECTRO | tag::SWIRL_CRYO) {
                    a1_extend(sim, idx, *actor);
                }
            });
            sim.subscribe(EV_STELLAR_SWIRL, "mizuki-a1-ssw", move |sim, ev| {
                if let Event::StellarSwirl { actor, .. } = ev {
                    a1_extend(sim, idx, *actor);
                }
            });
        }
        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_ENEMY_HIT, "mizuki-a4", move |sim, ev| {
                let Event::EnemyHit { actor, element, .. } = ev else {
                    return;
                };
                if *actor == idx
                    || !sim.mod_active(idx, "dreamdrifter-state")
                    || sim.mod_active(idx, "mizuki-a4-icd")
                    || !matches!(
                        *element,
                        Element::Pyro | Element::Hydro | Element::Electro | Element::Cryo
                    )
                {
                    return;
                }
                sim.add_status(idx, "mizuki-a4-icd", 18, true);
                add_stat(sim, idx, "mizuki-a4", 240, EM, 100.0);
            });
        }
        if sim.chars[idx].cons >= 2 {
            for ci in 0..sim.chars.len() {
                if ci == idx {
                    continue;
                }
                sim.add_stat_mod(
                    ci,
                    "mizuki-c2",
                    -1,
                    false,
                    NO_STAT,
                    false,
                    Box::new(move |sim, _| {
                        if !sim.mod_active(idx, "dreamdrifter-state") {
                            return None;
                        }
                        let bonus = sim.non_extra_stat(idx, EM) * 0.0004;
                        let mut st = new_stats();
                        st[PYRO_P] = bonus;
                        st[HYDRO_P] = bonus;
                        st[ELECTRO_P] = bonus;
                        st[CRYO_P] = bonus;
                        Some(st)
                    }),
                    None,
                );
            }
        }
        sim.subscribe(EV_CHARACTER_SWAP, "mizuki-exit", move |sim, ev| {
            if matches!(ev, Event::CharacterSwap { prev, .. } if *prev == idx)
                && sim.mod_active(idx, "dreamdrifter-state")
            {
                sim.delete_mod(idx, "dreamdrifter-state");
                sim.delete_mod(idx, "dreamdrifter-buff");
                sim.set_var(idx, "cloud_src", -1.0);
            }
        });
        Ok(())
    }

    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if !sim.mod_active(idx, "dreamdrifter-state") {
            return None;
        }
        match action {
            Action::Skill => Some((true, Failure::NoFailure)),
            Action::Dash | Action::Swap | Action::Burst | Action::Walk => None,
            _ => Some((false, Failure::NoFailure)),
        }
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
                let travel = params.get("travel").copied().unwrap_or(10);
                let talent = char_talent(sim, idx, 0);
                let mut ai = attack_info(
                    idx,
                    format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Anemo,
                    T::ATTACK[n][talent],
                );
                ai.hitlag_factor = 0.05;
                ai.is_deployable = true;
                let ap = sim.pat_circle_player_to_primary(0.7);
                let hitmark = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, ap, hitmark, hitmark + travel, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai =
                    attack_info(idx, "Charge", tag::EXTRA, Element::Anemo, T::CHARGE[talent]);
                ai.icd_tag = icd_tag::NONE;
                ai.hitlag_factor = 0.05;
                let ap = sim.pat_circle_player_to_primary(3.5);
                sim.queue_attack(ai, ap, 39, 39, Vec::new());
                let mut frames = simple_ability_frames(81, 37);
                frames[ATTACK] = 62;
                frames[CHARGE] = 62;
                frames[SKILL] = 62;
                frames[BURST] = 60;
                frames[SWAP] = 64;
                Ok(ActionInfo::abil(frames, 37, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let mut frames = simple_ability_frames(50, 30);
                frames[BURST] = 34;
                frames[SWAP] = 30;
                if sim.mod_active(idx, "dreamdrifter-state") {
                    sim.delete_mod(idx, "dreamdrifter-state");
                    sim.delete_mod(idx, "dreamdrifter-buff");
                    sim.set_var(idx, "cloud_src", -1.0);
                    return Ok(ActionInfo::abil(frames, 30, AnimState::Skill));
                }
                let talent = char_talent(sim, idx, 1);
                let mut activation = attack_info(
                    idx,
                    "Aisa Utamakura Pilgrimage",
                    tag::ELEMENTAL_ART,
                    Element::Anemo,
                    T::SKILL[talent],
                );
                activation.icd_tag = icd_tag::NONE;
                activation.hitlag_factor = 0.05;
                let ap = sim.pat_circle_on_player(None, 5.5);
                sim.queue_attack(activation, ap, 0, 2, vec![particle_cb(idx)]);
                sim.set_var(idx, "particles_remaining", 4.0);
                sim.set_var(
                    idx,
                    "a1_extensions",
                    if sim.chars[idx].ascension >= 1 {
                        2.0
                    } else {
                        0.0
                    },
                );
                let travel = params.get("travel").copied().unwrap_or(30).clamp(0, 120);
                let skip = params.get("skip_ticks").copied().unwrap_or(0).max(0);
                sim.set_var(idx, "cloud_skip_ticks", skip as f64);
                sim.delete_mod(idx, "dreamdrifter-buff");
                sim.add_status(idx, "dreamdrifter-state", 300, true);
                let src = sim.f;
                sim.set_var(idx, "cloud_src", src as f64);
                let mut cloud = attack_info(
                    idx,
                    "Dreamdrifter Continuous Attack",
                    tag::ELEMENTAL_ART,
                    Element::Anemo,
                    T::CLOUDDMG[talent],
                );
                cloud.hitlag_factor = 0.05;
                cloud.icd_group = icd_group::MIZUKI_SKILL;
                let snap = snap_for(sim, idx, &mut cloud);
                queue_cloud_task(sim, idx, src, 18, cloud, snap, travel);
                if *sim.chars[idx].params.get("revelation").unwrap_or(&1) > 0 {
                    revelation_share_em(sim, idx, src);
                }
                sim.set_cd_with_delay(idx, Action::Skill, 900, 23);
                Ok(ActionInfo::abil(frames, 30, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut initial = attack_info(
                    idx,
                    "Anraku Secret Spring Therapy",
                    tag::ELEMENTAL_BURST,
                    Element::Anemo,
                    T::BURSTDMG[talent],
                );
                initial.icd_tag = icd_tag::NONE;
                initial.durability = 50.0;
                initial.hitlag_factor = 0.05;
                let ap = sim.pat_circle_player_to_primary(8.0);
                sim.queue_attack(initial, ap, 93, 93, Vec::new());
                sim.add_status(idx, "mizuki-burst", 720, false);
                sim.set_var(
                    idx,
                    "c4_remaining",
                    if sim.chars[idx].cons >= 4 { 4.0 } else { 0.0 },
                );
                let pickup_delay = params.get("snack_delay").copied().unwrap_or(18).max(18);
                for i in 1..=8 {
                    let mut snack = attack_info(
                        idx,
                        "Munen Shockwave",
                        tag::ELEMENTAL_BURST,
                        Element::Anemo,
                        T::SNACKDMG[talent],
                    );
                    snack.hitlag_factor = 0.05;
                    sim.add_task(
                        Box::new(move |sim| {
                            // Go randomizes snack Y/X magnitude and sign on spawn. Keep the
                            // same four draws so subsequent crit and energy rolls stay aligned.
                            sim.rng.float64();
                            sim.rng.float64();
                            sim.rng.float64();
                            sim.rng.float64();
                            let snap = snap_for(sim, idx, &mut snack);
                            sim.add_task(
                                Box::new(move |sim| snack_effect(sim, idx, snack, snap)),
                                pickup_delay,
                            );
                        }),
                        93 + 90 * i,
                    );
                }
                sim.consume_energy(idx, 4);
                sim.set_cd_with_delay(idx, Action::Burst, 900, 1);
                let mut frames = simple_ability_frames(94, 91);
                frames[ATTACK] = 93;
                frames[CHARGE] = 92;
                frames[SKILL] = 93;
                frames[DASH] = 91;
                frames[JUMP] = 93;
                frames[WALK] = 92;
                Ok(ActionInfo::abil(frames, 91, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
