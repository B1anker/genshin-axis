use axis_core::sim::{Construct, Sim, CONSTRUCT_LUNAR_CRYSTALLIZE};
use axis_gcsl::attr::{Action, Element};
use axis_kits::build_sim;

use axis_kits::api::run_mode;
use serde_json::Value;

#[test]
fn lumi_light_hits_are_separated_without_shifting_the_next_pair() {
    for (cast, interval) in [("skill", 111), ("skill, skill, skill, skill", 340)] {
        let config = format!(
            r#"options iteration=1 duration=10 workers=1;
target lvl=110 geo=0.1 pos=0,0 radius=0.75;
linnea char lvl=90/90 cons=0 talent=1,9,9;
linnea add weapon="huntersbow" refine=1 lvl=70/70;
active linnea;
linnea {cast};
wait(900);"#
        );
        let replay = run_mode("replay", &config, 1).unwrap();
        let replay: Value = serde_json::from_str(&replay).unwrap();
        let hits: Vec<_> = replay["logs"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|log| log["event"] == "calc")
            .filter_map(|log| {
                let hit = log["msg"]
                    .as_str()?
                    .strip_prefix("Lumi Pound-Pound Pummeler ")?;
                Some((hit, log["frame"].as_i64().unwrap()))
            })
            .collect();
        assert!(hits.len() >= 4, "{cast}: {hits:?}");
        let first = hits[0].1;
        assert_eq!(
            &hits[..4],
            &[
                ("1", first),
                ("2", first + 21),
                ("1", first + interval),
                ("2", first + interval + 21)
            ],
            "{cast}"
        );
    }
}

fn linnea_sim() -> Sim {
    let cfg = r#"options iteration=1 duration=35 workers=1;
target lvl=110 geo=0.1 pos=0,0 radius=0.75;
linnea char lvl=90/90 cons=0 talent=1,9,9;
linnea add weapon="huntersbow" refine=1 lvl=70/70;
active linnea;
linnea skill;"#;
    build_sim(axis_gcsl::parse(cfg).unwrap(), cfg.into(), 1, true, true).unwrap()
}

fn with_moondrift() -> Sim {
    let mut sim = linnea_sim();
    sim.new_construct(
        Construct {
            kind: CONSTRUCT_LUNAR_CRYSTALLIZE,
            pos: sim.player_pos,
            dir: sim.player_dir,
            expiry: 1800,
            src: 0,
            limited: false,
            on_destruct: None,
        },
        false,
    );
    sim.exec_action(Action::Skill, "linnea", &Default::default())
        .unwrap();
    sim
}

fn advance(sim: &mut Sim, n: i32) {
    for _ in 0..n {
        sim.f += 1;
        sim.core_tick();
    }
}

fn lumi_hits(sim: &Sim) -> Vec<(&str, i32)> {
    sim.logs
        .iter()
        .filter(|e| e.event == "calc" && e.msg.starts_with("Lumi "))
        .map(|e| (e.msg.as_str(), e.frame))
        .collect()
}

const HEAVY: &str = "Lumi Heavy Overdrive Hammer";
const LIGHT: &str = "Lumi Pound-Pound Pummeler 1";
const SECOND: &str = "Lumi Pound-Pound Pummeler 2";

#[test]
fn geo_shred_stops_refreshing_after_either_form_of_lumi_expires() {
    for standard in [false, true] {
        let mut sim = with_moondrift();
        let base = sim.enemy_resist(0, Element::Geo);
        if standard {
            for _ in 0..3 {
                advance(&mut sim, 20);
                sim.exec_action(Action::Skill, "linnea", &Default::default())
                    .unwrap();
            }
        } else {
            advance(&mut sim, 36);
        }
        advance(&mut sim, 1499);
        assert!((sim.enemy_resist(0, Element::Geo) - (base - 0.15)).abs() < 1e-8);
        advance(&mut sim, 121);
        assert_eq!(sim.enemy_resist(0, Element::Geo), base);
    }
}

