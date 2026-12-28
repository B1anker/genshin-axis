//! `axis-core` holds the rules every team shares. What one character or weapon does belongs in its
//! kit, through `CharacterKit`, `ModHooks` or an event hook, so that adding one never edits core.
use std::fs;
use std::path::Path;

use axis_kits::roster::ROSTER;

fn core_sources() -> Vec<(String, String)> {
    fn read(dir: &Path, out: &mut Vec<(String, String)>) {
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                read(&path, out);
            } else if path.extension().is_some_and(|e| e == "rs") {
                out.push((path.display().to_string(), fs::read_to_string(&path).unwrap()));
            }
        }
    }
    let mut out = Vec::new();
    read(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../axis-core/src"), &mut out);
    assert!(!out.is_empty());
    out
}

/// Numbered lines outside tests, which may well build a team.
fn production_lines(code: &str) -> Vec<(usize, &str)> {
    let mut in_test = false;
    let mut out = Vec::new();
    for (n, line) in code.lines().enumerate() {
        in_test |= matches!(line, "#[test]" | "#[cfg(test)]");
        if !in_test {
            out.push((n + 1, line));
        }
        in_test &= line != "}";
    }
    out
}

/// The string literals on a line, without its comment.
fn literals(line: &str) -> impl Iterator<Item = &str> {
    line.split("//").next().unwrap().split('"').skip(1).step_by(2)
}

#[test]
fn core_does_not_know_any_character_or_weapon() {
    // Both name where a shared state comes from; core never asks who is on the team. Several kits
    // read Xianyun's jump, and logs already carry the vortex key. "Rust" is also a bow.
    const ALLOWED: &[&str] = &["xianyun-airborne-buff", "anastasya-a4-vortex-cd", "rust-prototype"];
    let mut found = Vec::new();
    for (path, code) in core_sources() {
        for (n, line) in production_lines(&code) {
            for text in literals(line).filter(|text| !ALLOWED.contains(text)) {
                // "zibai", "zibai-skill", "starcallerswatch-buff" and "engulfing-lightning" all name one.
                let first = text.split(['-', '_']).next().unwrap();
                let joined = text.replace('-', "");
                let names = |key: &str| ROSTER.iter().any(|row| row.key == key) || axis_data::weapon(key).is_some();
                if names(first) || names(&joined) {
                    found.push(format!("{path}:{n}: {text:?}"));
                }
            }
        }
    }
    assert!(found.is_empty(), "move these into the kit:\n{}", found.join("\n"));
}

/// A character left out would silently get a delay of zero.
#[test]
fn every_character_has_a_start_delay() {
    let table = include_str!("../src/start_delay.rs");
    let missing: Vec<_> = ROSTER.iter().map(|row| row.key).filter(|key| !table.contains(&format!("\"{key}\""))).collect();
    assert!(missing.is_empty(), "add to start_delay.rs: {missing:?}");
}
