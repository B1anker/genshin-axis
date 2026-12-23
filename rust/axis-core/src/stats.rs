use std::collections::HashMap;

use axis_gcsl::attr::*;

use crate::action::Failure;
use crate::events::*;
use crate::sim::Sim;

#[derive(Clone, Debug)]
pub struct DamageEv {
    pub frame: i32,
    pub apply_frame: i32,
    pub actor: usize,
    pub source: String,
    pub target: i32,
    pub element: Element,
    pub reaction_modifier: &'static str,
    pub crit: bool,
    pub damage: f64,
}

#[derive(Clone, Debug)]
pub struct ReactionEv {
    pub frame: i32,
    pub source: String,
    pub target: i32,
    pub reaction: String,
}

#[derive(Clone, Debug)]
pub struct EnergyEv {
    pub frame: i32,
    pub source: String,
    pub gained: f64,
    pub wasted: f64,
    pub current: f64,
    pub on_field: bool,
}

#[derive(Clone, Debug)]
pub struct HealEv {
    pub frame: i32,
    pub source: String,
    pub target: usize,
    pub heal: f64,
}

#[derive(Clone, Debug)]
pub struct FailInterval {
    pub start: i32,
    pub end: i32,
    pub reason: String,
}

#[derive(Clone, Debug)]
pub struct ActiveFailure {
    pub action: Action,
    pub start: i32,
    pub reason: Failure,
}

pub struct CharStats {
    pub damage_events: Vec<DamageEv>,
    pub reaction_events: Vec<ReactionEv>,
    pub action_events: Vec<(i32, String)>,
    pub energy_events: Vec<EnergyEv>,
    pub heal_events: Vec<HealEv>,
    pub failed_actions: Vec<FailInterval>,
    pub active_failures: Vec<ActiveFailure>,
    pub active_time: i32,
    pub energy_spent: f64,
    pub damage_cumulative_contrib: Vec<f64>,
}

impl CharStats {
    fn new() -> Self {
        CharStats {
            damage_events: Vec::new(),
            reaction_events: Vec::new(),
            action_events: Vec::new(),
            energy_events: Vec::new(),
            heal_events: Vec::new(),
            failed_actions: Vec::new(),
            active_failures: Vec::new(),
            active_time: 0,
            energy_spent: 0.0,
            damage_cumulative_contrib: Vec::new(),
        }
    }
}

pub struct IterStats {
    pub seed: u64,
    pub chars: Vec<CharStats>,
    pub damage_buckets: Vec<f64>,
    pub cumu_char: Vec<Vec<f64>>,
    pub cumu_target: Vec<Vec<f64>>,
    pub active_intervals: Vec<(i32, i32, usize)>,
    pub active_char: usize,
    pub active_char_start: i32,
    pub energy_spent: Vec<f64>,
    pub enemy_reaction_status: Vec<Vec<(String, i32, i32)>>,
    pub enemy_active_reactions: Vec<HashMap<usize, i32>>,
    pub enemy_reaction_uptime: Vec<HashMap<String, i32>>,
    pub target_overlap: bool,
    pub end_energy: Vec<f64>,
    pub all_damage: Vec<DamageEv>,
}

impl IterStats {
    pub fn new(nchars: usize, nenemies: usize, initial_active: usize) -> Self {
        let mut chars = Vec::new();
        for _ in 0..nchars {
            chars.push(CharStats::new());
        }
        IterStats {
            seed: 0,
            chars,
            damage_buckets: Vec::new(),
            cumu_char: vec![vec![0.0; nchars]],
            cumu_target: vec![vec![0.0; nenemies]],
            active_intervals: Vec::new(),
            active_char: initial_active,
            active_char_start: 0,
            energy_spent: vec![0.0; nchars],
            enemy_reaction_status: vec![Vec::new(); nenemies],
            enemy_active_reactions: vec![HashMap::new(); nenemies],
            enemy_reaction_uptime: vec![HashMap::new(); nenemies],
            target_overlap: false,
            end_energy: vec![0.0; nchars],
            all_damage: Vec::new(),
        }
    }
}

pub struct FailureTimes {
    pub energy: f64,
    pub stamina: f64,
    pub swap: f64,
    pub skill: f64,
    pub dash: f64,
    pub burst_cd: f64,
}

