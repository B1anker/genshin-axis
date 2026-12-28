//! Differential fixture harness. Seeds the same Xianyun buff as the Go oracle.
use axis_core::output::sample_json;
use axis_core::sim::XIANYUN_AIRBORNE_KEY;
use axis_gcsl::parse;
use axis_kits::build_sim;
use std::{env, fs};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = env::args().collect();
    let src = fs::read_to_string(&args[1])?;
    let seed: u64 = args[2].parse()?;
    let mut sim = build_sim(parse(&src)?, src, seed as i64, true, true)?;
    if args[3] == "boosted" {
        let active = sim.active;
        sim.add_status(active, XIANYUN_AIRBORNE_KEY, 960, false);
    }
    let program = sim.cfg.program.clone();
    sim.run_script(&program)?;
    let stats = sim.stats.take();
    println!(
        "{}",
        serde_json::to_string(&sample_json(&sim, seed, true, stats.as_ref()))?
    );
    Ok(())
}
