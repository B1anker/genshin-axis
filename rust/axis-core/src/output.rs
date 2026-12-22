use serde_json::{json, Map, Value};

use axis_gcsl::attr::*;

use crate::combat::*;
use crate::sim::*;
use crate::stats::*;

pub const SIM_VERSION: &str = "rust-prototype";

pub fn version_string() -> &'static str {
    option_env!("AXIS_VERSION").unwrap_or(SIM_VERSION)
}

fn stats_json(s: &Stats) -> Value {
    Value::Array(s.iter().map(|v| json!(v)).collect())
}

pub fn character_details_json(sim: &Sim) -> Value {
    let mut arr = Vec::new();
    for (i, c) in sim.chars.iter().enumerate() {
        let mut sets = Map::new();
        for (k, v) in &c.sets {
            sets.insert(k.clone(), json!(v));
        }
        let snap = sim.initial_snapshot.get(i).cloned().unwrap_or(c.base_stats);
        let mut detail = json!({
            "name": c.key,
            "element": c.element.name(),
            "level": c.level,
            "max_level": c.max_level,
            "weapon": {"name": c.weapon_key, "refine": c.weapon_refine, "level": c.weapon_level, "max_level": c.weapon_max_level},
            "talents": {"attack": c.talents[0], "skill": c.talents[1], "burst": c.talents[2]},
            "stats": stats_json(&c.profile_stats),
            "snapshot": stats_json(&snap),
        });
        if !sets.is_empty() {
            detail["sets"] = Value::Object(sets);
        }
        if c.cons != 0 {
            detail["cons"] = json!(c.cons);
        }
        arr.push(detail);
    }
    Value::Array(arr)
}

pub fn target_details_json(sim: &Sim) -> Value {
    let mut arr = Vec::new();
    for (i, t) in sim.cfg.targets.iter().enumerate() {
        let en = sim.enemies.get(i);
        let mut resist = Map::new();
        for ele in [Element::Anemo, Element::Cryo, Element::Dendro, Element::Electro, Element::Geo, Element::Hydro, Element::Physical, Element::Pyro] {
            let rv = en.map(|e| e.resists[ele as usize]).unwrap_or(t.resist[ele as usize]);
            resist.insert(ele.name().to_string(), json!(rv));
        }
        let mut pos = Map::new();
        if t.x != 0.0 {
            pos.insert("x".into(), json!(t.x));
        }
        if t.y != 0.0 {
            pos.insert("y".into(), json!(t.y));
        }
        if t.radius != 0.0 {
            pos.insert("r".into(), json!(t.radius));
        }
        let mut obj = Map::new();
        obj.insert("level".into(), json!(t.level));
        let hp = en.map(|e| e.max_hp).unwrap_or(t.hp);
        if hp != 0.0 {
            obj.insert("hp".into(), json!(hp));
        }
        obj.insert("resist".into(), Value::Object(resist));
        obj.insert("position".into(), Value::Object(pos));
        if t.particle_drop_threshold != 0.0 {
            obj.insert("particle_drop_threshold".into(), json!(t.particle_drop_threshold));
        }
        if t.particle_drop_count != 0.0 {
            obj.insert("particle_drop_count".into(), json!(t.particle_drop_count));
        }
        obj.insert("particle_element".into(), json!(t.particle_element.name()));
        let fr = en.map(|e| e.freeze_resist).unwrap_or(t.freeze_resist);
        if fr != 0.0 {
            obj.insert("freeze_resist".into(), json!(fr));
        }
        if let Some(name) = &t.target_type {
            if let Some(m) = axis_data::monster(name) {
                obj.insert("name".into(), json!(m.key));
            }
        }
        if t.modified {
            obj.insert("modified".into(), json!(true));
        }
        arr.push(Value::Object(obj));
    }
    Value::Array(arr)
}

