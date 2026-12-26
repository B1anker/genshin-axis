use axis_core::combat::{mod_key, tag, AttackInfo};
use axis_core::events::Event;
use axis_core::Sim;
use axis_gcsl::attr::Element;
use axis_kits::build_sim;

fn setup(cons: u8) -> Sim {
    setup_with_opening(cons, "")
}

fn setup_with_opening(cons: u8, opening: &str) -> Sim {
    let config = format!(
        r#"options iteration=1 duration=22 workers=1;
target lvl=110 resist=0.1 pos=0,0 radius=0.75;
columbina char lvl=90/90 cons={cons} talent=1,9,9;
columbina add weapon="magicguide" refine=1 lvl=90/90;
active columbina;
{opening}
columbina skill;
wait(1500);"#
    );
    build_sim(axis_gcsl::parse(&config).unwrap(), config, 1, true, true).unwrap()
}

#[test]
fn first_particle_uses_ripple_hit_time_and_respects_script_delay() {
    for (opening, delay) in [("", 64), (r#"set_particle_delay("columbina", 33);"#, 33)] {
        let mut sim = setup_with_opening(0, opening);
        sim.run_script(&sim.cfg.program.clone()).unwrap();
        let first_ripple = sim
            .logs
            .iter()
            .find(|e| e.event == "calc" && e.msg == "Skill (DoT)")
            .unwrap();
        let pickup = sim
            .logs
            .iter()
            .find(|e| e.msg == "particle" && e.logs["source"] == "columbina")
            .unwrap();
        assert_eq!(pickup.logs["produced"], first_ripple.frame);
        assert_eq!(pickup.frame, first_ripple.frame + delay);
    }
}

#[test]
fn initial_skill_hit_can_start_gravity_with_its_own_lunar_bloom() {
    let mut sim = setup(0);
    sim.set_aura_durability(0, mod_key::DENDRO, 25.0, 0);
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    let first_hit = sim
        .logs
        .iter()
        .find(|e| e.event == "calc" && e.msg == "Skill")
        .unwrap();
    assert!(sim.logs.iter().any(|e| e.frame == first_hit.frame
        && e.event == "status"
        && e.logs["key"] == "columbina-gravity"));
}

#[test]
fn c1_interference_alone_grants_a_full_window_of_gravity() {
    for (cons, expected) in [(1, 20.0), (2, 26.8)] {
        let mut sim = setup(cons);
        sim.run_script(&sim.cfg.program.clone()).unwrap();
        // With no other characters, the skill's free hit defaults to Lunar-Charged.
        let gravity = sim.var(0, "grav_0");
        assert!((gravity - expected).abs() < 1e-9, "C{cons}: {gravity}");
    }
}

#[test]
fn c2_sustained_gravity_keeps_its_phase_across_refreshes() {
    let mut sim = setup(2);
    let start = sim.f + 45;
    for delay in (45..1250).step_by(100) {
        sim.add_task(
            Box::new(|s| s.emit(Event::LunarBloom { enemy: 0, actor: 0 })),
            delay,
        );
    }
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    let offsets: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.event == "status" && e.logs["key"] == "columbina-c2" && e.frame >= start)
        .map(|e| e.frame - start)
        .collect();
    // 90 ticks per natural discharge. The first tick is at offset zero.
    assert_eq!(offsets, [261, 524, 787, 1051]);
}

