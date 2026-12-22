use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::kukishinobu as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct KukiShinobuKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(12, 23);
    t[0][ATTACK] = 19;
    t[1] = init_normal_cancel_slice(13, 27);
    t[1][ATTACK] = 17;
    t[2] = init_normal_cancel_slice(13, 50);
    t[2][ATTACK] = 42;
    t[3] = init_normal_cancel_slice(23, 57);
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[12], &[13], &[13], &[23]];

fn ring_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, "kuki-particle-icd") {
            return;
        }
        sim.add_status(idx, "kuki-particle-icd", 12, false);
        if sim.rng.float64() < 0.45 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("kukishinobu", 1.0, Element::Electro, delay);
        }
    }))
}

fn ring_tick(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "ring_src") != src {
        return;
    }
    let talent = char_talent(sim, idx, 1);
    let mut ai = attack_info(
        idx,
        "Grass Ring of Sanctification",
        tag::ELEMENTAL_ART,
        Element::Electro,
        T::SKILLDOT[talent],
    );
    if sim.chars[idx].ascension >= 4 {
        ai.flat_dmg = sim.stat(idx, EM) * 0.25;
    }
    let ap = sim.pat_circle_on_player(None, 4.0);
    sim.queue_attack(ai, ap, 2, 2, vec![ring_particle_cb(idx)]);

    let mut heal = T::SKILLHEALPP[talent] * sim.char_max_hp(idx) + T::SKILLHEALFLAT[talent];
    if sim.chars[idx].ascension >= 4 {
        heal += sim.stat(idx, EM) * 0.75;
    }
    let bonus = sim.stat(idx, HEAL);
    let active = sim.active;
    sim.heal(
        idx,
        active,
        "Grass Ring of Sanctification Healing",
        heal,
        bonus,
    );
    if sim.mod_active(idx, "kuki-e") {
        sim.add_task(Box::new(move |sim| ring_tick(sim, idx, src)), 90);
    }
}

impl CharacterKit for KukiShinobuKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].ascension >= 1 {
            sim.add_stat_mod(
                idx,
                "kuki-a1",
                -1,
                false,
                HEAL,
                false,
                Box::new(|sim, ci| {
                    if sim.chars[ci].hp_ratio > 0.5 {
                        return None;
                    }
                    let mut st = new_stats();
                    st[HEAL] = 0.15;
                    Some(st)
                }),
                None,
            );
        }
        if sim.chars[idx].cons >= 4 {
            sim.subscribe(EV_ENEMY_DAMAGE, "kuki-c4", move |sim, ev| {
                let Event::EnemyDamage {
                    enemy,
                    actor,
                    attack_tag,
                    ..
                } = ev
                else {
                    return;
                };
                if sim.mod_active(idx, "kuki-c4-icd")
                    || !sim.mod_active(idx, "kuki-e")
                    || *actor != sim.active
                    || !matches!(*attack_tag, tag::NORMAL | tag::EXTRA | tag::PLUNGE)
                {
                    return;
                }
                sim.add_status(idx, "kuki-c4-icd", 300, true);
                let mut ai = attack_info(
                    idx,
                    "Thundergrass Mark (C4)",
                    tag::ELEMENTAL_ART,
                    Element::Electro,
                    0.0,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.flat_dmg = sim.char_max_hp(idx) * 0.097;
                let ap = sim.pat_circle_on_enemy(*enemy, 2.0);
                sim.queue_attack(ai, ap, 5, 5, vec![ring_particle_cb(idx)]);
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

    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                let mut ai = attack_info(
                    idx,
                    format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Physical,
                    T::AUTO[n][t],
                );
                ai.strike_type = StrikeType::Slash;
                ai.hitlag_halt_frames = [1.8, 1.8, 3.6, 6.0][n];
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let ap = sim.pat_circle_on_player(None, [1.5, 1.5, 3.0, 2.2][n]);
                let hm = ATTACK_HITMARKS[n][0];
                sim.queue_attack(ai, ap, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                for (i, hitmark) in [14, 25].into_iter().enumerate() {
                    let mut ai = attack_info(
                        idx,
                        format!("Charge {i}"),
                        tag::EXTRA,
                        Element::Physical,
                        T::CHARGE[i][talent],
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    ai.hitlag_halt_frames = [0.0, 6.0][i];
                    ai.can_be_defense_halted = i == 1;
                    let ap = sim.pat_circle_on_player(None, 2.8);
                    sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
                }
                let mut frames = simple_ability_frames(35, 31);
                frames[SWAP] = 29;
                Ok(ActionInfo::abil(frames, 25, AnimState::ChargeAttack))
            }
            Action::Skill => {
                if sim.chars[idx].hp_ratio > 0.2 {
                    let max_hp = sim.char_max_hp(idx);
                    let current = sim.current_hp(idx);
                    let drain = (current * 0.3).min(current - max_hp * 0.2);
                    sim.chars[idx].hp_ratio = ((current - drain) / max_hp).max(0.0);
                    if sim.chars[idx].cons >= 6
                        && sim.chars[idx].hp_ratio <= 0.25
                        && !sim.mod_active(idx, "kuki-c6-icd")
                    {
                        sim.add_status(idx, "kuki-c6-icd", 3600, false);
                        add_stat(sim, idx, "kuki-c6", 900, EM, 150.0);
                    }
                }
                let talent = char_talent(sim, idx, 1);
                let mut ai = attack_info(
                    idx,
                    "Sanctifying Ring",
                    tag::ELEMENTAL_ART,
                    Element::Electro,
                    T::SKILL[talent],
                );
                ai.strike_type = StrikeType::Blunt;
                ai.flat_dmg = sim.stat(idx, EM) * 0.25;
                let ap = sim.pat_circle_on_player(None, 4.0);
                sim.queue_attack(ai, ap, 11, 11, Vec::new());
                let duration = if sim.chars[idx].cons >= 2 { 900 } else { 720 };
                let src = sim.f;
                sim.set_var(idx, "ring_src", src as f64);
                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_status(idx, "kuki-e", duration, false);
                        sim.add_task(Box::new(move |sim| ring_tick(sim, idx, src)), 90);
                    }),
                    23,
                );
                sim.set_cd_with_delay(idx, Action::Skill, 900, 7);
                let mut frames = simple_ability_frames(52, 11);
                frames[ATTACK] = 50;
                frames[DASH] = 12;
                frames[SWAP] = 50;
                Ok(ActionInfo::abil(frames, 11, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = attack_info(
                    idx,
                    "Gyoei Narukami Kariyama Rite",
                    tag::ELEMENTAL_BURST,
                    Element::Electro,
                    0.0,
                );
                ai.flat_dmg = sim.char_max_hp(idx) * T::BURST[talent];
                let snap = snap_for(sim, idx, &mut ai);
                let count = if sim.chars[idx].hp_ratio <= 0.5 {
                    12
                } else {
                    7
                };
                let radius = if sim.chars[idx].cons >= 1 { 6.0 } else { 4.0 };
                for i in 0..count {
                    let ap = sim.pat_circle_player_to_primary(radius);
                    sim.queue_attack_with_snap(
                        ai.clone(),
                        snap.clone(),
                        ap,
                        50 + i * 17,
                        Vec::new(),
                    );
                }
                sim.consume_energy(idx, 4);
                sim.set_cd(idx, Action::Burst, 900);
                let mut frames = simple_ability_frames(63, 62);
                frames[ATTACK] = 62;
                frames[SKILL] = 62;
                frames[SWAP] = 62;
                Ok(ActionInfo::abil(frames, 62, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
