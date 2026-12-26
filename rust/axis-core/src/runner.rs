use std::collections::HashMap;

use axis_gcsl::ast::Stmt;
use axis_gcsl::attr::*;
use axis_gcsl::eval::{Evaluator, Host};

use crate::combat::*;
use crate::events::*;
use crate::geometry::*;
use crate::sim::*;
use crate::trace::*;

pub const DEFAULT_CHARGE_RULE_ERROR: &str = "need to use attack right before charge";

#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase {
    Queue,
    ActionReadyCheck,
    ExecuteAction,
    ExecuteActionDelay,
    SkipUntilCanQueue,
}

/// Guoba carries Pyro this long after each breath starts; the last frame counts.
const GUOBA_INFUSE_WINDOW: i32 = 31;
pub const GUOBA_INFUSE_DURABILITY: f64 = 20.0;

// Fixed-duration runs use the nearest 60 Hz frame, including when the input
// comes from a previously reported frame count divided by 60. The first tick is 1.
fn duration_frames(seconds: f64) -> i32 {
    ((seconds * 60.0).round() as i32).max(1)
}

impl Sim {
    pub fn core_tick(&mut self) {
        self.touch_gadgets();
        if let Some(p) = self.player_proxy {
            self.proxy_tick(p);
        }
        for e in 0..self.enemies.len() {
            if !self.enemies[e].proxy {
                self.enemy_tick(e);
            }
        }
        for g in 0..self.gadgets.len() {
            self.gadget_tick(g);
        }
        self.tick_constructs();
        self.tick_shields();
        self.player_tick();
        self.run_core_tasks();
    }

    fn touch_gadgets(&mut self) {
        for g in 0..self.gadgets.len() {
            let gd = &mut self.gadgets[g];
            if !gd.alive || gd.on_player_touch.is_none() || gd.pos.distance(self.player_pos) > gd.radius + self.player_radius {
                continue;
            }
            let (key, mut cb) = (gd.key, gd.on_player_touch.take());
            if let Some(f) = cb.as_mut() {
                f(self, key);
            }
            self.gadgets[g].on_player_touch = cb;
        }
    }

    fn proxy_tick(&mut self, p: usize) {
        self.proxy_reacting = true;
        self.enemy_react_tick(p);
        self.proxy_reacting = false;
    }

    fn enemy_tick(&mut self, e: usize) {
        if self.enemies[e].frozen_frames > 0 {
            self.enemies[e].frozen_frames -= 1;
            self.run_enemy_queue(e);
            return;
        }
        self.run_enemy_queue(e);
        self.enemy_react_tick(e);
    }

    fn gadget_tick(&mut self, g: usize) {
        if !self.gadgets[g].alive {
            return;
        }
        if let Some(handler) = self.gadgets[g].on_tick.clone() {
            (handler.borrow_mut())(self, g);
            if !self.gadgets[g].alive { return; }
        }
        let kind = self.gadgets[g].kind;
        if let Some(p) = self.gadgets[g].proxy {
            self.proxy_tick(p);
        }
        // Gadget.Tick(): think interval first, then duration decrement / expiry
        if self.gadgets[g].think_interval > 0 && self.gadgets[g].on_think.is_some() {
            let interval = self.gadgets[g].think_interval;
            if self.gadgets[g].since_last_think < interval {
                self.gadgets[g].since_last_think += 1;
            }
            if self.gadgets[g].since_last_think == interval {
                self.gadgets[g].since_last_think = 0;
                let mut cb = self.gadgets[g].on_think.take();
                if let Some(f) = cb.as_mut() {
                    f(self, self.gadgets[g].key);
                }
                if self.gadgets[g].alive {
                    self.gadgets[g].on_think = cb;
                }
            }
        }
        if !self.gadgets[g].alive {
            return;
        }
        let mut expired = false;
        {
            let gd = &mut self.gadgets[g];
            if gd.duration != -1 && gd.duration > 0 {
                gd.duration -= 1;
                if gd.duration == 0 {
                    expired = true;
                }
            }
        }
        if expired {
            // Go removes the gadget after OnExpiry. Vodyanitsa's A4 still sees
            // the wandering vortex while its detonation damage is calculated.
            if let Some(cb) = self.gadgets[g].on_expiry.take() {
                let key = self.gadgets[g].key;
                cb(self, key);
            }
            self.gadgets[g].alive = false;
            if kind == 1 {
                self.explode_core(g, "dendro core expired");
            }
        }
        self.gadgets[g].timer += 1;
        // Only Guoba-like gadgets flame on a timer; stellar and other gadgets (e.g. Yuegui) do not.
        if kind != 0 || self.gadgets[g].stellar.is_some() || self.gadgets[g].guoba_flame_range <= 0.0 {
            return;
        }
        let timer = self.gadgets[g].timer;
        if matches!(timer, 103 | 203 | 303 | 403) {
            if self.debug {
                let owner = self.gadgets[g].owner;
                let eidx = self.log_new("element", owner as i32, "guoba self infusion applied");
                self.log_set_ended(eidx, self.f + GUOBA_INFUSE_WINDOW);
            }
            // While infused, Guoba can be swirled and absorbed.
            let p = self.gadget_reactable(g);
            self.set_aura_durability(p, mod_key::PYRO, GUOBA_INFUSE_DURABILITY, 0);
            let key = self.gadgets[g].key;
            self.add_task(
                Box::new(move |s: &mut Sim| {
                    if s.enemies[p].proxy && s.enemies[p].key == key {
                        s.set_aura_durability(p, mod_key::PYRO, 0.0, 0);
                    }
                }),
                GUOBA_INFUSE_WINDOW,
            );
            // SetDirectionToClosestEnemy()
            let pos = self.gadgets[g].pos;
            let mut dir = default_direction();
            let mut best_dist = f64::INFINITY;
            for en in self.enemies.iter() {
                if !en.alive {
                    continue;
                }
                let d = pos.sub(en.pos).mag_sq();
                if d < best_dist {
                    best_dist = d;
                    dir = calc_direction(pos, en.pos);
                }
            }
            self.gadgets[g].direction = dir;
            // breath()
            let info = self.gadgets[g].info.clone();
            let snap = self.gadgets[g].snapshot.clone();
            let range = self.gadgets[g].guoba_flame_range;
            let pat = AttackPattern::new_circle(pos, range, dir, 60.0);
            let cbs = self.gadgets[g].callbacks.clone();
            self.queue_attack_with_snap(info, snap, pat, 10, cbs);
        }
    }

