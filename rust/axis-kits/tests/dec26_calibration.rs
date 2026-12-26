use axis_core::combat::{tag, AttackInfo};
use axis_gcsl::attr::Element;
use axis_kits::api::run_mode;
use axis_kits::build_sim;
use serde_json::Value;

#[test]
fn fractured_halo_buffs_all_party_slots_without_double_stacking() {
    let config = r#"options iteration=1 duration=25 workers=1;
target lvl=110 pos=0,0 radius=0.75;
ineffa char lvl=90/90 cons=0 talent=1,9,9;
ineffa add weapon="fracturedhalo" refine=1 lvl=90/90;
columbina char lvl=90/90 cons=0 talent=9,9,9;
columbina add weapon="magicguide" refine=1 lvl=90/90;
varesa char lvl=90/90 cons=0 talent=9,1,9;
varesa add weapon="magicguide" refine=1 lvl=90/90;
zhongli char lvl=90/90 cons=0 talent=1,9,9;
zhongli add weapon="fracturedhalo" refine=5 lvl=90/90;
active ineffa;
wait(1);"#;
    let mut sim = build_sim(axis_gcsl::parse(config).unwrap(), config.into(), 1, true, true).unwrap();
    let lc_hit = |actor| AttackInfo::new(actor, "Lunar-Charged", tag::DIRECT_LUNAR_CHARGED, Element::Electro);
    let base: Vec<f64> = (0..4).map(|c| sim.react_bonus(c, &lc_hit(c))).collect();

    // Slot 0 (Ineffa, R1 -> +40%) casts skill and creates shield at frame 4.
    sim.exec_action(axis_gcsl::attr::Action::Skill, "ineffa", &Default::default())
        .unwrap();
    for _ in 0..10 {
        sim.f += 1;
        sim.core_tick();
    }
    for c in 0..4 {
        let got = sim.react_bonus(c, &lc_hit(c)) - base[c];
        assert!((got - 0.4).abs() < 1e-9, "slot {c} expected +0.40 from slot-0 R1 holder, got {got}");
    }

    // Slot 3 (Zhongli, R5 -> +80%) also triggers Fractured Halo: takes highest active (0.80), no 1.20 stack.
    sim.swap(3);
    sim.add_status(3, "fracturedhalo-atkp", 1200, true);
    sim.add_shield(3, 99, "Test Shield", -1, 1000.0, 1200, Element::Geo);
    for c in 0..4 {
        let got = sim.react_bonus(c, &lc_hit(c)) - base[c];
        assert!((got - 0.8).abs() < 1e-9, "slot {c} expected +0.80 max refine without stacking, got {got}");
    }
}

#[test]
fn ineffa_skill_summons_birgitta_at_hitmark_for_ten_117f_discharges() {
    let config = r#"options iteration=1 duration=25 workers=1;
target lvl=110 pos=0,0 radius=0.75;
ineffa char lvl=90/90 cons=0 talent=1,10,7;
ineffa add weapon="fracturedhalo" refine=1 lvl=90/90;
active ineffa;
ineffa skill;
wait(1300);"#;
    let replay: Value = serde_json::from_str(&run_mode("replay", config, 1).unwrap()).unwrap();
    let mut initial = Vec::new();
    let mut birgitta = Vec::new();
    for log in replay["logs"].as_array().unwrap() {
        if log["event"] != "calc" {
            continue;
        }
        let f = log["frame"].as_i64().unwrap();
        match log["logs"]["abil"].as_str() {
            Some("Cleaning Mode: Carrier Frequency") => initial.push(f),
            Some("Birgitta") => birgitta.push(f),
            _ => {}
        }
    }
    assert_eq!(initial.len(), 1, "expected 1 initial skill hit: {initial:?}");
    let t0 = initial[0];
    assert_eq!(birgitta.len(), 10, "expected 10 Birgitta discharges per 20s skill cast: {birgitta:?}");
    let expected: Vec<i64> = (0..10).map(|k| t0 + 42 + k * 117).collect();
    assert_eq!(birgitta, expected);
}