fn damage_logs(_sim: &Sim, stats: &IterStats) -> Value {
    let mut logs = Vec::new();
    for ev in &stats.all_damage {
        logs.push(json!({
            "event": "damage",
            "frame": ev.apply_frame,
            "ended": ev.apply_frame,
            "char_index": ev.actor,
            "msg": ev.source,
            "logs": {
                "damage": ev.damage,
                "actual_damage": ev.damage,
                "crit": ev.crit,
                "amp": ev.reaction_modifier,
                "ele": ev.element.name(),
                "abil": ev.source,
                "source_frame": ev.frame,
                "target": ev.target,
            }
        }));
    }
    Value::Array(logs)
}

pub fn panel_json(sim: &Sim) -> Value {
    json!({
        "version": version_string(),
        "config": sim.source,
        "seed": "1",
        "initial_character": sim.chars[sim.active].key,
        "character_details": character_details_json(sim),
        "target_details": target_details_json(sim),
        "logs": [],
        "total_damage": 0.0,
        "dps": 0.0,
    })
}

pub fn trace_fields_json(sim: &Sim) -> Map<String, Value> {
    let mut m = Map::new();
    let tr = match &sim.trace {
        Some(t) => t,
        None => return m,
    };
    let mut auras = Map::new();
    for (k, series) in &tr.auras {
        let arr: Vec<Value> = series
            .iter()
            .map(|(f, d)| {
                let data = match d {
                    None => Value::Null,
                    Some(v) => json!(v),
                };
                json!({"frame": f, "data": data})
            })
            .collect();
        auras.insert(k.to_string(), Value::Array(arr));
    }
    m.insert("auras".into(), Value::Object(auras));
    let mut players = Vec::new();
    for series in &tr.players {
        let arr: Vec<Value> = series
            .iter()
            .map(|(f, p)| {
                let r = p.reactions;
                json!({"frame": f, "data": {
                    "stats": stats_json(&p.stats),
                    "hp": p.hp,
                    "energy": p.energy,
                    "reactions": {
                        "stellar-conduct": r.conduct, "stellar-swirl": r.swirl,
                        "lunarcharged": r.charged, "lunarbloom": r.bloom,
                        "lunarcrystallize": r.crystallize, "stellar-swirl-shared": r.shared_swirl,
                        "lunarcharged-shared": r.shared_charged,
                        "lunarcrystallize-shared": r.shared_crystal,
                        "stacks": if r.stacks < 0 { Value::Null } else { json!(r.stacks) },
                        "stellar-conduct-coefficient": r.coefficient
                    }
                }})
            })
            .collect();
        players.push(Value::Array(arr));
    }
    m.insert("players".into(), Value::Array(players));
    let mut bursts = Vec::new();
    for series in &tr.bursts {
        let arr: Vec<Value> = series
            .iter()
            .map(|(f, b)| {
                json!({"frame": f, "data": {
                    "value": b.value, "max": b.max, "need": b.need, "mode": b.mode,
                    "until": b.until, "charges": b.charges, "ready": b.ready
                }})
            })
            .collect();
        bursts.push(Value::Array(arr));
    }
    m.insert("bursts".into(), Value::Array(bursts));
    let decisions: Vec<Value> = tr
        .decisions
        .iter()
        .map(|d| {
            json!({"frame": d.frame, "index": d.index, "cast": d.cast, "value": d.burst.value, "max": d.burst.max,
                "need": d.burst.need, "mode": d.burst.mode, "until": d.burst.until, "charges": d.burst.charges, "ready": d.burst.ready})
        })
        .collect();
    m.insert("decisions".into(), Value::Array(decisions));
    let mut enemies = Map::new();
    for (k, series) in &tr.enemies {
        let arr: Vec<Value> = series.iter().map(|(f, v)| json!({"frame": f, "data": v})).collect();
        enemies.insert(k.to_string(), Value::Array(arr));
    }
    m.insert("enemies".into(), Value::Object(enemies));
    let active: Vec<Value> = tr.active.iter().map(|(f, a)| json!({"frame": f, "data": a})).collect();
    m.insert("active".into(), Value::Array(active));
    let stat_mods: Vec<Value> = tr
        .stat_mods
        .iter()
        .map(|s| {
            let mut stats = Map::new();
            for (k, v) in &s.stats {
                stats.insert((*k).to_string(), json!(v));
            }
            json!({"index": s.index, "key": s.key, "start": s.start, "end": s.end, "stats": Value::Object(stats)})
        })
        .collect();
    m.insert("statMods".into(), Value::Array(stat_mods));
    m.insert("frames".into(), json!(tr.frames));
    m
}

