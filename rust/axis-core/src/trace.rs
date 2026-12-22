use std::collections::BTreeMap;

use axis_gcsl::attr::*;

use crate::combat::*;
use crate::sim::*;

#[derive(Clone, PartialEq)]
pub struct PanelData {
    pub stats: [f64; STAT_COUNT],
    pub hp: f64,
    pub energy: f64,
    pub reactions: ReactionPanel,
}

/// Go `simulation.reactionPanel`: react bonuses for the direct/shared stellar and
/// lunar tags, plus the Polestar Field stack count (-1 outside the field).
#[derive(Clone, Copy, PartialEq)]
pub struct ReactionPanel {
    pub conduct: f64,
    pub swirl: f64,
    pub charged: f64,
    pub bloom: f64,
    pub crystallize: f64,
    pub shared_swirl: f64,
    pub shared_charged: f64,
    pub shared_crystal: f64,
    pub stacks: i32,
    pub coefficient: f64,
}

#[derive(Clone, PartialEq)]
pub struct BurstState {
    pub value: f64,
    pub max: f64,
    pub need: f64,
    pub mode: &'static str,
    pub until: i32,
    pub charges: i32,
    pub ready: bool,
}

#[derive(Clone)]
pub struct Decision {
    pub frame: i32,
    pub index: usize,
    pub cast: bool,
    pub burst: BurstState,
}

#[derive(Clone)]
pub struct StatModInterval {
    pub index: usize,
    pub key: String,
    pub start: i32,
    pub end: i32,
    pub stats: Vec<(&'static str, f64)>,
    pub raw: [f64; STAT_COUNT],
}

pub struct TraceRecorder {
    pub auras: BTreeMap<i32, Vec<(i32, Option<Vec<String>>)>>,
    pub players: Vec<Vec<(i32, PanelData)>>,
    pub bursts: Vec<Vec<(i32, BurstState)>>,
    pub decisions: Vec<Decision>,
    pub enemies: BTreeMap<i32, Vec<(i32, [f64; 9])>>,
    pub active: Vec<(i32, usize)>,
    pub stat_mods: Vec<StatModInterval>,
    pub frames: i32,
    pub last_mods: Vec<std::collections::HashMap<String, usize>>,
    pub last_auras: BTreeMap<i32, Option<Vec<String>>>,
    pub last_player: Vec<Option<PanelData>>,
    pub last_burst: Vec<Option<BurstState>>,
}

impl TraceRecorder {
    pub fn new(nchars: usize) -> Self {
        TraceRecorder {
            auras: BTreeMap::new(),
            players: vec![Vec::new(); nchars],
            bursts: vec![Vec::new(); nchars],
            decisions: Vec::new(),
            enemies: BTreeMap::new(),
            active: Vec::new(),
            stat_mods: Vec::new(),
            frames: 0,
            last_mods: vec![std::collections::HashMap::new(); nchars],
            last_auras: BTreeMap::new(),
            last_player: vec![None; nchars],
            last_burst: vec![None; nchars],
        }
    }

