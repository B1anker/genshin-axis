use axis_core::combat::{tag, AttackEvent, AttackInfo};
use axis_core::Sim;
use axis_gcsl::attr::{Action, Element, CD, CR, DMG_P, EM};
use axis_kits::build_sim;

fn setup(action: &str) -> Sim {
    let source = format!(
        r#"options iteration=1 duration=16;
target lvl=110 hydro=0.1 dendro=0.1 pos=0,0 radius=0.75;
target lvl=110 hydro=0.1 dendro=0.1 pos=12,0 radius=0.75;
columbina char lvl=90/90 cons=0 talent=9,9,9;
columbina add weapon="magicguide" refine=1 lvl=90/90;
lauma char lvl=90/90 cons=0 talent=1,9,9;
lauma add weapon="magicguide" refine=1 lvl=90/90;
active lauma;
lauma {action};
"#
    );
    build_sim(axis_gcsl::parse(&source).unwrap(), source, 1, true, true).unwrap()
}

fn crit_bonus(sim: &mut Sim, actor: usize, attack_tag: i32) -> (f64, f64) {
    let mut hit = AttackEvent::new_blank();
    hit.info = AttackInfo::new(actor, "test", attack_tag, Element::Dendro);
    sim.apply_attack_mods(actor, &mut hit, sim.enemies[0].key, true);
    (hit.snapshot.stats[CR], hit.snapshot.stats[CD])
}

#[test]
fn ascendant_gleam_only_buffs_lunar_bloom_during_laumas_skill_window() {
    let mut sim = setup("skill");
    let lunar = tag::DIRECT_LUNAR_BLOOM;
    sim.f = 10;
    assert_eq!(crit_bonus(&mut sim, 0, lunar), (0.0, 0.0));
    sim.exec_action(Action::Skill, "lauma", &Default::default())
        .unwrap();
    assert_eq!(crit_bonus(&mut sim, 0, lunar), (0.1, 0.2));
    assert_eq!(crit_bonus(&mut sim, 1, lunar), (0.1, 0.2));
    assert_eq!(crit_bonus(&mut sim, 0, tag::NORMAL), (0.0, 0.0));

    sim.f += 1199;
    assert_eq!(crit_bonus(&mut sim, 0, lunar), (0.1, 0.2));
    sim.f += 1;
    assert_eq!(crit_bonus(&mut sim, 0, lunar), (0.0, 0.0));
    sim.exec_action(Action::Skill, "lauma", &Default::default())
        .unwrap();
    assert_eq!(crit_bonus(&mut sim, 0, lunar), (0.1, 0.2));
}

#[test]
fn normal_attacks_and_teammate_skills_do_not_shred() {
    let mut sim = setup("attack; columbina skill");
    let program = sim.cfg.program.clone();
    sim.run_script(&program).unwrap();
    for actor in [0, 1] {
        let first_hit = sim
            .logs
            .iter()
            .find(|e| e.char_index == actor && e.event == "calc")
            .unwrap();
        assert_eq!(first_hit.logs["res"], 0.1);
    }
}

#[test]
fn hold_grants_the_passive_when_dew_is_spent() {
    let mut sim = setup("skill[hold=1]");
    sim.set_verdant_dew(2);
    sim.exec_action(Action::Skill, "lauma", &[("hold".to_string(), 1)].into())
        .unwrap();
    let start = sim.f;
    while sim.f < start + 28 {
        sim.f += 1;
        sim.core_tick();
    }
    assert_eq!(sim.dew(), 2);
    assert_eq!(crit_bonus(&mut sim, 0, tag::DIRECT_LUNAR_BLOOM), (0.0, 0.0));
    sim.f += 1;
    sim.core_tick();
    assert_eq!(sim.dew(), 0);
    assert_eq!(crit_bonus(&mut sim, 0, tag::DIRECT_LUNAR_BLOOM), (0.1, 0.2));
}

