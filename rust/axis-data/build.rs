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
            let _ = write!(out, "pub const {name}: &[&[f64]] = &[\n");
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
            let _ = write!(out, "pub const {name}: &[&[&[f64]]] = &[\n");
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
    println!("cargo:rerun-if-changed={}", data.join("monsters.json").display());
    let catalog: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(data.join("catalog.json")).unwrap()).unwrap();
    let talents: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(data.join("talents.json")).unwrap()).unwrap();
    let monsters_file: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(data.join("monsters.json")).unwrap()).unwrap();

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
        let _ = write!(out, "pub const C{i}: CharData = CharData {{ key: {key:?}, rarity: {}, element: {:?}, weapon_class: {:?}, body: {:?}, region: {:?}, base_hp: {:?}, base_atk: {:?}, base_def: {:?}, em: {:?}, hp_curve: curves::{}, atk_curve: curves::{}, def_curve: curves::{}, promo: &[\n",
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
        let _ = write!(out, "pub const W{i}: WeaponData = WeaponData {{ key: {key:?}, class: {:?}, rarity: {}, props: &[\n",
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

    // monsters
    out.push_str("pub mod monster_curves {\n");
    let mcurves = monsters_file["curves"].as_object().unwrap();
    for (name, vals) in mcurves {
        let const_name = curve_name(name);
        let _ = write!(out, "pub const {const_name}: &[f64] = &[");
        for x in vals.as_array().unwrap() {
            let _ = write!(out, "{:?},", f(x));
        }
        out.push_str("];\n");
    }
    out.push_str("}\n");
    out.push_str("pub mod monsters_data {\nuse crate::{MonsterData, MonsterHpDrop};\nuse crate::monster_curves;\n");
    let monsters = monsters_file["monsters"].as_object().unwrap();
    let mut id_to_idx = std::collections::HashMap::<i64, usize>::new();
    for (i, (key, m)) in monsters.iter().enumerate() {
        let id = m["id"].as_i64().unwrap();
        id_to_idx.insert(id, i);
        let r = &m["resist"];
        let _ = write!(
            out,
            "pub const M{i}: MonsterData = MonsterData {{ id: {id}, key: {key:?}, base_hp: {:?}, hp_curve: monster_curves::{}, freeze_resist: {:?}, resist: [{:?}, {:?}, {:?}, {:?}, {:?}, {:?}, {:?}, {:?}], hp_drops: &[",
            f(&m["base_hp"]),
            curve_name(m["hp_curve"].as_str().unwrap()),
            f(&m["freeze_resist"]),
            f(&r["pyro"]),
            f(&r["hydro"]),
            f(&r["dendro"]),
            f(&r["electro"]),
            f(&r["cryo"]),
            f(&r["anemo"]),
            f(&r["geo"]),
            f(&r["physical"]),
        );
        for d in m["hp_drops"].as_array().unwrap() {
            let _ = write!(
                out,
                "MonsterHpDrop {{ drop_id: {}, hp_percent: {:?} }},",
                d["drop_id"].as_i64().unwrap(),
                f(&d["hp_percent"]),
            );
        }
        out.push_str("] };\n");
    }
    out.push_str("pub fn by_name(name: &str) -> Option<&'static MonsterData> {\n  match name {\n");
    let aliases = monsters_file["aliases"].as_object().unwrap();
    for (name, id_val) in aliases {
        let id = id_val.as_i64().unwrap();
        if let Some(&idx) = id_to_idx.get(&id) {
            let _ = writeln!(out, "    {name:?} => Some(&M{idx}),");
        }
    }
    out.push_str("    _ => None,\n  }\n}\n");
    out.push_str("pub static ALL: &[&MonsterData] = &[");
    for i in 0..monsters.len() {
        let _ = write!(out, "&M{i},");
    }
    out.push_str("];\n}\n");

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
