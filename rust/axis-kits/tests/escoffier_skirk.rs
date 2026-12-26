use axis_kits::api::run_mode;
use serde_json::Value;

fn trace(escoffier_level: &str, skirk_cons: u8, actions: &str) -> Value {
    let config = format!(
        r#"options iteration=1 duration=25 workers=1;
target lvl=110 resist=0.1 freeze_resist=0 pos=0,0 radius=0.75;
escoffier char lvl={escoffier_level} cons=0 talent=1,1,1;
escoffier add weapon="beginnersprotector" refine=1 lvl=90/90;
skirk char lvl=90/90 cons={skirk_cons} talent=1,1,1 +params=[start_energy=0];
skirk add weapon="dullblade" refine=1 lvl=90/90;
mona char lvl=90/90 cons=0 talent=1,1,1;
mona add weapon="apprenticesnotes" refine=1 lvl=90/90;
kaeya char lvl=90/90 cons=0 talent=1,1,1;
kaeya add weapon="dullblade" refine=1 lvl=90/90;
active {};
{actions}
wait(1800);"#,
        actions.split_whitespace().next().unwrap()
    );
    let json = run_mode("replay", &config, 1).unwrap();
    serde_json::from_str(&json).unwrap()
}

fn replay(escoffier_level: &str, skirk_cons: u8, actions: &str) -> Vec<Value> {
    let mut replay = trace(escoffier_level, skirk_cons, actions);
    std::mem::take(replay["logs"].as_array_mut().unwrap())
}

fn hits<'a>(logs: &'a [Value], name: &'a str) -> impl Iterator<Item = &'a Value> {
    logs.iter()
        .filter(move |e| e["event"] == "calc" && e["msg"] == name)
}

fn frame(log: &Value) -> i64 {
    log["frame"].as_i64().unwrap()
}

#[test]
fn escoffier_initial_hit_benefits_from_her_own_a4() {
    for (level, expected) in [("90/90", -0.45), ("20/20", 0.1)] {
        let logs = replay(level, 0, "escoffier skill; mona attack;");
        for name in ["Low-Temperature Cooking", "Normal 0", "Frosty Parfait"] {
            let hit = hits(&logs, name).next().unwrap();
            let res = hit["logs"]["res"].as_f64().unwrap();
            assert!((res - expected).abs() < 1e-9, "{level} {name}: {res}");
        }
    }
}

#[test]
fn escoffier_periodic_hits_preserve_travel_and_half_frame_cadence() {
    for (params, travel) in [("", 5), ("[travel=0]", 0), ("[travel=14]", 14)] {
        let logs = replay("90/90", 0, &format!("escoffier skill{params};"));
        let initial = frame(hits(&logs, "Low-Temperature Cooking").next().unwrap());
        let ticks: Vec<_> = hits(&logs, "Frosty Parfait").map(frame).collect();
        assert_eq!(ticks.len(), 20);
        assert_eq!(ticks[0] - initial, 72 + travel);
        assert_eq!(ticks[1] - ticks[0], 58);
        assert_eq!(ticks[2] - ticks[1], 59);
        assert_eq!(ticks[19] - ticks[0], 1111);
        assert_eq!(hits(&logs, "Surging Blade (escoffier)").count(), 1);
        let device = logs
            .iter()
            .find(|e| e["logs"]["key"] == "escoffier-skill")
            .unwrap();
        assert_eq!(device["logs"]["expiry"], ticks[19] - travel);
    }
}