impl FailureTimes {
    pub fn add(&mut self, fail: &FailInterval) {
        let v = (fail.end - fail.start) as f64 / 60.0;
        match fail.reason.as_str() {
            "insufficient_energy" => self.energy += v,
            "insufficient_stamina" => self.stamina += v,
            "swap_cd" => self.swap += v,
            "skill_cd" => self.skill += v,
            "dash_cd" => self.dash += v,
            "burst_cd" => self.burst_cd += v,
            _ => {}
        }
    }
}

impl Sim {
    pub fn on_event_record(&mut self, ev_idx: usize, ev: &Event) {
        if self.stats.is_none() {
            return;
        }
        match ev_idx {
            EV_ENEMY_DAMAGE => {
                if let Event::EnemyDamage { enemy_key, actor, abil, element, source_frame, dmg, crit, amped, amp_type, catalyzed, catalyzed_type, .. } = ev {
                    let modifier = if *amped {
                        match *amp_type {
                            "vaporize" => "vaporize",
                            "melt" => "melt",
                            _ => "",
                        }
                    } else if *catalyzed {
                        match *catalyzed_type {
                            "aggravate" => "aggravate",
                            "spread" => "spread",
                            _ => "",
                        }
                    } else {
                        ""
                    };
                    let element_name = element.name();
                    let element_idx = *element as usize;
                    let idx = *actor;
                    let target_idx = (*enemy_key - 1).max(0) as usize;
                    let frame = *source_frame;
                    let apply_frame = self.f;
                    let actor_idx = *actor;
                    let damage = *dmg;
                    let critv = *crit;
                    let source = abil.clone();
                    // Note: Go uses attack.SourceFrame for the damage event frame.
                    let bucket = (self.f / 30) as usize;
                    if let Some(st) = self.stats.as_mut() {
                        let last = st.cumu_char.last().unwrap().clone();
                        while bucket >= st.cumu_char.len() {
                            st.cumu_char.push(last.clone());
                        }
                        st.cumu_char[bucket][idx] += damage;
                        let last = st.cumu_target.last().unwrap().clone();
                        while bucket >= st.cumu_target.len() {
                            st.cumu_target.push(last.clone());
                        }
                        if target_idx < st.cumu_target[bucket].len() {
                            st.cumu_target[bucket][target_idx] += damage;
                        }
                        while bucket >= st.damage_buckets.len() {
                            st.damage_buckets.push(0.0);
                        }
                        st.damage_buckets[bucket] += damage;
                        let _ = element_name;
                        let ev_row = DamageEv {
                            frame,
                            apply_frame,
                            actor: actor_idx,
                            source: source.clone(),
                            target: *enemy_key,
                            element: *element,
                            reaction_modifier: modifier,
                            crit: critv,
                            damage,
                        };
                        st.chars[idx].damage_events.push(ev_row.clone());
                        st.all_damage.push(ev_row);
                    }
                    let _ = element_idx;
                }
            }
            EV_ACTION_EXEC => {
                if let Event::ActionExec { char_idx, action } = ev {
                    if let Some(st) = self.stats.as_mut() {
                        let a = *action;
                        st.chars[*char_idx].action_events.push((self.f, a.name().to_string()));
                        if a == Action::Burst {
                            st.chars[*char_idx].energy_spent += self.chars[*char_idx].energy_max;
                        }
                        st.energy_spent[*char_idx] += if a == Action::Burst { self.chars[*char_idx].energy_max } else { 0.0 };
                        if let Some(pos) = st.chars[*char_idx].active_failures.iter().position(|f| f.action == a) {
                            let af = st.chars[*char_idx].active_failures.remove(pos);
                            st.chars[*char_idx].failed_actions.push(FailInterval {
                                start: af.start,
                                end: self.f,
                                reason: af.reason.name().to_string(),
                            });
                        }
                    }
                }
            }
            EV_ACTION_FAILED => {
                if let Event::ActionFailed { char_idx, action, reason } = ev {
                    if let Some(st) = self.stats.as_mut() {
                        let c = &mut st.chars[*char_idx];
                        if !c.active_failures.iter().any(|f| f.action == *action) {
                            c.active_failures.push(ActiveFailure {
                                action: *action,
                                start: self.f,
                                reason: *reason,
                            });
                        }
                    }
                }
            }
            EV_ENERGY_CHANGE => {
                if let Event::EnergyChange { char_idx, pre, amount, src, is_particle } = ev {
                    let post = self.chars[*char_idx].energy;
                    let gained = post - *pre;
                    let wasted = *pre + *amount - post;
                    if let Some(st) = self.stats.as_mut() {
                        st.chars[*char_idx].energy_events.push(EnergyEv {
                            frame: self.f,
                            source: src.clone(),
                            gained,
                            wasted,
                            current: post,
                            on_field: self.active == *char_idx,
                        });
                        let _ = is_particle;
                    }
                }
            }
            EV_HEAL => {
                if let Event::Heal { caller, target, message, amount, .. } = ev {
                    if let Some(st) = self.stats.as_mut() {
                        st.chars[*caller].heal_events.push(HealEv {
                            frame: self.f,
                            source: message.clone(),
                            target: *target,
                            heal: *amount,
                        });
                    }
                }
            }
            EV_CHARACTER_SWAP => {
                if let Event::CharacterSwap { next, .. } = ev {
                    if let Some(st) = self.stats.as_mut() {
                        let prev_char = st.active_char;
                        let start = st.active_char_start;
                        st.active_intervals.push((start, self.f, prev_char));
                        st.active_char = *next;
                        st.active_char_start = self.f;
                    }
                }
            }
            EV_AURA_ADDED => {
                if let Event::AuraAdded { enemy, key } = ev {
                    if let Some(st) = self.stats.as_mut() {
                        st.enemy_active_reactions[*enemy].entry(*key).or_insert(self.f);
                    }
                }
            }
            EV_AURA_DEPLETED => {
                if let Event::AuraDepleted { enemy, key } = ev {
                    if let Some(st) = self.stats.as_mut() {
                        if let Some(start) = st.enemy_active_reactions[*enemy].remove(key) {
                            st.enemy_reaction_status[*enemy].push((crate::combat::mod_key::name(*key).to_string(), start, self.f));
                        }
                    }
                }
            }
            EV_SIM_ENDED => {
                // handled in finish_iter_stats
            }
            _ => {}
        }
    }

