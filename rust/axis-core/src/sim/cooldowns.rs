//! Skill and burst cooldowns and charges.

use super::*;

pub type CdFn = Box<dyn Fn(Action) -> f64>;

pub struct CooldownState {
    pub queue: Vec<i32>,
    pub started: i32,
    pub charges: i32,
    pub max_charges: i32,
    pub additional: i32,
    pub token: u64,
}

impl CooldownState {
    pub(super) fn new() -> Self {
        CooldownState { queue: Vec::new(), started: 0, charges: 1, max_charges: 1, additional: 0, token: 0 }
    }
}

impl Sim {
    pub fn cd_reduction(&mut self, idx: usize, action: Action, dur: i32) -> i32 {
        let mut cd = 1.0;
        let mut logs: Vec<(String, f64, i32)> = Vec::new();
        for m in &self.chars[idx].mods {
            if let ModKind::Cooldown(f) = &m.kind {
                if m.active(self.f) {
                    let amt = f(action);
                    if self.debug {
                        logs.push((m.key.clone(), amt, m.exp()));
                    }
                    cd += amt;
                }
            }
        }
        for (key, amt, exp) in logs {
            let eidx = self.log_new("cooldown", idx as i32, "applying cooldown modifier");
            self.log_w(eidx, "key", key);
            self.log_w(eidx, "modifier", amt);
            self.log_w(eidx, "expiry", exp);
        }
        (dur as f64 * cd) as i32
    }
    pub fn set_cd(&mut self, idx: usize, action: Action, dur: i32) {
        let modified = self.cd_reduction(idx, action, dur);
        let a = action.index();
        let (start_worker, delay, token) = {
            let cd = &mut self.chars[idx].cooldowns[a];
            cd.queue.push(modified);
            cd.charges -= 1;
            if cd.queue.len() == 1 {
                cd.started = self.f;
                cd.token += 1;
                (true, cd.queue[0], cd.token)
            } else {
                (false, 0, 0)
            }
        };
        if start_worker {
            let fnow = self.f;
            self.tasks.add(
                Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, token)),
                delay,
                fnow,
            );
        }
        if self.debug {
            let expiry = self.raw_cooldown(idx, action);
            let cd = &self.chars[idx].cooldowns[a];
            let queue = cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
            let charges_remain = cd.charges;
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown triggered", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "expiry", expiry);
            self.log_w(eidx, "original_cd", dur);
            self.log_w(eidx, "modified_cd_by_cdr", modified);
            self.log_w(eidx, "charges_remain", charges_remain);
            self.log_w(eidx, "cooldown_queue", queue);
        }
    }
    pub fn set_cd_with_delay(&mut self, idx: usize, action: Action, dur: i32, delay: i32) {
        if delay == 0 {
            self.set_cd(idx, action, dur);
            return;
        }
        let fnow = self.f;
        self.tasks.add(
            Box::new(move |sim: &mut Sim| sim.set_cd(idx, action, dur)),
            delay,
            fnow,
        );
    }
    fn cd_worker_fire(&mut self, idx: usize, a: usize, token: u64) {
        let start = {
            let cd = &mut self.chars[idx].cooldowns[a];
            if cd.token != token {
                return;
            }
            if cd.queue.is_empty() {
                return;
            }
            cd.charges += 1;
            cd.queue.remove(0);
            if cd.charges > 1 + cd.additional {
                cd.charges = 1 + cd.additional;
            }
            if !cd.queue.is_empty() {
                cd.started = self.f;
                cd.token += 1;
                Some((cd.queue[0], cd.token))
            } else {
                None
            }
        };
        if self.debug {
            let action = action_from_index(a);
            let (queue, charges) = {
                let cd = &self.chars[idx].cooldowns[a];
                (cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(","), cd.charges)
            };
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown ready", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "charges_remain", charges);
            self.log_w(eidx, "cooldown_queue", queue);
        }
        if let Some((delay, new_token)) = start {
            let fnow = self.f;
            self.tasks.add(
                Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, new_token)),
                delay,
                fnow,
            );
        }
    }
    pub fn raw_cooldown(&self, idx: usize, action: Action) -> i32 {
        let cd = &self.chars[idx].cooldowns[action.index()];
        if cd.queue.is_empty() {
            return 0;
        }
        cd.started + cd.queue[0] - self.f
    }
    pub fn cooldown(&self, idx: usize, action: Action) -> i32 {
        if let Some(k) = &self.chars[idx].kit {
            if let Some(v) = k.cooldown(self, idx, action) {
                return v;
            }
        }
        self.raw_cooldown(idx, action)
    }
    pub fn charges(&self, idx: usize, action: Action) -> i32 {
        if let Some(k) = &self.chars[idx].kit {
            if let Some(v) = k.charges(self, idx, action) {
                return v;
            }
        }
        self.chars[idx].cooldowns[action.index()].charges
    }
    pub fn set_num_charges(&mut self, idx: usize, action: Action, n: i32) {
        let cd = &mut self.chars[idx].cooldowns[action.index()];
        cd.charges = n;
        cd.max_charges = n;
        cd.additional = (n - 1).max(0);
    }
    pub fn reset_action_cooldown(&mut self, idx: usize, action: Action) {
        let mut kit = self.chars[idx].kit.take();
        let handled = kit.as_mut().map_or(false, |k| k.reset_action_cooldown(self, idx, action));
        self.chars[idx].kit = kit;
        if handled {
            return;
        }
        self.reset_action_cooldown_base(idx, action);
    }
    pub fn reset_action_cooldown_base(&mut self, idx: usize, action: Action) {
        let a = action.index();
        let start = {
            let cd = &mut self.chars[idx].cooldowns[a];
            if cd.charges == 1 + cd.additional {
                return;
            }
            cd.charges += 1;
            if !cd.queue.is_empty() {
                cd.queue.remove(0);
            }
            cd.started = self.f;
            cd.token += 1;
            if !cd.queue.is_empty() {
                Some((cd.queue[0], cd.token))
            } else {
                None
            }
        };
        if self.debug {
            let cd = &self.chars[idx].cooldowns[a];
            let queue = cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
            let charges = cd.charges;
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown forcefully reset", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "charges_remain", charges);
            self.log_w(eidx, "cooldown_queue", queue);
        }
        if let Some((delay, token)) = start {
            let fnow = self.f;
            self.tasks.add(
                Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, token)),
                delay,
                fnow,
            );
        }
    }
    pub fn reduce_action_cooldown(&mut self, idx: usize, action: Action, v: i32) {
        let mut kit = self.chars[idx].kit.take();
        let handled = kit.as_mut().map_or(false, |k| k.reduce_action_cooldown(self, idx, action, v));
        self.chars[idx].kit = kit;
        if handled {
            return;
        }
        self.reduce_action_cooldown_base(idx, action, v);
    }
    pub fn reduce_action_cooldown_base(&mut self, idx: usize, action: Action, v: i32) {
        let a = action.index();
        let cd = &self.chars[idx].cooldowns[a];
        if cd.charges == 1 + cd.additional {
            return;
        }
        let remain = cd.started + cd.queue[0] - self.f;
        let logged_expiry = cd.started + remain - v - self.f;
        if v >= remain {
            self.reset_action_cooldown(idx, action);
            return;
        }
        self.chars[idx].cooldowns[a].queue[0] = remain - v;
        if self.debug {
            let cd = &self.chars[idx].cooldowns[a];
            let queue = cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
            let charges = cd.charges;
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown forcefully reduced", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "expiry", logged_expiry);
            self.log_w(eidx, "charges_remain", charges);
            self.log_w(eidx, "cooldown_queue", queue);
        }
        let (delay, token) = {
            let cd = &mut self.chars[idx].cooldowns[a];
            cd.started = self.f;
            cd.token += 1;
            (cd.queue[0], cd.token)
        };
        let fnow = self.f;
        self.tasks.add(
            Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, token)),
            delay,
            fnow,
        );
    }
    pub fn increase_action_cooldown(&mut self, idx: usize, action: Action, v: i32) {
        let a = action.index();
        if v <= 0 || self.chars[idx].cooldowns[a].queue.is_empty() {
            return;
        }
        let cur = self.raw_cooldown(idx, action);
        let (delay, token) = {
            let cd = &mut self.chars[idx].cooldowns[a];
            cd.queue[0] = cur + v;
            cd.started = self.f;
            cd.token += 1;
            (cd.queue[0], cd.token)
        };
        let fnow = self.f;
        self.tasks.add(
            Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, token)),
            delay,
            fnow,
        );
        if self.debug {
            let expiry = self.raw_cooldown(idx, action);
            let cd = &self.chars[idx].cooldowns[a];
            let queue = cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
            let charges = cd.charges;
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown forcefully increased", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "expiry", expiry);
            self.log_w(eidx, "charges_remain", charges);
            self.log_w(eidx, "cooldown_queue", queue);
        }
    }
    pub fn discard_action_cooldown(&mut self, idx: usize, action: Action, dur: i32) {
        let a = action.index();
        {
            let cd = &self.chars[idx].cooldowns[a];
            if cd.charges == 1 + cd.additional || cd.queue.is_empty() {
                return;
            }
        }
        {
            let cd = &mut self.chars[idx].cooldowns[a];
            cd.queue.remove(0);
            cd.started = self.f;
            cd.token += 1;
        }
        let modified = self.cd_reduction(idx, action, dur);
        let (delay, token) = {
            let cd = &mut self.chars[idx].cooldowns[a];
            cd.queue.push(modified);
            cd.started = self.f;
            cd.token += 1;
            (cd.queue[0], cd.token)
        };
        let fnow = self.f;
        self.tasks.add(
            Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, token)),
            delay,
            fnow,
        );
        if self.debug {
            let expiry = self.raw_cooldown(idx, action);
            let cd = &self.chars[idx].cooldowns[a];
            let queue = cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
            let charges = cd.charges;
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown forcefully discarded", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "expiry", expiry);
            self.log_w(eidx, "original_cd", dur);
            self.log_w(eidx, "modified_cd_by_cdr", modified);
            self.log_w(eidx, "charges_remain", charges);
            self.log_w(eidx, "cooldown_queue", queue);
        }
    }
}
