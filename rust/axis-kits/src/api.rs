use axis_core::output::*;
use axis_gcsl::parse;
use axis_gcsl::parser::Config;
use serde_json::{json, Value};

pub fn run_batch(cfg: &Config, config: &str, seed: u64) -> Result<Value, String> {
    let iterations = cfg.settings.iterations.max(0) as usize;
    if iterations == 0 {
        return Err("no iterations".into());
    }
    let mut accum = BatchAccum::new(cfg.characters.len());

    #[cfg(not(target_arch = "wasm32"))]
    let workers = {
        let avail = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1);
        (cfg.settings.workers.max(1) as usize).min(iterations).min(avail)
    };
    #[cfg(target_arch = "wasm32")]
    let workers = 1usize;

    if workers <= 1 {
        let mut last_sim = None;
        for i in 0..iterations {
            let seed_i = seed.wrapping_add(i as u64) as i64;
            let mut sim = crate::build_sim(cfg.clone(), config.to_string(), seed_i, false, false)?;
            let program = sim.cfg.program.clone();
            sim.run_script(&program)?;
            let stats = sim.stats.take().ok_or("missing stats")?;
            accum.add(&sim, &stats);
            last_sim = Some(sim);
        }
        let sim = last_sim.ok_or("no iterations")?;
        return Ok(accum.to_json(&sim));
    }

    #[cfg(not(target_arch = "wasm32"))]
    {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Mutex;

        let next = AtomicUsize::new(0);
        let results: Mutex<Vec<Option<(i32, f64, axis_core::stats::IterStats)>>> =
            Mutex::new((0..iterations).map(|_| None).collect());
        let first_err: Mutex<Option<String>> = Mutex::new(None);

        std::thread::scope(|s| {
            for _ in 0..workers {
                s.spawn(|| loop {
                    if first_err.lock().unwrap().is_some() {
                        break;
                    }
                    let i = next.fetch_add(1, Ordering::Relaxed);
                    if i >= iterations {
                        break;
                    }
                    let seed_i = seed.wrapping_add(i as u64) as i64;
                    let res = (|| -> Result<(i32, f64, axis_core::stats::IterStats), String> {
                        let mut sim = crate::build_sim(cfg.clone(), config.to_string(), seed_i, false, false)?;
                        let program = sim.cfg.program.clone();
                        sim.run_script(&program)?;
                        let stats = sim.stats.take().ok_or("missing stats")?;
                        Ok((sim.f, sim.total_damage, stats))
                    })();
                    match res {
                        Ok(item) => {
                            results.lock().unwrap()[i] = Some(item);
                        }
                        Err(e) => {
                            let mut g = first_err.lock().unwrap();
                            if g.is_none() {
                                *g = Some(e);
                            }
                            break;
                        }
                    }
                });
            }
        });

        if let Some(e) = first_err.into_inner().unwrap() {
            return Err(e);
        }
        for slot in results.into_inner().unwrap() {
            let (frames, total_damage, stats) = slot.ok_or("missing iteration result")?;
            accum.add_iter(frames, total_damage, &stats);
        }
        let meta_sim = crate::build_sim(cfg.clone(), config.to_string(), seed as i64, false, false)?;
        Ok(accum.to_json(&meta_sim))
    }
    #[cfg(target_arch = "wasm32")]
    unreachable!()
}

pub fn run_mode(mode: &str, config: &str, seed: u64) -> Result<String, String> {
    if mode == "version" {
        let capabilities: Value =
            serde_json::from_str(include_str!("../../../engine/cmd/axis/capabilities.json"))
                .map_err(|e| e.to_string())?;
        let v = json!({"version": version_string(), "capabilities": capabilities});
        return serde_json::to_string(&v).map_err(|e| e.to_string());
    }
    let cfg = parse(config)?;
    match mode {
        "panel" => {
            let sim = crate::build_sim(cfg, config.to_string(), 1, true, false)?;
            let v = panel_json(&sim);
            serde_json::to_string(&v).map_err(|e| e.to_string())
        }
        "batch" => {
            let v = run_batch(&cfg, config, seed)?;
            serde_json::to_string(&v).map_err(|e| e.to_string())
        }
        "sample" | "replay" => {
            let tracing = mode == "replay";
            let mut sim = crate::build_sim(cfg, config.to_string(), seed as i64, true, tracing)?;
            let program = sim.cfg.program.clone();
            sim.run_script(&program)?;
            let stats = sim.stats.take();
            let v = sample_json(&sim, seed, tracing, stats.as_ref());
            serde_json::to_string(&v).map_err(|e| e.to_string())
        }
        _ => Err(format!("unknown mode {mode}")),
    }
}
