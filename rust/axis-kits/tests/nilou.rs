use axis_kits::build_sim;

#[test]
fn dance_particles_arrive_after_each_hit_and_respect_script_delay() {
    for (opening, delay) in [("", 68), (r#"set_particle_delay("nilou", 33);"#, 33)] {
        let source = format!(
            r#"options iteration=1 duration=6;
target lvl=100 pos=0,0 radius=0.75;
nilou char lvl=90/90 cons=0 talent=1,6,6;
nilou add weapon="dullblade" refine=1 lvl=90/90;
active nilou;
{opening}
nilou skill;
nilou skill;
nilou skill;
nilou skill;
wait(240);"#
        );
        let mut sim = build_sim(axis_gcsl::parse(&source).unwrap(), source, 1, true, true).unwrap();
        sim.run_script(&sim.cfg.program.clone()).unwrap();
        let pickups: Vec<_> = sim
            .logs
            .iter()
            .filter(|e| e.msg == "particle" && e.logs["source"] == "nilou")
            .map(|e| e.frame - e.logs["produced"].as_i64().unwrap() as i32)
            .collect();
        assert_eq!(pickups, [delay; 4]);
    }
}

fn aura_pulses(cons: i32, opening: &str, follow_up: &str) -> Vec<(i32, bool)> {
    let source = format!(
        r#"options iteration=1 duration=22;
target lvl=100 pos=0,0 radius=0.75;
nilou char lvl=90/90 cons={cons} talent=1,6,6;
nilou add weapon="dullblade" refine=1 lvl=90/90;
active nilou;
{opening}
nilou skill;
nilou skill;
nilou skill;
nilou skill;
{follow_up}
"#
    );
    let mut sim = build_sim(axis_gcsl::parse(&source).unwrap(), source, 1, true, true).unwrap();
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    sim.logs
        .iter()
        .filter(|e| e.event == "damage" && e.msg == "Tranquility Aura")
        .map(|e| (e.frame, e.logs["applied_dur"].as_f64().unwrap_or(0.0) > 0.0))
        .collect()
}

#[test]
fn both_aura_durations_include_the_last_pulse_before_expiry() {
    for (cons, count) in [(0, 25), (1, 37)] {
        let pulses = aura_pulses(cons, "", "");
        assert_eq!(pulses.len(), count);
        for (i, &(frame, applied)) in pulses.iter().enumerate() {
            assert_eq!(applied, i % 4 == 0);
            if i >= 6 {
                assert_eq!(frame - pulses[i - 6].0, 179);
            }
        }
    }
}

#[test]
fn aura_icd_carries_over_from_outgoing_ring_to_new_dance() {
    // On returning to melee range the second pulse after the opener is
    // the first one that connects. Two normals extend the old ring with
    // hitlag, so its last two pulses prime the next ring's hit counter.
    let pulses = aura_pulses(
        1,
        "set_player_pos(0,5);",
        r#"
wait(170 - f()); set_player_pos(0,0);
wait(1057 - f()); nilou attack;
wait(1080 - f()); nilou attack;
wait(1105 - f()); nilou skill;
nilou skill;
nilou skill;
nilou skill;
"#,
    );
    let applied: Vec<_> = pulses.iter().filter(|p| p.1).map(|p| p.0).collect();
    let last = &applied[applied.len() - 3..];
    // The fourth subsequent contact can apply Hydro before the 114-frame
    // timer elapses. The following pulse applies again on time reset.
    assert!(last[1] - last[0] < 114);
    assert!(last[2] - last[0] >= 114);
    assert_eq!(last[2] - last[1], 30);
}

#[test]
fn returning_to_range_after_icd_applies_hydro_on_next_scheduled_pulse() {
    let stationary = aura_pulses(1, "", "");
    // Cross the ring's outer edge (2.5 plus the target's 0.75 radius).
    // The pulse clock keeps running out of range. The first contact after
    // the 114-frame timer expires applies Hydro, starting a fresh interval.
    let movement = format!(
        "wait({} - f()); set_player_pos(0,3.26); wait({} - f()); set_player_pos(0,3.24);",
        stationary[6].0 + 1,
        stationary[14].0 + 1,
    );
    let moving = aura_pulses(1, "", &movement);
    assert_eq!(moving[..7], stationary[..7]);
    assert_eq!(moving.len(), stationary.len() - 8);
    assert!(!stationary[15].1);
    for (i, &(frame, applied)) in moving[7..].iter().enumerate() {
        assert_eq!(frame, stationary[15 + i].0);
        assert_eq!(applied, i % 4 == 0);
    }
}