    pub(crate) fn log_reaction(&mut self, actor: usize, reaction: &str, abil: &str, target_key: i32, source_frame: i32) {
        if let Some(st) = self.stats.as_mut() {
            st.chars[actor].reaction_events.push(ReactionEv {
                frame: source_frame,
                source: abil.to_string(),
                target: target_key,
                reaction: reaction.to_string(),
            });
        }
    }

    pub fn record_reaction(&mut self, actor: usize, reaction: &str, abil: &str, target_key: i32, source_frame: i32) {
        self.log_reaction(actor, reaction, abil, target_key, source_frame);
        // Gear subscribes before any kit does in Go, so it hears about the reaction first.
        // Hyperbloom and burgeon raise React when the core is hit, before their damage is queued.
        if let Some(kind) = crate::events::REACT_KINDS.iter().copied().find(|k| *k == reaction) {
            let enemy = self.enemies.iter().position(|e| e.key == target_key && !e.proxy);
            let (attack_tag, element) = self.react_ctx;
            self.emit(crate::events::Event::React { kind, enemy, actor, attack_tag, element });
        }
        self.emit_reaction(actor, reaction, target_key);
    }

    pub(crate) fn emit_reaction(&mut self, actor: usize, reaction: &str, target_key: i32) {
        self.emit(crate::events::Event::Reaction {
            actor,
            reaction: reaction.to_string(),
            target_key,
        });
    }