    /// A dendro core that expired or was pushed out by a newer one blooms on the next frame.
    pub fn explode_core(&mut self, g: usize, reason: &'static str) {
        let actor = self.gadgets[g].core_actor;
        let pos = self.gadgets[g].pos;
        let src = self.gadgets[g].core_src;
        let bountiful = self.gadgets[g].bountiful;
        let fnow = self.f;
        self.tasks.add(Box::new(move |sim: &mut Sim| {
            let mut ai = AttackInfo::new(actor, "bloom", tag::BLOOM, Element::Dendro);
            ai.icd_tag = if bountiful { icd_tag::BOUNTIFUL_CORE_DAMAGE } else { icd_tag::BLOOM_DAMAGE };
            ai.icd_group = icd_group::REACTION_A;
            ai.ignore_def_percent = 1.0;
            let lvl = sim.chars[actor].level;
            let em = sim.stat(actor, EM);
            let (flat, snap, mut terms) = sim.reaction_dmg(lvl, actor, &ai, em);
            ai.flat_dmg = 2.0 * flat;
            terms.insert("reaction_coefficient".into(), serde_json::json!(2.0));
            terms.insert("reaction_flat".into(), serde_json::json!(ai.flat_dmg));
            ai.trace_transform = Some(terms);
            if sim.debug && !bountiful {
                let eidx = sim.log_new("element", actor as i32, reason);
                sim.log_w(eidx, "src", src);
            }
            let radius = if bountiful { 6.5 } else { 5.0 };
            let pat = AttackPattern::new_circle(pos, radius, default_direction(), 360.0);
            sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat.clone(), 0, Vec::new());
            let mut self_ai = ai;
            self_ai.abil.push_str(" (self damage)");
            self_ai.flat_dmg *= 0.02;
            let sp = AttackPattern { skip_player: false, skip_enemy: true, skip_gadget: true, ..pat };
            sim.queue_attack_with_snap(self_ai, snap, sp, 0, Vec::new());
        }), 1, fnow);
    }

    fn player_tick(&mut self) {
        if self.stam < 240.0 && self.f - self.last_stam_use > 90 {
            self.stam += 25.0 / 60.0;
            if self.stam > 240.0 {
                self.stam = 240.0;
            }
        }
        if self.swap_cd > 0 {
            self.swap_cd -= 1;
        }
        self.animation_tick();
        self.verdant_dew_tick();
        for i in 0..self.chars.len() {
            if self.chars[i].frozen_frames > 0 {
                self.chars[i].frozen_frames -= 1;
            } else {
                self.chars[i].time_passed += 1;
            }
            self.run_char_queue(i);
        }
    }

    /// Config `energy` rows: particles without an element.
    fn drop_energy(&mut self) {
        let e = self.cfg.energy;
        if !e.active || !(e.once || self.f - e.last >= e.start) {
            return;
        }
        let (src, delay) = if e.once {
            self.cfg.energy.active = false;
            ("enemy", e.start)
        } else {
            let f = self.rng.intn(e.end - e.start);
            self.cfg.energy.last = self.f + f;
            ("drop", f)
        };
        let task = move |s: &mut Sim| s.distribute_particle(src, e.amount as f64, Element::NoElement);
        self.add_task(Box::new(task), delay);
        if self.debug {
            let e = self.cfg.energy;
            let cfg = serde_json::json!({
                "active": e.active, "once": e.once, "start": e.start, "end": e.end, "amount": e.amount,
                "last_energy_drop": e.last,
            });
            let idx = self.log_new("energy", -1, if e.once { "energy queued (once)" } else { "energy queued" });
            self.log_w(idx, "last", e.last);
            self.log_w(idx, "cfg", cfg);
            self.log_w(idx, "amt", e.amount);
            self.log_w(idx, "energy_frame", self.f + delay);
        }
    }

    /// Config `hurt` rows: damage to whoever is on field.
    fn hurt_active(&mut self) {
        let h = self.cfg.hurt;
        if !h.active || !(h.once || self.f - h.last >= h.start) {
            return;
        }
        let delay = if h.once { h.start } else { self.rng.intn(h.end - h.start) };
        let amount = h.min + self.rng.float64() * (h.max - h.min);
        if h.once {
            self.cfg.hurt.active = false;
        } else {
            self.cfg.hurt.last = self.f + delay;
        }
        let task = move |s: &mut Sim| {
            let mut ai = AttackInfo::new(s.active, "Hurt", tag::NONE, h.element);
            ai.flat_dmg = amount;
            ai.ignore_def_percent = 1.0;
            let mut pat = AttackPattern::new_circle(s.player_pos, 0.0, default_direction(), 360.0);
            pat.skip_player = false;
            pat.skip_enemy = true;
            pat.skip_gadget = true;
            s.queue_attack(ai, pat, -1, 0, Vec::new());
        };
        self.add_task(Box::new(task), delay);
        if self.debug {
            let h = self.cfg.hurt;
            let cfg = serde_json::json!({
                "active": h.active, "once": h.once, "start": h.start, "end": h.end, "min": h.min, "max": h.max,
                "element": h.element.name(), "last_hurt": h.last,
            });
            let idx = self.log_new("hurt", -1, if h.once { "hurt queued (once)" } else { "hurt queued" });
            self.log_w(idx, "last", h.last);
            self.log_w(idx, "cfg", cfg);
            self.log_w(idx, "amt", amount);
            self.log_w(idx, "hurt_frame", self.f + delay);
        }
    }

    fn next_frame(&mut self) -> Result<bool, String> {
        if self.tracing {
            if let Some(mut tr) = self.trace.take() {
                tr.record(self);
                self.trace = Some(tr);
            }
        }
        self.f += 1;
        self.core_tick();
        self.drop_energy();
        self.hurt_active();
        if self.events.has_hooks(EV_TICK) {
            self.emit(Event::Tick);
        }
        let done = self.stop_check();
        if done {
            self.ended = true;
        }
        Ok(done)
    }

    fn stop_check(&self) -> bool {
        if self.flags.damage_mode {
            if self.no_more_actions {
                return true;
            }
            let mut limit = self.cfg.settings.damage_mode_duration;
            if limit <= 0.0 {
                limit = 600.0;
            }
            if self.f >= (limit * 60.0) as i32 {
                return true;
            }
            self.enemies.iter().all(|e| !e.alive)
        } else {
            self.f >= self.end_frame
        }
    }

    fn advance_frames(&mut self, n: i32, next: Phase) -> Result<Option<Phase>, String> {
        for _ in 0..n {
            let done = self.next_frame()?;
            if done {
                return Ok(None);
            }
        }
        Ok(Some(next))
    }

    fn pop_queue(&mut self) -> usize {
        if !self.queue.is_empty() {
            self.queue.remove(0);
        }
        self.queue.len()
    }

    fn queue_action_phase(&mut self, next: Option<EvalAction>) -> Result<Option<Phase>, String> {
        let next = match next {
            None => {
                self.no_more_actions = true;
                return self.advance_frames(1, Phase::Queue);
            }
            Some(n) => n,
        };
        if next.action == Action::Wait {
            let skip = *next.params.get("f").unwrap_or(&0);
            if self.pop_queue() > 0 {
                return self.advance_frames(skip, Phase::ActionReadyCheck);
            }
            return self.advance_frames(skip, Phase::Queue);
        }
        if next.action == Action::Delay {
            let f = *next.params.get("f").unwrap_or(&0);
            self.pre_action_delay += f;
            return Ok(Some(Phase::Queue));
        }
        let active_key = self.chars[self.active].key.clone();
        if next.char_key != active_key && next.action != Action::Swap {
            return Err("internal error: requested next char is not active and next action is not swap".into());
        }
        self.queue.push(next);
        Ok(Some(Phase::ActionReadyCheck))
    }

    fn run_phase(&mut self, mut phase: Option<Phase>) -> Result<(), String> {
        while let Some(p) = phase {
            match p {
                Phase::Queue => {
                    if self.no_more_actions {
                        let done = self.next_frame()?;
                        if done {
                            return Ok(());
                        }
                        continue;
                    } else {
                        self.awaiting_action = true;
                        return Ok(());
                    }
                }
                Phase::ActionReadyCheck => {
                    if self.queue.is_empty() {
                        return Err("unexpected queue length is 0".into());
                    }
                    let q = self.queue[0].clone();
                    let active = self.active;
                    // The last entry is the requested action. An implicit unseal
                    // may be ahead of it while the incoming character loses HP.
                    let requested = self.queue.last().unwrap();
                    let actor = if requested.action == Action::Swap {
                        self.char_index_by_key(&requested.char_key)
                            .ok_or_else(|| format!("character {} not in team", requested.char_key))?
                    } else {
                        active
                    };
                    // Read live HP after on-drain effects, including same-frame revivals.
                    // Spend a frame on a skipped command so a scripted loop can progress.
                    if self.skip_at_zero_hp(actor, requested.action) {
                        self.queue.clear();
                        self.pre_action_delay = 0;
                        phase = self.advance_frames(1, Phase::Queue)?;
                        continue;
                    }
                    if self.queue.len() > 1 && self.skip_at_zero_hp(active, q.action) {
                        self.pop_queue();
                        self.pre_action_delay = 0;
                        phase = self.advance_frames(1, Phase::ActionReadyCheck)?;
                        continue;
                    }
                    // Go run.go: swapping away from Anastasya while the target carries her
                    // doom-ready status first casts her skill to unseal that ally.
                    if q.action == Action::Swap && self.chars[active].key == "anastasya"
                        && self.chars[active].hp_ratio > 0.0 && self.mod_duration(actor, "anastasya-doom-ready") > 0
                    {
                        let mut params = HashMap::new();
                        params.insert("unseal".to_string(), actor as i32 + 1);
                        let cast = EvalAction {
                            char_key: self.chars[active].key.clone(),
                            action: Action::Skill,
                            params,
                        };
                        self.queue.insert(0, cast);
                        continue;
                    }
                    // Go NextQueueItemIsValid (kit override, then the sword/polearm charge rule).
                    let allow_charge = q.action == Action::Charge
                        && self.chars[active].kit.as_ref().map(|k| k.allow_charge_without_normal(self, active)).unwrap_or(false);
                    if let Err(e) = self.next_queue_item_valid(&q.char_key, q.action) {
                        if !allow_charge {
                            if e == DEFAULT_CHARGE_RULE_ERROR {
                                return Err(format!("{}: {e}", self.chars[active].key));
                            }
                            return Err(e);
                        }
                    }
                    match self.ready_check(q.action, &q.char_key, &q.params) {
                        ReadyResult::Ready | ReadyResult::NoOp => {
                            phase = Some(Phase::ExecuteAction);
                        }
                        ReadyResult::NotReady | ReadyResult::PlayerNotReady => {
                            let done = self.next_frame()?;
                            if done {
                                return Ok(());
                            }
                        }
                        ReadyResult::Error(e) => return Err(e),
                    }
                }
                Phase::ExecuteAction => {
                    if self.queue.is_empty() {
                        return Err("unexpected queue length is 0".into());
                    }
                    if self.pre_action_delay > 0 {
                        phase = Some(Phase::ExecuteActionDelay);
                        continue;
                    }
                    let q = self.queue[0].clone();
                    if q.action == Action::Burst {
                        self.trace_burst_event(true, true);
                    }
                    let res = self.exec_action(q.action, &q.char_key, &q.params);
                    match res {
                        Err(e) if e == "noop" => {
                            let l = self.pop_queue();
                            phase = Some(if l > 0 { Phase::ActionReadyCheck } else { Phase::Queue });
                        }
                        Err(e) => return Err(format!("encountered error executing {}: {e}", q.action.name())),
                        Ok(()) => {
                            let l = self.pop_queue();
                            phase = Some(if l > 0 { Phase::ActionReadyCheck } else { Phase::SkipUntilCanQueue });
                        }
                    }
                }
                Phase::ExecuteActionDelay => {
                    while self.pre_action_delay > 0 {
                        let pc = self.ani.as_ref().map(|a| a.char_idx);
                        let paused = pc.map(|ci| self.chars[ci].frozen_frames > 0).unwrap_or(false);
                        if !paused {
                            self.pre_action_delay -= 1;
                        }
                        let done = self.next_frame()?;
                        if done {
                            return Ok(());
                        }
                    }
                    phase = Some(Phase::ActionReadyCheck);
                }
                Phase::SkipUntilCanQueue => {
                    while !self.can_queue_next_action() {
                        let done = self.next_frame()?;
                        if done {
                            return Ok(());
                        }
                    }
                    phase = Some(Phase::Queue);
                }
            }
        }
        Ok(())
    }

    pub fn exec_eval_action(&mut self, next: EvalAction) -> Result<bool, String> {
        self.awaiting_action = false;
        let phase = self.queue_action_phase(Some(next))?;
        self.run_phase(phase)?;
        Ok(self.awaiting_action && !self.ended)
    }

    pub fn trace_burst_event(&mut self, cast: bool, ready: bool) {
        let idx = self.active;
        self.trace_burst_event_at(idx, cast, ready);
    }
    pub fn trace_burst_event_at(&mut self, idx: usize, cast: bool, ready: bool) {
        if !self.tracing {
            return;
        }
        let f = self.f;
        let b = burst_at(self, idx, f, ready);
        if let Some(tr) = self.trace.as_mut() {
            tr.decisions.push(Decision { frame: f, index: idx, cast, burst: b });
        }
    }

    pub fn run_script(&mut self, program: &Stmt) -> Result<(), String> {
        if self.cfg.settings.duration == 0.0 {
            self.cfg.settings.duration = 90.0;
        }
        self.end_frame = duration_frames(self.cfg.settings.duration);
        self.flags.damage_mode = self.cfg.settings.damage_mode;
        let done = self.next_frame()?;
        if !done {
            self.awaiting_action = true;
            let res = {
                let mut ev = Evaluator::new(self);
                ev.run(program)
            };
            res?;
        }
        if !self.ended {
            // evaluator finished on its own; run remaining frames without actions
            self.no_more_actions = true;
            while !self.ended {
                if self.next_frame()? {
                    break;
                }
            }
        }
        self.emit(Event::SimEnded);
        self.finish_iter_stats();
        Ok(())
    }

    // ---- conditional field evaluation ----
    pub fn eval_condition(&mut self, path: &[String]) -> Result<f64, String> {
        if path.is_empty() {
            return Err("empty condition".into());
        }
        if let Some(key) = canonical_char(&path[0]) {
            let idx = self
                .char_index_by_key(key)
                .ok_or_else(|| format!("character {key} not in team when evaluating condition"))?;
            if path.len() < 2 {
                return Err("bad character condition".into());
            }
            let typ = path[1].as_str();
            if let Some(act) = Action::from_name(typ) {
                if path.len() < 3 {
                    return Err("bad character ability condition".into());
                }
                let cond = path[2].as_str();
                return match cond {
                    "cd" => {
                        if act == Action::Swap {
                            Ok(self.swap_cd as f64)
                        } else {
                            Ok(self.cooldown(idx, act) as f64)
                        }
                    }
                    "charge" => Ok(self.charges(idx, act) as f64),
                    "ready" => {
                        if act == Action::Swap {
                            let ready = self.chars[idx].hp_ratio > 0.0 && (self.swap_cd == 0 || self.active == idx);
                            return Ok(if ready { 1.0 } else { 0.0 });
                        }
                        let ok = self.action_ready(idx, act, &HashMap::new()).0;
                        if act == Action::Burst {
                            self.trace_burst_event_at(idx, false, ok);
                        }
                        Ok(if ok { 1.0 } else { 0.0 })
                    }
                    _ => Err(format!("bad character ability condition: invalid type {cond}")),
                };
            }
            let ch = &self.chars[idx];
            return match typ {
                "cons" => Ok(ch.cons as f64),
                "incoming" | "incomingoff" | "arrival" => Ok(self.particle_forecast(idx, typ)),
                "energy" => Ok(ch.energy),
                "energymax" => Ok(ch.energy_max),
                "hp" => Ok(self.current_hp(idx)),
                "hpmax" => Ok(self.char_max_hp(idx)),
                "hpratio" => Ok(ch.hp_ratio),
                "bol" => Ok(ch.hp_debt),
                "bolratio" => Ok(ch.hp_debt / self.char_max_hp(idx)),
                "normal" => Ok((ch.normal_counter + 1) as f64),
                "onfield" => Ok(if self.active == idx { 1.0 } else { 0.0 }),
                "status" | "mods" => {
                    if path.len() < 3 {
                        return Err(format!("bad character {typ} condition"));
                    }
                    Ok(self.mod_duration(idx, &path[2]) as f64)
                }
                "tags" => {
                    if path.len() < 3 {
                        return Err("bad character tags condition".into());
                    }
                    Ok(*self.chars[idx].tags.get(&path[2]).unwrap_or(&0) as f64)
                }
                "stats" => {
                    if path.len() < 3 {
                        return Err("bad character stats condition".into());
                    }
                    let st = stat_from_key(&path[2]).ok_or_else(|| format!("invalid stat key {}", path[2]))?;
                    Ok(self.stat(idx, st))
                }
                "sets" => {
                    if path.len() < 3 {
                        return Err("bad character sets condition".into());
                    }
                    let count = self.chars[idx].sets.iter().find(|(k, _)| k == &path[2]).map(|(_, c)| *c).unwrap_or(0);
                    Ok(count as f64)
                }
                "infusion" => {
                    if path.len() < 3 {
                        return Err("bad character infusion condition".into());
                    }
                    let active = self.infusions[idx]
                        .as_ref()
                        .is_some_and(|x| x.key == path[2] && (x.expiry >= self.f as f64 || x.expiry <= -1.0));
                    Ok(if active { 1.0 } else { 0.0 })
                }
                _ => {
                    // character-specific condition
                    let mut kit = self.chars[idx].kit.take();
                    let r = kit.as_mut().and_then(|k| k.condition(self, idx, &path[1..]));
                    self.chars[idx].kit = kit;
                    match r {
                        Some(res) => res,
                        None => Err(format!("invalid character condition: .{key}.{}", path[1..].join("."))),
                    }
                }
            };
        }
        match path[0].as_str() {
            "dew" => Ok(self.dew() as f64),
            "verdant-dew" => Ok(self.verdant_dew as f64),
            "moonridge-dew" => Ok(self.moonridge_dew as f64),
            "stam" => Ok(self.stam),
            "state" => Ok(self.anim_state as i32 as f64),
            "previous-action" => Ok(self.last_action.kind.index() as f64),
            "status" => {
                if path.len() < 2 {
                    return Err("bad status condition".into());
                }
                let dur = match self.statuses.get(&path[1]) {
                    Some(s) if s.expiry > self.f => s.expiry - self.f,
                    _ => 0,
                };
                Ok(dur as f64)
            }
            "airborne" => Ok(if self.airborne != AirborneSource::Grounded { 1.0 } else { 0.0 }),
            "debuff" => {
                if path.len() < 4 {
                    return Err("bad debuff condition".into());
                }
                let trg = path[2].trim_start_matches('t');
                let tid: usize = trg.parse::<usize>().map_err(|_| format!("invalid target {trg}"))?;
                if tid >= self.enemies.len() || self.enemies[tid].proxy {
                    return Err(format!("invalid target {tid}"));
                }
                let en = &self.enemies[tid];
                let name = path[3].as_str();
                let active = match path[1].as_str() {
                    "def" => en.mods.iter().any(|m| {
                        m.key == name && matches!(m.kind, EnemyModKind::Def { .. }) && m.exp() > self.f
                    }),
                    "res" => en.mods.iter().any(|m| {
                        m.key == name && matches!(m.kind, EnemyModKind::Resist { .. }) && m.exp() > self.f
                    }),
                    other => return Err(format!("bad debuff condition: invalid type {other}")),
                };
                Ok(if active { 1.0 } else { 0.0 })
            }
            "tags" => {
                if path.len() < 3 {
                    return Err("bad tags condition".into());
                }
                let trg = path[1].trim_start_matches('t');
                let tid: usize = trg.parse::<usize>().map_err(|_| format!("invalid target {trg}"))?;
                if tid >= self.enemies.len() || self.enemies[tid].proxy {
                    return Err(format!("invalid target {tid}"));
                }
                Ok(*self.enemies[tid].tags.get(&path[2]).unwrap_or(&0) as f64)
            }
            "element" => {
                if path.len() < 3 {
                    return Err("bad element condition".into());
                }
                let trg = path[1].trim_start_matches('t');
                let tid: usize = trg.parse::<usize>().map_err(|_| format!("invalid target {trg}"))?;
                if tid >= self.enemies.len() || self.enemies[tid].proxy {
                    return Err(format!("invalid target {tid}"));
                }
                let en = &self.enemies[tid];
                if path[2] == "burning" {
                    let dur = if en.aura_dura(mod_key::BURNING) >= ZERO_DUR {
                        en.aura_dura(mod_key::BURNING)
                    } else {
                        0.0
                    };
                    return Ok(dur);
                }
                let key = match path[2].as_str() {
                    "electro" => mod_key::ELECTRO,
                    "pyro" => mod_key::PYRO,
                    "cryo" => mod_key::CRYO,
                    "hydro" => mod_key::HYDRO,
                    "dendro" => mod_key::DENDRO,
                    "quicken" => mod_key::QUICKEN,
                    "frozen" => mod_key::FROZEN,
                    "geo" => mod_key::GEO,
                    other => return Err(format!("bad element condition: invalid element {other}")),
                };
                let dur = en.aura_dura(key);
                Ok(if dur < ZERO_DUR { 0.0 } else { dur })
            }
            other => Err(format!("invalid character {other} in character condition")),
        }
    }
}

