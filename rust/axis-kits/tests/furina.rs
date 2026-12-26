use axis_kits::api::run_mode;
use serde_json::Value;

fn replay(actions: &str, [skirk, escoffier, furina]: [u8; 3]) -> Vec<Value> {
    let config = format!(
        r#"options iteration=1 duration=8 workers=1;
target lvl=110 resist=0.1 freeze_resist=0 pos=0,0 radius=0.75;
skirk char lvl=90/90 cons=1 talent=1,1,1 +params=[start_hp%={skirk},start_energy=0];
skirk add weapon="dullblade" refine=1 lvl=90/90;
vodyanitsa char lvl=90/90 cons=1 talent=1,1,1;
vodyanitsa add weapon="apprenticesnotes" refine=1 lvl=90/90;
escoffier char lvl=90/90 cons=0 talent=1,10,10 +params=[start_hp%={escoffier},start_energy=60];
escoffier add weapon="beginnersprotector" refine=1 lvl=90/90;
furina char lvl=90/90 cons=2 talent=1,10,10 +params=[start_hp%={furina},start_energy=60];
furina add weapon="dullblade" refine=1 lvl=90/90;
active {};
{actions} wait(600);"#,
        actions.split_whitespace().next().unwrap()
    );
    let mut trace: Value = serde_json::from_str(&run_mode("replay", &config, 1).unwrap()).unwrap();
    std::mem::take(trace["logs"].as_array_mut().unwrap())
}

fn frames(logs: &[Value], event: &str, name: &str, actor: usize) -> Vec<i64> {
    logs.iter()
        .filter(|e| e["event"] == event && e["msg"] == name && e["char_index"] == actor)
        .map(|e| e["frame"].as_i64().unwrap())
        .collect()
}

#[test]
fn only_overflow_on_the_active_character_starts_endless_waltz() {
    let logs = replay("escoffier burst;", [100, 5, 100]);
    let mut heals = logs
        .iter()
        .filter(|e| e["event"] == "heal" && e["msg"] == "Scoring Cuts (Healing)");
    assert!(heals.next().unwrap()["logs"]["overheal"].as_f64().unwrap() > 0.);
    assert_eq!(
        heals.find(|e| e["char_index"] == 2).unwrap()["logs"]["overheal"],
        0.
    );
    assert!(frames(&logs, "heal", "Endless Waltz", 0).is_empty());
}

#[test]
fn waltz_checks_party_hp_before_the_first_member_is_healed() {
    for (healer, weapon) in [
        ("escoffier", "beginnersprotector"),
        ("charlotte", "apprenticesnotes"),
    ] {
        let active = format!(
            r#"{healer} char lvl=20/20 cons=0 talent=1,1,1;
{healer} add weapon="{weapon}" refine=1 lvl=90/90;"#
        );
        for hp in [99, 100] {
            let furina = format!(
                r#"furina char lvl=90/90 cons=0 talent=1,1,1 +params=[start_hp%={hp}];
furina add weapon="dullblade" refine=1 lvl=90/90;"#
            );
            for (first, second) in [(&active, &furina), (&furina, &active)] {
                let config = format!(
                    r#"options iteration=1 duration=5 workers=1;
target lvl=110 resist=0.1 pos=0,0 radius=0.75;
{first}
{second}
active {healer};
{healer} burst; wait(300);"#
                );
                let trace: Value =
                    serde_json::from_str(&run_mode("replay", &config, 1).unwrap()).unwrap();
                let logs = trace["logs"].as_array().unwrap();
                let heal = logs.iter().find(|e| e["event"] == "heal").unwrap();
                let first_tick = heal["frame"].as_i64().unwrap() + 118;
                for actor in 0..2 {
                    let ticks = frames(logs, "heal", "Endless Waltz", actor);
                    assert_eq!(
                        ticks.first().copied(),
                        (hp < 100).then_some(first_tick),
                        "{config}"
                    );
                }
            }
        }
    }
}

#[test]
fn waltz_keeps_its_phase_on_refresh_and_does_not_precharge_at_full_party_hp() {
    let actions = "vodyanitsa skill; skirk swap;";
    let full = replay(actions, [100; 3]);
    assert!(frames(&full, "heal", "Endless Waltz", 0).is_empty());
    let partial = replay(actions, [96, 100, 100]);
    let initial = frames(&partial, "calc", "Rechitativ: Sonorous Dawn", 1)[0];
    let direct = frames(&partial, "heal", "Song of Ages Past", 0);
    assert_eq!(direct[0] - initial, 95);
    assert_eq!(direct[1] - direct[0], 88);
    for actor in 0..4 {
        assert_eq!(
            frames(&partial, "heal", "Endless Waltz", actor),
            [direct[0] + 118, direct[0] + 236]
        );
    }
}