#[test]
fn super_lumi_starts_with_heavy_near_moondrift_and_repeats_every_320_frames() {
    for recast in [false, true] {
        let mut sim = with_moondrift();
        if recast {
            advance(&mut sim, 24);
            sim.exec_action(Action::Skill, "linnea", &Default::default())
                .unwrap();
        }
        let f = sim.f + 156;
        advance(&mut sim, 480);
        assert_eq!(
            lumi_hits(&sim),
            [
                (HEAVY, f),
                (LIGHT, f + 63),
                (SECOND, f + 84),
                (LIGHT, f + 209),
                (SECOND, f + 230),
                (HEAVY, f + 320)
            ]
        );
    }
}

#[test]
fn burst_recalls_super_lumi_even_during_a_light_pair() {
    let mut sim = with_moondrift();
    advance(&mut sim, 366);
    sim.exec_action(Action::Burst, "linnea", &Default::default())
        .unwrap();
    let f = sim.f + 242;
    advance(&mut sim, 330);
    assert_eq!(
        lumi_hits(&sim),
        [
            (HEAVY, 156),
            (LIGHT, 219),
            (SECOND, 240),
            (LIGHT, 365),
            (HEAVY, f),
            (LIGHT, f + 63),
            (SECOND, f + 84)
        ]
    );
}

#[test]
fn new_skill_dismisses_the_old_lumi_before_the_recast_window_closes() {
    let mut sim = linnea_sim();
    sim.exec_action(Action::Burst, "linnea", &Default::default())
        .unwrap();
    advance(&mut sim, 180);
    assert_eq!(lumi_hits(&sim), [(LIGHT, 170)]);
    sim.exec_action(Action::Skill, "linnea", &Default::default())
        .unwrap();
    advance(&mut sim, 150);
    // The old second strike at 191 would fall inside the new skill's recast window.
    assert_eq!(lumi_hits(&sim), [(LIGHT, 170), (LIGHT, 306), (SECOND, 327)]);
}

#[test]
fn burst_preserves_standard_lumi_when_expiry_falls_inside_the_cut_in() {
    let mut sim = with_moondrift();
    for _ in 0..3 {
        advance(&mut sim, 20);
        sim.exec_action(Action::Skill, "linnea", &Default::default())
            .unwrap();
    }
    // Standard Lumi has 40 frames left at cast, less than the burst windup.
    advance(&mut sim, 1460);
    assert!(sim.mod_active(0, "linnea-standard-power"));
    sim.exec_action(Action::Burst, "linnea", &Default::default())
        .unwrap();
    advance(&mut sim, 360);
    assert!(sim.mod_active(0, "linnea-standard-power"));
    assert!(!sim.mod_active(0, "linnea-super-power"));
    let hits = lumi_hits(&sim);
    assert_eq!(
        &hits[hits.len() - 4..],
        &[(LIGHT, 1518), (SECOND, 1539), (LIGHT, 1858), (SECOND, 1879)]
    );
}

#[test]
fn golden_frostbound_oath_applies_to_the_triggering_hit_without_stacking() {
    let config = r#"options iteration=1 duration=10;
target lvl=110 geo=0.1 pos=0,0 radius=0.75;
linnea char lvl=90/90 cons=0 talent=1,9,9;
linnea add weapon="goldenfrostboundoath" refine=2 lvl=90/90;
active linnea;
linnea skill;
wait(450);"#;
    let mut sim = build_sim(
        axis_gcsl::parse(config).unwrap(),
        config.into(),
        1,
        true,
        true,
    )
    .unwrap();
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    let mut pair = sim
        .logs
        .iter()
        .filter(|e| e.event == "calc" && (e.msg == LIGHT || e.msg == SECOND));
    let first = pair.next().unwrap();
    let second = pair.next().unwrap();
    assert_eq!(first.logs["ele_per"], 0.5);
    assert_eq!(first.logs["pre_crit_dmg"], second.logs["pre_crit_dmg"]);

    let replay: Value = serde_json::from_str(&run_mode("replay", config, 1).unwrap()).unwrap();
    let windows: Vec<_> = replay["statMods"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["key"] == "golden-frostbound-oath-geo")
        .collect();
    assert_eq!(windows.len(), 1);
    assert_eq!(windows[0]["index"], 0);
    assert_eq!(windows[0]["stats"]["geo%"], 0.5);
    assert_eq!(windows[0]["start"], first.frame);
    assert!(windows[0]["end"].as_i64().unwrap() > i64::from(second.frame));
}