impl Host for Sim {
    fn field(&mut self, path: &[String]) -> Result<f64, String> {
        self.eval_condition(path)
    }
    fn exec_action(&mut self, char_key: &str, action: Action, params: &HashMap<String, f64>) -> Result<bool, String> {
        let idx = self
            .char_index_by_key(char_key)
            .ok_or_else(|| format!("can't execute action: {char_key} is not on this team"))?;
        let p: HashMap<String, i32> = params.iter().map(|(k, v)| (k.clone(), *v as i32)).collect();
        let target_key = self.chars[idx].key.clone();
        if idx != self.active {
            let swap = EvalAction { char_key: target_key.clone(), action: Action::Swap, params: HashMap::new() };
            if !self.exec_eval_action(swap)? {
                return Ok(false);
            }
            // A failed implicit swap cancels its follow-up, never run it on the previous actor.
            if self.active != idx {
                return Ok(true);
            }
        }
        let act = EvalAction { char_key: target_key, action, params: p };
        self.exec_eval_action(act)
    }
    fn wait(&mut self, frames: i64) -> Result<bool, String> {
        if frames < 0 {
            return Ok(true);
        }
        let mut p = HashMap::new();
        p.insert("f".to_string(), frames as i32);
        let a = EvalAction { char_key: String::new(), action: Action::Wait, params: p };
        self.exec_eval_action(a)
    }
    fn delay(&mut self, frames: i64) -> Result<bool, String> {
        if frames < 0 {
            return Ok(true);
        }
        let mut p = HashMap::new();
        p.insert("f".to_string(), frames as i32);
        let a = EvalAction { char_key: String::new(), action: Action::Delay, params: p };
        self.exec_eval_action(a)
    }
    fn now(&self) -> i64 {
        self.f as i64
    }
    fn rand(&mut self) -> f64 {
        self.rng.float64()
    }
    fn randnorm(&mut self) -> f64 {
        self.rng.norm_float64()
    }
    fn print(&mut self, s: &str) {
        self.log_new("user", -1, s.to_string());
    }
    fn pick_up_crystallize(&mut self, element: &str) -> Result<bool, String> {
        if !matches!(element, "any" | "none" | "pyro" | "hydro" | "electro" | "cryo" | "dendro" | "anemo" | "geo" | "physical") {
            return Err(format!("invalid crystallize element {element}"));
        }
        for g in 0..self.gadgets.len() {
            if self.gadgets[g].alive && self.gadgets[g].kind == 2
                && (element == "any" || self.gadgets[g].ele.name() == element)
                && self.pick_up_shard(g) { return Ok(true); }
        }
        Ok(false)
    }
    fn set_player_pos(&mut self, x: f64, y: f64) -> Result<bool, String> {
        self.player_pos = crate::geometry::Point::new(x, y);
        if let Some(n) = self.closest_enemy_to(self.player_pos) {
            self.player_dir = crate::geometry::calc_direction(self.player_pos, self.enemies[n].pos);
        }
        Ok(true)
    }
    fn set_target_pos(&mut self, idx: i64, x: f64, y: f64) -> Result<(), String> {
        if idx < 1 || idx as usize > self.enemies.len() {
            return Err(format!("index for set_target_pos is invalid, should be between 1 and {}, got {idx}", self.enemies.len()));
        }
        self.enemies[(idx - 1) as usize].pos = crate::geometry::Point::new(x, y);
        if let Some(n) = self.closest_enemy_to(self.player_pos) {
            self.player_dir = crate::geometry::calc_direction(self.player_pos, self.enemies[n].pos);
        }
        Ok(())
    }
    fn set_default_target(&mut self, idx: i64) -> Result<(), String> {
        if idx < 1 || idx as usize > self.enemies.len() {
            return Err(format!("index for set_default_target is invalid, should be between 1 and {}, got {idx}", self.enemies.len()));
        }
        self.default_target_key = self.enemies[(idx - 1) as usize].key;
        if let Some(n) = self.closest_enemy_to(self.player_pos) {
            self.player_dir = crate::geometry::calc_direction(self.player_pos, self.enemies[n].pos);
        }
        Ok(())
    }
    fn set_swap_icd(&mut self, frames: i64) -> Result<(), String> {
        if frames < 0 {
            return Err(format!("invalid value for set_swap_icd, expected non-negative integer, got {frames}"));
        }
        self.swap_icd = frames as i32;
        Ok(())
    }
    fn set_particle_delay(&mut self, char_name: &str, delay: i64) -> Result<(), String> {
        let key = axis_gcsl::attr::canonical_char(char_name)
            .ok_or_else(|| format!("set_particle_delay first argument {char_name} is not a valid character"))?;
        let idx = self
            .char_index_by_key(key)
            .ok_or_else(|| format!("set_particle_delay: {char_name} is not on this team"))?;
        self.chars[idx].particle_delay = delay as i32;
        self.chars[idx].particle_delay_overridden = true;
        Ok(())
    }
    fn kill_target(&mut self, idx: i64) -> Result<(), String> {
        if !self.cfg.settings.damage_mode {
            return Err("damage mode is not activated".into());
        }
        if idx < 1 || idx as usize > self.enemies.len() {
            return Err(format!("index for kill_target is invalid, should be between 1 and {}, got {idx}", self.enemies.len()));
        }
        self.kill_enemy((idx - 1) as usize);
        Ok(())
    }
    fn is_target_dead(&mut self, idx: i64) -> Result<bool, String> {
        if !self.cfg.settings.damage_mode {
            return Err("damage mode is not activated".into());
        }
        if idx < 1 || idx as usize > self.enemies.len() {
            return Err(format!("index for is_target_dead is invalid, should be between 1 and {}, got {idx}", self.enemies.len()));
        }
        Ok(!self.enemies[(idx - 1) as usize].alive)
    }
    fn set_starting_verdant_dew(&mut self, amt: i64) -> Result<(), String> {
        if !(0..=3).contains(&amt) {
            return Err(format!("invalid value for set_starting_verdant_dew, expected integer between 0-3, got {amt}"));
        }
        if self.f > 1 {
            return Err(format!("cannot call set_starting_verdant_dew after frame 1, got frame {}", self.f));
        }
        self.set_verdant_dew(amt as i32);
        Ok(())
    }
    fn movement(&mut self, dist: f64) -> Result<(), String> {
        if dist < 0.0 {
            return Err(format!("invalid value for movement, expected non-negative number, got {dist}"));
        }
        self.emit(Event::Movement { distance: dist });
        Ok(())
    }
    fn set_on_tick(&mut self, body: axis_gcsl::ast::Stmt, scopes: axis_gcsl::eval::Scopes) -> Result<(), String> {
        self.subscribe(EV_TICK, "sysfunc-ontick", move |sim, _| {
            let mut ev = Evaluator::with_scopes(sim, scopes.clone());
            let _ = ev.run(&body);
        });
        Ok(())
    }
}