pub fn sample_json(sim: &Sim, seed: u64, tracing: bool, stats: Option<&IterStats>) -> Value {
    let duration = sim.f;
    let dps = if duration > 0 { sim.total_damage * 60.0 / duration as f64 } else { 0.0 };
    let mut m = Map::new();
    if tracing {
        if let Some(st) = stats {
            let mut stats_map = Map::new();
            stats_map.insert("seed".into(), json!(st.seed));
            stats_map.insert("duration".into(), json!(duration));
            stats_map.insert("total_damage".into(), json!(sim.total_damage));
            stats_map.insert("dps".into(), json!(dps));
            stats_map.insert("damage_buckets".into(), json!(st.damage_buckets));
            m.insert("stats".into(), Value::Object(stats_map));
        }
    }
    let mut all = Map::new();
    all.insert("version".into(), json!(version_string()));
    all.insert("config".into(), json!(sim.source));
    all.insert("seed".into(), json!(seed.to_string()));
    all.insert("initial_character".into(), json!(sim.cfg.initial_char.clone().unwrap_or_default()));
    all.insert("character_details".into(), character_details_json(sim));
    all.insert("target_details".into(), target_details_json(sim));
    if tracing {
        for (k, v) in trace_fields_json(sim) {
            all.insert(k, v);
        }
    }
    let logs = if tracing && !sim.logs.is_empty() {
        Value::Array(sim.logs.iter().map(|l| l.to_value()).collect())
    } else if tracing {
        match stats {
            Some(st) => damage_logs(sim, st),
            None => json!([]),
        }
    } else {
        json!([])
    };
    all.insert("logs".into(), logs);
    all.insert("total_damage".into(), json!(sim.total_damage));
    all.insert("dps".into(), json!(dps));
    Value::Object(all)
}

// ---- batch aggregation ----
pub struct BatchAccum {
    pub iterations: usize,
    pub dps: Vec<f64>,
    pub duration: Vec<f64>,
    pub total_damage: Vec<f64>,
    pub char_dps: Vec<Vec<f64>>,
    pub field_time: Vec<Vec<f64>>,
    pub source_dps: Vec<Vec<(String, Vec<f64>)>>,
    pub source_instances: Vec<Vec<(String, Vec<f64>)>>,
    pub source_reactions: Vec<Vec<(String, Vec<f64>)>>,
    pub char_actions: Vec<Vec<(String, Vec<f64>)>>,
    pub source_energy: Vec<Vec<(String, Vec<f64>)>>,
    pub ending_energy: Vec<Vec<f64>>,
    pub damage_buckets: Vec<Vec<f64>>,
    pub failure_streams: Vec<Vec<FailureTimes>>,
    pub seeded_dps: Vec<(u64, f64)>,
    pub nchars: usize,
}

fn sum_add(list: &mut Vec<(String, Vec<f64>)>, key: &str, value: f64, iteration: usize) {
    if let Some(slot) = list.iter_mut().find(|(k, _)| k == key) {
        while slot.1.len() <= iteration {
            slot.1.push(0.0);
        }
        slot.1[iteration] += value;
        return;
    }
    let mut vals = vec![0.0; iteration];
    vals.push(value);
    list.push((key.to_string(), vals));
}

