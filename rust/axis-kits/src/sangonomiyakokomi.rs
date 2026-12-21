use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::sangonomiyakokomi as T;
use axis_gcsl::attr::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

pub struct SangonomiyaKokomiKit;
const FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(2, 30);
    t[0][ATTACK] = 14;
    t[0][CHARGE] = 19;
    t[1] = init_normal_cancel_slice(9, 34);
    t[1][ATTACK] = 30;
    t[2] = init_normal_cancel_slice(26, 65);
    t[2][CHARGE] = 60;
    t[2][WALK] = 60;
    t
};
const HITMARKS: [&[i32]; 3] = [&[2], &[9], &[26]];
fn burst_bonus(sim: &Sim, idx: usize, tag: i32) -> f64 {
    if !sim.mod_active(idx, "kokomiburst") {
        return 0.0;
    }
    let t = char_talent(sim, idx, 2);
    sim.char_max_hp(idx)
        * match tag {
            tag::NORMAL => T::BURSTBONUSNORMAL[t],
            tag::EXTRA => T::BURSTBONUSCHARGE[t],
            tag::ELEMENTAL_ART => T::BURSTBONUSSKILL[t],
            _ => 0.0,
        }
}
fn burst_heal_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if done.get() || !cb.target_is_enemy || !sim.mod_active(idx, "kokomiburst") {
            return;
        }
        done.set(true);
        let t = char_talent(sim, idx, 2);
        let hp = sim.char_max_hp(idx);
        let base = T::BURSTHEALPCT[t] * hp + T::BURSTHEALFLAT[t];
        let bonus = sim.stat(idx, HEAL);
        for ci in 0..sim.chars.len() {
            let c2 = if sim.chars[idx].cons >= 2 && sim.chars[ci].hp_ratio <= 0.5 {
                0.006 * hp
            } else {
                0.0
            };
            sim.heal(idx, ci, "Ceremonial Garment", base + c2, bonus);
        }
        if sim.chars[idx].cons >= 6 {
            add_stat(sim, idx, "kokomi-c6", 240, HYDRO_P, 0.4);
        }
    }))
}
fn skill_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, "kokomi-particle-icd") {
            return;
        }
        sim.add_status(idx, "kokomi-particle-icd", 60, false);
        if sim.rng.float64() < 0.67 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("sangonomiyakokomi", 1.0, Element::Hydro, delay);
        }
    }))
}
fn skill_tick(sim: &mut Sim, idx: usize, mut ai: AttackInfo, snap: Snapshot) {
    if !sim.mod_active(idx, "kokomiskill") {
        return;
    }
    ai.flat_dmg = burst_bonus(sim, idx, tag::ELEMENTAL_ART);
    let ap = sim.pat_circle_on_player(Some(axis_core::geometry::Point::new(0.0, 3.0)), 6.0);
    let source_frame = snap.source_frame;
    sim.queue_attack_with_snap_source(ai, snap.clone(), ap, 0, vec![skill_particle_cb(idx)], source_frame);
    let t = char_talent(sim, idx, 1);
    let hp = snap.stats[BASE_HP] * (1.0 + snap.stats[HPP]) + snap.stats[HP];
    let active = sim.active;
    let c2 = if sim.chars[idx].cons >= 2 && sim.chars[active].hp_ratio <= 0.5 {
        0.045 * hp
    } else {
        0.0
    };
    sim.heal(
        idx,
        active,
        "Bake-Kurage",
        T::SKILLHEALPCT[t] * hp + T::SKILLHEALFLAT[t] + c2,
        snap.stats[HEAL],
    );
}
impl CharacterKit for SangonomiyaKokomiKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[HEAL] = 0.25;
            st[CR] = -1.0;
            Some(st)
        });
        sim.add_stat_mod(
            idx,
            "kokomi-passive",
            -1,
            false,
            NO_STAT,
            false,
            amount,
            None,
        );
        sim.subscribe(EV_CHARACTER_SWAP, "kokomi-exit", move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx {
                    sim.delete_mod(idx, "kokomiburst");
                }
            }
        });
        Ok(())
    }
    fn on_enemy_hit(&mut self, sim: &Sim, idx: usize, ai: &mut AttackInfo, _enemy: usize) {
        if sim.chars[idx].ascension >= 4
            && ai.actor_index == idx
            && matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA)
            && sim.mod_active(idx, "kokomiburst")
        {
            let bonus = sim.stat(idx, HEAL) * 0.15 * sim.char_max_hp(idx);
            let mut skill = TraceSource::base("skill-flat", "skill", ai.flat_dmg);
            skill.source = Some(idx);
            ai.trace_flat.push(skill);
            ai.trace_flat.push(TraceSource::base("kokomi-a4", "event", bonus));
            ai.flat_dmg += bonus;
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
                let mut ai = attack_info(
                    idx,
                    format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Hydro,
                    T::ATTACK[n][char_talent(sim, idx, 0)],
                );
                ai.flat_dmg = burst_bonus(sim, idx, tag::NORMAL);
                let ap = sim.pat_circle_player_to_primary(0.5);
                sim.queue_attack(
                    ai,
                    ap,
                    HITMARKS[n][0],
                    HITMARKS[n][0] + travel,
                    vec![burst_heal_cb(idx)],
                );
                let info = normal_attack_info(sim, idx, &FRAMES, n, HITMARKS[n][0]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let windup = if matches!(
                    sim.anim_state,
                    AnimState::NormalAttack | AnimState::ChargeAttack
                ) {
                    15
                } else {
                    0
                };
                let mut ai = attack_info(
                    idx,
                    "Charge",
                    tag::EXTRA,
                    Element::Hydro,
                    T::CHARGE[char_talent(sim, idx, 0)],
                );
                ai.flat_dmg = burst_bonus(sim, idx, tag::EXTRA);
                let ap = sim.pat_circle_player_to_primary(2.0);
                sim.queue_attack(ai, ap, 48 - windup, 48 - windup, vec![burst_heal_cb(idx)]);
                let mut fr = init_abil_slice(76 - windup);
                fr[DASH] = 48 - windup;
                fr[JUMP] = 48 - windup;
                Ok(ActionInfo::abil(fr, 48 - windup, AnimState::ChargeAttack))
            }
            Action::Skill => {
                sim.add_status(idx, "kokomiskill", 751, false);
                let mut ai = attack_info(
                    idx,
                    "Bake-Kurage",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                    T::SKILLDMG[char_talent(sim, idx, 1)],
                );
                ai.icd_tag = icd_tag::NONE;
                let snap = snap_for(sim, idx, &mut ai);
                let first_ai = ai.clone();
                let first_snap = snap.clone();
                sim.add_task(
                    Box::new(move |sim| skill_tick(sim, idx, first_ai, first_snap)),
                    24,
                );
                for i in 0..6 {
                    let ai = ai.clone();
                    let snap = snap.clone();
                    sim.add_task(
                        Box::new(move |sim| skill_tick(sim, idx, ai, snap)),
                        150 + i * 120,
                    );
                }
                sim.set_cd_with_delay(idx, Action::Skill, 1200, 20);
                let mut fr = init_abil_slice(61);
                fr[DASH] = 29;
                fr[JUMP] = 29;
                Ok(ActionInfo::abil(fr, 24, AnimState::Skill))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut ai = attack_info(
                    idx,
                    "Nereid's Ascension",
                    tag::ELEMENTAL_BURST,
                    Element::Hydro,
                    0.0,
                );
                ai.durability = 50.0;
                ai.flat_dmg = T::BURSTDMG[t] * sim.char_max_hp(idx);
                let ap = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, ap, 49, 49, Vec::new());
                sim.add_status(idx, "kokomiburst", 600, false);
                if sim.chars[idx].ascension >= 1 {
                    sim.add_task(
                        Box::new(move |sim| {
                            if sim.mod_active(idx, "kokomiskill") {
                                sim.add_status(idx, "kokomiskill", 721, false);
                            }
                        }),
                        46,
                    );
                }
                if sim.chars[idx].cons >= 4 {
                    add_stat(sim, idx, "kokomi-c4", 600, ATK_SPD, 0.1);
                }
                sim.consume_energy(idx, 57);
                sim.set_cd_with_delay(idx, Action::Burst, 1080, 46);
                let mut fr = init_abil_slice(78);
                fr[ATTACK] = 77;
                fr[CHARGE] = 77;
                fr[SKILL] = 77;
                fr[WALK] = 77;
                fr[SWAP] = 76;
                Ok(ActionInfo::abil(fr, 76, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
