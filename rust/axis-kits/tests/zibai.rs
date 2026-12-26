use axis_core::combat::{mod_key, tag, AttackInfo};
use axis_core::events::Event;
use axis_core::log::LogEvent;
use axis_core::sim::Sim;
use axis_data::talents::zibai as talents;
use axis_gcsl::attr::{Action, Element};
use axis_kits::{build_sim, common::total_def};

const N4: &str = "Normal 4 (Lunar-Crystallize)";
const STRIDE: &str = "Spirit Steed's Stride (Lunar-Crystallize)";
const BURST: &str = "Burst (Lunar-Crystallize)";

fn team(cons: i32, ascendant_gleam: bool) -> Sim {
    let teammate = if ascendant_gleam {
        r#"aino char lvl=90/90 cons=0 talent=1,1,1;
aino add weapon="wastergreatsword" refine=1 lvl=1/20;"#
    } else {
        ""
    };
    let config = format!(
        r#"options iteration=1 duration=12 workers=1;
target lvl=110 geo=0.1 physical=0.1 pos=0,0 radius=0.75;
zibai char lvl=90/90 cons={cons} talent=1,10,9;
zibai add weapon="dullblade" refine=1 lvl=1/20;
{teammate}
active zibai;
zibai attack;
zibai skill;
zibai attack:4;
"#
    );
    build_sim(axis_gcsl::parse(&config).unwrap(), config, 1, true, true).unwrap()
}

fn advance(sim: &mut Sim, frames: i32) {
    for _ in 0..frames {
        sim.f += 1;
        sim.core_tick();
    }
}

fn hit<'a>(sim: &'a Sim, name: &str) -> &'a LogEvent {
    sim.logs
        .iter()
        .rev()
        .find(|event| event.event == "calc" && event.msg == name)
        .unwrap_or_else(|| panic!("missing {name}"))
}

#[test]
fn lunar_phase_attacks_use_skill_level_including_c3_and_n4_followup() {
    for (cons, skill_index) in [(2, 9), (3, 12)] {
        let mut sim = team(cons, true);
        sim.run_script(&sim.cfg.program.clone()).unwrap();
        let mut normals = sim
            .logs
            .iter()
            .filter(|e| e.event == "calc" && e.msg.starts_with("Normal "));
        let physical = normals.next().unwrap();
        assert_eq!(physical.logs["talent"], talents::ATTACK[0][0][0]);
        for &stage in talents::SKILLATTACK {
            for hit in stage {
                assert_eq!(normals.next().unwrap().logs["talent"], hit[skill_index]);
            }
        }
        let followup = normals.next().unwrap();
        assert_eq!(followup.msg, N4);
        assert_eq!(
            followup.logs["talent"],
            talents::SKILLLASTATTACKBONUS[skill_index]
        );
        assert!(normals.next().is_none());
    }
}

#[test]
fn stride_adds_c2_to_active_a1_only_at_ascendant_gleam() {
    for (cons, gleam, wait, multiplier) in [
        (1, true, 45, 0.6),
        (2, false, 45, 0.6),
        (2, true, 45, 6.1),
        (2, true, 300, 0.0),
    ] {
        let mut sim = team(cons, gleam);
        sim.exec_action(Action::Skill, "zibai", &Default::default())
            .unwrap();
        advance(&mut sim, wait);
        sim.exec_action(Action::Skill, "zibai", &Default::default())
            .unwrap();
        advance(&mut sim, 55);
        let added = hit(&sim, STRIDE).logs["flat_dmg"].as_f64().unwrap();
        assert!((added - multiplier * total_def(&sim, 0)).abs() < 1e-8);
        assert_eq!(hit(&sim, "Spirit Steed's Stride").logs["flat_dmg"], 0.0);
    }
}

