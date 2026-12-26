use axis_core::combat::mod_key;
use axis_kits::build_sim;

#[test]
fn ordinary_cores_can_still_react_in_the_sixth_second() {
    for (actor, reaction) in [("kukishinobu", "hyperbloom"), ("bennett", "burgeon")] {
        for (swap_at, expected) in [(360, reaction), (420, "bloom")] {
            let source = format!(
                r#"options iteration=1 duration=10 swap_delay=6;
target lvl=110 pos=0,0 radius=0.75;
nilou char lvl=90/90 cons=0 talent=1,6,6;
nilou add weapon="dullblade" refine=1 lvl=90/90;
{actor} char lvl=90/90 cons=0 talent=1,6,6;
{actor} add weapon="dullblade" refine=1 lvl=90/90;
active nilou;
nilou skill;
wait({swap_at} - f());
{actor} skill;
wait(600);"#
            );
            let mut sim =
                build_sim(axis_gcsl::parse(&source).unwrap(), source, 1, true, true).unwrap();
            sim.set_aura_durability(0, mod_key::DENDRO, 25.0, 0);
            sim.run_script(&sim.cfg.program.clone()).unwrap();

            let spawned = sim
                .logs
                .iter()
                .find(|e| e.msg == "dendro core spawned")
                .unwrap();
            let hit = sim
                .logs
                .iter()
                .find(|e| e.event == "damage" && e.char_index == 1)
                .unwrap();
            let age = hit.frame - spawned.frame;
            assert!(age > 300);
            assert_eq!(age < 360, expected == reaction);
            let damage: Vec<_> = sim
                .logs
                .iter()
                .filter(|e| e.event == "damage")
                .map(|e| e.msg.as_str())
                .filter(|msg| matches!(*msg, "bloom" | "hyperbloom" | "burgeon"))
                .collect();
            assert_eq!(damage, [expected], "{actor}, core age {age}");
        }
    }
}

#[test]
fn nilou_shortens_only_cores_created_after_her_dance() {
    let source = r#"options iteration=1 duration=10 swap_delay=6;
target lvl=110 pos=0,0 radius=0.75;
nahida char lvl=90/90 cons=0 talent=1,10,9;
nahida add weapon="magicguide" refine=1 lvl=90/90;
nilou char lvl=90/90 cons=0 talent=1,6,6;
nilou add weapon="dullblade" refine=1 lvl=90/90;
active nahida;
nahida skill;
nilou skill;
nilou skill;
nilou skill;
nilou skill;
wait(700);
"#;
    let cfg = axis_gcsl::parse(source).unwrap();
    let mut sim = build_sim(cfg, source.into(), 1, true, true).unwrap();
    let program = sim.cfg.program.clone();
    sim.run_script(&program).unwrap();

    let cores: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.msg == "dendro core spawned")
        .collect();
    assert!(cores.len() >= 3);
    // The opening hit creates an ordinary core. Completing the dance enables
    // Bountiful Cores without converting the one already on the field.
    let mut expected = Vec::new();
    for (i, core) in cores.iter().enumerate() {
        let expiry = core.frame + if i == 0 { 360 } else { 21 };
        assert_eq!(core.logs["expiry"], expiry);
        if expiry + 1 < sim.f {
            expected.push(expiry + 1);
        }
    }
    expected.sort_unstable();
    let hits: Vec<_> = sim
        .logs
        .iter()
        .filter(|e| e.event == "damage" && e.msg == "bloom")
        .map(|e| e.frame)
        .collect();
    assert!(hits.contains(&(cores[0].frame + 361)));
    assert_eq!(hits, expected);
}