#[test]
fn surging_blade_snapshots_after_the_initial_reaction_before_the_next_heal() {
    let config = r#"options iteration=1 duration=5 workers=1;
target lvl=110 resist=0.1 freeze_resist=0 pos=0,0 radius=0.75;
vodyanitsa char lvl=90/90 cons=1 talent=1,1,1;
vodyanitsa add weapon="apprenticesnotes" refine=1 lvl=90/90;
escoffier char lvl=90/90 cons=0 talent=1,1,1;
escoffier add weapon="beginnersprotector" refine=1 lvl=90/90;
escoffier add set="scrolloftheheroofcindercity" count=4;
active vodyanitsa;
vodyanitsa skill; escoffier skill; wait(300);"#;
    let trace: Value = serde_json::from_str(&run_mode("replay", config, 1).unwrap()).unwrap();
    let logs = trace["logs"].as_array().unwrap();
    let initial = hits(logs, "Low-Temperature Cooking").next().unwrap();
    let blade = hits(logs, "Surging Blade (escoffier)").next().unwrap();
    let tick = hits(logs, "Frosty Parfait").next().unwrap();
    assert_eq!(frame(blade) - frame(initial), 70);
    assert_eq!(initial["logs"]["ele_per"], 0.0);
    assert_eq!(blade["logs"]["ele_per"], 0.12);
    assert_eq!(
        initial["logs"]["total_scaling"],
        blade["logs"]["total_scaling"]
    );
    assert!(
        tick["logs"]["total_scaling"].as_f64().unwrap()
            > blade["logs"]["total_scaling"].as_f64().unwrap()
    );
}

#[test]
fn escoffier_recasting_replaces_the_previous_device() {
    let logs = replay(
        "90/90",
        0,
        "escoffier skill; wait(1000 - f()); escoffier skill;",
    );
    let casts: Vec<_> = hits(&logs, "Low-Temperature Cooking").map(frame).collect();
    assert_eq!(casts.len(), 2);
    let first_after_recast = hits(&logs, "Frosty Parfait")
        .map(frame)
        .find(|&f| f >= casts[1])
        .unwrap();
    assert_eq!(first_after_recast - casts[1], 77);
}

fn rift_absorption(logs: &[Value]) -> i64 {
    let mut gains = logs
        .iter()
        .filter(|e| e["logs"]["source"] == "a1-void-rifts");
    let gain = gains.next().unwrap();
    assert_eq!(gain["logs"]["added"], 8.0);
    assert!(gains.next().is_none());
    frame(gain)
}

#[test]
fn skirk_charge_absorbs_on_hit_but_c1_follows_all_three_slashes() {
    for cons in [0, 1] {
        let logs = replay(
            "90/90",
            cons,
            "mona attack; escoffier skill; skirk skill; skirk charge; skirk dash;",
        );
        let slashes = ["Charge (Skill) 0", "Charge (Skill) 1", "Charge (Skill) 2"]
            .map(|name| frame(hits(&logs, name).next().unwrap()));
        assert_eq!(rift_absorption(&logs), slashes[0]);
        let c1: Vec<_> = hits(&logs, "Far to Fall (C1)").map(frame).collect();
        if cons == 0 {
            assert!(c1.is_empty());
        } else {
            assert_eq!(c1, [slashes[2] + 3]);
        }
    }
}

#[test]
fn skirk_hold_and_burst_keep_their_own_c1_timing() {
    for action in ["skirk skill[hold=25];", "skirk skill; skirk burst;"] {
        let logs = replay(
            "90/90",
            1,
            &format!("mona attack; escoffier skill; {action}"),
        );
        let c1: Vec<_> = hits(&logs, "Far to Fall (C1)").map(frame).collect();
        assert_eq!(c1, [rift_absorption(&logs) + 3]);
    }
}

#[test]
fn skirk_flash_normal_keeps_an_active_c2_only_for_its_own_hits() {
    // Run out of subtlety between N4 hits, or pre-charge with a hold so that
    // the stance times out after N4 starts but before either hit lands.
    let charged = "skirk skill[hold=25]; wait(600 - f()); skirk skill; skirk burst;";
    for (cons, setup, start, hits_before_exit, expected) in [
        (2, "skirk skill; skirk burst;", 408, 1, 0.7),
        (2, charged, 1300, 0, 0.7),
        (2, "skirk skill;", 426, 0, 0.0),
        (1, "skirk skill; skirk burst;", 342, 0, 0.0),
    ] {
        let logs = replay(
            "90/90",
            cons,
            &format!("{setup} wait({start} - f()); skirk attack:5;"),
        );
        let exit = frame(
            logs.iter()
                .find(|e| e["logs"]["source"] == "skirk-skill-exit")
                .unwrap(),
        );
        let n4: Vec<_> = hits(&logs, "Normal (Skill) 3").collect();
        assert_eq!(n4.len(), 2);
        assert_eq!(
            n4.iter().filter(|h| frame(h) < exit).count(),
            hits_before_exit
        );
        for hit in n4 {
            assert_eq!(hit["logs"]["atk_per"], expected);
        }
        let n5 = hits(&logs, "Normal 4").next().unwrap();
        assert!(frame(n5) > exit);
        assert_eq!(n5["logs"]["atk_per"], 0.0);
    }
}