#[test]
fn last_stride_ends_infusion_but_keeps_the_party_bonus_for_two_seconds() {
    let mut sim = team(2, true);
    // Start at N4 of the last combo, with four Strides already spent.
    sim.add_status(0, "zibai-skill", 900, true);
    sim.set_var(0, "skills_used", 4.0);
    sim.set_var(0, "radiance", 70.0);
    sim.chars[0].normal_counter = 3;
    sim.exec_action(Action::Attack, "zibai", &Default::default())
        .unwrap();
    advance(&mut sim, 34);
    let direct =
        |actor, name| AttackInfo::new(actor, name, tag::DIRECT_LUNAR_CRYSTALLIZE, Element::Geo);
    let teammate = direct(1, "Lumi Heavy Overdrive Hammer");
    let shared = AttackInfo::new(
        0,
        "lunarcrystallize",
        tag::REACTION_LUNAR_CRYSTALLIZE,
        Element::Geo,
    );
    assert_eq!(sim.react_bonus(1, &teammate), 0.3);
    assert_eq!(sim.react_bonus(0, &shared), 0.3);
    let cast = sim.f;
    sim.exec_action(Action::Skill, "zibai", &Default::default())
        .unwrap();
    assert!(!sim.mod_active(0, "zibai-skill"));
    assert_eq!(sim.react_bonus(1, &teammate), 0.3);
    assert_eq!(sim.react_bonus(0, &shared), 0.3);
    assert_eq!(sim.react_bonus(0, &direct(0, BURST)), 0.3);
    for _ in 0..55 {
        advance(&mut sim, 1);
        if sim
            .logs
            .iter()
            .any(|e| e.event == "calc" && e.msg == STRIDE)
        {
            break;
        }
    }
    assert!(hit(&sim, N4).frame > cast);
    assert!(hit(&sim, STRIDE).frame > cast + 34);
    assert_eq!(hit(&sim, STRIDE).frame, sim.f);
    for name in [N4, STRIDE] {
        assert_eq!(hit(&sim, name).logs["react_bonus"], 0.3);
    }
    let remaining = cast + 119 - sim.f;
    advance(&mut sim, remaining);
    assert_eq!(sim.react_bonus(1, &teammate), 0.3);
    assert_eq!(sim.react_bonus(0, &shared), 0.3);
    let other = AttackInfo::new(1, "Bloom", tag::DIRECT_LUNAR_BLOOM, Element::Dendro);
    assert_eq!(sim.react_bonus(1, &other), 0.0);
    advance(&mut sim, 1);
    assert_eq!(sim.react_bonus(1, &teammate), 0.0);
    assert_eq!(sim.react_bonus(0, &shared), 0.0);
}

#[test]
fn last_stride_bonus_respects_constellation_and_expires_on_swap() {
    for cons in [1, 2] {
        let mut sim = team(cons, true);
        sim.add_status(0, "zibai-skill", 900, true);
        sim.set_var(0, "skills_used", 4.0);
        sim.set_var(0, "radiance", 70.0);
        sim.exec_action(Action::Skill, "zibai", &Default::default())
            .unwrap();
        advance(&mut sim, 65);
        let hit = AttackInfo::new(1, "Hammer", tag::DIRECT_LUNAR_CRYSTALLIZE, Element::Geo);
        assert_eq!(sim.react_bonus(1, &hit), if cons == 2 { 0.3 } else { 0.0 });
        sim.swap(1);
        assert_eq!(sim.react_bonus(1, &hit), 0.0);
    }
}

#[test]
fn stride_resets_lunar_radiance_after_its_own_reaction() {
    fn teammate_reaction(sim: &mut Sim) {
        sim.emit(Event::LunarCrystallize {
            enemy: 0,
            enemy_key: sim.enemies[0].key,
            actor: 1,
            abil: "Teammate".into(),
            source_frame: sim.f,
        });
    }

    for on_cooldown in [false, true] {
        let mut sim = team(2, true);
        sim.exec_action(Action::Skill, "zibai", &Default::default())
            .unwrap();
        advance(&mut sim, 45);
        if on_cooldown {
            // Even a reaction that overflows the full C1 gauge starts the cooldown.
            teammate_reaction(&mut sim);
        }
        sim.set_aura_durability(0, mod_key::HYDRO, 25.0, 1);
        sim.exec_action(Action::Skill, "zibai", &Default::default())
            .unwrap();
        assert_eq!(sim.var(0, "radiance"), 30.0);
        advance(&mut sim, 30);
        assert_eq!(hit(&sim, "Spirit Steed's Stride").frame, sim.f);
        // Five points regenerate naturally. The first hit can grant 35 only if ready.
        let first = if on_cooldown { 35.0 } else { 70.0 };
        assert_eq!(sim.var(0, "radiance"), first);
        teammate_reaction(&mut sim);
        assert_eq!(sim.var(0, "radiance"), first);
        advance(&mut sim, 12);
        assert!(hit(&sim, STRIDE).frame > hit(&sim, "Spirit Steed's Stride").frame);
        let before = sim.var(0, "radiance");
        teammate_reaction(&mut sim);
        assert_eq!(sim.var(0, "radiance"), (before + 35.0).min(100.0));
        assert!(sim.action_ready(0, Action::Skill, &Default::default()).0);
        teammate_reaction(&mut sim);
        assert_eq!(sim.var(0, "radiance"), (before + 35.0).min(100.0));
    }
}