#[test]
fn citlali_skill_deploys_shield_before_initial_hit_buffing_starcallers_watch() {
    let run_with_weapon = |weapon: &str| -> (f64, i64, i64) {
        let config = format!(
            r#"options iteration=1 duration=10 workers=1;
target lvl=110 pos=0,0 radius=0.75;
citlali char lvl=90/90 cons=0 talent=1,10,7;
citlali add weapon="{weapon}" refine=2 lvl=90/90;
active citlali;
citlali skill;
wait(60);"#
        );
        let replay: Value = serde_json::from_str(&run_mode("replay", &config, 1).unwrap()).unwrap();
        let logs = replay["logs"].as_array().unwrap();
        let shield_frame = logs
            .iter()
            .find(|l| l["event"] == "shield" && l["msg"] == "shield added")
            .and_then(|l| l["frame"].as_i64())
            .unwrap_or(-1);
        let calc = logs
            .iter()
            .find(|l| l["event"] == "calc" && l["logs"]["abil"] == "Obsidian Tzitzimitl DMG")
            .expect("missing Obsidian Tzitzimitl DMG calc");
        let hit_frame = calc["frame"].as_i64().unwrap();
        let bonus_dmg = calc["logs"]["bonus_dmg"].as_f64().unwrap();
        (bonus_dmg, shield_frame, hit_frame)
    };

    let (bonus_watch, shield_f, hit_f) = run_with_weapon("starcallerswatch");
    assert!(shield_f < hit_f, "Dawnfrost Darkstar shield ({shield_f}) must precede initial hit ({hit_f})");
    assert!(
        (bonus_watch - 0.35).abs() < 1e-9,
        "Starcaller's Watch R2 (+35% DMG) must apply to Obsidian Tzitzimitl DMG, got {bonus_watch}"
    );
}

#[test]
fn nicole_skill_applies_a4_to_triggering_hit_and_deploys_shield_after_hit() {
    let config = r#"options iteration=1 duration=40 workers=1;
target lvl=110 pos=0,0 radius=0.75;
target lvl=110 pos=0.5,0 radius=0.75;
nicole char lvl=90/90 cons=0 talent=1,10,9;
nicole add weapon="angelosheptades" refine=1 lvl=90/90;
nicole add stats hp=4780 atk=311 atk%=2.5;
active nicole;
nicole skill;
nicole attack;
wait(960);
nicole skill;
wait(60);"#;
    let replay: Value = serde_json::from_str(&run_mode("replay", config, 1).unwrap()).unwrap();
    let calcs: Vec<&Value> = replay["logs"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|l| l["event"] == "calc")
        .collect();

    // Skill cast 1 hits 2 targets at frame 9; Normal 0 hits 2 targets; Skill cast 2 (warm, <20s) hits 2 targets.
    let skill1: Vec<&&Value> = calcs
        .iter()
        .filter(|l| l["logs"]["abil"] == "Revelation: Uncreated Light" && l["frame"].as_i64().unwrap() < 100)
        .collect();
    let normal1: Vec<&&Value> = calcs
        .iter()
        .filter(|l| l["logs"]["abil"] == "Normal 0")
        .collect();
    let skill2: Vec<&&Value> = calcs
        .iter()
        .filter(|l| l["logs"]["abil"] == "Revelation: Uncreated Light" && l["frame"].as_i64().unwrap() > 100)
        .collect();

    assert_eq!(skill1.len(), 2, "expected 2 targets hit on first skill cast");
    assert_eq!(normal1.len(), 2, "expected 2 targets hit on follow-up normal");
    assert_eq!(skill2.len(), 2, "expected 2 targets hit on second skill cast");

    // Both targets on cold skill cast 1 receive BUFF (+600) + A4 (+300), and NO Angelos DMG_P yet (0.0).
    let s1_flat0 = skill1[0]["logs"]["flat_atk"].as_f64().unwrap();
    let s1_flat1 = skill1[1]["logs"]["flat_atk"].as_f64().unwrap();
    let s1_dmg = skill1[0]["logs"]["bonus_dmg"].as_f64().unwrap();
    assert!((s1_flat0 - (311.0 + 600.0 + 300.0)).abs() < 1e-6, "cold skill target 1 flat_atk={s1_flat0}");
    assert!((s1_flat1 - s1_flat0).abs() < 1e-9, "cold skill target 2 must receive same A4 +300: {s1_flat1}");
    assert!(s1_dmg.abs() < 1e-9, "cold skill hit must occur before shield triggers Angelos Heptades, got {s1_dmg}");

    // Follow-up normal while A1 is already active must NOT double-count A4 (+300 once, plus Angelos +26% DMG_P).
    let n1_flat = normal1[0]["logs"]["flat_atk"].as_f64().unwrap();
    let n1_dmg = normal1[0]["logs"]["bonus_dmg"].as_f64().unwrap();
    assert!((n1_flat - s1_flat0).abs() < 1e-6, "follow-up normal must not double-count A4, got {n1_flat}");
    assert!((n1_dmg - 0.26).abs() < 1e-6, "follow-up normal after frame 19 shield must have +0.26 DMG_P, got {n1_dmg}");

    // Warm skill cast 2 (<20s after cast 1 shield) keeps Angelos +26% DMG_P and gets fresh BUFF + A4 (+900).
    let s2_flat = skill2[0]["logs"]["flat_atk"].as_f64().unwrap();
    let s2_dmg = skill2[0]["logs"]["bonus_dmg"].as_f64().unwrap();
    assert!((s2_flat - s1_flat0).abs() < 1e-6, "warm skill flat_atk={s2_flat}");
    assert!((s2_dmg - 0.26).abs() < 1e-6, "warm skill within 20s must retain +0.26 DMG_P, got {s2_dmg}");
}
