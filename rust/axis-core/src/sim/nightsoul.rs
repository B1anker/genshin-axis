//! Nightsoul points and blessing.

use super::*;

impl Sim {
    pub fn natlan_char_count(&self) -> usize {
        self.chars.iter().filter(|c| c.zone == "ASSOC_TYPE_NATLAN").count()
    }
    pub fn ns_has_blessing(&self, idx: usize) -> bool {
        self.mod_active(idx, "nightsoul-blessing")
    }
    pub fn ns_points(&self, idx: usize) -> f64 {
        self.chars[idx].nightsoul_points
    }
    pub fn ns_duration(&self, idx: usize) -> i32 {
        self.mod_duration(idx, "nightsoul-blessing")
    }
    fn ns_clamp(&mut self, idx: usize) {
        let max = self.chars[idx].nightsoul_max;
        if max > 0.0 && self.chars[idx].nightsoul_points > max {
            self.chars[idx].nightsoul_points = max;
        } else if self.chars[idx].nightsoul_points < 0.0 {
            self.chars[idx].nightsoul_points = 0.0;
        }
    }
    pub fn ns_generate(&mut self, idx: usize, amount: f64) {
        let prev = self.chars[idx].nightsoul_points;
        self.chars[idx].nightsoul_points += amount;
        self.ns_clamp(idx);
        let added = self.chars[idx].nightsoul_points - prev;
        self.emit(Event::NightsoulGenerate { char_idx: idx, amount: added });
    }
    pub fn ns_consume(&mut self, idx: usize, amount: f64) {
        let prev = self.chars[idx].nightsoul_points;
        self.chars[idx].nightsoul_points -= amount;
        self.ns_clamp(idx);
        let used = prev - self.chars[idx].nightsoul_points;
        self.emit(Event::NightsoulConsume { char_idx: idx, amount: used });
    }
    pub fn ns_clear(&mut self, idx: usize) {
        self.chars[idx].nightsoul_points = 0.0;
    }
    pub fn ns_enter_blessing(&mut self, idx: usize, amount: f64) {
        self.chars[idx].nightsoul_points = amount;
        self.add_status(idx, "nightsoul-blessing", -1, true);
    }
    pub fn ns_exit_blessing(&mut self, idx: usize) {
        self.chars[idx].nightsoul_exit_f = -1;
        self.delete_mod(idx, "nightsoul-blessing");
    }
    pub fn ns_set_exit_timer(&mut self, idx: usize, duration: i32, cb: Box<dyn FnOnce(&mut Sim)>) {
        if !self.ns_has_blessing(idx) {
            return;
        }
        if self.ns_duration(idx) != duration {
            self.add_status(idx, "nightsoul-blessing", duration, true);
        }
        let src = self.f + duration;
        self.chars[idx].nightsoul_exit_f = src;
        self.queue_char_task(
            idx,
            Box::new(move |sim: &mut Sim| {
                if sim.chars[idx].nightsoul_exit_f != src {
                    return;
                }
                let extend = sim.active == idx
                    && sim.chars[idx].nightsoul_extend_states.contains(&sim.anim_state);
                if !extend {
                    cb(sim);
                    return;
                }
                let key = format!("ns-extend-state-{}", sim.chars[idx].key);
                let cb_cell = std::rc::Rc::new(std::cell::RefCell::new(Some(cb)));
                let key_c = key.clone();
                sim.subscribe(EV_STATE_CHANGE, &key, move |s, _ev| {
                    if s.chars[idx].nightsoul_exit_f == src {
                        if let Some(f) = cb_cell.borrow_mut().take() {
                            f(s);
                        }
                    }
                    s.events.unsubscribe(EV_STATE_CHANGE, &key_c);
                });
                sim.add_status(idx, "nightsoul-blessing", -1, false);
            }),
            duration,
        );
    }
    pub fn ns_enter_timed(&mut self, idx: usize, amount: f64, duration: i32, cb: Option<Box<dyn FnOnce(&mut Sim)>>) {
        self.chars[idx].nightsoul_points = amount;
        self.add_status(idx, "nightsoul-blessing", duration, true);
        if duration > 0 {
            let exit_cb = cb.unwrap_or_else(|| Box::new(move |s: &mut Sim| s.ns_exit_blessing(idx)));
            self.ns_set_exit_timer(idx, duration, exit_cb);
        }
    }
    pub fn ns_condition(&self, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        if fields.len() < 2 || fields[0] != "nightsoul" {
            return None;
        }
        Some(match fields[1].as_str() {
            "state" => Ok(if self.ns_has_blessing(idx) { 1.0 } else { 0.0 }),
            "points" => Ok(self.ns_points(idx)),
            "duration" => Ok(self.ns_duration(idx) as f64),
            other => Err(format!("invalid nightsoul condition: {other}")),
        })
    }
}