#[test]
fn lunar_reaction_radiance_requires_ascendant_gleam() {
    for (gleam, extra) in [(false, 0.0), (true, 35.0)] {
        let mut sim = team(0, gleam);
        sim.exec_action(Action::Skill, "zibai", &Default::default())
            .unwrap();
        advance(&mut sim, 45);
        let before = sim.var(0, "radiance");
        sim.emit(Event::LunarCrystallize {
            enemy: 0,
            enemy_key: sim.enemies[0].key,
            actor: 0,
            abil: "Normal".into(),
            source_frame: sim.f,
        });
        assert_eq!(sim.var(0, "radiance"), before + extra);
    }
}

#[test]
fn fourth_normal_followup_does_not_consume_hydro_or_generate_a_second_reaction() {
    let mut sim = team(2, true);
    sim.add_status(0, "zibai-skill", 900, true);
    sim.chars[0].normal_counter = 3;
    sim.set_aura_durability(0, mod_key::HYDRO, 25.0, 1);
    sim.exec_action(Action::Attack, "zibai", &Default::default())
        .unwrap();
    advance(&mut sim, 65);
    let gap = hit(&sim, N4).frame - hit(&sim, "Normal 3").frame;
    assert!((30..=33).contains(&gap), "{gap}");
    assert!(sim.enemies[0].aura_dura(mod_key::HYDRO) > 0.0);
    let reacts = sim
        .logs
        .iter()
        .filter(|e| e.event == "damage" && e.logs["triggers"][0] == "lunarcrystallize")
        .map(|e| e.msg.as_str())
        .collect::<Vec<_>>();
    assert_eq!(reacts, ["Normal 3"]);
}

#[test]
fn burst_lunar_damage_follows_the_geo_strike() {
    let mut sim = team(2, true);
    sim.exec_action(Action::Burst, "zibai", &Default::default())
        .unwrap();
    advance(&mut sim, 100);
    assert_eq!(hit(&sim, BURST).frame - hit(&sim, "Burst").frame, 4);
}

#[test]
fn normal_can_follow_stride_before_the_dash_cancel() {
    let config = r#"options iteration=1 duration=4;
target lvl=110 geo=0.1 pos=0,0 radius=0.75;
zibai char lvl=90/90 cons=2 talent=1,10,9;
zibai add weapon="dullblade" refine=1 lvl=1/20;
active zibai;
zibai skill, skill, attack;
wait(300);"#;
    let mut sim = build_sim(
        axis_gcsl::parse(config).unwrap(),
        config.into(),
        1,
        true,
        true,
    )
    .unwrap();
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    let stride = hit(&sim, "Spirit Steed's Stride").frame;
    let lunar = hit(&sim, STRIDE).frame;
    let normal = hit(&sim, "Normal 0").frame;
    assert!(stride < lunar && lunar < normal);
    assert!(
        (21..=25).contains(&(normal - stride)),
        "stride {stride}, normal {normal}"
    );
}

#[test]
fn third_normal_distinguishes_early_cancels_from_chaining_into_the_fourth() {
    for (combo, expected, fourth_delay) in [
        ("zibai skill, attack:3, skill;", 1, None),
        ("zibai attack:3; aino swap;", 1, None),
        ("zibai skill, attack:4;", 2, Some(62)),
        ("zibai attack:4;", 2, Some(61)),
        ("zibai attack:3;", 2, None),
    ] {
        let cfg = format!(
            r#"options iteration=1 duration=7 swap_delay=6;
target lvl=110 geo=0.1 physical=0.1 pos=0,0 radius=0.75;
zibai char lvl=90/90 cons=2 talent=1,10,9;
zibai add weapon="dullblade" refine=1 lvl=1/20;
aino char lvl=90/90 cons=0 talent=1,1,1;
aino add weapon="wastergreatsword" refine=1 lvl=1/20;
active zibai;
{combo}
wait(500);"#
        );
        let mut sim = build_sim(axis_gcsl::parse(&cfg).unwrap(), cfg, 1, true, true).unwrap();
        sim.run_script(&sim.cfg.program.clone()).unwrap();
        let hits = sim
            .logs
            .iter()
            .filter(|e| e.event == "calc" && e.msg == "Normal 2")
            .map(|e| e.frame)
            .collect::<Vec<_>>();
        assert_eq!(hits.len(), expected, "{combo}");
        let fourth = sim
            .logs
            .iter()
            .find(|e| e.event == "calc" && e.msg == "Normal 3");
        assert_eq!(fourth.map(|e| e.frame - hits[0]), fourth_delay, "{combo}");
    }
}
