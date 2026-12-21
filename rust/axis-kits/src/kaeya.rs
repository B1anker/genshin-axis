use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::kaeya as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct KaeyaKit;

const SKILL_HITMARK: i32 = 28;
const PARTICLE_ICD_KEY: &str = "kaeya-particle-icd";
const BURST_CD_START: i32 = 48;
const BURST_HITMARK: i32 = 53;
const BURST_DURATION: i32 = 480;
const BURST_KEY: &str = "kaeya-q";

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, (0.3 * 60.0) as i32, true);
        let mut count = 2.0;
        if sim.rng.float64() < 0.67 {
            count = 3.0;
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("kaeya", count, Element::Cryo, delay);
    }))
}

fn a4_particle_cb(idx: usize) -> AttackCallback {
    let a4_count = Rc::new(Cell::new(0));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        if a4_count.get() == 2 {
            return;
        }
        if !(sim.enemies[e].aura_dura(mod_key::FROZEN) > ZERO_DUR) {
            return;
        }
        a4_count.set(a4_count.get() + 1);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("kaeya", 1.0, Element::Cryo, delay);
    }))
}

fn burst_tick(sim: &mut Sim, idx: usize, ai: AttackInfo, snap: Snapshot, src: i32) {
    let active = sim.statuses.get(BURST_KEY).map(|s| s.expiry > sim.f).unwrap_or(false);
    if !active {
        return;
    }
    if sim.ivar(idx, "kaeya_burst_src") != src {
        return;
    }
    let pat = sim.pat_circle_on_player(None, 4.0);
    sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat, 0, Vec::new());
    sim.add_task(Box::new(move |sim| burst_tick(sim, idx, ai, snap, src)), 120);
}

impl CharacterKit for KaeyaKit {
    fn init(&mut self, _sim: &mut Sim, _idx: usize) -> Result<(), String> {
        Ok(())
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Dash && sim.chars[idx].hp_ratio > 0.0 {
            return Some(18.0 * (1.0 - 0.2));
        }
        None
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
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Frostgnaw", tag::ELEMENTAL_ART, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::SKILL[talent];
                let snap = snap_for(sim, idx, &mut ai);

                let total_atk = stats_total_atk(&snap.stats);
                let heal_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy {
                        return;
                    }
                    if sim.chars[idx].ascension < 1 {
                        return;
                    }
                    let target = sim.active;
                    let bonus = sim.stat(idx, HEAL);
                    sim.heal(idx, target, "Cold-Blooded Strike", total_atk * 0.15, bonus);
                }));
                let mut cbs = vec![heal_cb, particle_cb(idx)];
                if sim.chars[idx].ascension >= 4 {
                    cbs.push(a4_particle_cb(idx));
                }
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.2)), 4.0, 8.0);
                sim.queue_attack_with_snap(ai, snap, ap, SKILL_HITMARK, cbs);
                sim.set_cd_with_delay(idx, Action::Skill, 360, 25);

                let mut fr = init_abil_slice(53);
                fr[BURST] = 52;
                fr[DASH] = 25;
                fr[JUMP] = 26;
                fr[SWAP] = 49;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Glacial Waltz", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let snap = snap_for(sim, idx, &mut ai);

                sim.add_core_status(BURST_KEY, BURST_DURATION + BURST_HITMARK + 1);

                let count = 3;
                let offset = 120 / count;
                let src = sim.f;
                sim.set_var(idx, "kaeya_burst_src", src as f64);
                for i in 0..count {
                    let ai_c = ai.clone();
                    let snap_c = snap.clone();
                    sim.add_task(
                        Box::new(move |sim| burst_tick(sim, idx, ai_c, snap_c, src)),
                        BURST_HITMARK + offset * i,
                    );
                }

                sim.consume_energy(idx, 51);
                sim.set_cd_with_delay(idx, Action::Burst, 900, BURST_CD_START);

                let mut fr = init_abil_slice(78);
                fr[ATTACK] = 77;
                fr[DASH] = 62;
                fr[JUMP] = 61;
                fr[SWAP] = 77;
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
