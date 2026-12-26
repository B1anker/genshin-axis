use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

mod alhaitham;
mod candace;
mod cyno;
mod dehya;
mod dori;
mod faruzan;
mod kaveh;
mod layla;
mod nahida;
mod nilou;
mod sethos;
mod tighnari;
mod wanderer;

pub struct SumeruKit;

impl CharacterKit for SumeruKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        match sim.chars[idx].key.as_str() {
            "tighnari" => tighnari::init(sim, idx),
            "layla" => layla::init(sim, idx),
            "faruzan" => faruzan::init(sim, idx),
            "dori" => dori::init(sim, idx),
            "candace" => candace::init(sim, idx),
            "kaveh" => kaveh::init(sim, idx),
            "sethos" => sethos::init(sim, idx),
            "dehya" => dehya::init(sim, idx),
            "alhaitham" => alhaitham::init(sim, idx),
            "cyno" => cyno::init(sim, idx),
            "nahida" => nahida::init(sim, idx),
            "nilou" => nilou::init(sim, idx),
            "wanderer" => wanderer::init(sim, idx),
            _ => {}
        }
        Ok(())
    }

    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        match sim.chars[idx].key.as_str() {
            "cyno" => cyno::action_ready(sim, idx, action, params),
            "dehya" => dehya::action_ready(sim, idx, action, params),
            "nilou" => nilou::action_ready(sim, idx, action, params),
            _ => None,
        }
    }

    fn action_stam(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Option<f64> {
        match sim.chars[idx].key.as_str() {
            "wanderer" => wanderer::action_stam(sim, idx, action, params),
            _ => None,
        }
    }

    fn reset_normal_counter(&self, vars: &mut HashMap<String, f64>) {
        // Cyno counts normal attacks separately during his burst.
        if let Some(n) = vars.get_mut("normal_b") {
            *n = 0.0;
        }
    }

    fn next_queue_item_is_valid(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
    ) -> Option<Result<(), String>> {
        match sim.chars[idx].key.as_str() {
            "cyno" => cyno::next_queue_item_is_valid(sim, idx, action),
            _ => None,
        }
    }

    fn reset_action_cooldown(&mut self, sim: &mut Sim, idx: usize, action: Action) -> bool {
        match sim.chars[idx].key.as_str() {
            "cyno" => cyno::reset_action_cooldown(sim, idx, action),
            _ => false,
        }
    }

    fn reduce_action_cooldown(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        v: i32,
    ) -> bool {
        match sim.chars[idx].key.as_str() {
            "cyno" => cyno::reduce_action_cooldown(sim, idx, action, v),
            _ => false,
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match sim.chars[idx].key.as_str() {
            "wanderer" => wanderer::condition(sim, idx, fields),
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
        match sim.chars[idx].key.as_str() {
            "tighnari" => tighnari::action(sim, idx, action, params),
            "layla" => layla::action(sim, idx, action, params),
            "faruzan" => faruzan::action(sim, idx, action, params),
            "dori" => dori::action(sim, idx, action, params),
            "candace" => candace::action(sim, idx, action, params),
            "kaveh" => kaveh::action(sim, idx, action, params),
            "sethos" => sethos::action(sim, idx, action, params),
            "dehya" => dehya::action(sim, idx, action, params),
            "alhaitham" => alhaitham::action(sim, idx, action, params),
            "cyno" => cyno::action(sim, idx, action, params),
            "nahida" => nahida::action(sim, idx, action, params),
            "nilou" => nilou::action(sim, idx, action, params),
            "wanderer" => wanderer::action(sim, idx, action, params),
            _ => crate::common::make_ability(action),
        }
    }
}

/// Particle generation callback shared across Sumeru kits.
#[allow(clippy::too_many_arguments)]
pub fn particle_cb(
    src: &'static str,
    ele: Element,
    icd_key: &'static str,
    icd_frames: i32,
    hitlag: bool,
    count: f64,
    chance: f64,
    chance_count: f64,
) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let idx = cb.actor_index;
        if icd_frames > 0 {
            if sim.mod_active(idx, icd_key) {
                return;
            }
            sim.add_status(idx, icd_key, icd_frames, hitlag);
        }
        let mut n = count;
        if chance > 0.0 && sim.rng.float64() < chance {
            n = chance_count;
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle(src, n, ele, delay);
    }))
}