impl BatchAccum {
    pub fn new(nchars: usize) -> Self {
        BatchAccum {
            iterations: 0,
            dps: Vec::new(),
            duration: Vec::new(),
            total_damage: Vec::new(),
            char_dps: vec![Vec::new(); nchars],
            field_time: vec![Vec::new(); nchars],
            source_dps: (0..nchars).map(|_| Vec::new()).collect(),
            source_instances: (0..nchars).map(|_| Vec::new()).collect(),
            source_reactions: (0..nchars).map(|_| Vec::new()).collect(),
            char_actions: (0..nchars).map(|_| Vec::new()).collect(),
            source_energy: (0..nchars).map(|_| Vec::new()).collect(),
            ending_energy: vec![Vec::new(); nchars],
            damage_buckets: Vec::new(),
            failure_streams: Vec::new(),
            seeded_dps: Vec::new(),
            nchars,
        }
    }

    pub fn add(&mut self, sim: &Sim, stats: &IterStats) {
        self.add_iter(sim.f, sim.total_damage, stats);
    }

    pub fn add_iter(&mut self, frames: i32, total_damage: f64, stats: &IterStats) {
        let i = self.iterations;
        let duration = frames as f64;
        let dps = if duration > 0.0 { total_damage * 60.0 / duration } else { 0.0 };
        self.dps.push(dps);
        self.duration.push(duration / 60.0);
        self.total_damage.push(total_damage);
        if self.seeded_dps.len() < 10 {
            self.seeded_dps.push((stats.seed, dps));
        }
        let time = 60.0 / duration;
        let mut failures = Vec::new();
        for c in 0..self.nchars {
            let cs = &stats.chars[c];
            let char_damage: f64 = cs.damage_events.iter().map(|d| d.damage).sum();
            self.char_dps[c].push(char_damage * time);
            self.field_time[c].push(cs.active_time as f64 / 60.0);
            // source dps / instances in insertion order (event order)
            let mut local_sources: Vec<(String, f64, f64)> = Vec::new();
            for ev in &cs.damage_events {
                let key = if ev.reaction_modifier.is_empty() {
                    ev.source.clone()
                } else {
                    format!("{} ({})", ev.source, ev.reaction_modifier)
                };
                let pos = local_sources.iter().position(|(k, _, _)| *k == key);
                let pos = match pos {
                    Some(p) => p,
                    None => {
                        local_sources.push((key, 0.0, 0.0));
                        local_sources.len() - 1
                    }
                };
                local_sources[pos].1 += ev.damage;
                if ev.damage > 0.0 {
                    local_sources[pos].2 += 1.0;
                }
            }
            for (k, v, inst) in local_sources {
                sum_add(&mut self.source_dps[c], &k, v * time, i);
                if inst > 0.0 {
                    sum_add(&mut self.source_instances[c], &k, inst, i);
                }
            }
            for ev in &cs.reaction_events {
                sum_add(&mut self.source_reactions[c], &ev.reaction, 1.0, i);
            }
            for (_, act) in &cs.action_events {
                sum_add(&mut self.char_actions[c], act, 1.0, i);
            }
            for ev in &cs.energy_events {
                sum_add(&mut self.source_energy[c], &ev.source, ev.gained + ev.wasted, i);
            }
            self.ending_energy[c].push(stats.end_energy[c]);
            let mut ft = FailureTimes { energy: 0.0, stamina: 0.0, swap: 0.0, skill: 0.0, dash: 0.0, burst_cd: 0.0 };
            for fail in &cs.failed_actions {
                ft.add(fail);
            }
            failures.push(ft);
        }
        self.failure_streams.push(failures);
        // pad existing per-iteration maps with zeros for this iteration
        // (sum_add only touches keys seen this iteration; others implicitly 0)
        let nb = stats.damage_buckets.len();
        if nb > self.damage_buckets.len() {
            self.damage_buckets.resize(nb, Vec::new());
            for bucket in self.damage_buckets.iter_mut().take(nb) {
                while bucket.len() < i {
                    bucket.push(0.0);
                }
            }
        }
        for (b, values) in self.damage_buckets.iter_mut().enumerate() {
            values.push(*stats.damage_buckets.get(b).unwrap_or(&0.0));
        }
        self.iterations += 1;
    }

