use axis_kits::api::{run, Mode};
use serde_json::Value;

fn batch(workers: usize) -> Value {
    let config = format!(
        "options iteration=8 duration=5 workers={workers};
         target lvl=90 resist=0.1;
         bennett char lvl=90/90 cons=0 talent=9,9,9;
         bennett add weapon=\"favoniussword\" refine=1 lvl=90/90;
         bennett add stats random rarity=5 sand=er goblet=pyro% circlet=cr;
         xingqiu char lvl=90/90 cons=0 talent=9,9,9;
         xingqiu add weapon=\"favoniussword\" refine=1 lvl=90/90;
         xingqiu add stats hp=4780 cr=0.5;
         active bennett;
         bennett attack;
         xingqiu attack;"
    );
    run(Mode::Batch, &config, 1).unwrap()
}

/// Each seed rolls its own substats and may end on another character, so the reported team must not
/// depend on which one ran last.
#[test]
fn batch_describes_the_first_seed_whatever_the_worker_count() {
    let (one, four) = (batch(1), batch(4));
    assert_eq!(one["character_details"], four["character_details"]);
    assert_eq!(one["statistics"], four["statistics"]);
    assert_eq!(one["sample_seed"], "1");
    for out in [one, four] {
        assert_eq!(out["initial_character"], "bennett");
    }
}
