use axis_kits::api::run_mode;

const INAZUMA_CHARACTERS: &[(&str, &str)] = &[
    ("aratakiitto", "wastergreatsword"),
    ("chiori", "dullblade"),
    ("gorou", "huntersbow"),
    ("kaedeharakazuha", "dullblade"),
    ("kamisatoayaka", "dullblade"),
    ("kamisatoayato", "dullblade"),
    ("kirara", "dullblade"),
    ("kujousara", "huntersbow"),
    ("kukishinobu", "dullblade"),
    ("raidenshogun", "engulfinglightning"),
    ("sangonomiyakokomi", "magicguide"),
    ("sayu", "wastergreatsword"),
    ("shikanoinheizou", "magicguide"),
    ("thoma", "thecatch"),
    ("yaemiko", "magicguide"),
    ("yoimiya", "huntersbow"),
    ("yumemizukimizuki", "magicguide"),
];

fn config(key: &str, weapon: &str) -> String {
    format!(
        r#"options iteration=1 duration=30 workers=1 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;
{key} char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
{key} add weapon="{weapon}" refine=1 lvl=90/90;
{key} add stats hp=4780 atk=311 cr=0.2 cd=0.5 em=100;
active {key};
{key} skill;
{key} burst;
while 1 {{ {key} attack; }}
"#
    )
}

#[test]
fn every_inazuma_character_builds_and_executes_skill_burst_and_attacks() {
    for &(key, weapon) in INAZUMA_CHARACTERS {
        let config = config(key, weapon);
        let panel =
            run_mode("panel", &config, 1).unwrap_or_else(|e| panic!("{key} panel failed: {e}"));
        let panel: serde_json::Value = serde_json::from_str(&panel).unwrap();
        assert_eq!(panel["character_details"][0]["name"], key);

        let replay =
            run_mode("replay", &config, 1).unwrap_or_else(|e| panic!("{key} replay failed: {e}"));
        let replay: serde_json::Value = serde_json::from_str(&replay).unwrap();
        assert!(
            replay["total_damage"].as_f64().unwrap_or(0.0) > 0.0,
            "{key} did not deal damage: {replay}"
        );
        let logs = replay["logs"].as_array().unwrap();
        for action in ["skill", "burst", "attack"] {
            assert!(
                logs.iter().any(|log| log["logs"]["action"] == action),
                "{key} did not execute {action}"
            );
        }
    }
}