    pub fn record(&mut self, sim: &Sim) {
        if sim.f < 0 {
            return;
        }
        let f = sim.f;
        self.frames = f + 1;
        if self.active.last().map(|(_, a)| *a) != Some(sim.active) {
            self.active.push((f, sim.active));
        }
        for i in 0..sim.chars.len() {
            let ch = &sim.chars[i];
            let (ok, _) = sim.action_ready(i, Action::Burst, &std::collections::HashMap::new());
            let b = burst_at(sim, i, f, ok);
            if self.last_burst[i].as_ref() != Some(&b) {
                self.bursts[i].push((f, b.clone()));
                self.last_burst[i] = Some(b);
            }
            let (stats, mods) = sim.trace_stats_collect(i);
            for (key, vals) in mods {
                let mut stat_map: Vec<(&'static str, f64)> = Vec::new();
                for k in 0..STAT_COUNT {
                    if vals[k] != 0.0 {
                        stat_map.push((STAT_NAMES[k], vals[k]));
                    }
                }
                let prev_idx = self.last_mods[i].get(&key).copied();
                if let Some(pi) = prev_idx {
                    let p = &mut self.stat_mods[pi];
                    if p.end == f && p.raw == vals {
                        p.end += 1;
                        continue;
                    }
                }
                let idx = self.stat_mods.len();
                self.stat_mods.push(StatModInterval {
                    index: i,
                    key: key.clone(),
                    start: f,
                    end: f + 1,
                    stats: stat_map,
                    raw: vals,
                });
                self.last_mods[i].insert(key, idx);
            }
            let reactions = sim.reactions_at(i);
            let panel = PanelData { stats, hp: sim.current_hp(i), energy: ch.energy, reactions };
            let changed = match &self.last_player[i] {
                Some(prev) => prev != &panel,
                None => true,
            };
            if changed {
                self.players[i].push((f, panel.clone()));
                self.last_player[i] = Some(panel);
            }
        }
        for e in 0..sim.enemies.len() {
            let enemy = &sim.enemies[e];
            if enemy.proxy {
                continue;
            }
            let id = enemy.key;
            let mods = enemy_trace_modifiers(enemy, f);
            let arr = self.enemies.entry(id).or_default();
            if arr.last().map(|(_, v)| *v != mods).unwrap_or(true) {
                arr.push((f, mods));
            }
            let auras = active_aura_string(enemy);
            let prev = self.last_auras.get(&id).cloned().flatten();
            let entry = self.auras.entry(id).or_default();
            let should_push = match entry.last() {
                None => true,
                Some((_, data)) => *data != auras,
            };
            if should_push || prev != auras {
                if should_push {
                    entry.push((f, auras.clone()));
                }
                self.last_auras.insert(id, auras);
            }
        }
    }
}

pub fn burst_at(sim: &Sim, idx: usize, frame: i32, ok: bool) -> BurstState {
    let ch = &sim.chars[idx];
    let q = Action::Burst;
    let mut b = BurstState {
        value: ch.energy,
        max: ch.energy_max,
        need: ch.energy_max,
        mode: "normal",
        until: 0,
        charges: sim.charges(idx, q),
        ready: ok,
    };
    let left = sim.cooldown(idx, q);
    if left > 0 {
        b.until = frame + left;
    }
    match ch.key.as_str() {
        "mavuika" => {
            b.value = sim.var(idx, "mav_fs");
            b.max = 200.0;
            b.need = 100.0;
            b.mode = "spirit";
        }
        "skirk" => {
            b.value = sim.var(idx, "skirk_ss");
            b.max = 100.0;
            (b.need, b.mode) = if sim.mod_active(idx, "seven-phase-flash") { (0.0, "flash") } else { (50.0, "subtlety") };
        }
        "varesa" => {
            if sim.mod_active(idx, "apex-drive") {
                b.mode = "apex";
                b.need = 30.0;
            }
        }
        "flins" => {
            if sim.mod_active(idx, "thunderous-symphony") {
                b.mode = "symphony";
                b.need = 30.0;
            }
        }
        _ => {}
    }
    b
}

pub fn enemy_trace_modifiers(e: &Enemy, f: i32) -> [f64; 9] {
    let mut values = [0.0; 9];
    for i in 1..=8 {
        values[i] = e.resists[i];
    }
    for m in &e.mods {
        if m.exp() <= f && m.exp() != -1 {
            continue;
        }
        match &m.kind {
            EnemyModKind::Resist { ele, value } => {
                let i = *ele as usize;
                if (1..=8).contains(&i) {
                    values[i] += value;
                }
            }
            EnemyModKind::Def { value } => {
                values[0] += value;
            }
            EnemyModKind::Status => {}
        }
    }
    values
}

pub fn active_aura_string(e: &Enemy) -> Option<Vec<String>> {
    let mut out = Vec::new();
    for i in 0..mod_key::END {
        let v = e.aura_dura(i);
        if v > ZERO_DUR {
            out.push(format!("{}: {:.3}", mod_key::name(i), v));
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}
