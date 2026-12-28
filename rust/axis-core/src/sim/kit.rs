//! What a character module implements.

use super::*;

pub trait CharacterKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String>;
    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String>;
    fn reset_normal_counter(&self, _vars: &mut HashMap<String, f64>) {}
    fn condition(&mut self, _sim: &Sim, _idx: usize, _fields: &[String]) -> Option<Result<f64, String>> {
        None
    }
    fn on_enemy_hit_event(&mut self, _sim: &mut Sim, _idx: usize, _atk: &mut AttackEvent, _enemy: usize) {}
    fn action_ready(&self, _sim: &Sim, _idx: usize, _action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        None
    }
    fn on_enemy_hit(&mut self, _sim: &Sim, _idx: usize, _atk: &mut AttackInfo, _enemy: usize) {}
    fn on_team_enemy_hit(&mut self, _sim: &mut Sim, _owner: usize, _actor: usize, _atk: &mut AttackInfo, _enemy: usize) {}
    fn action_stam(&self, _sim: &Sim, _idx: usize, _action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        None
    }
    fn allow_charge_without_normal(&self, _sim: &Sim, _idx: usize) -> bool {
        false
    }
    fn next_queue_item_is_valid(&self, _sim: &Sim, _idx: usize, _action: Action) -> Option<Result<(), String>> {
        None
    }
    // Go CharWrapper cooldown/charge overrides (templates dispatch back to the kit).
    fn cooldown(&self, _sim: &Sim, _idx: usize, _action: Action) -> Option<i32> {
        None
    }
    fn charges(&self, _sim: &Sim, _idx: usize, _action: Action) -> Option<i32> {
        None
    }
    fn reset_action_cooldown(&mut self, _sim: &mut Sim, _idx: usize, _action: Action) -> bool {
        false
    }
    fn reduce_action_cooldown(&mut self, _sim: &mut Sim, _idx: usize, _action: Action, _v: i32) -> bool {
        false
    }
    fn lunar_extra_hit_chance(&self, _sim: &Sim, _idx: usize, _reaction: &str) -> f64 {
        0.0
    }
    /// Whether casting `Action::Skill` with these parameters counts as using the skill (`Event::Skill`).
    fn counts_as_skill_use(&self, _params: &HashMap<String, i32>) -> bool {
        true
    }
    /// Keep the normal attack combo when anyone uses something other than a normal attack.
    fn keeps_normal_combo(&self, _sim: &Sim, _idx: usize) -> bool {
        false
    }
    /// An action this character has to take on field before `next` may be swapped in.
    fn action_before_swap(&self, _sim: &Sim, _idx: usize, _next: usize) -> Option<(Action, HashMap<String, i32>)> {
        None
    }
    /// Describe a burst that is not paid for with a full energy bar. `burst` starts as the energy bar.
    fn trace_burst(&self, _sim: &Sim, _idx: usize, _burst: &mut BurstState) {}
    fn can_receive_heal(&self, _idx: usize, _caller: usize, _message: &str) -> bool { true }
    fn intercept_heal(&mut self, _sim: &mut Sim, _idx: usize, _caller: usize, _message: &str, _amount: f64) -> bool { false }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any;
    fn as_any(&self) -> &dyn std::any::Any;
}
