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
    for_each_run(cfg.settings.workers.max(1) as usize, iterations, run, |it| {
        accum.add_iter(it.frames, it.total_damage, &it.stats);
    })?;
    // Random substats differ per seed. Always describe the team of the first one, `sample_seed`.
    let first = crate::build_sim(cfg.clone(), config.to_string(), seed as i64, false, false)?;
    Ok(accum.to_json(&first))
}

/// Pass `run(0)`, `run(1)`, … to `each` in that order, one at a time so that results do not pile up.
/// Stops at the first error.
fn run_in_turn<T>(count: usize, run: impl Fn(usize) -> Result<T, String>, mut each: impl FnMut(T)) -> Result<(), String> {
    (0..count).try_for_each(|i| run(i).map(&mut each))
}

#[cfg(target_arch = "wasm32")]
fn for_each_run<T>(_workers: usize, count: usize, run: impl Fn(usize) -> Result<T, String>, each: impl FnMut(T)) -> Result<(), String> {
    run_in_turn(count, run, each)
}

/// `run_in_turn` with the runs spread over up to `workers` threads. The outcome is the same.
#[cfg(not(target_arch = "wasm32"))]
fn for_each_run<T: Send>(
    workers: usize,
    count: usize,
    run: impl Fn(usize) -> Result<T, String> + Sync,
    mut each: impl FnMut(T),
) -> Result<(), String> {
    use std::collections::BTreeMap;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::mpsc::sync_channel;

    let workers = workers.min(count).min(std::thread::available_parallelism().map_or(1, |n| n.get()));
    if workers <= 1 {
        return run_in_turn(count, run, each);
    }
    let started = AtomicUsize::new(0);
    std::thread::scope(|s| {
        let (sender, results) = sync_channel(workers);
        for _ in 0..workers {
            let (sender, started, run) = (sender.clone(), &started, &run);
            s.spawn(move || loop {
                let i = started.fetch_add(1, Ordering::Relaxed);
                // Nobody receives any more once an earlier run has failed.
                if i >= count || sender.send((i, run(i))).is_err() {
                    break;
                }
            });
        }
        drop(sender);
        let mut early = BTreeMap::new();
        let mut next = 0;
        for (i, result) in results {
            early.insert(i, result);
            while let Some(result) = early.remove(&next) {
                each(result?);
                next += 1;
            }
        }
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn runs_arrive_in_order_for_any_worker_count() {
        for workers in [1, 4] {
            let mut seen = Vec::new();
            for_each_run(workers, 200, Ok, |i| seen.push(i)).unwrap();
            assert_eq!(seen, (0..200).collect::<Vec<_>>());
        }
    }

    #[test]
    fn the_earliest_failure_is_reported() {
        for workers in [1, 4] {
            let mut seen = 0;
            let run = |i| if i >= 50 { Err(format!("run {i}")) } else { Ok(i) };
            assert_eq!(for_each_run(workers, 200, run, |_| seen += 1), Err("run 50".to_string()));
            assert_eq!(seen, 50);
        }
    }

    /// Collecting the results first took over 100 MB for 2000 runs, in the browser too.
    #[test]
    fn a_single_worker_keeps_one_result_at_a_time() {
        let waiting = AtomicUsize::new(0);
        let run = |_| {
            assert_eq!(waiting.fetch_add(1, Ordering::Relaxed), 0);
            Ok(())
        };
        for_each_run(1, 20, run, |()| {
            waiting.fetch_sub(1, Ordering::Relaxed);
        })
        .unwrap();
    }
}
