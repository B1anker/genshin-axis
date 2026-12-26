use axis_core::Sim;
use axis_gcsl::attr::Action;
use axis_kits::build_sim;

fn solo(actor: &str, weapon: &str, actions: &str, seed: i64) -> Sim {
    let source = format!(
        r#"options iteration=1 duration=6;
target lvl=100 pos=0,0 radius=0.75;
{actor} char lvl=90/90 cons=0 talent=1,1,1;
{actor} add weapon="{weapon}" refine=1 lvl=1/20;
active {actor};
{actions}
wait(400);"#
    );
    build_sim(axis_gcsl::parse(&source).unwrap(), source, seed, true, true).unwrap()
}

#[test]
fn first_salon_launches_do_not_reroll_the_next_attack_delay() {
    // Each member samples its initial phase at summon. Between the bubble
    // and the first projectile's impact no other attack needs a crit roll.
    for seed in 1..=8 {
        let mut sim = solo("furina", "dullblade", "", seed);
        sim.exec_action(Action::Skill, "furina", &Default::default())
            .unwrap();
        let mut drains = 0;
        for _ in 0..100 {
            let cursor = sim.rng.clone().uint64();
            let start = sim.logs.len();
            sim.f += 1;
            sim.core_tick();
            for event in &sim.logs[start..] {
                if event.event == "hurt" && event.msg == "Salon Solitaire" {
                    assert_eq!(
                        sim.rng.clone().uint64(),
                        cursor,
                        "seed {seed}, frame {}",
                        sim.f
                    );
                    drains += 1;
                }
            }
            if drains == 3 {
                break;
            }
        }
        assert_eq!(drains, 3);
    }
}

fn combo_gap(actor: &str, weapon: &str, stage: usize, waits: &str) -> i32 {
    let actions = format!("{actor} attack:{stage}; {waits} {actor} attack;");
    let mut sim = solo(actor, weapon, &actions, 1);
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    let starts: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.msg == "executed attack")
        .map(|e| e.frame)
        .collect();
    assert_eq!(starts.len(), stage + 1);
    starts[stage] - starts[stage - 1]
}

#[test]
fn waits_start_at_queue_open_but_followups_still_respect_the_animation_lock() {
    // Columbina can swap before N2 lands, but continuing into N3 still
    // requires 20 frames. Consecutive waits should compose.
    let n2 = |wait| combo_gap("columbina", "apprenticesnotes", 2, wait);
    assert_eq!(n2(""), 20);
    assert_eq!(n2("wait(5);"), 20);
    assert_eq!(n2("wait(18);"), 10 + 18);
    assert_eq!(n2("wait(8); wait(10);"), 10 + 18);

    // Skirk can queue a skill at the first N3 slash. Waiting between
    // slashes does not put the follow-up normal on the skill cancel window.
    let n3 = |wait| combo_gap("skirk", "dullblade", 3, wait);
    assert_eq!(n3("wait(18);"), n3(""));
    assert_eq!(n3("wait(36);"), 6 + 36);
}

#[test]
fn queued_impacts_at_one_deadline_resolve_in_registration_order() {
    let mut sim = solo("vodyanitsa", "apprenticesnotes", "vodyanitsa skill;", 1);
    // The opening skill winds up for 34 frames, then its first horn
    // takes 190 frames. Register an observer on each side of launch.
    let impact = 1 + 34 + 190;
    let launch = impact - 14;
    for (registration, expected) in [(launch - 1, 0), (launch + 1, 1)] {
        sim.add_task(
            Box::new(move |s| {
                s.add_task(
                    Box::new(move |s| {
                        let count = s
                            .logs
                            .iter()
                            .filter(|e| {
                                e.frame == impact
                                    && e.event == "damage"
                                    && e.msg == "Horn of Spring's Call"
                            })
                            .count();
                        assert_eq!(count, expected);
                        s.add_var(0, "observations", 1.0);
                    }),
                    impact - s.f,
                );
            }),
            registration,
        );
    }
    sim.run_script(&sim.cfg.program.clone()).unwrap();
    assert_eq!(sim.ivar(0, "observations"), 2);
}
