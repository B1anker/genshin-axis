use axis_core::events::Event;
use axis_gcsl::attr::{Action, EM};
use axis_kits::build_sim;

#[test]
fn shrine_refreshes_stop_at_the_end_of_the_field() {
    let hydro = r#"
barbara char lvl=90/90 cons=0 talent=1,1,1;
barbara add weapon="magicguide" refine=1 lvl=90/90;
nilou char lvl=90/90 cons=0 talent=1,1,1;
nilou add weapon="dullblade" refine=1 lvl=90/90;
"#;
    // Test both an exact multiple of the 30-frame poll and a partial
    // interval. Talent 9 with two Hydro allies adds 8.5272 s.
    for (extra, duration) in [("", 900), (hydro, 1411)] {
        let source = format!(
            r#"options iteration=1 duration=27;
target lvl=90 pos=0,0;
nahida char lvl=90/90 cons=0 talent=1,9,9;
nahida add weapon="magicguide" refine=1 lvl=90/90;
{extra}
active nahida;
nahida burst;
"#
        );
        let mut sim = build_sim(axis_gcsl::parse(&source).unwrap(), source, 1, true, true).unwrap();
        sim.chars[0].base_stats[EM] = 1200.0;
        sim.exec_action(Action::Burst, "nahida", &Default::default())
            .unwrap();
        let end = sim.f + 66 + duration;
        while sim.f < end - 1 {
            sim.f += 1;
            sim.core_tick();
        }
        assert!(sim.core_status_active("nahida-q"));
        assert!(sim.mod_active(0, "nahida-q-within"));
        assert_eq!(sim.stat(0, EM), 1450.0);
        sim.f += 1;
        sim.core_tick();
        assert!(!sim.core_status_active("nahida-q"));
        assert!(!sim.mod_active(0, "nahida-q-within"));
        assert_eq!(sim.stat(0, EM), 1200.0);
    }
}

#[test]
fn electro_reduction_only_applies_to_cooldowns_started_inside_the_shrine() {
    let source = r#"options iteration=1 duration=20;
target lvl=90 pos=0,0;
nahida char lvl=90/90 cons=0 talent=1,9,9;
nahida add weapon="magicguide" refine=1 lvl=90/90;
lisa char lvl=90/90 cons=0 talent=1,1,1;
lisa add weapon="magicguide" refine=1 lvl=90/90;
active nahida;
nahida burst;
"#;
    for (offset, expected) in [(-1, 125), (0, 150)] {
        let mut sim = build_sim(
            axis_gcsl::parse(source).unwrap(),
            source.into(),
            1,
            true,
            true,
        )
        .unwrap();
        sim.exec_action(Action::Burst, "nahida", &Default::default())
            .unwrap();
        let end = sim.f + 66 + 900;
        while sim.f < end + offset {
            sim.f += 1;
            sim.core_tick();
        }
        sim.add_enemy_status(0, "nahida-e", 1500, true);
        sim.emit(Event::Bloom { enemy: 0 });
        assert_eq!(sim.mod_duration(0, "nahida-e-icd"), expected);
        sim.f += 1;
        sim.core_tick();
        assert!(!sim.mod_active(0, "nahida-q-within"));
        assert_eq!(sim.mod_duration(0, "nahida-e-icd"), expected - 1);
    }
}

#[test]
fn core_damage_can_trigger_tri_karma_as_soon_as_the_reaction_cooldown_expires() {
    use axis_core::combat::{tag, AttackInfo};
    use axis_core::geometry::AttackPattern;
    use axis_gcsl::attr::Element;

    let source = r#"options iteration=1 duration=5;
target lvl=90 pos=0,0;
nahida char lvl=90/90 cons=0 talent=1,9,9;
nahida add weapon="magicguide" refine=1 lvl=90/90;
nilou char lvl=90/90 cons=0 talent=1,1,1;
nilou add weapon="dullblade" refine=1 lvl=90/90;
active nahida;
"#;
    // The cooldown starts on the reaction, three frames before the hit.
    for (delay, expected) in [(149, vec![3]), (150, vec![3, 153])] {
        let mut sim = build_sim(
            axis_gcsl::parse(source).unwrap(),
            source.into(),
            1,
            true,
            true,
        )
        .unwrap();
        sim.add_enemy_status(0, "nahida-e", 1500, true);
        let start = sim.f;
        sim.emit(Event::Bloom { enemy: 0 });
        let mut core = AttackInfo::new(1, "bloom", tag::BLOOM, Element::Dendro);
        core.flat_dmg = 100.0;
        let target = AttackPattern::single_target(sim.enemies[0].key);
        sim.queue_attack(core, target, 0, delay, vec![]);
        while sim.f < start + 153 {
            sim.f += 1;
            sim.core_tick();
        }
        let hits: Vec<_> = sim
            .logs
            .iter()
            .filter(|e| e.event == "damage" && e.msg == "Tri-Karma Purification")
            .map(|e| e.frame - start)
            .collect();
        assert_eq!(hits, expected);
    }
}