#[test]
fn duration_rounds_to_the_nearest_tick_and_round_trips_reported_frames() {
    for frame in 1..=7200 {
        assert_eq!(duration_frames(frame as f64 / 60.0), frame);
    }
    assert_eq!(duration_frames(0.024), 1);
    assert_eq!(duration_frames(0.025), 2);
    assert_eq!(duration_frames(0.026), 2);
}

#[test]
fn final_tick_runs_its_tasks_once_and_stops_before_the_next_tick() {
    for (duration, limit) in [("0", 5400), ("0.001", 1), ("2.05", 123), ("2.047", 123)] {
        let source = format!(
            "options duration={duration}; target lvl=90; kaeya char lvl=90/90; active kaeya;"
        );
        let cfg = axis_gcsl::parse(&source).unwrap();
        let mut sim = Sim::new(cfg, source, 1, false).unwrap();
        sim.add_task(Box::new(|s| s.add_var(0, "ticks", 1.0)), limit);
        sim.add_task(Box::new(|_| panic!("past the last tick")), limit + 1);
        sim.run_script(&sim.cfg.program.clone()).unwrap();
        assert_eq!(sim.f, limit);
        assert_eq!(sim.ivar(0, "ticks"), 1);
    }
}

#[test]
fn damage_mode_keeps_its_own_time_limit() {
    let source = "options duration=0.001 damage_mode_duration=0.049; target lvl=90 hp=50000; kaeya char lvl=90/90; active kaeya; wait(60);";
    let cfg = axis_gcsl::parse(source).unwrap();
    let mut sim = Sim::new(cfg, source.into(), 1, false).unwrap();
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    assert_eq!(sim.f, 2);
}

