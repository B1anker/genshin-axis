use axis_core::output::*;
use axis_gcsl::parse;
use serde_json::{json, Value};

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
            let iterations = cfg.settings.iterations;
            let mut accum = BatchAccum::new(cfg.characters.len());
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
            let v = accum.to_json(&sim);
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
