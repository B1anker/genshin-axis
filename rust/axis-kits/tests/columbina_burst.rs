use axis_kits::build_sim;

#[test]
fn lunar_domain_starts_before_impact_and_stops_refreshing_at_expiry() {
    let config = r#"options iteration=1 duration=24;
target lvl=100 pos=0,0 radius=0.75;
columbina char lvl=90/90 cons=0 talent=1,9,9;
columbina add weapon="magicguide" refine=1 lvl=90/90;
active columbina;
wait(41);
columbina burst;
wait(1400);"#;
    let mut sim = build_sim(
        axis_gcsl::parse(config).unwrap(),
        config.into(),
        1,
        true,
        true,
    )
    .unwrap();
    sim.run_script(&sim.cfg.program.clone()).unwrap();

    let cast = sim
        .logs
        .iter()
        .find(|e| e.msg == "executed burst")
        .unwrap()
        .frame;
    let field = sim
        .logs
        .iter()
        .find(|e| e.event == "status" && e.logs["key"] == "columbina-q")
        .unwrap();
    assert_eq!(field.frame - cast, 86);
    // The 20 s field emits every 48 frames, excluding the expiry frame.
    let pulses: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.event == "status" && e.logs["key"] == "columbina-q-buff")
        .map(|e| e.frame - field.frame)
        .collect();
    assert_eq!(pulses, (0..1200).step_by(48).collect::<Vec<_>>());

    // The field is already active while a changing damage bonus can still
    // affect the burst. Keep the snapshot at impact, separate from the field.
    for event in ["snapshot", "damage"] {
        let offsets: Vec<_> = sim
            .logs
            .iter()
            .filter(|e| e.event == event && e.msg == "Burst")
            .map(|e| e.frame - cast)
            .collect();
        assert_eq!(offsets, [114], "{event}");
    }
}
