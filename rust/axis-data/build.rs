use std::env;
use std::fmt::Write as _;
use std::fs;
use std::path::Path;

fn curve_name(name: &str) -> String {
    name.trim_start_matches("GROW_CURVE_").to_lowercase()
}

fn f(v: &serde_json::Value) -> f64 {
    v.as_f64().unwrap_or(0.0)
}

fn depth(v: &serde_json::Value) -> usize {
    match v.as_array().and_then(|a| a.first()) {
        Some(first) if first.is_array() => 1 + depth(first),
        _ => 0,
    }
}

fn emit_array(out: &mut String, name: &str, v: &serde_json::Value) {
    match depth(v) {
        0 => {
            let _ = write!(out, "pub const {name}: &[f64] = &[");
            for x in v.as_array().unwrap() {
                let _ = write!(out, "{:?},", f(x));
            }
            out.push_str("];\n");
        }
        1 => {
            let _ = writeln!(out, "pub const {name}: &[&[f64]] = &[");
            for row in v.as_array().unwrap() {
                out.push_str("  &[");
                for x in row.as_array().unwrap() {
                    let _ = write!(out, "{:?},", f(x));
                }
                out.push_str("],\n");
            }
            out.push_str("];\n");
        }
        2 => {
            let _ = writeln!(out, "pub const {name}: &[&[&[f64]]] = &[");
            for row in v.as_array().unwrap() {
                out.push_str("  &[\n");
                for sub in row.as_array().unwrap() {
                    out.push_str("    &[");
                    for x in sub.as_array().unwrap() {
                        let _ = write!(out, "{:?},", f(x));
                    }
                    out.push_str("],\n");
                }
                out.push_str("  ],\n");
            }
            out.push_str("];\n");
        }
        _ => panic!("unsupported depth"),
    }
}