#[test]
fn direct_readiness_checks_zero_hp_for_the_actor_or_swap_destination() {
    let cfg = axis_gcsl::parse("target lvl=90; kaeya char lvl=90/90; bennett char lvl=90/90; active kaeya;").unwrap();
    let mut sim = Sim::new(cfg, String::new(), 1, false).unwrap();
    let params = HashMap::new();
    sim.chars[1].hp_ratio = 0.0;
    assert!(matches!(sim.ready_check(Action::Swap, "bennett", &params),
        ReadyResult::Error(reason) if reason == "character is at zero HP"));
    sim.chars[0].hp_ratio = 0.0;
    sim.chars[1].hp_ratio = 1.0;
    assert!(matches!(sim.ready_check(Action::Skill, "kaeya", &params),
        ReadyResult::Error(reason) if reason == "character is at zero HP"));
    assert!(matches!(sim.ready_check(Action::Swap, "bennett", &params), ReadyResult::Ready));
}

#[test]
fn vortex_is_visible_during_both_detonation_paths() {
    use crate::stellar::gadget_typ::WANDERING_VORTEX;

    fn detonate(sim: &mut Sim, key: i32) {
        let index = sim.gadget_index_by_key(key).unwrap();
        assert!(sim.gadgets[index].alive);
        sim.add_core_status("detonated", 1);
    }

    for expire in [true, false] {
        let cfg = axis_gcsl::parse("target lvl=90; vodyanitsa char lvl=90/90; active vodyanitsa;").unwrap();
        let mut sim = Sim::new(cfg, String::new(), 1, false).unwrap();
        let mut vortex = Gadget::new(sim.player_pos, 1.0, WANDERING_VORTEX);
        vortex.duration = 1;
        vortex.on_expiry = Some(Box::new(detonate));
        vortex.on_kill = Some(Box::new(detonate));
        let index = sim.add_gadget_indexed(vortex);
        if expire {
            sim.gadget_tick(index);
        } else {
            sim.kill_gadget(index);
        }
        assert!(sim.core_status_active("detonated"));
        assert!(!sim.gadgets[index].alive);
    }
}
