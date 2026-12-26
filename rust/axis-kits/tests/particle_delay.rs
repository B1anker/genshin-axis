use axis_core::combat::mod_key;
use axis_kits::build_sim;

#[test]
fn skill_flight_times_do_not_change_weapon_or_resonance_particles() {
    for (actor, weapon, flight) in [
        ("columbina", "favoniuscodex", 64),
        ("nilou", "favoniussword", 68),
    ] {
        for delay in [None, Some(33), Some(100)] {
            let opening = delay
                .map(|d| format!(r#"set_particle_delay("{actor}", {d});"#))
                .unwrap_or_default();
            let source = format!(
                r#"options iteration=1 duration=6;
target lvl=100 pos=0,0 radius=0.75;
{actor} char lvl=90/90 cons=0 talent=1,6,6;
{actor} add weapon="{weapon}" refine=5 lvl=90/90;
{actor} add stats cr=1;
keqing char lvl=90/90 cons=0 talent=1,6,6;
keqing add weapon="dullblade" refine=1 lvl=90/90;
fischl char lvl=90/90 cons=0 talent=1,6,6;
fischl add weapon="huntersbow" refine=1 lvl=90/90;
amber char lvl=90/90 cons=0 talent=1,6,6;
amber add weapon="huntersbow" refine=1 lvl=90/90;
active {actor};
{opening}
{actor} skill;
wait(400);"#
            );
            let mut sim =
                build_sim(axis_gcsl::parse(&source).unwrap(), source, 1, true, true).unwrap();
            sim.set_aura_durability(0, mod_key::ELECTRO, 25.0, 0);
            sim.run_script(&sim.cfg.program.clone()).unwrap();

            for (source, default) in [(actor, flight), ("favonius", 100), ("electro-res", 100)] {
                let particle = sim.logs.iter().find(|e| {
                    e.msg == "particle queued"
                        && e.logs["source"].as_str().unwrap().starts_with(source)
                });
                let particle = particle.unwrap_or_else(|| panic!("{actor} missing {source}"));
                assert_eq!(
                    particle.logs["delay"],
                    delay.unwrap_or(default),
                    "{actor} {source}"
                );
            }
        }
    }
}
