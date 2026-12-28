//! Runs a config from start to finish. The CLI and the browser module are thin wrappers around this.
use axis_core::output::*;
use axis_core::stats::IterStats;
use axis_core::Sim;
use axis_gcsl::parse;
use axis_gcsl::parser::Config;
use serde_json::{json, Value};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    /// The team's stats before the first action.
    Panel,
    /// Statistics over `iteration` runs with consecutive seeds.
    Batch,
    /// One run with its combat log.
    Sample,
    /// One run with its combat log and the per-frame trace the timeline shows.
    Replay,
}

impl Mode {
    pub fn from_name(name: &str) -> Option<Mode> {
        match name {
            "panel" => Some(Mode::Panel),
            "batch" => Some(Mode::Batch),
            "sample" => Some(Mode::Sample),
            "replay" => Some(Mode::Replay),
            _ => None,
        }
    }
}

/// The engine version and what the interface may offer with it.
pub fn version() -> Result<Value, String> {
    let capabilities: Value =
        serde_json::from_str(include_str!("../../../shared/team/capabilities.json")).map_err(|e| e.to_string())?;
    Ok(json!({"version": version_string(), "capabilities": capabilities}))
}

/// `seed` is ignored by `Mode::Panel`.
pub fn run(mode: Mode, config: &str, seed: u64) -> Result<Value, String> {
    let cfg = parse(config)?;
    match mode {
        Mode::Panel => Ok(panel_json(&crate::build_sim(cfg, config.to_string(), 1, true, false)?)),
        Mode::Batch => run_batch(&cfg, config, seed),
        Mode::Sample | Mode::Replay => {
            let tracing = mode == Mode::Replay;
            let mut sim = simulate(&cfg, config, seed, true, tracing)?;
            let stats = sim.stats.take();
            Ok(sample_json(&sim, seed, tracing, stats.as_ref()))
        }
    }
}

/// `run` and `version` by name and as text, for callers that only pass strings.
pub fn run_mode(mode: &str, config: &str, seed: u64) -> Result<String, String> {
    let out = match mode {
        "version" => version()?,
        _ => run(Mode::from_name(mode).ok_or_else(|| format!("unknown mode {mode}"))?, config, seed)?,
    };
    serde_json::to_string(&out).map_err(|e| e.to_string())
}

/// Play one seed to the end and return the finished simulation.
pub fn simulate(cfg: &Config, config: &str, seed: u64, debug: bool, tracing: bool) -> Result<Sim, String> {
    let mut sim = crate::build_sim(cfg.clone(), config.to_string(), seed as i64, debug, tracing)?;
    let program = sim.cfg.program.clone();
    sim.run_script(&program)?;
    Ok(sim)
}

struct Iteration {
    frames: i32,
    total_damage: f64,
    stats: IterStats,
}

pub fn run_batch(cfg: &Config, config: &str, seed: u64) -> Result<Value, String> {
    let iterations = cfg.settings.iterations.max(0) as usize;
    if iterations == 0 {
        return Err("no iterations".into());
    }
    let run = |i: usize| -> Result<Iteration, String> {
        let mut sim = simulate(cfg, config, seed.wrapping_add(i as u64), false, false)?;
        let stats = sim.stats.take().ok_or("missing stats")?;
        Ok(Iteration { frames: sim.f, total_damage: sim.total_damage, stats })
    };
    let mut accum = BatchAccum::new(cfg.characters.len());
    for it in run_all(cfg.settings.workers.max(1) as usize, iterations, run)? {
        accum.add_iter(it.frames, it.total_damage, &it.stats);
    }
    // Random substats differ per seed. Always describe the team of the first one, `sample_seed`.
    let first = crate::build_sim(cfg.clone(), config.to_string(), seed as i64, false, false)?;
    Ok(accum.to_json(&first))
}

#[cfg(target_arch = "wasm32")]
fn run_all<T>(_workers: usize, count: usize, run: impl Fn(usize) -> Result<T, String>) -> Result<Vec<T>, String> {
    (0..count).map(run).collect()
}

/// `run` for every index below `count`, on up to `workers` threads. Results keep their order.
#[cfg(not(target_arch = "wasm32"))]
fn run_all<T: Send>(workers: usize, count: usize, run: impl Fn(usize) -> Result<T, String> + Sync) -> Result<Vec<T>, String> {
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    let workers = workers.min(count).min(std::thread::available_parallelism().map_or(1, |n| n.get()));
    if workers <= 1 {
        return (0..count).map(run).collect();
    }
    let next = AtomicUsize::new(0);
    let failed = AtomicBool::new(false);
    let work = || {
        let mut done = Vec::new();
        while !failed.load(Ordering::Relaxed) {
            let i = next.fetch_add(1, Ordering::Relaxed);
            if i >= count {
                break;
            }
            let result = run(i);
            if result.is_err() {
                failed.store(true, Ordering::Relaxed);
            }
            done.push((i, result));
        }
        done
    };
    let mut all: Vec<(usize, Result<T, String>)> = std::thread::scope(|s| {
        let threads: Vec<_> = (0..workers).map(|_| s.spawn(work)).collect();
        threads.into_iter().flat_map(|t| t.join().expect("simulation thread panicked")).collect()
    });
    // Indices are handed out in order, so a gap can only follow a failure.
    all.sort_by_key(|(i, _)| *i);
    all.into_iter().map(|(_, result)| result).collect()
}