#[test]
fn a_skill_between_skirk_physical_n3_slashes_cancels_the_trailing_hit() {
    for (combo, name, expected) in [
        ("skirk attack:3, skill;", "Normal 2", 1),
        ("skirk attack:3; wait(40); skirk skill;", "Normal 2", 2),
        ("skirk skill, attack:4;", "Normal (Skill) 2", 2),
    ] {
        let logs = replay("90/90", 2, combo);
        assert_eq!(hits(&logs, name).count(), expected, "{combo}");
    }
}

#[test]
fn physical_skirk_first_three_normals_follow_recorded_hit_intervals() {
    let logs = replay("90/90", 0, "skirk attack:3;");
    let n1 = frame(hits(&logs, "Normal 0").next().unwrap());
    let n2 = frame(hits(&logs, "Normal 1").next().unwrap());
    let n3: Vec<_> = hits(&logs, "Normal 2").map(frame).collect();
    assert_eq!(n3.len(), 2);
    assert_eq!(n2 - n1, 18);
    assert_eq!(n3[0] - n2, 21);
    assert_eq!(n3[1] - n3[0], 16);
}

#[test]
fn skirk_n3_cancellation_cannot_remove_an_already_resolved_slash() {
    let baseline = replay("90/90", 2, "skirk attack:3;");
    let normal = |logs: &[Value]| hits(logs, "Normal 2").map(frame).collect::<Vec<_>>();
    let slashes = normal(&baseline);
    assert_eq!(slashes.len(), 2);

    // The second slash runs as a character task. A skill executed after
    // that tick, even on the same frame, must not undo the damage.
    for offset in [-1, 0, 1] {
        let cast = slashes[1] + offset;
        let logs = replay(
            "90/90",
            2,
            &format!("skirk attack:3; wait({cast} - f()); skirk skill;"),
        );
        let skill = logs.iter().find(|e| e["msg"] == "executed skill").unwrap();
        assert_eq!(frame(skill), cast);
        let expected = if offset < 0 {
            &slashes[..1]
        } else {
            &slashes[..]
        };
        assert_eq!(normal(&logs), expected, "offset {offset}");
    }
}

#[test]
fn skirk_on_cooldown_checks_the_next_burst_after_both_n3_slashes() {
    let replay = trace(
        "90/90",
        0,
        "skirk skill; mona attack; skirk attack:3; if .kaeya.burst.ready { kaeya burst; }",
    );
    let slashes: Vec<_> = hits(replay["logs"].as_array().unwrap(), "Normal 2")
        .map(frame)
        .collect();
    assert_eq!(slashes.len(), 2);
    assert!(frame(&replay["decisions"][0]) >= slashes[1]);
}

#[test]
fn physical_skirk_n5_can_chain_into_both_charged_slashes() {
    let logs = replay("90/90", 0, "skirk attack:5, charge;");
    let last = frame(hits(&logs, "Normal 4").next().unwrap());
    let first = frame(hits(&logs, "Charge 0").next().unwrap());
    let second = frame(hits(&logs, "Charge 1").next().unwrap());
    assert_eq!(first - last, 36);
    assert_eq!(second - first, 7);
}

#[test]
fn skirk_flash_charge_follows_the_last_normal_hit() {
    for (n, count, delay) in [(3, 2, 28), (5, 1, 36)] {
        let logs = replay("90/90", 0, &format!("skirk skill, attack:{n}, charge;"));
        let name = format!("Normal (Skill) {}", n - 1);
        let normals: Vec<_> = hits(&logs, &name).map(frame).collect();
        assert_eq!(normals.len(), count);
        let first = frame(hits(&logs, "Charge (Skill) 0").next().unwrap());
        assert_eq!(first - normals[count - 1], delay, "N{n}");
        let last = frame(hits(&logs, "Charge (Skill) 2").next().unwrap());
        assert_eq!(last - first, 18, "N{n}");
    }
}
