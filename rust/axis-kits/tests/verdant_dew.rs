use axis_core::Sim;
use axis_kits::build_sim;

fn setup() -> Sim {
    let source = r#"options iteration=1 duration=10;
target lvl=110 pos=0,0 radius=0.75;
lauma char lvl=90/90 cons=0 talent=1,9,9;
lauma add weapon="magicguide" refine=1 lvl=90/90;
columbina char lvl=90/90 cons=0 talent=9,9,9;
columbina add weapon="magicguide" refine=1 lvl=90/90;
active lauma;
wait(351 - f()); lauma skill[hold=1];
wait(479 - f()); columbina swap;
wait(486 - f()); columbina charge;
"#;
    build_sim(
        axis_gcsl::parse(source).unwrap(),
        source.into(),
        1,
        true,
        true,
    )
    .unwrap()
}

fn advance_to(sim: &mut Sim, frame: i32) {
    while sim.f < frame {
        sim.f += 1;
        sim.core_tick();
    }
}

#[test]
fn first_dew_then_regular_period_despite_refreshes() {
    let mut sim = setup();
    for frame in [90, 196, 196, 263, 314] {
        sim.add_task(Box::new(Sim::on_lunar_bloom), frame);
    }
    let program = sim.cfg.program.clone();
    sim.run_script(&program).unwrap();
    let gains: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.msg.starts_with("verdant dew gained"))
        .map(|e| e.frame)
        .collect();
    assert_eq!(gains, [230, 376]);
    assert!(sim
        .logs
        .iter()
        .any(|e| e.msg == "2 verdant dew consumed: 0"));
    assert!(sim
        .logs
        .iter()
        .any(|e| e.event == "damage" && e.msg == "Charge Attack"));
}

#[test]
fn full_stock_pauses_progress_without_restarting_when_spent() {
    let mut sim = setup();
    sim.set_verdant_dew(3);
    sim.add_moonridge_dew();
    sim.on_lunar_bloom();
    advance_to(&mut sim, 40);
    assert_eq!(sim.consume_dew(3), 3);
    assert_eq!(sim.moonridge_dew, 1);
    advance_to(&mut sim, 149);
    sim.on_lunar_bloom();
    advance_to(&mut sim, 185);
    assert_eq!(sim.verdant_dew, 0);
    advance_to(&mut sim, 186);
    assert_eq!(sim.verdant_dew, 1);
    assert_eq!(sim.moonridge_dew, 1);
}

#[test]
fn expiry_preserves_partial_progress_and_restart_counts_once() {
    let mut sim = setup();
    sim.on_lunar_bloom();
    advance_to(&mut sim, 149);
    assert_eq!(sim.verdant_dew, 1);
    assert_eq!(sim.partial_dew_count, 9);
    advance_to(&mut sim, 300);
    assert_eq!(sim.partial_dew_count, 9);
    sim.on_lunar_bloom();
    sim.on_lunar_bloom();
    advance_to(&mut sim, 430);
    assert_eq!(sim.verdant_dew, 1);
    advance_to(&mut sim, 431);
    assert_eq!(sim.verdant_dew, 2);
}

#[test]
fn restart_can_finish_a_partial_dew_but_cannot_bank_progress_at_cap() {
    for starting_stock in [0, 1] {
        let mut sim = setup();
        sim.set_verdant_dew(starting_stock);
        sim.on_lunar_bloom();
        advance_to(&mut sim, 135);
        sim.on_lunar_bloom();
        advance_to(&mut sim, 290);
        assert_eq!(sim.partial_dew_count, 144);
        sim.on_lunar_bloom();
        assert_eq!(sim.verdant_dew, starting_stock + 2);
        assert_eq!(
            sim.partial_dew_count,
            if starting_stock == 0 { 4 } else { 0 }
        );
    }
}
