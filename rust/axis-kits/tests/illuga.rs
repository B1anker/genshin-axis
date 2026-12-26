use axis_core::combat::{mod_key, tag, AttackInfo};
use axis_core::geometry::AttackPattern;
use axis_core::Sim;
use axis_gcsl::attr::{Action, Element, EM};
use axis_kits::build_sim;

fn advance(sim: &mut Sim, n: i32) {
    for _ in 0..n {
        sim.f += 1;
        sim.core_tick();
    }
}

fn team(cons: u8) -> Sim {
    let config = format!(
        r#"options iteration=1 duration=30 workers=1;
target lvl=110 geo=0.1 pos=0,0 radius=0.75;
illuga char lvl=80/90 cons={cons} talent=1,1,9;
illuga add weapon="whitetassel" refine=1 lvl=70/70;
illuga add set="silkenmoonsserenade" count=4;
illuga add stats em=700;
zibai char lvl=90/90 cons=2 talent=1,10,9;
zibai add weapon="dullblade" refine=1 lvl=1/20;
active illuga;
illuga burst;"#
    );
    build_sim(axis_gcsl::parse(&config).unwrap(), config, 1, true, true).unwrap()
}

fn burst(cons: u8, wet: bool) -> Sim {
    let mut sim = team(cons);
    if wet {
        sim.set_aura_durability(0, mod_key::HYDRO, 25.0, 1);
    }
    sim.exec_action(Action::Burst, "illuga", &Default::default())
        .unwrap();
    advance(&mut sim, 54);
    sim
}

fn hit(sim: &mut Sim, actor: usize, kind: i32, element: Element) {
    let mut info = AttackInfo::new(actor, "follow-up", kind, element);
    info.mult = 1.0;
    sim.queue_attack(
        info,
        AttackPattern::single_target(sim.enemies[0].key),
        0,
        0,
        vec![],
    );
}

fn aedon(sim: &Sim) -> Vec<i32> {
    sim.logs
        .iter()
        .filter(|e| e.event == "calc" && e.msg == "Aedon C2 Hit")
        .map(|e| e.frame)
        .collect()
}

#[test]
fn tap_and_burst_refresh_serenade_on_impact_for_eight_seconds() {
    for (action, delay) in [(Action::Skill, 32), (Action::Burst, 54)] {
        let mut sim = team(6);
        sim.exec_action(action, "illuga", &Default::default())
            .unwrap();
        advance(&mut sim, delay - 1);
        let buff = "gleaming-moon-devotion-em";
        assert!(!sim.mod_active(1, buff));
        assert_eq!(sim.ivar(0, "song"), 0);
        advance(&mut sim, 1);
        assert!(sim.mod_active(1, buff));
        assert_eq!(
            sim.ivar(0, "song"),
            if action == Action::Burst { 21 } else { 0 }
        );
        advance(&mut sim, 479);
        assert!(sim.mod_active(1, buff));
        advance(&mut sim, 1);
        assert!(!sim.mod_active(1, buff));
    }
}

#[test]
fn opening_damage_precedes_new_song_but_its_moondrifts_grant_stacks_once() {
    for (wet, stacks) in [(false, 21), (true, 36)] {
        let sim = burst(2, wet);
        assert!(sim
            .logs
            .iter()
            .any(|e| e.event == "calc" && e.msg == "Shadowless Reflection"));
        assert_eq!(sim.ivar(0, "song"), stacks);
        assert_eq!(sim.ivar(0, "song_extra"), 36 - stacks);
        assert_eq!(sim.ivar(0, "c2_quill"), 0);
    }
}