#[test]
fn salon_members_use_hp_at_impact_when_fanfare_changes_in_flight() {
    let logs = replay(
        "furina skill; furina burst; wait(190 - f()); escoffier burst;",
        [70; 3],
    );
    let usher = "Salon Member: Gentilhomme Usher";
    let hits: Vec<_> = logs
        .iter()
        .filter(|e| e["event"] == "calc" && e["msg"] == usher)
        .collect();
    let second = hits[1]["frame"].as_i64().unwrap();
    let launch = second - 52;
    let hp = logs
        .iter()
        .find(|e| {
            e["event"] == "hurt"
                && e["msg"] == "Salon Solitaire"
                && e["char_index"] == 3
                && e["frame"] == launch
        })
        .unwrap()["logs"]["max_hp"]
        .as_f64()
        .unwrap();
    let heal = frames(&logs, "heal", "Scoring Cuts (Healing)", 3)[0];
    assert!(launch < heal && heal < second);
    assert_eq!(hits[0]["logs"]["talent"], hits[1]["logs"]["talent"]);
    assert_eq!(hits[0]["logs"]["total_scaling"], hp);
    assert!(hits[1]["logs"]["total_scaling"].as_f64().unwrap() > hp);
    assert_eq!(hits[1]["logs"]["use_hp"], true);
}

#[test]
fn chevalmarin_travel_settles_without_extra_drains_and_restarts_on_summon() {
    let config = r#"options iteration=1 duration=25 workers=1;
target lvl=100 pos=0,0 radius=0.75;
target lvl=100 pos=0.5,0 radius=0.75;
furina char lvl=90/90 cons=0 talent=1,10,1;
furina add weapon="dullblade" refine=1 lvl=90/90;
active furina;
furina skill;
wait(800);
furina charge;
furina charge;
wait(900);"#;
    let trace: Value = serde_json::from_str(&run_mode("replay", config, 1).unwrap()).unwrap();
    let logs = trace["logs"].as_array().unwrap();
    let launches: Vec<_> = logs
        .iter()
        .filter(|e| {
            let hit = &e["logs"];
            e["event"] == "hurt"
                && e["msg"] == "Salon Solitaire"
                && (hit["amount"].as_f64().unwrap() / hit["max_hp"].as_f64().unwrap() - 0.016).abs()
                    < 1e-8
        })
        .map(|e| e["frame"].as_i64().unwrap())
        .collect();
    let impacts = frames(logs, "calc", "Salon Member: Surintendante Chevalmarin", 0);
    let switch = frames(logs, "calc", "Charge Pneuma", 0)[0];
    // Each launch consumes HP once, even with two targets in range.
    assert_eq!(impacts.len(), 2 * launches.len());
    let delays: Vec<_> = impacts
        .chunks_exact(2)
        .zip(&launches)
        .map(|(pair, launch)| {
            assert_eq!(pair[0], pair[1]);
            pair[0] - launch
        })
        .collect();
    let second_summon = launches.partition_point(|&frame| frame < switch);
    assert!(second_summon >= 7);
    for wave in [&launches[..second_summon], &launches[second_summon..]] {
        for (tick, &frame) in wave.iter().enumerate() {
            assert_eq!(frame - wave[0], (tick as f64 * 97.5858).round() as i64);
        }
    }
    assert_eq!(delays[0], 27);
    assert!(delays[..=5].windows(2).all(|w| w[0] < w[1]));
    assert!(delays[5..second_summon].iter().all(|&d| d == 37));
    assert_eq!(delays[second_summon], 27);
}

#[test]
fn salon_members_keep_their_own_launch_phase() {
    let logs = replay("furina skill;", [100; 3]);
    for (name, interval) in [
        ("Salon Member: Gentilhomme Usher", 202.138),
        ("Salon Member: Mademoiselle Crabaletta", 313.859),
    ] {
        let impacts = frames(&logs, "calc", name, 3);
        assert!(impacts.len() >= 2);
        for (n, &hit) in impacts.iter().enumerate() {
            assert_eq!(hit - impacts[0], (n as f64 * interval).round() as i64);
        }
    }
}

#[test]
fn a_rift_formed_after_extinction_cast_remains_for_the_next_charge() {
    let logs = replay(
        "vodyanitsa skill; skirk skill; skirk charge; wait(295 - f()); skirk attack; \
         wait(375 - f()); skirk burst; skirk charge;",
        [100; 3],
    );
    let horn = frames(&logs, "calc", "Horn of Spring's Call", 1)[1];
    let burst = frames(&logs, "action", "executed burst", 0)[0];
    let charge = frames(&logs, "action", "executed charge", 0)[1];
    assert!(burst < horn && horn < charge);
    assert!(logs
        .iter()
        .any(|e| { e["frame"] == horn && e["logs"]["key"] == "skirk-a1-icd" }));
    let slashes = frames(&logs, "calc", "Charge (Skill) 2", 0);
    assert_eq!(
        frames(&logs, "calc", "Far to Fall (C1)", 0),
        [slashes[0] + 3, slashes[1] + 3]
    );
}

#[test]
fn a_rift_created_between_slashes_has_its_own_blade_delay() {
    let logs = replay(
        "vodyanitsa skill; skirk skill; skirk charge; wait(360 - f()); skirk charge;",
        [100; 3],
    );
    let horn = frames(&logs, "calc", "Horn of Spring's Call", 1)[1];
    let first = frames(&logs, "calc", "Charge (Skill) 0", 0);
    let middle = frames(&logs, "calc", "Charge (Skill) 1", 0);
    let final_hit = frames(&logs, "calc", "Charge (Skill) 2", 0);
    assert!(middle[1] < horn && horn < final_hit[1]);
    assert_eq!(
        frames(&logs, "calc", "Far to Fall (C1)", 0),
        [first[0] + 21, final_hit[1] + 21]
    );
}