#[test]
fn damage_restarting_gravity_credits_the_new_type_from_its_first_tick() {
    for (damage_tag, element, bucket) in [
        (tag::DIRECT_LUNAR_CHARGED, Element::Electro, "grav_0"),
        (tag::REACTION_LUNAR_CHARGE, Element::Electro, "grav_0"),
        (tag::DIRECT_LUNAR_BLOOM, Element::Dendro, "grav_1"),
        (tag::DIRECT_LUNAR_CRYSTALLIZE, Element::Geo, "grav_2"),
        (tag::REACTION_LUNAR_CRYSTALLIZE, Element::Geo, "grav_2"),
    ] {
        let mut sim = setup(0);
        sim.add_task(
            Box::new(|s| s.emit(Event::LunarBloom { enemy: 0, actor: 0 })),
            45,
        );
        sim.add_task(
            Box::new(|s| {
                assert!(!s.mod_active(0, "columbina-gravity"));
                assert_eq!(s.var(0, "grav_1"), 20.0);
            }),
            45 + 118,
        );
        sim.add_task(
            Box::new(move |s| {
                let mut ai = AttackInfo::new(0, "test", damage_tag, element);
                ai.flat_dmg = 1.0;
                let pattern = s.pat_circle_on_player(None, 6.0);
                s.queue_attack(ai, pattern, 0, 0, vec![]);
            }),
            200,
        );
        sim.run_script(&sim.cfg.program.clone()).unwrap();
        for key in ["grav_0", "grav_1", "grav_2"] {
            let from_reaction = if key == "grav_1" { 20.0 } else { 0.0 };
            let from_damage = if key == bucket { 20.0 } else { 0.0 };
            assert_eq!(
                sim.var(0, key),
                from_reaction + from_damage,
                "{damage_tag} {key}"
            );
        }
    }
}

#[test]
fn rainsea_shield_follows_the_active_character_without_retroactive_geo_resonance() {
    let config = r#"options iteration=1 duration=12;
target lvl=110 geo=0.1 pos=0,0 radius=0.75;
columbina char lvl=90/90 cons=2 talent=9,10,10;
columbina add weapon="magicguide" refine=1 lvl=90/90;
linnea char lvl=90/90 cons=0 talent=1,9,9;
linnea add weapon="huntersbow" refine=1 lvl=70/70;
illuga char lvl=80/90 cons=6 talent=1,1,9;
illuga add weapon="whitetassel" refine=1 lvl=70/70;
zibai char lvl=90/90 cons=2 talent=1,10,9;
zibai add weapon="dullblade" refine=1 lvl=1/20;
active columbina;
columbina skill;
wait(160);"#;
    let mut sim = build_sim(
        axis_gcsl::parse(config).unwrap(),
        config.into(),
        1,
        true,
        true,
    )
    .unwrap();
    sim.add_task(
        Box::new(|s| {
            assert!(s.player_is_shielded());
            s.swap(1);
            assert!(s.player_is_shielded());
            assert!(!s.character_is_shielded(0, 1));
        }),
        55,
    );
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    let log = |name: &str| {
        sim.logs
            .iter()
            .find(|r| r.event == "calc" && r.msg == name)
            .unwrap()
    };
    let gi = log("Gravity Interference (Lunar-Crystallize)");
    assert_eq!(gi.logs["res"], 0.1);
    assert_eq!(gi.logs["em"], log("Skill").logs["em"]);
    assert!(gi.logs["em"].as_f64().unwrap() > sim.stat(0, axis_gcsl::attr::EM));
}

#[test]
fn c1_interference_is_unconditional_but_shield_and_energy_require_ascendant_gleam() {
    for (geo, teammate, weapon, gleam) in [
        (true, "ningguang", "magicguide", false),
        (true, "zibai", "dullblade", true),
        (false, "lisa", "magicguide", false),
        (false, "flins", "whitetassel", true),
    ] {
        let config = format!(
            r#"options iteration=1 duration=3;
target lvl=110 resist=0.1 pos=0,0 radius=0.75;
columbina char lvl=90/90 cons=1 talent=9,10,10 +params=[start_energy=0];
columbina add weapon="magicguide" refine=1 lvl=90/90;
{teammate} char lvl=90/90 cons=0 talent=1,1,1;
{teammate} add weapon="{weapon}" refine=1 lvl=1/20;
active columbina;
columbina skill;
wait(180);"#
        );
        let mut sim = build_sim(axis_gcsl::parse(&config).unwrap(), config, 1, true, true).unwrap();
        assert_eq!(sim.get_moonsign_level() >= 2, gleam);
        sim.add_task(
            Box::new(move |s| {
                assert_eq!(s.player_is_shielded(), geo && gleam);
                assert_eq!(s.chars[0].energy, if !geo && gleam { 6.0 } else { 0.0 });
            }),
            80,
        );
        sim.run_script(&sim.cfg.program.clone()).unwrap();
        let kind = if geo {
            "Lunar-Crystallize"
        } else {
            "Lunar-Charged"
        };
        assert_eq!(
            sim.logs
                .iter()
                .filter(|e| e.event == "calc" && e.msg == format!("Gravity Interference ({kind})"))
                .count(),
            1
        );
    }
}

