use axis_core::combat::{mod_key, tag, AttackInfo};
use axis_core::geometry::AttackPattern;
use axis_gcsl::attr::Element;
use axis_kits::build_sim;

const PARTY: &str = r#"options iteration=1 duration=5;
target lvl=110 hydro=0.1 geo=0.1 pos=0,0 radius=0.75;
barbara char lvl=90/90 cons=0 talent=1,1,1;
barbara add weapon="apprenticesnotes" refine=1 lvl=1/20;
zibai char lvl=90/90 cons=0 talent=1,9,9;
zibai add weapon="dullblade" refine=1 lvl=1/20;
linnea char lvl=90/90 cons=0 talent=1,9,9;
linnea add weapon="huntersbow" refine=1 lvl=1/20;
illuga char lvl=80/90 cons=2 talent=1,1,9;
illuga add weapon="whitetassel" refine=1 lvl=70/70;
active barbara;
wait(180);"#;

fn party() -> axis_core::sim::Sim {
    build_sim(
        axis_gcsl::parse(PARTY).unwrap(),
        PARTY.into(),
        1,
        true,
        true,
    )
    .unwrap()
}

// Each Hydro hit supplies two Geo reactions. Queue real attacks so aura
// consumption, the reaction counter and the Harmony cooldown all participate.
fn harmonies(contacts: &[(i32, usize)]) -> Vec<(i32, i32)> {
    let mut sim = party();
    let start = sim.f;
    for &(delay, actor) in contacts {
        let element = if actor == 0 {
            Element::Hydro
        } else {
            Element::Geo
        };
        let mut hit = AttackInfo::new(actor, "contact", tag::ELEMENTAL_ART, element);
        hit.durability = 25.0;
        hit.mult = 1.0;
        let target = AttackPattern::single_target(sim.enemies[0].key);
        sim.queue_attack(hit, target, 0, delay, vec![]);
    }
    while sim.f < start + contacts.last().unwrap().0 {
        sim.f += 1;
        sim.core_tick();
    }
    sim.logs
        .iter()
        .filter(|e| e.msg == "Moondrift Harmony triggered")
        .map(|e| (e.frame - start, e.char_index))
        .collect()
}

#[test]
fn geo_before_hydro_does_not_advance_the_harmony_counter() {
    for (pulse, expected) in [(4, (5, 1)), (6, (7, 2))] {
        let contacts = [(1, 0), (2, 1), (3, 2), (pulse, 0), (5, 1), (7, 2)];
        assert_eq!(harmonies(&contacts), [expected]);
    }
}

#[test]
fn an_extra_reaction_changes_which_of_two_simultaneous_contacts_can_trigger_harmony() {
    for (first, second) in [(2, 3), (3, 2)] {
        let mut contacts = vec![
            (1, 0),
            (2, 1),
            (3, 2),
            (4, 0),
            (7, 1),
            (50, 0),
            (51, first),
            (51, second),
            (100, 0),
            (101, 1),
        ];
        // The pair contributes reactions four and five. Neither owns the next volley.
        assert_eq!(harmonies(&contacts), [(7, 1), (101, 1)]);

        // With an extra application, the pair straddles the sixth reaction.
        // The contact at frame 7 still counts during the first volley's cooldown.
        contacts.insert(4, (5, 1));
        assert_eq!(harmonies(&contacts), [(5, 1), (51, second as i32)]);
    }
}

#[test]
fn third_geo_application_owns_all_three_moondrift_impacts_after_flight() {
    // Swapping the first two applications must not change the owner.
    for actors in [[3, 2, 1], [2, 3, 1], [1, 3, 2]] {
        let mut sim = party();
        sim.set_aura_durability(0, mod_key::HYDRO, 50.0, 0);
        for actor in actors {
            sim.f += 1;
            sim.core_tick();
            let mut atk = AttackInfo::new(actor, "Geo hit", tag::ELEMENTAL_ART, Element::Geo);
            atk.durability = 25.0;
            atk.mult = 1.0;
            let target = AttackPattern::single_target(sim.enemies[0].key);
            sim.queue_attack(atk, target, 0, 0, vec![]);
        }
        let trigger = sim.f;
        for _ in 0..60 {
            sim.f += 1;
            sim.core_tick();
        }
        let contributions: Vec<_> = sim
            .logs
            .iter()
            .filter(|e| e.msg.starts_with("lunarcrystallize contributor "))
            .collect();
        assert_eq!(contributions.len(), 12);
        for part in contributions {
            assert_eq!(
                part.logs["contrib_map"],
                serde_json::json!([true, true, true, true])
            );
            assert_eq!(part.logs["trigger"], actors[2]);
            assert_eq!(part.logs["credit"], actors[2]);
            assert_eq!(part.logs["snapshot_frame"], part.frame - 12);
        }
        let impacts: Vec<_> = sim
            .logs
            .iter()
            .filter(|e| e.event == "damage" && e.msg == "lunarcrystallize")
            .map(|e| (e.frame - trigger, e.char_index))
            .collect();
        assert_eq!(impacts, [25, 37, 49].map(|f| (f, actors[2] as i32)));
    }
}

#[test]
fn moondrift_keeps_each_contributors_launch_bonuses_in_flight() {
    use axis_core::combat::SpecialReaction;
    let config = r#"options iteration=1 duration=5;
target lvl=110 pos=0,0 radius=0.75;
barbara char lvl=90/90 cons=0 talent=1,1,1;
barbara add weapon="apprenticesnotes" refine=1 lvl=1/20;
ningguang char lvl=90/90 cons=0 talent=1,1,1;
ningguang add weapon="apprenticesnotes" refine=1 lvl=1/20;
active barbara;
wait(180);"#;
    let mut sim = build_sim(
        axis_gcsl::parse(config).unwrap(),
        config.into(),
        1,
        true,
        true,
    )
    .unwrap();
    let start = sim.f;
    sim.add_react_bonus_mod(
        0,
        "expiring",
        20,
        false,
        Box::new(|_, _, ai| {
            assert_eq!(ai.actor_index, 0);
            0.1
        }),
    );
    sim.queue_lunar_crystallize(
        SpecialReaction {
            target: 0,
            trigger: 1,
            credit: 1,
            contributors: [true, true, false, false],
        },
        &[13, 25, 37],
        12,
    );
    for t in 1..=50 {
        sim.f += 1;
        if t == 20 {
            sim.add_react_bonus_mod(
                1,
                "new",
                -1,
                false,
                Box::new(|_, _, ai| {
                    assert_eq!(ai.actor_index, 1);
                    0.3
                }),
            );
        }
        sim.core_tick();
    }
    for (actor, key, expected) in [(0, "expiring", [0.1, 0., 0.]), (1, "new", [0., 0.3, 0.3])] {
        let mut parts = sim.logs.iter().filter(|p| {
            p.char_index == actor && p.msg.starts_with("lunarcrystallize contributor ")
        });
        for (frame, bonus) in [25, 37, 49].into_iter().zip(expected) {
            let part = parts.next().unwrap();
            assert_eq!(part.frame - start, frame);
            assert_eq!(part.logs["react_bonus"], bonus);
            assert_eq!(
                part.logs["reaction_mods"][key].as_f64().unwrap_or(0.),
                bonus
            );
        }
        assert!(parts.next().is_none());
    }
}