    pub fn finish_iter_stats(&mut self) {
        let f = self.f;
        let active = self.active;
        let end_energy: Vec<f64> = self.chars.iter().map(|c| c.energy).collect();
        if let Some(st) = self.stats.as_mut() {
            st.seed = self.seed as u64;
            st.active_intervals.push((st.active_char_start, f, st.active_char));
            st.active_char = active;
            for (start, end, ch) in st.active_intervals.clone() {
                st.chars[ch].active_time += end - start;
            }
            for c in st.chars.iter_mut() {
                for af in c.active_failures.drain(..) {
                    c.failed_actions.push(FailInterval {
                        start: af.start,
                        end: f,
                        reason: af.reason.name().to_string(),
                    });
                }
                let bucket_count = st.damage_buckets.len();
                c.damage_cumulative_contrib = vec![0.0; bucket_count];
            }
            let st_cumu_char = st.cumu_char.clone();
            for i in 0..st_cumu_char.len() {
                let total: f64 = st_cumu_char[i].iter().sum();
                if total > 0.0 {
                    for c in 0..st.chars.len() {
                        st.chars[c].damage_cumulative_contrib[i] = st_cumu_char[i][c] / total;
                    }
                }
            }
            for e in 0..st.enemy_active_reactions.len() {
                let active_map = st.enemy_active_reactions[e].clone();
                for (key, start) in active_map {
                    st.enemy_reaction_status[e].push((crate::combat::mod_key::name(key).to_string(), start, f));
                }
                st.enemy_active_reactions[e].clear();
            }
            for e in 0..st.enemy_reaction_status.len() {
                let mut uptime: HashMap<String, i32> = HashMap::new();
                for (name, start, end) in &st.enemy_reaction_status[e] {
                    *uptime.entry(name.clone()).or_insert(0) += end - start;
                }
                st.enemy_reaction_uptime[e] = uptime;
            }
            st.end_energy = end_energy;
        }
    }
}

// ---- descriptive statistics matching Go's go-moremath helpers ----
pub struct StreamStats {
    pub count: usize,
    pub total: f64,
    pub min: f64,
    pub max: f64,
    pub mean: f64,
    pub m2: f64,
}

impl StreamStats {
    pub fn new() -> Self {
        StreamStats { count: 0, total: 0.0, min: 0.0, max: 0.0, mean: 0.0, m2: 0.0 }
    }
    pub fn add(&mut self, x: f64) {
        self.total += x;
        if self.count == 0 {
            self.min = x;
            self.max = x;
        } else {
            if x < self.min {
                self.min = x;
            }
            if x > self.max {
                self.max = x;
            }
        }
        self.count += 1;
        let delta = x - self.mean;
        self.mean += delta / self.count as f64;
        self.m2 += delta * (x - self.mean);
    }
    pub fn sd(&self) -> f64 {
        if self.count <= 1 {
            return 0.0;
        }
        (self.m2 / (self.count - 1) as f64).sqrt()
    }
}

pub struct Sample {
    pub xs: Vec<f64>,
}

impl Sample {
    pub fn new() -> Self {
        Sample { xs: Vec::new() }
    }
    pub fn add(&mut self, x: f64) {
        self.xs.push(x);
    }
    pub fn mean(&self) -> f64 {
        if self.xs.is_empty() {
            return f64::NAN;
        }
        let mut m = 0.0;
        for (i, x) in self.xs.iter().enumerate() {
            m += (x - m) / (i + 1) as f64;
        }
        m
    }
    pub fn variance(&self) -> f64 {
        if self.xs.is_empty() {
            return f64::NAN;
        }
        if self.xs.len() <= 1 {
            return 0.0;
        }
        let mut mean = 0.0;
        let mut m2 = 0.0;
        for (n, x) in self.xs.iter().enumerate() {
            let delta = x - mean;
            mean += delta / (n + 1) as f64;
            m2 += delta * (x - mean);
        }
        m2 / (self.xs.len() - 1) as f64
    }
    pub fn sd(&self) -> f64 {
        let v = self.variance();
        if v.is_nan() {
            0.0
        } else {
            v.sqrt()
        }
    }
    pub fn bounds(&self) -> (f64, f64) {
        let mut min = self.xs[0];
        let mut max = self.xs[0];
        for x in &self.xs {
            if *x < min {
                min = *x;
            }
            if *x > max {
                max = *x;
            }
        }
        (min, max)
    }
    pub fn quantile(&self, q: f64) -> f64 {
        if self.xs.is_empty() {
            return f64::NAN;
        }
        let mut sorted = self.xs.clone();
        sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        if q <= 0.0 {
            return sorted[0];
        }
        if q >= 1.0 {
            return sorted[sorted.len() - 1];
        }
        let n = sorted.len() as f64;
        let nn = 1.0 / 3.0 + q * (n + 1.0 / 3.0);
        let kf = nn.trunc();
        let frac = nn.fract();
        let k = kf as usize;
        if k == 0 {
            return sorted[0];
        }
        if k >= sorted.len() {
            return sorted[sorted.len() - 1];
        }
        sorted[k - 1] + frac * (sorted[k] - sorted[k - 1])
    }
}