#[test]
fn bloom_interference_reads_each_impact_and_refunds_c4_once_per_volley() {
    let config = r#"options iteration=1 duration=8;
target lvl=110 resist=0.1 pos=0,0 radius=0.75;
columbina char lvl=90/90 cons=4 talent=9,10,10 +params=[start_energy=0];
columbina add weapon="magicguide" refine=1 lvl=90/90;
lauma char lvl=90/90 cons=0 talent=1,1,1;
lauma add weapon="magicguide" refine=1 lvl=90/90;
active columbina;
columbina skill;
wait(500);"#;
    let mut sim = build_sim(
        axis_gcsl::parse(config).unwrap(),
        config.into(),
        1,
        true,
        true,
    )
    .unwrap();
    sim.add_task(
        Box::new(|s| {
            assert_eq!(s.chars[0].energy, 4.0);
        }),
        90,
    );
    sim.add_task(Box::new(|s| s.swap(1)), 100);
    sim.add_task(
        Box::new(|s| {
            assert_eq!(s.chars[0].energy, 4.0);
        }),
        130,
    );
    for t in (40..410).step_by(95) {
        sim.add_task(
            Box::new(|s| s.emit(Event::LunarBloom { enemy: 0, actor: 1 })),
            t,
        );
    }
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    let hits: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.event == "calc" && e.msg == "Gravity Interference (Lunar-Bloom)")
        .collect();
    assert_eq!(hits.len(), 10);
    let activation: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.event == "status" && e.logs["key"] == "columbina-c2")
        .map(|e| e.frame)
        .collect();
    assert_eq!(activation.len(), 2);
    assert_eq!(
        hits[..5]
            .iter()
            .map(|h| h.frame - activation[0])
            .collect::<Vec<_>>(),
        [72, 77, 83, 87, 103]
    );
    assert_eq!(
        hits[5..]
            .iter()
            .map(|h| h.frame - activation[1])
            .collect::<Vec<_>>(),
        [63, 68, 74, 77, 94]
    );
    assert!(hits[..5]
        .iter()
        .all(|h| h.logs["flat_dmg"].as_f64().unwrap() > 0.0));
    assert!(hits[5..].iter().all(|h| h.logs["flat_dmg"] == 0.0));
    assert!(hits[0].logs["em"].as_f64().unwrap() > hits[2].logs["em"].as_f64().unwrap());
}

#[test]
fn normal_to_moondew_transition_outlasts_the_short_normal_animation() {
    use axis_gcsl::attr::Action;
    for (gap, expected) in [(29, 45), (40, 45), (80, 62)] {
        let mut sim = setup(0);
        sim.set_verdant_dew(1);
        sim.exec_action(Action::Attack, "columbina", &Default::default())
            .unwrap();
        for _ in 0..gap {
            sim.f += 1;
            sim.core_tick();
        }
        let cast = sim.f;
        sim.exec_action(Action::Charge, "columbina", &Default::default())
            .unwrap();
        for _ in 0..100 {
            sim.f += 1;
            sim.core_tick();
        }
        let first = sim
            .logs
            .iter()
            .find(|e| e.event == "calc" && e.msg == "Moondew Cleanse")
            .unwrap();
        assert_eq!(first.frame - cast, expected, "gap {gap}");
    }
}

