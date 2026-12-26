use axis_gcsl::attr::Action;
use axis_kits::build_sim;

fn light_hits(burst_at: Option<i32>) -> Vec<(i32, u8)> {
    let cfg = r#"options iteration=1 duration=10 workers=1;
target lvl=110 geo=0.1 pos=0,0 radius=0.75;
linnea char lvl=90/90 cons=0 talent=1,9,9;
linnea add weapon="huntersbow" refine=1 lvl=70/70;
active linnea;
linnea skill;"#;
    let mut sim = build_sim(axis_gcsl::parse(cfg).unwrap(), cfg.into(), 1, true, true).unwrap();
    sim.exec_action(Action::Skill, "linnea", &Default::default())
        .unwrap();
    let end = burst_at.map_or(180, |frame| frame + 330);
    while sim.f < end {
        sim.f += 1;
        sim.core_tick();
        if Some(sim.f) == burst_at {
            sim.exec_action(Action::Burst, "linnea", &Default::default())
                .unwrap();
        }
    }
    sim.logs
        .iter()
        .filter(|e| e.event == "calc")
        .filter_map(|e| match e.msg.as_str() {
            "Lumi Pound-Pound Pummeler 1" => Some((e.frame, 1)),
            "Lumi Pound-Pound Pummeler 2" => Some((e.frame, 2)),
            _ => None,
        })
        .collect()
}

#[test]
fn burst_cancels_only_unresolved_super_lumi_strikes() {
    // With no Moondrift, both the original and returning Lumi open with a light pair.
    let control = light_hits(None);
    let &[(first, 1), (second, 2)] = control.as_slice() else {
        panic!("expected one uninterrupted pair, got {control:?}");
    };
    for (cast, resolved) in [(first - 1, 0), (second - 1, 1), (second + 1, 2)] {
        let hits = light_hits(Some(cast));
        let mut expected = control[..resolved].to_vec();
        let after_return = cast + 242;
        expected.extend([(after_return, 1), (after_return + second - first, 2)]);
        assert_eq!(hits, expected, "burst at frame {cast}");
    }
}
