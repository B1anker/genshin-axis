use axis_gcsl::attr::Action;
use axis_kits::build_sim;

#[test]
fn light_opener_keeps_its_deadline_when_linnea_swaps_out() {
    let config = r#"options iteration=1 duration=5 workers=1;
target lvl=110 geo=0.1 pos=0,0 radius=0.75;
linnea char lvl=90/90 cons=0 talent=1,9,9;
linnea add weapon="huntersbow" refine=1 lvl=70/70;
illuga char lvl=80/90 cons=6 talent=1,1,9;
illuga add weapon="whitetassel" refine=1 lvl=70/70;
active linnea;
linnea skill;"#;

    // The original rotation queues Illuga's tap 83 frames after Linnea's cast.
    // The recording shows Illuga at 3.42 s and Lumi at 3.69 s. A later tap
    // should reverse the order without delaying Lumi.
    for (tap_after, illuga_first) in [(83, true), (100, false)] {
        let mut sim = build_sim(
            axis_gcsl::parse(config).unwrap(),
            config.into(),
            1,
            true,
            true,
        )
        .unwrap();
        sim.exec_action(Action::Skill, "linnea", &Default::default())
            .unwrap();
        let cast = sim.f;
        for elapsed in 1..=160 {
            sim.f += 1;
            sim.core_tick();
            if elapsed == 48 {
                sim.swap(1);
            }
            if elapsed == tap_after {
                sim.exec_action(Action::Skill, "illuga", &Default::default())
                    .unwrap();
            }
        }

        let impact = |name| {
            sim.logs
                .iter()
                .find(|e| e.event == "calc" && e.msg == name)
                .unwrap()
                .frame
                - cast
        };
        let light = impact("Lumi Pound-Pound Pummeler 1");
        assert_eq!(impact("Dawnbearing Songbird (Tap)") < light, illuga_first);
        // The recast window lasts 36 frames. The observed delay from the
        // cooldown indicator to first contact on the dummy clock was 90f.
        assert_eq!(light, 36 + 90);
        assert_eq!(impact("Lumi Pound-Pound Pummeler 2") - light, 21);
    }
}
