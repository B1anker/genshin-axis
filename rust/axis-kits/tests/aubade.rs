use axis_core::combat::{tag, AttackInfo};
use axis_gcsl::attr::Element;
use axis_kits::build_sim;

#[test]
fn four_piece_keeps_the_last_full_frame_and_restarts_after_each_swap() {
    for (ally, weapon, bonus) in [
        ("nilou", "dullblade", 0.2),
        ("aino", "wastergreatsword", 0.6),
    ] {
        let config = format!(
            r#"options iteration=1 duration=20;
target lvl=100 pos=0,0 radius=0.75;
columbina char lvl=90/90 cons=0 talent=1,9,9;
columbina add weapon="magicguide" refine=1 lvl=90/90;
columbina add set="aubadeofmorningstarandmoon" count=4;
{ally} char lvl=90/90 cons=0 talent=1,1,1;
{ally} add weapon="{weapon}" refine=1 lvl=1/20;
active {ally};
wait(1);"#
        );
        let mut sim = build_sim(axis_gcsl::parse(&config).unwrap(), config, 1, true, true).unwrap();
        let hit = AttackInfo::new(0, "Interference", tag::DIRECT_LUNAR_BLOOM, Element::Dendro);
        let off_field = sim.react_bonus(0, &hit);
        for _ in 0..2 {
            sim.f += 60;
            sim.swap(0);
            for elapsed in 0..=181 {
                if elapsed > 0 {
                    sim.f += 1;
                    sim.core_tick();
                }
                let expected = if elapsed <= 180 {
                    off_field
                } else {
                    off_field - bonus
                };
                assert!(
                    (sim.react_bonus(0, &hit) - expected).abs() < 1e-9,
                    "frame {elapsed}"
                );
            }
            sim.swap(1);
            assert_eq!(sim.react_bonus(0, &hit), off_field);
        }
    }
}