#[test]
fn every_seventh_on_field_geo_hit_schedules_one_aedon_even_on_last_stack() {
    let mut sim = burst(2, false);
    sim.active = 1;
    hit(&mut sim, 0, tag::ELEMENTAL_ART, Element::Geo);
    hit(&mut sim, 1, tag::NORMAL, Element::Physical);
    for cycle in 1..=3 {
        for _ in 0..6 {
            hit(&mut sim, 1, tag::NORMAL, Element::Geo);
        }
        assert_eq!(sim.ivar(0, "c2_quill"), 6);
        assert_eq!(sim.ivar(0, "song"), 22 - 7 * cycle);
        hit(&mut sim, 1, tag::DIRECT_LUNAR_CRYSTALLIZE, Element::Geo);
        assert_eq!(sim.ivar(0, "c2_quill"), 0);
        advance(&mut sim, 24);
        assert_eq!(aedon(&sim).len(), cycle as usize - 1);
        advance(&mut sim, 1);
        assert_eq!(aedon(&sim).last(), Some(&sim.f));
    }
    assert_eq!(sim.ivar(0, "song"), 0);
    assert_eq!(aedon(&sim).len(), 3);
}

#[test]
fn aedon_reapplies_silken_moon_before_the_next_stride() {
    for cons in [1, 2] {
        let mut sim = burst(cons, false);
        sim.active = 1;
        advance(&mut sim, 490);
        assert!(!sim.mod_active(1, "gleaming-moon-devotion-em"));
        for _ in 0..7 {
            hit(&mut sim, 1, tag::ELEMENTAL_ART, Element::Geo);
        }
        sim.set_aura_durability(0, mod_key::HYDRO, 25.0, 1);
        advance(&mut sim, 46);
        assert_eq!(sim.mod_active(1, "gleaming-moon-devotion-em"), cons == 2);
        // Aedon creates three Moondrifts on the Wet target, granting 15 extra stacks.
        assert_eq!(sim.ivar(0, "song"), if cons == 2 { 29 } else { 14 });
        assert_eq!(
            sim.logs
                .iter()
                .filter(|e| e.event == "damage"
                    && e.msg == "Aedon C2 Hit"
                    && e.logs["triggers"][0] == "lunarcrystallize")
                .count(),
            usize::from(cons == 2)
        );
    }
}

#[test]
fn aedon_snapshots_its_scaling_on_summon_and_checks_song_on_impact() {
    // The set expires at +480. Compare triggering before and after expiry,
    // then swapping Illuga in or keeping him off field during the flight.
    for (elapsed, swap_in) in [(455, false), (480, false), (470, true)] {
        let mut sim = burst(2, false);
        sim.active = 1;
        advance(&mut sim, elapsed);
        let launch = sim.f;
        let em = sim.stat(0, EM);
        let def = sim.char_total_def(0);
        for _ in 0..7 {
            hit(&mut sim, 1, tag::NORMAL, Element::Geo);
        }
        advance(&mut sim, 24);
        assert_eq!(sim.ivar(0, "song"), 14);
        assert_eq!(sim.ivar(0, "c2_quill"), 0);
        if swap_in {
            sim.active = 0;
        }
        advance(&mut sim, 1);
        assert_eq!(sim.ivar(0, "song"), 14 - i32::from(swap_in));
        assert_eq!(sim.ivar(0, "c2_quill"), i32::from(swap_in));

        let log = sim
            .logs
            .iter()
            .find(|e| e.event == "calc" && e.msg == "Aedon C2 Hit")
            .unwrap();
        assert_eq!(log.frame, launch + 25);
        assert_eq!(log.logs["src_frame"], launch);
        assert_eq!(log.logs["em"], em);
        let parts = log.logs["flat_sources"].as_array().unwrap();
        assert_eq!(parts.len(), 2 + usize::from(swap_in));
        assert_eq!(parts[0]["stat"], "em");
        assert_eq!(parts[0]["amount"], 4.0 * em);
        assert_eq!(parts[1]["stat"], "def");
        assert_eq!(parts[1]["amount"], 2.0 * def);
        if swap_in {
            assert_eq!(parts[2]["key"], "illuga-burst-song");
            assert_eq!(parts[2]["value"], em - 120.0);
        }
        let total: f64 = parts.iter().map(|p| p["amount"].as_f64().unwrap()).sum();
        assert_eq!(log.logs["flat_dmg"], total);
    }
}
