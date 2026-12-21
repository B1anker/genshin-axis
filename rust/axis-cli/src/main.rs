use std::env;
use std::fs;
use std::process::ExitCode;

use axis_core::output::*;
use axis_gcsl::parse;
use axis_kits::build_sim;
use serde_json::{json, Value};

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

fn write_json(path: &str, v: &Value) -> Result<(), String> {
    let mut s = serde_json::to_string(v).map_err(|e| e.to_string())?;
    s.push('\n');
    fs::write(path, s).map_err(|e| format!("write {path}: {e}"))
}

fn run() -> Result<(), String> {
    let args: Vec<String> = env::args().skip(1).collect();
    let mode = args.first().map(|s| s.as_str()).unwrap_or("panel");
    if mode == "version" {
        if args.len() != 1 {
            return Err("version takes no arguments".into());
        }
        let capabilities: Value = serde_json::from_str(include_str!("../../../engine/cmd/axis/capabilities.json"))
            .map_err(|e| e.to_string())?;
        let v = json!({"version": version_string(), "capabilities": capabilities});
        println!("{}", serde_json::to_string(&v).map_err(|e| e.to_string())?);
        return Ok(());
    }
    let valid_mode = matches!(mode, "panel" | "batch" | "sample" | "replay" | "dump");
    if !valid_mode {
        return Err("usage: axis panel | (batch|sample|replay) [seed] | version".into());
    }
    if mode == "panel" && args.len() > 1 {
        return Err("panel takes no seed".into());
    }
    if args.len() > 2 {
        return Err(format!("{mode} takes at most one decimal seed"));
    }
    let seed: u64 = if args.len() == 2 {
        args[1].parse::<u64>().map_err(|e| format!("invalid seed: {e}"))?
    } else {
        1
    };
    let src = fs::read_to_string("team.txt").map_err(|e| format!("read team.txt: {e}"))?;
    let cfg = parse(&src)?;
    if mode == "panel" {
        let sim = build_sim(cfg, src, 1, true, false)?;
        write_json("out.json", &panel_json(&sim))?;
        return Ok(());
    }
    if mode == "batch" {
        let iterations = cfg.settings.iterations;
        let mut accum = BatchAccum::new(cfg.characters.len());
        let mut last_sim = None;
        for i in 0..iterations {
            let seed_i = seed.wrapping_add(i as u64) as i64;
            let mut sim = build_sim(cfg.clone(), src.clone(), seed_i, false, false)?;
            let program = sim.cfg.program.clone();
            sim.run_script(&program)?;
            let stats = sim.stats.take().ok_or("missing stats")?;
            accum.add(&sim, &stats);
            last_sim = Some(sim);
        }
        let sim = last_sim.ok_or("no iterations")?;
        write_json("out.json", &accum.to_json(&sim))?;
        return Ok(());
    }
    let tracing = mode == "replay" || mode == "dump";
    let debug = mode != "batch";
    let mut sim = build_sim(cfg, src.clone(), seed as i64, debug, tracing)?;
    let program = sim.cfg.program.clone();
    sim.run_script(&program)?;
    if mode == "dump" {
        if let Some(st) = &sim.stats {
            for (e_idx, e) in st.all_damage.iter().enumerate() {
                let _ = e_idx;
                println!(
                    "D\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{:.12}",
                    0, e.frame, e.source, e.target, e.element.name(), e.reaction_modifier,
                    if e.crit { 1 } else { 0 }, e.damage
                );
            }
            for (i, c) in st.chars.iter().enumerate() {
                for e in &c.action_events {
                    println!("A\t{}\t{}\t{}", i, e.0, e.1);
                }
                for e in &c.reaction_events {
                    println!("R\t{}\t{}\t{}\t{}\t{}", i, e.frame, e.source, e.target, e.reaction);
                }
            }
        }
        return Ok(());
    }
    let stats = sim.stats.take();
    let out = sample_json(&sim, seed, mode == "replay", stats.as_ref());
    let path = if mode == "replay" { "trace.json" } else { "out.json" };
    write_json(path, &out)?;
    Ok(())
}