    fn stream_for(&self, c: usize, list: &[Vec<(String, Vec<f64>)>], key: &str) -> Vec<f64> {
        match list[c].iter().find(|(k, _)| k == key) {
            Some((_, vals)) => {
                let mut v = vals.clone();
                v.resize(self.iterations, 0.0);
                v
            }
            None => vec![0.0; self.iterations],
        }
    }

    pub fn to_json(&self, sim: &Sim) -> Value {
        let mut source_dps = Vec::new();
        let mut source_instances = Vec::new();
        let mut source_reactions = Vec::new();
        let mut char_actions = Vec::new();
        let mut source_energy = Vec::new();
        for c in 0..self.nchars {
            let mut m = Map::new();
            for (k, _) in &self.source_dps[c] {
                let vals = self.stream_for(c, &self.source_dps, k);
                m.insert(k.clone(), desc_from_values(&vals));
            }
            source_dps.push(json!({"sources": Value::Object(m)}));
            let mut m = Map::new();
            for (k, _) in &self.source_instances[c] {
                let vals = self.stream_for(c, &self.source_instances, k);
                m.insert(k.clone(), desc_from_values(&vals));
            }
            source_instances.push(json!({"sources": Value::Object(m)}));
            let mut m = Map::new();
            for (k, _) in &self.source_reactions[c] {
                let vals = self.stream_for(c, &self.source_reactions, k);
                m.insert(k.clone(), desc_from_values(&vals));
            }
            source_reactions.push(json!({"sources": Value::Object(m)}));
            let mut m = Map::new();
            for (k, _) in &self.char_actions[c] {
                let vals = self.stream_for(c, &self.char_actions, k);
                m.insert(k.clone(), desc_from_values(&vals));
            }
            char_actions.push(json!({"sources": Value::Object(m)}));
            let mut m = Map::new();
            for (k, _) in &self.source_energy[c] {
                let vals = self.stream_for(c, &self.source_energy, k);
                m.insert(k.clone(), desc_from_values(&vals));
            }
            source_energy.push(json!({"sources": Value::Object(m)}));
        }
        let character_dps: Vec<Value> = self.char_dps.iter().map(|v| desc_from_values(v)).collect();
        let field_time: Vec<Value> = self.field_time.iter().map(|v| desc_from_values(v)).collect();
        let end_stats: Vec<Value> = self
            .ending_energy
            .iter()
            .map(|v| json!({"ending_energy": desc_from_values(v)}))
            .collect();
        let mut warnings = Map::new();
        for (idx, key) in ["insufficient_energy", "insufficient_stamina", "swap_cd", "skill_cd", "dash_cd", "burst_cd"].iter().enumerate() {
            let mut vals = Vec::new();
            for it in 0..self.iterations {
                let ft = &self.failure_streams[it];
                let mut total = 0.0;
                for c in 0..self.nchars {
                    total += match idx {
                        0 => ft[c].energy,
                        1 => ft[c].stamina,
                        2 => ft[c].swap,
                        3 => ft[c].skill,
                        4 => ft[c].dash,
                        _ => ft[c].burst_cd,
                    };
                }
                vals.push(total);
            }
            let mean = if vals.is_empty() { 0.0 } else { vals.iter().sum::<f64>() / vals.len() as f64 };
            if mean >= 1.0 {
                warnings.insert((*key).to_string(), Value::Bool(true));
            }
        }
        let failed_actions: Vec<Value> = (0..self.nchars)
            .map(|c| {
                let mut m = Map::new();
                for (idx, key) in ["insufficient_energy", "insufficient_stamina", "swap_cd", "skill_cd", "dash_cd", "burst_cd"].iter().enumerate() {
                    let vals: Vec<f64> = self
                        .failure_streams
                        .iter()
                        .map(|ft| match idx {
                            0 => ft[c].energy,
                            1 => ft[c].stamina,
                            2 => ft[c].swap,
                            3 => ft[c].skill,
                            4 => ft[c].dash,
                            _ => ft[c].burst_cd,
                        })
                        .collect();
                    m.insert((*key).to_string(), desc_from_values(&vals));
                }
                Value::Object(m)
            })
            .collect();
        let buckets: Vec<Value> = self.damage_buckets.iter().map(|v| desc_from_values(v)).collect();
        let seeded: Vec<Value> = self
            .seeded_dps
            .iter()
            .map(|(seed, dps)| {
                let mut sorted: Vec<(u64, f64)> = self.seeded_dps.clone();
                sorted.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
                let _ = sorted;
                json!({"seed": seed.to_string(), "dps": dps})
            })
            .collect();
        json!({
            "schema_version": {"major": "4", "minor": "2"},
            "sim_version": version_string(),
            "modified": false,
            "sample_seed": self.seeded_dps.first().map(|(s, _)| s.to_string()).unwrap_or_default(),
            "config_file": sim.source,
            "simulator_settings": {
                "duration": sim.cfg.settings.duration,
                "enable_hitlag": sim.cfg.settings.enable_hitlag,
                "def_halt": sim.cfg.settings.def_halt,
                "ignore_burst_energy": sim.cfg.settings.ignore_burst_energy,
                "damage_mode": sim.cfg.settings.damage_mode,
                "number_of_workers": sim.cfg.settings.workers,
                "iterations": sim.cfg.settings.iterations,
                "delays": {"swap": sim.cfg.settings.delays.swap},
            },
            "initial_character": sim.chars[sim.active].key,
            "character_details": character_details_json(sim),
            "target_details": target_details_json(sim),
            "player_position": {"r": sim.player_radius},
            "statistics": {
                "iterations": self.iterations,
                "duration": overview_from_values(&self.duration),
                "dps": overview_from_values(&self.dps),
                "total_damage": desc_from_values(&self.total_damage),
                "character_dps": character_dps,
                "field_time": field_time,
                "source_dps": source_dps,
                "source_damage_instances": source_instances,
                "source_reactions": source_reactions,
                "character_actions": char_actions,
                "total_source_energy": source_energy,
                "end_stats": end_stats,
                "failed_actions": failed_actions,
                "warnings": Value::Object(warnings),
                "damage_buckets": {"bucket_size": 30, "buckets": buckets},
            },
            "dev_debug": {"seeded_dps": seeded},
        })
    }
}

