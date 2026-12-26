use axis_core::Sim;
use axis_gcsl::attr::{HPP, HYDRO_P, STAT_COUNT};
use axis_kits::build_sim;

fn replay(recast: Option<i32>, checks: &[(i32, [bool; 2])]) -> Vec<i32> {
    let action = recast.map_or_else(String::new, |at| {
        format!("wait({at} - f()); vodyanitsa skill;")
    });
    let cfg = format!(
        r#"options iteration=1 duration=31;
target lvl=110 resist=0.1 pos=0,0 radius=0.75;
vodyanitsa char lvl=90/90 cons=2 talent=1,9,9;
vodyanitsa add weapon="apprenticesnotes" refine=1 lvl=90/90;
kaeya char lvl=80/80 cons=0 talent=1,9,9;
kaeya add weapon="dullblade" refine=1 lvl=70/70;
active vodyanitsa;
vodyanitsa skill;
{action}
wait(2000);"#
    );
    let mut sim = build_sim(axis_gcsl::parse(&cfg).unwrap(), cfg, 1, true, true).unwrap();
    for &(delay, expected) in checks {
        sim.add_task(
            Box::new(move |s: &mut Sim| {
                for i in 0..s.chars.len() {
                    assert_eq!(
                        s.mod_active(i, "vodyanitsa-c2"),
                        expected[i],
                        "R{} actor {i}",
                        s.f
                    );
                }
            }),
            delay,
        );
    }
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    sim.logs
        .iter()
        .filter(|x| x.event == "calc" && x.msg == "Horn of Spring's Call")
        .map(|x| x.frame)
        .collect()
}

#[test]
fn recast_keeps_the_old_bonus_through_contact_until_the_next_cancelled_launch() {
    // Old horn lands at ~1280. The recast hits at 1414, before the
    // cancelled launch at ~1442. New horn arrives at 1604.
    let hits = replay(
        Some(1380),
        &[
            (1420, [true; 2]),
            (1475, [true, false]),
            (1530, [false; 2]),
            (1610, [true; 2]),
        ],
    );
    assert_eq!(hits.len(), 9);
    assert_eq!(hits[7], 1604);
}

#[test]
fn replacement_does_not_cancel_a_projectile_in_flight() {
    // Recast contact at 1273, between the outgoing launch and its impact.
    let hits = replay(
        Some(1239),
        &[(1285, [true; 2]), (1450, [true, false]), (1470, [true; 2])],
    );
    assert_eq!(hits[6] - hits[5], 176);
    assert_eq!(hits[7], 1463);
}

#[test]
fn natural_expiry_retains_the_full_five_seconds_after_the_last_impact() {
    let hits = replay(None, &[(1700, [true; 2]), (1760, [false; 2])]);
    assert_eq!(hits.len(), 8);
}

#[test]
fn c1_reads_the_c4_stacks_present_at_the_normal_snapshot() {
    // Both scripts snapshot N1 at 367 after the weapon expires. Moving the
    // skill by 20 frames places the second heal on either side of that hit.
    let one = include_str!("../../fixtures/regressions/vodyanitsa.txt");
    let two = one
        .replace("wait(160)", "wait(140)")
        .replace("wait(155)", "wait(175)");
    for (input, second, bonus, expected) in [
        (one, 382, "hp%: 0.2", 219.02829533),
        (two.as_str(), 362, "hp%: 0.4", 223.40506164),
    ] {
        let mut sim = build_sim(
            axis_gcsl::parse(input).unwrap(),
            input.into(),
            1,
            true,
            true,
        )
        .unwrap();
        sim.run_script(&sim.cfg.program.clone()).unwrap();
        let heal = sim
            .logs
            .iter()
            .filter(|h| h.event == "heal" && h.msg == "Song of Ages Past")
            .nth(1)
            .unwrap();
        assert_eq!(heal.frame, second);
        let normal = |event: &str| {
            sim.logs
                .iter()
                .find(|h| h.event == event && h.msg == "Normal 0")
                .unwrap()
        };
        let snap = normal("snapshot");
        assert_eq!(snap.frame, 367);
        assert!(snap.logs["vodyanitsa-c4"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s == bonus));
        let dmg = normal("damage");
        assert_eq!(dmg.frame, 377);
        assert!((dmg.logs["damage"].as_f64().unwrap() - expected).abs() < 1e-6);
    }
}

#[test]
fn horn_snapshots_stats_on_launch_rather_than_impact() {
    let cfg = r#"options iteration=1 duration=8;
target lvl=110 resist=0.1 pos=0,0 radius=0.75;
vodyanitsa char lvl=90/90 cons=0 talent=1,9,9;
vodyanitsa add weapon="apprenticesnotes" refine=1 lvl=90/90;
active vodyanitsa;
vodyanitsa skill;
wait(450);"#;
    let mut sim = build_sim(axis_gcsl::parse(cfg).unwrap(), cfg.into(), 1, true, true).unwrap();
    // Skill starts at F1, contact at 35, first Horn launches at 211 and lands 14f later at 225.
    // An expiring buff active at launch (205..217) stays on the in-flight Horn,
    // while a buff gained after launch (215..245) does not apply retroactively.
    sim.add_task(
        Box::new(|s: &mut Sim| {
            s.add_stat_mod(
                0,
                "in-flight-expiring",
                12,
                false,
                HYDRO_P,
                false,
                Box::new(|_, _| {
                    let mut st = [0.0; STAT_COUNT];
                    st[HYDRO_P] = 0.5;
                    Some(st)
                }),
                None,
            );
        }),
        205,
    );
    sim.add_task(
        Box::new(|s: &mut Sim| {
            s.add_stat_mod(
                0,
                "in-flight-gained",
                30,
                false,
                HPP,
                false,
                Box::new(|_, _| {
                    let mut st = [0.0; STAT_COUNT];
                    st[HPP] = 1.0;
                    Some(st)
                }),
                None,
            );
        }),
        215,
    );
    sim.run_script(&sim.cfg.program.clone()).unwrap();

    let horns: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.event == "damage" && e.logs["abil"] == "Horn of Spring's Call")
        .collect();
    assert_eq!(horns.len(), 2);
    let first = horns[0];
    assert_eq!(first.frame, 225);
    assert_eq!(first.logs["snapshot_frame"], 211);
    assert!(first.logs.get("in-flight-expiring").is_some());
    assert!(first.logs.get("in-flight-gained").is_none());

    let second = horns[1];
    assert_eq!(second.frame, 401);
    assert_eq!(second.logs["snapshot_frame"], 387);
    assert!(second.logs.get("in-flight-expiring").is_none());
    assert!(second.logs.get("in-flight-gained").is_none());

    // First horn carries +50% Hydro DMG (1.5x over 0% base) and none of the +100% HP%.
    let calcs: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.event == "calc" && e.msg == "Horn of Spring's Call")
        .collect();
    assert_eq!(calcs.len(), 2);
    let d1 = calcs[0].logs["pre_crit_dmg"].as_f64().unwrap();
    let d2 = calcs[1].logs["pre_crit_dmg"].as_f64().unwrap();
    assert!((d1 / d2 - 1.5).abs() < 1e-9, "d1={d1} d2={d2}");
}
