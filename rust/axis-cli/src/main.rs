use std::env;
use std::fs;
use std::process::ExitCode;

use axis_core::stats::IterStats;
use axis_gcsl::parse;
use axis_kits::api::{self, Mode};

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), String> {
    let args: Vec<String> = env::args().skip(1).collect();
    let name = args.first().map(|s| s.as_str()).unwrap_or("panel");
    if name == "version" {
        if args.len() != 1 {
            return Err("version takes no arguments".into());
        }
        println!("{}", api::version()?);
        return Ok(());
    }
    let mode = Mode::from_name(name);
    if mode.is_none() && name != "dump" {
        return Err("usage: axis panel | (batch|sample|replay) [seed] | version".into());
    }
    if mode == Some(Mode::Panel) && args.len() > 1 {
        return Err("panel takes no seed".into());
    }
    if args.len() > 2 {
        return Err(format!("{name} takes at most one decimal seed"));
    }
    let seed: u64 = match args.get(1) {
        Some(seed) => seed.parse().map_err(|e| format!("invalid seed: {e}"))?,
        None => 1,
    };
    let src = fs::read_to_string("team.txt").map_err(|e| format!("read team.txt: {e}"))?;
    let Some(mode) = mode else {
        let sim = api::simulate(&parse(&src)?, &src, seed, true, true)?;
        if let Some(stats) = &sim.stats {
            dump(stats);
        }
        return Ok(());
    };
    let out = api::run(mode, &src, seed)?;
    let path = if mode == Mode::Replay { "trace.json" } else { "out.json" };
    fs::write(path, format!("{out}\n")).map_err(|e| format!("write {path}: {e}"))
}

/// Undocumented `dump` mode: hits, actions and reactions as tab-separated lines, for diffing runs.
fn dump(stats: &IterStats) {
    for e in &stats.all_damage {
        println!(
            "D\t0\t{}\t{}\t{}\t{}\t{}\t{}\t{:.12}",
            e.frame, e.source, e.target, e.element.name(), e.reaction_modifier, e.crit as i32, e.damage
        );
    }
    for (i, c) in stats.chars.iter().enumerate() {
        for e in &c.action_events {
            println!("A\t{}\t{}\t{}", i, e.0, e.1);
        }
        for e in &c.reaction_events {
            println!("R\t{}\t{}\t{}\t{}\t{}", i, e.frame, e.source, e.target, e.reaction);
        }
    }
}