fn main() {
    let manifest = env::var("CARGO_MANIFEST_DIR").unwrap();
    let data = Path::new(&manifest).join("data");
    println!("cargo:rerun-if-changed={}", data.join("catalog.json").display());
    println!("cargo:rerun-if-changed={}", data.join("talents.json").display());
    let catalog: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(data.join("catalog.json")).unwrap()).unwrap();
    let talents: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(data.join("talents.json")).unwrap()).unwrap();

    let mut out = String::new();
    // curves
    let curves = catalog["curves"].as_object().unwrap();
    out.push_str("pub mod curves {\nuse crate::*;\n");
    for (name, vals) in curves {
        let const_name = curve_name(name);
        let _ = write!(out, "pub const {const_name}: &[f64] = &[");
        for x in vals.as_array().unwrap() {
            let _ = write!(out, "{:?},", f(x));
        }
        out.push_str("];\n");
    }
    out.push_str("pub fn curve(name: &str) -> Option<&'static [f64]> { match name {\n");
    for name in curves.keys() {
        let _ = writeln!(out, "  {:?} => Some({}),", name, curve_name(name));
    }
    out.push_str("  _ => None,\n} }\n}\n");

    // characters
    out.push_str("pub mod chars_data {\nuse crate::{CharData, Promo, PromoAdd};\nuse crate::curves;\n");
    let chars = catalog["characters"].as_object().unwrap();
    for (i, (key, c)) in chars.iter().enumerate() {
        let _ = writeln!(out, "pub const C{i}: CharData = CharData {{ key: {key:?}, rarity: {}, element: {:?}, weapon_class: {:?}, body: {:?}, region: {:?}, base_hp: {:?}, base_atk: {:?}, base_def: {:?}, em: {:?}, hp_curve: curves::{}, atk_curve: curves::{}, def_curve: curves::{}, promo: &[",
            c["rarity"].as_i64().unwrap_or(4), c["element"].as_str().unwrap(), c["weapon_class"].as_str().unwrap(), c["body"].as_str().unwrap(), c["region"].as_str().unwrap(),
            f(&c["base_hp"]), f(&c["base_atk"]), f(&c["base_def"]), f(&c["em"]),
            curve_name(c["hp_curve"].as_str().unwrap()), curve_name(c["atk_curve"].as_str().unwrap()), curve_name(c["def_curve"].as_str().unwrap()));
        for p in c["promo"].as_array().unwrap() {
            let _ = write!(out, "  Promo {{ max_level: {}, props: &[", p["max_level"].as_i64().unwrap());
            for a in p["props"].as_array().unwrap() {
                let _ = write!(out, "PromoAdd {{ prop: {:?}, value: {:?} }},", a["prop"].as_str().unwrap(), f(&a["value"]));
            }
            out.push_str("] },\n");
        }
        out.push_str("] };\n");
    }
    out.push_str("pub static ALL: &[&CharData] = &[");
    for i in 0..chars.len() {
        let _ = write!(out, "&C{i},");
    }
    out.push_str("];\n}\n");

    // weapons
    out.push_str("pub mod weapons_data {\nuse crate::{WeaponData, WeaponProp, Promo, PromoAdd};\nuse crate::curves;\n");
    let weapons = catalog["weapons"].as_object().unwrap();
    for (i, (key, w)) in weapons.iter().enumerate() {
        let _ = writeln!(out, "pub const W{i}: WeaponData = WeaponData {{ key: {key:?}, class: {:?}, rarity: {}, props: &[\n",
            w["class"].as_str().unwrap(), w["rarity"].as_i64().unwrap_or(0));
        for p in w["props"].as_array().unwrap() {
            let _ = writeln!(out, "  WeaponProp {{ prop: {:?}, value: {:?}, curve: curves::{} }},", p["prop"].as_str().unwrap(), f(&p["value"]), curve_name(p["curve"].as_str().unwrap()));
        }
        out.push_str("], promo: &[\n");
        for p in w["promo"].as_array().unwrap() {
            let _ = write!(out, "  Promo {{ max_level: {}, props: &[", p["max_level"].as_i64().unwrap());
            for a in p["props"].as_array().unwrap() {
                let _ = write!(out, "PromoAdd {{ prop: {:?}, value: {:?} }},", a["prop"].as_str().unwrap(), f(&a["value"]));
            }
            out.push_str("] },\n");
        }
        out.push_str("] };\n");
    }
    out.push_str("pub static ALL: &[&WeaponData] = &[");
    for i in 0..weapons.len() {
        let _ = write!(out, "&W{i},");
    }
    out.push_str("];\n}\n");

    // artifact sets and name aliases (dumped by tools/rustcatalog from pkg/shortcut)
    out.push_str("pub const SET_KEYS: &[&str] = &[");
    for k in catalog["sets"].as_array().unwrap() {
        let _ = write!(out, "{:?},", k.as_str().unwrap());
    }
    out.push_str("];\n");
    for (field, const_name) in [
        ("char_aliases", "CHAR_ALIASES"),
        ("weapon_aliases", "WEAPON_ALIASES"),
        ("set_aliases", "SET_ALIASES"),
    ] {
        let aliases = catalog[field].as_object().unwrap();
        let _ = writeln!(out, "pub const {const_name}: &[(&str, &str)] = &[");
        // binary_search requires a sorted table; json objects iterate in key order
        let mut names: Vec<&str> = aliases.keys().map(|k| k.as_str()).collect();
        names.sort_unstable();
        for name in names {
            let _ = writeln!(out, "  ({name:?}, {:?}),", aliases[name].as_str().unwrap());
        }
        out.push_str("];\n");
    }

    // talents
    out.push_str("pub mod talents {\n");
    for (char, vars) in talents.as_object().unwrap() {
        let _ = writeln!(out, "pub mod {char} {{");
        for (name, val) in vars.as_object().unwrap() {
            let upper = name.to_uppercase();
            emit_array(&mut out, &upper, val);
        }
        out.push_str("}\n");
    }
    out.push_str("}\n");

    fs::write(Path::new(&env::var("OUT_DIR").unwrap()).join("data.rs"), out).unwrap();
}