#[test]
fn previous_sanctuary_survives_the_hold_windup_only() {
    let mut sim = setup("skill; wait(740 - f()); lauma skill[hold=1]");
    sim.set_verdant_dew(2);
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    let casts: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.msg.starts_with("executed skill"))
        .map(|e| e.frame)
        .collect();
    let pulses: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.msg == "Frostgrove Sanctuary" && e.event == "calc" && e.frame >= casts[1])
        .map(|e| e.frame)
        .collect();
    // The seventh press pulse falls in the new hold windup. Its eighth
    // pulse would fall after the replacement and must be cancelled.
    assert_eq!(
        pulses,
        [casts[0] + 48 + 6 * 117, casts[1] + 71, casts[1] + 71 + 117]
    );
}

#[test]
fn sanctuary_pulse_phase_depends_on_the_cast_and_c4_obeys_its_cooldown() {
    for (action, first) in [("skill", 48), ("skill[hold=1]", 71)] {
        let mut sim = setup(action);
        sim.chars[1].cons = 4;
        sim.set_verdant_dew(2);
        sim.run_script(&sim.cfg.program.clone()).unwrap();
        let start = sim
            .logs
            .iter()
            .find(|e| e.msg.starts_with("executed skill"))
            .unwrap()
            .frame;
        let pulses: Vec<_> = sim
            .logs
            .iter()
            .filter(|e| e.event == "calc" && e.msg == "Frostgrove Sanctuary")
            .map(|e| e.frame - start)
            .collect();
        assert_eq!(pulses, (0..8).map(|i| first + i * 117).collect::<Vec<_>>());
        let refunds: Vec<_> = sim
            .logs
            .iter()
            .filter(|e| e.event == "energy" && e.logs["source"] == "lauma-c4")
            .map(|e| (e.frame - start, e.logs["rec'd"].as_f64().unwrap()))
            .collect();
        assert_eq!(
            refunds,
            [(pulses[0], 4.0), (pulses[3], 4.0), (pulses[6], 4.0)]
        );
    }
}

#[test]
fn a4_scales_with_current_mastery_and_caps_at_eight_hundred() {
    let mut sim = setup("skill");
    for (em, expected) in [(0.0, 0.0), (400.0, 0.16), (800.0, 0.32), (1200.0, 0.32)] {
        sim.chars[1].base_stats[EM] = em;
        for attack_tag in [tag::ELEMENTAL_ART, tag::ELEMENTAL_ART_HOLD, tag::NORMAL] {
            let mut hit = AttackEvent::new_blank();
            hit.info = AttackInfo::new(1, "test", attack_tag, Element::Dendro);
            sim.apply_attack_mods(1, &mut hit, sim.enemies[0].key, true);
            let bonus = if attack_tag == tag::NORMAL {
                0.0
            } else {
                expected
            };
            assert!((hit.snapshot.stats[DMG_P] - bonus).abs() < 1e-9);
        }
    }
}

#[test]
fn skill_shreds_on_contact_and_refreshes_only_on_enemies_hit() {
    for (action, segments) in [("skill", 1), ("skill[hold=1]", 2)] {
        let mut sim = setup(action);
        sim.set_verdant_dew(2);
        sim.add_task(
            Box::new(|s| assert_eq!(s.enemy_resist(0, Element::Dendro), 0.1)),
            10,
        );
        let program = sim.cfg.program.clone();
        sim.run_script(&program).unwrap();
        let hits: Vec<_> = sim.logs.iter().filter(|e| e.event == "calc").collect();
        assert_eq!(
            hits.iter().filter(|e| e.msg.starts_with("Hymn")).count(),
            segments
        );
        assert!(hits.iter().any(|e| e.msg == "Frostgrove Sanctuary"));
        for hit in &hits {
            // Level 9 reduces 10% base RES by 22.5%, including the initial hit.
            assert_eq!(hit.logs["res"], -0.125, "{action} at {}", hit.frame);
        }
        sim.f = hits.last().unwrap().frame + 599;
        for element in [Element::Dendro, Element::Hydro] {
            assert_eq!(sim.enemy_resist(0, element), -0.125);
            assert_eq!(sim.enemy_resist(1, element), 0.1);
        }
        sim.f += 1;
        for element in [Element::Dendro, Element::Hydro] {
            assert_eq!(sim.enemy_resist(0, element), 0.1);
        }
    }
}
