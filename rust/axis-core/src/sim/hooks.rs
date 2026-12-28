//! Event and attack hooks: subscribing to them and running them.

use super::*;

pub type EnemyHitHook = Rc<RefCell<dyn FnMut(&mut Sim, &mut AttackEvent, usize)>>;
pub type PreDmgHook = Rc<RefCell<dyn FnMut(&mut Sim, &mut AttackEvent, usize)>>;

impl Sim {
    pub fn subscribe<F: FnMut(&mut Sim, &Event) + 'static>(&mut self, ev: EventKind, key: &str, f: F) {
        let f = RefCell::new(f);
        self.events.subscribe(ev, key, Rc::new(move |s, e| (f.borrow_mut())(s, e)));
    }
    /// Re-entrant subscription: `f` keeps its state in cells.
    pub fn on<F: Fn(&mut Sim, &Event) + 'static>(&mut self, ev: EventKind, key: &str, f: F) {
        self.events.subscribe(ev, key, Rc::new(f));
    }
    pub fn unsubscribe(&mut self, ev: EventKind, key: &str) {
        self.events.unsubscribe(ev, key);
    }
    pub fn subscribe_apply_attack<F: FnMut(&mut Sim, usize, &mut AttackEvent) + 'static>(&mut self, key: &str, f: F) {
        let f = RefCell::new(f);
        self.events.apply_attack.subscribe(key, Rc::new(move |s, e, a| (f.borrow_mut())(s, e, a)));
    }
    pub fn unsubscribe_apply_attack(&mut self, key: &str) {
        self.events.apply_attack.unsubscribe(key);
    }
    fn trace_hook_around<F: FnOnce(&mut Sim, &mut AttackEvent)>(&mut self, key: &str, stage: &'static str, ae: &mut AttackEvent, f: F) {
        if !self.tracing {
            f(self, ae);
            return;
        }
        let st = ae.info.element.dmg_stat();
        let b_flat = ae.info.flat_dmg;
        let b_elev = ae.info.elevation;
        let b_dmg = ae.snapshot.stats[DMG_P];
        let b_ele = if st != NO_STAT { ae.snapshot.stats[st] } else { 0.0 };
        let b_cr = ae.snapshot.stats[CR];
        let b_cd = ae.snapshot.stats[CD];
        let n_flat = ae.info.trace_flat.len();
        let n_elev = ae.info.trace_elevation.len();
        let n_bonus = ae.snapshot.trace_bonuses.len();
        f(self, ae);
        if n_flat == ae.info.trace_flat.len() {
            let d = ae.info.flat_dmg - b_flat;
            if d != 0.0 {
                ae.info.trace_flat.push(TraceSource::base(key, stage, d));
            }
        }
        if n_elev == ae.info.trace_elevation.len() {
            let d = ae.info.elevation - b_elev;
            if d.abs() > 1e-12 {
                ae.info.trace_elevation.push(TraceSource::base(key, stage, d));
            }
        }
        if n_bonus == ae.snapshot.trace_bonuses.len() {
            let mut push_b = |col: usize, d: f64| {
                if d.abs() > 1e-12 {
                    let mut src = TraceSource::base(key, stage, d);
                    src.column = col;
                    ae.snapshot.trace_bonuses.push(src);
                }
            };
            push_b(DMG_P, ae.snapshot.stats[DMG_P] - b_dmg);
            if st != NO_STAT {
                push_b(st, ae.snapshot.stats[st] - b_ele);
            }
            push_b(CR, ae.snapshot.stats[CR] - b_cr);
            push_b(CD, ae.snapshot.stats[CD] - b_cd);
        }
    }
    fn run_attack_hooks(&mut self, hooks: Vec<(String, AttackHook)>, enemy: usize, ae: &mut AttackEvent) {
        for (key, hook) in hooks {
            self.trace_hook_around(&key, "event", ae, |sim, ae| hook(sim, enemy, ae));
        }
    }
    pub fn emit_apply_attack(&mut self, enemy: usize, ae: &mut AttackEvent) {
        let hooks = self.events.apply_attack.active().map(|(k, h)| (k.to_string(), h.clone())).collect();
        self.run_attack_hooks(hooks, enemy, ae);
    }
    pub fn subscribe_special_contrib<F: FnMut(&mut Sim, usize, &mut AttackEvent) + 'static>(&mut self, key: &str, f: F) {
        let f = RefCell::new(f);
        self.events.special_contrib.subscribe(key, Rc::new(move |s, e, a| (f.borrow_mut())(s, e, a)));
    }
    pub fn unsubscribe_special_contrib(&mut self, key: &str) {
        self.events.special_contrib.unsubscribe(key);
    }
    pub fn emit_special_contrib(&mut self, enemy: usize, ae: &mut AttackEvent) {
        let hooks = self.events.special_contrib.active().map(|(k, h)| (k.to_string(), h.clone())).collect();
        self.run_attack_hooks(hooks, enemy, ae);
    }
    pub fn subscribe_enemy_hit<F: FnMut(&mut Sim, usize, &mut AttackEvent) + 'static>(&mut self, key: &str, f: F) {
        let f = RefCell::new(f);
        self.events.enemy_hit.subscribe(key, Rc::new(move |s, e, a| (f.borrow_mut())(s, e, a)));
    }
    pub fn unsubscribe_enemy_hit(&mut self, key: &str) {
        self.events.enemy_hit.unsubscribe(key);
    }
    pub fn emit_enemy_hit_mut(&mut self, enemy: usize, ae: &mut AttackEvent) {
        let hooks = self.events.enemy_hit.active().map(|(k, h)| (k.to_string(), h.clone())).collect();
        self.run_attack_hooks(hooks, enemy, ae);
    }
    pub fn emit(&mut self, ev: Event) {
        // Gear counts reactions on gadgets too; everything else only looks at enemies.
        if self.proxy_reacting && !matches!(ev, Event::React { .. }) {
            return;
        }
        if let Event::AuraAdded { enemy, .. } | Event::AuraDepleted { enemy, .. } = &ev {
            if self.enemies[*enemy].proxy {
                return;
            }
        }
        // stats/state updates that mirror Go's stats collector subscriptions
        self.on_event_record(&ev);
        for h in self.events.hooks(ev.kind()) {
            h(self, &ev);
        }
    }
    pub fn add_pre_dmg_hook(&mut self, key: &str, hook: PreDmgHook) {
        for slot in self.pre_dmg_hooks.iter_mut() {
            if slot.0 == key {
                slot.1 = hook;
                return;
            }
        }
        self.pre_dmg_hooks.push((key.to_string(), hook));
    }
    pub fn delete_pre_dmg_hook(&mut self, key: &str) {
        self.pre_dmg_hooks.retain(|s| s.0 != key);
    }
    pub fn run_pre_dmg_hooks(&mut self, ae: &mut AttackEvent, enemy: usize) {
        let hooks: Vec<PreDmgHook> = self.pre_dmg_hooks.iter().map(|s| s.1.clone()).collect();
        for h in hooks {
            (h.borrow_mut())(self, ae, enemy);
        }
    }
}
