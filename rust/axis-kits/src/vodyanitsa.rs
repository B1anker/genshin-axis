use std::collections::HashMap;

use axis_core::action::*;
use axis_core::sim::*;
use axis_gcsl::attr::Action;

use crate::common::*;

pub struct VodyanitsaKit;

impl CharacterKit for VodyanitsaKit {
    fn init(&mut self, _sim: &mut Sim, _idx: usize) -> Result<(), String> {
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
        _sim: &mut Sim,
        _idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        make_ability(action)
    }
}