#[test]
fn moondew_retains_chained_charge_windup_until_the_full_recovery_ends() {
    use axis_gcsl::attr::Action;
    for (gap, expected) in [(80, 53), (126, 53), (134, 53), (140, 62)] {
        let mut sim = setup(0);
        sim.set_verdant_dew(2);
        sim.exec_action(Action::Charge, "columbina", &Default::default())
            .unwrap();
        for _ in 0..gap {
            sim.f += 1;
            sim.core_tick();
        }
        let cast = sim.f;
        sim.exec_action(Action::Charge, "columbina", &Default::default())
            .unwrap();
        for _ in 0..100 {
            sim.f += 1;
            sim.core_tick();
        }
        let second = sim
            .logs
            .iter()
            .filter(|e| e.event == "calc" && e.msg == "Moondew Cleanse")
            .nth(3)
            .unwrap();
        assert_eq!(second.frame - cast, expected, "gap {gap}");
    }
}

#[test]
fn second_normal_can_land_after_a_swap_without_the_on_field_geo_bonus() {
    let config = r#"options iteration=1 duration=4 swap_delay=6;
target lvl=110 resist=0.1 pos=0,0 radius=0.75;
columbina char lvl=90/90 cons=1 talent=9,10,10;
columbina add weapon="apprenticesnotes" refine=1 lvl=90/90;
zibai char lvl=90/90 cons=0 talent=1,1,1;
zibai add weapon="dullblade" refine=1 lvl=1/20;
ningguang char lvl=90/90 cons=0 talent=1,1,1;
ningguang add weapon="magicguide" refine=1 lvl=90/90;
amber char lvl=80/80 cons=0 talent=1,1,1;
amber add weapon="huntersbow" refine=1 lvl=70/70;
active columbina;
columbina skill;
columbina attack:2;
zibai swap;
wait(240);"#;
    let mut sim = build_sim(
        axis_gcsl::parse(config).unwrap(),
        config.into(),
        1,
        true,
        true,
    )
    .unwrap();
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    let evt = |name: &str| {
        sim.logs
            .iter()
            .find(|x| x.msg == name && matches!(x.event, "calc" | "action"))
            .unwrap()
    };
    assert!(evt("Normal 0").frame < evt("executed swap").frame);
    assert!(evt("executed swap").frame < evt("Normal 1").frame);
    assert_eq!(evt("Normal 0").logs["bonus_dmg"], 0.15);
    assert_eq!(evt("Normal 1").logs["bonus_dmg"], 0.);
}

#[test]
fn stalled_gravity_window_restarts_without_an_old_tick_recharging_it() {
    let mut sim = setup(0);
    for delay in [45, 146, 272] {
        sim.add_task(
            Box::new(|s| s.emit(Event::LunarBloom { enemy: 0, actor: 0 })),
            delay,
        );
    }
    sim.add_task(
        Box::new(|s| {
            assert_eq!(s.var(0, "grav_1"), 39.5);
        }),
        273,
    );
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    assert_eq!(sim.var(0, "grav_1"), 59.);
}

#[test]
fn new_ripple_after_a_gap_owns_its_gravity_clock() {
    let config = r#"options iteration=1 duration=30;
target lvl=110 resist=0.1 pos=0,0 radius=0.75;
columbina char lvl=90/90 cons=0 talent=9,10,10;
columbina add weapon="apprenticesnotes" refine=1 lvl=90/90;
active columbina;
columbina skill;
wait(1530 - f());
columbina skill;
wait(400);"#;
    let mut sim = build_sim(
        axis_gcsl::parse(config).unwrap(),
        config.into(),
        1,
        true,
        true,
    )
    .unwrap();
    sim.add_task(
        Box::new(|s| s.emit(Event::LunarBloom { enemy: 0, actor: 0 })),
        1500,
    );
    sim.add_task(
        Box::new(|s| s.emit(Event::LunarBloom { enemy: 0, actor: 0 })),
        1560,
    );
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    assert_eq!(sim.var(0, "grav_2"), 0.0);
    assert_eq!(sim.var(0, "grav_1"), 20.0);
}