pub fn desc_from_values(vals: &[f64]) -> Value {
    if vals.is_empty() {
        return json!({"min": 0.0, "max": 0.0, "mean": 0.0, "sd": 0.0});
    }
    let mut ss = StreamStats::new();
    for v in vals {
        ss.add(*v);
    }
    json!({"min": ss.min, "max": ss.max, "mean": ss.mean, "sd": ss.sd()})
}

pub fn overview_from_values(vals: &[f64]) -> Value {
    let mut sample = Sample::new();
    let mut ss = StreamStats::new();
    for v in vals {
        sample.add(*v);
        ss.add(*v);
    }
    let (min, max) = if vals.is_empty() { (0.0, 0.0) } else { sample.bounds() };
    let sd = sample.sd();
    let hist = if vals.is_empty() || sd == 0.0 || max == min {
        vec![vals.len() as u32]
    } else {
        let h = (3.49 * sd) / (vals.len() as f64).powf(1.0 / 3.0);
        if h == 0.0 {
            vec![vals.len() as u32]
        } else {
            let nbins = ((max - min) / h).ceil() as usize;
            let mut bins = vec![0u32; nbins.max(1)];
            let delta = nbins as f64 / (max - min);
            for v in vals {
                let b = (delta * (v - min)) as i64;
                if b < 0 {
                    bins[0] += 1;
                } else if b as usize >= bins.len() {
                    let last = bins.len() - 1;
                    bins[last] += 1;
                } else {
                    bins[b as usize] += 1;
                }
            }
            let _ = ss;
            bins
        }
    };
    json!({
        "min": min, "max": max, "mean": sample.mean(), "sd": sd,
        "q1": sample.quantile(0.25), "q2": sample.quantile(0.5), "q3": sample.quantile(0.75),
        "histogram": hist
    })
}
