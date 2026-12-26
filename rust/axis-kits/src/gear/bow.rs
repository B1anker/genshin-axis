//! Bow passives (Go `internal/weapons/bow`).
use super::common::*;
use super::dsl::*;

/// Attach the passive of `key`; false when the bow is unknown.
pub fn init(s: &mut Sim, g: G, key: &str) -> bool {
    let G { i, r, ri, .. } = g;
    match key {
        "huntersbow" | "seasonedhuntersbow" => {}
        "alleyhunter" => alley_hunter(s, g),
        "amosbow" => {
            let (flat, per) = (0.09 + 0.03 * r, 0.06 + 0.02 * r);
            atk_fn(s, i, "amos", -1, move |s, ai, _| {
                if !NACA.contains(&ai.attack_tag) {
                    return None;
                }
                let travel = (s.f - ai.snapshot_frame) as f64 / 60.0;
                let n = ((travel / 0.1) as i32).min(5);
                Some(sv(&[(DMG_P, flat + per * n as f64)]))
            });
        }
        "aquasimulacra" => {
            stat(s, i, "aquasimulacra-hp", -1, &[(HPP, 0.12 + r * 0.04)]);
            fn check(s: &mut Sim, g: G) {
                let pat = s.pat_circle_on_player(None, 8.0);
                if !s.enemies_within_area(&pat).is_empty() {
                    let dmg = sv(&[(DMG_P, 0.15 + g.r * 0.05)]);
                    atk_fn(s, g.i, "aquasimulacra-dmg", 72, move |_, _, _| Some(dmg));
                }
                later(s, g.i, 30, move |s| check(s, g));
            }
            later(s, i, 30, move |s| check(s, g));
        }
        "astralvulturescrimsonplumage" => {
            const KINDS: &[&str] =
                &["swirl-hydro", "swirl-cryo", "swirl-electro", "swirl-pyro", "stellar-swirl"];
            on_react(s, KINDS, &g.key("astralvulturescrimsonplumage"), move |s, e| {
                if e.actor == i && g.active(s) {
                    stat(s, i, "astralvulturescrimsonplumage-atkp", 12 * 60, &[(ATKP, 0.06 * r + 0.18)]);
                }
            });
            on_init(s, g, move |s| {
                let different = count(s, |c| c.element != g.el);
                if different == 0 {
                    return;
                }
                let dmg = (0.025 * r + 0.075) * if different >= 2 { 2.4 } else { 1.0 };
                atk_fn(s, i, "astralvulturescrimsonplumage-dmg", -1, move |_, ai, _| match ai.attack_tag {
                    tag::EXTRA => Some(sv(&[(DMG_P, dmg * 2.0)])),
                    tag::ELEMENTAL_BURST => Some(sv(&[(DMG_P, dmg)])),
                    _ => None,
                });
            });
        }
        "blackcliffwarbow" => blackcliff(s, g),
        "breezebornerefrain" => {
            const TAGS: &[i32] =
                &[tag::DIRECT_STELLAR_CONDUCT, tag::DIRECT_STELLAR_SWIRL, tag::REACTION_STELLAR_SWIRL];
            stat(s, i, "breezeborne-refrain-er", -1, &[(ER, 0.15 + r * 0.05)]);
            on_init(s, g, move |s| {
                for c in 0..s.chars.len() {
                    react(s, c, "breezeborne-stellar", -1, move |s, ai| {
                        if on(s, i, "thus-lied-the-viper") && TAGS.contains(&ai.attack_tag) {
                            0.18 + 0.06 * r
                        } else {
                            0.0
                        }
                    });
                }
            });
            let n = var(0);
            on_hit(s, g, &g.key("breezeborne-refrain-on-hit"), move |s, _, ae| {
                if !ART_BURST.contains(&ae.info.attack_tag) || on(s, i, "thus-lied-the-viper") {
                    return;
                }
                if !icd(s, i, "breezeborne-icd", 2) {
                    return;
                }
                n.set(n.get() + 1);
                if n.get() >= 3 {
                    n.set(0);
                    st(s, i, "thus-lied-the-viper", 12 * 60);
                }
            });
        }
        "chainbreaker" => on_init(s, g, move |s| {
            let n = count(s, |c| c.element != g.el || c.zone == "ASSOC_TYPE_NATLAN");
            stat(s, i, "chain-breaker-atk", -1, &[(ATKP, (0.036 + r * 0.012) * n as f64)]);
            if n >= 3 {
                stat(s, i, "chain-breaker-em", -1, &[(EM, 18.0 + r * 6.0)]);
            }
        }),
        "cloudforged" => {
            let n = var(0);
            on_energy(s, &g.key("cloudforged"), move |s, c, amount, _| {
                if c == i && amount < 0.0 {
                    let k = stack(s, i, "cloudforged-em", &n, 2);
                    stat(s, i, "cloudforged-em", 18 * 60, &[(EM, (30.0 + 10.0 * r) * k as f64)]);
                }
            });
        }
        "compoundbow" => {
            let n = var(0);
            on_field_dmg(s, g, &g.key("compoundbow"), move |s, h| {
                if !h.is(NACA) || !icd(s, i, "compoundbow-icd", 18) {
                    return;
                }
                let k = stack(s, i, "compoundbow-stacks", &n, 4) as f64;
                st(s, i, "compoundbow-stacks", 360);
                stat(s, i, "compoundbow", 360, &[(ATKP, (0.03 + r * 0.01) * k), (ATK_SPD, (0.009 + r * 0.003) * k)]);
            });
        }
        "covenantoffrostandsnow" => on_own(s, g, EV_SKILL, &g.key("covenant-of-frost-and-snow"), move |s| {
            stat(s, i, "covenant-of-frost-and-snow-em", 12 * 60, &[(EM, 90.0 + r * 30.0)]);
        }),
        "thedaybreakchronicles" => daybreak(s, g),
        "elegyfortheend" => {
            stat(s, i, "elegy-em", -1, &[(EM, 45.0 + r * 15.0)]);
            let n = var(0);
            on_dmg(s, g, &g.key("elegy"), move |s, h| {
                if !h.is(ART_BURST) || on(s, i, "elegy-cd") || !icd(s, i, "elegy-sigil-icd", 12) {
                    return;
                }
                n.set(n.get() + 1);
                if n.get() == 4 {
                    n.set(0);
                    st(s, i, "elegy-cd", 20 * 60);
                    for c in 0..s.chars.len() {
                        stat(s, c, "elegy-proc", 720, &[(EM, 75.0 + r * 25.0)]);
                        stat(s, c, MILLENNIAL_ATK, 720, &[(ATKP, 0.15 + r * 0.05)]);
                    }
                }
            });
        }
        "endoftheline" => {
            let n = var(0);
            let reset = n.clone();
            on_own(s, g, EV_SKILL, &g.key("endoftheline-effect"), move |s| {
                if on(s, i, "endoftheline-effect-icd") {
                    return;
                }
                st(s, i, "endoftheline-effect", 15 * 60);
                st(s, i, "endoftheline-effect-icd", 12 * 60);
                if on(s, i, "endoftheline-dmg-icd") {
                    s.delete_mod(i, "endoftheline-dmg-icd");
                }
                reset.set(0);
            });
            on_field_dmg(s, g, &g.key("endoftheline-dmg"), move |s, h| {
                if !on(s, i, "endoftheline-effect") || on(s, i, "endoftheline-dmg-icd") {
                    return;
                }
                hit_enemy(s, proc(g, "End of the Line Proc", 0.6 + r * 0.2), h.enemy, 2.5, 1);
                n.set(n.get() + 1);
                if n.get() == 3 {
                    s.delete_mod(i, "endoftheline-effect");
                } else {
                    st(s, i, "endoftheline-dmg-icd", 120);
                }
            });
        }
        "favoniuswarbow" => favonius(s, g),
        "thefirstgreatmagic" => {
            let v = 0.12 + r * 0.04;
            atk(s, i, "thefirstgreatmagic-dmg%", -1, CA, &[(DMG_P, v)]);
            on_init(s, g, move |s| {
                let same = count(s, |c| c.element == g.el).min(3);
                stat(s, i, "thefirstgreatmagic-atk", -1, &[(ATKP, v * same as f64)]);
            });
        }
        "flowerwreathedfeathers" => flower_wreathed(s, g),
        "goldenfrostboundoath" => golden_frostbound(s, g),
        "hamayumi" => atk_fn(s, i, "hamayumi", -1, move |s, ai, _| {
            let v = match ai.attack_tag {
                tag::NORMAL => 0.12 + 0.04 * r,
                tag::EXTRA => 0.09 + 0.03 * r,
                _ => return None,
            };
            let c = &s.chars[i];
            Some(sv(&[(DMG_P, if c.energy == c.energy_max { v * 2.0 } else { v })]))
        }),
        "silvershowerheartstrings" => heartstrings(s, g),
        "hunterspath" => {
            stat_v(s, i, "hunterspath-dmg-bonus", -1, all_ele(0.09 + 0.03 * r));
            let n = var(0);
            on_hit(s, g, &g.key("hunterspath"), move |s, _, ae| {
                if ae.info.attack_tag != tag::EXTRA {
                    return;
                }
                if !on(s, i, "hunterspath-icd") {
                    st(s, i, "hunterspath-tireless-hunt", 600);
                    st(s, i, "hunterspath-icd", 720);
                    n.set(12);
                    return;
                }
                if !on(s, i, "hunterspath-tireless-hunt") {
                    return;
                }
                ae.info.flat_dmg += s.stat(i, EM) * (1.2 + 0.4 * r);
                n.set(n.get() - 1);
                if n.get() <= 0 {
                    s.delete_mod(i, "hunterspath-tireless-hunt");
                }
            });
        }
        "ibispiercer" => {
            let n = var(0);
            on_field_dmg(s, g, &g.key("ibispiercer"), move |s, h| {
                if h.is(CA) && icd(s, i, "ibispiercer-icd", 30) {
                    let k = stack(s, i, "ibispiercer-stacks", &n, 2);
                    stat(s, i, "ibispiercer-stacks", 360, &[(EM, (30.0 + r * 10.0) * k as f64)]);
                }
            });
        }
        "jadevista" => on_init(s, g, move |s| {
            let (same, different) = others_by_element(s, g);
            let v = [
                (EM, (48.0 + r * 16.0) * same.min(3) as f64),
                (ATKP, (0.09 + r * 0.03) * different.min(3) as f64),
            ];
            stat(s, i, "jade-vista", -1, &v);
        }),
        "kingssquire" => {
            let trigger = move |s: &mut Sim| {
                if !on(s, i, "kingssquire") {
                    return;
                }
                s.delete_mod(i, "kingssquire");
                let at = closest(s, s.player_pos, 15.0, |_, _| true).map_or(s.player_pos, |e| s.enemies[e].pos);
                let mut ai = proc(g, "King's Squire Proc", 0.8 + r * 0.2);
                ai.durability = 0.0;
                let pat = AttackPattern::new_circle(at, 1.6, default_direction(), 360.0);
                s.queue_attack(ai, pat, 0, 1, Vec::new());
            };
            for ev in [EV_SKILL, EV_BURST] {
                on_own(s, g, ev, &g.key("kingssquire"), move |s| {
                    if icd(s, i, "kingssquire-icd", 20 * 60) {
                        stat(s, i, "kingssquire", 720, &[(EM, 40.0 + r * 20.0)]);
                        later(s, i, 720, trigger);
                    }
                });
            }
            on_swap(s, &g.key("kingssquire"), move |s, prev, _| {
                if prev == i {
                    trigger(s);
                }
            });
        }
        "messenger" => on_field_dmg(s, g, &g.key("messenger"), move |s, h| {
            if h.weak && icd(s, i, "messenger-icd", 600) {
                let mut ai = proc(g, "Messenger Proc", 0.75 + r * 0.25);
                ai.attack_tag = tag::NONE;
                ai.strike_type = StrikeType::Pierce;
                ai.hit_weak_point = true;
                s.queue_attack(ai, AttackPattern::single_target(h.enemy_key), 0, 1, Vec::new());
            }
        }),
        "mitternachtswaltz" => {
            let next = var(0);
            let v = [(DMG_P, 0.15 + 0.05 * r)];
            on_field_dmg(s, g, &g.key("mitternachtswaltz"), move |s, h| {
                if s.f <= next.get() {
                    return;
                }
                next.set(s.f + 1);
                if h.is(NA) {
                    atk(s, i, "mitternachtswaltz-ele", 300, ART, &v);
                } else if h.is(ART) {
                    atk(s, i, "mitternachtswaltz-na", 300, NA, &v);
                }
            });
        }
        "mouunsmoon" => wavebreaker(s, g),
        "polarstar" => {
            const KEYS: [&str; 4] =
                ["polar-star-normal", "polar-star-charged", "polar-star-skill", "polar-star-burst"];
            stat_fn(s, i, "polar-star-atk", -1, NO_STAT, move |s| {
                let n = KEYS.iter().filter(|k| on(s, i, k)).count() as f64;
                let extra = if n >= 4.0 { 0.06 + r * 0.02 } else { 0.0 };
                Some(sv(&[(ATKP, (0.075 + r * 0.025) * n + extra)]))
            });
            atk(s, i, "polar-star-dmg", -1, ART_BURST, &[(DMG_P, 0.09 + r * 0.03)]);
            on_field_dmg(s, g, &g.key("polar-star"), move |s, h| {
                let k = match h.tag {
                    tag::NORMAL => 0,
                    tag::EXTRA => 1,
                    tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD => 2,
                    tag::ELEMENTAL_BURST => 3,
                    _ => return,
                };
                st(s, i, KEYS[k], 720);
            });
        }
        "predator" => {
            if param(s, i, "passive").unwrap_or(1) != 1 {
                return true;
            }
            if g.k == "aloy" {
                stat(s, i, "predator-atk", -1, &[(ATK, 66.0)]);
            }
            let n = var(0);
            on_field_dmg(s, g, &g.key("predator"), move |s, h| {
                if h.ele == Element::Cryo && h.dmg != 0.0 {
                    let k = stack(s, i, "predator-stacks", &n, 2);
                    st(s, i, "predator-stacks", 360);
                    atk(s, i, "predator-dmg", 360, NACA, &[(DMG_P, 0.1 * k as f64)]);
                }
            });
        }
        "prototypecrescent" => on_field_dmg(s, g, &g.key("prototype-crescent"), move |s, h| {
            if h.weak {
                stat(s, i, "prototype-crescent", 600, &[(ATKP, 0.27 + r * 0.09)]);
            }
        }),
        "rainbowserpentsrainbow" => on_dmg(s, g, &g.key("rainbow-serpent-bow"), move |s, _| {
            if !g.active(s) {
                stat(s, i, "rainbow-serpent-bow", 480, &[(ATKP, 0.21 + r * 0.07)]);
            }
        }),
        "rangegauge" => {
            let n = var(0);
            let gain = n.clone();
            on_heal(s, &g.key("range-gauge-heal"), move |s, h| {
                if (h.caller == i || h.target == i) && h.amount > 0.0 {
                    stack(s, i, "range-gauge-symbol", &gain, 3);
                    st(s, i, "range-gauge-symbol", 30 * 60);
                }
            });
            for ev in [EV_BURST, EV_SKILL] {
                let n = n.clone();
                on_ev(s, ev, &g.key("range-gauge-struggle"), move |s| {
                    if !on(s, i, "range-gauge-symbol") || on(s, i, "range-gauge-icd") || !g.active(s) {
                        return;
                    }
                    st(s, i, "range-gauge-icd", 15 * 60);
                    let k = n.replace(0) as f64;
                    s.delete_mod(i, "range-gauge-symbol");
                    let mut v = all_ele((0.055 + 0.015 * r) * k);
                    v[ATKP] = (0.02 + 0.01 * r) * k;
                    stat_v(s, i, "range-gauge", 600, v);
                });
            }
        }
        "ravenbow" => atk_fn(s, i, "ravenbow", -1, move |s, _, e| {
            aura(s, e?, &[Element::Hydro, Element::Pyro]).then(|| sv(&[(DMG_P, 0.09 + r * 0.03)]))
        }),
        "recurvebow" => on_kill(s, &g.key("recurvebow"), move |s, actor, _| {
            if actor == i && g.active(s) {
                heal_first_pct(s, "Recurve Bow (Proc)", 0.06 + r * 0.02);
            }
        }),
        "royalbow" => royal(s, g),
        "rust" => atk_fn(s, i, "rust", -1, move |_, ai, _| match ai.attack_tag {
            tag::NORMAL => Some(sv(&[(DMG_P, 0.3 + r * 0.1)])),
            tag::EXTRA => Some(sv(&[(DMG_P, -0.1)])),
            _ => None,
        }),
        "sacrificialbow" => sacrificial(s, g),
        "scionoftheblazingsun" => {
            atk_fn(s, i, "scion", -1, move |s, ai, e| {
                (s.enemy_status_active(e?, "scion-heartsearer") && ai.attack_tag == tag::EXTRA)
                    .then(|| sv(&[(DMG_P, 0.21 + 0.07 * r)]))
            });
            on_field_dmg(s, g, &g.key("scion"), move |s, h| {
                if on(s, i, "scion-icd") || !h.is(CA) {
                    return;
                }
                let mut ai = proc(g, "Sunfire Arrow", 0.45 + r * 0.15);
                ai.strike_type = StrikeType::Pierce;
                let pat = s.pat_circle_on_enemy(h.enemy, 3.5);
                s.queue_attack(ai, pat, 15, 15, vec![on_land(|s, e, _| s.add_enemy_status(e, "scion-heartsearer", 600, true))]);
                st(s, i, "scion-icd", 600);
            });
        }
        "sequenceofsolitude" => on_field_dmg(s, g, &g.key("solitude"), move |s, h| {
            if icd(s, i, "sequence-of-solitude-icd", 900) {
                let mut ai = proc(g, "Sequence of Solitude Proc", 0.0);
                ai.flat_dmg = s.char_max_hp(i) * (0.3 + r * 0.1);
                hit_enemy(s, ai, h.enemy, 3.0, 1);
            }
        }),
        "sharpshootersoath" => atk_fn(s, i, "sharpshooter", -1, move |_, ai, _| {
            ai.hit_weak_point.then(|| sv(&[(DMG_P, 0.18 + r * 0.06)]))
        }),
        "silverdawn" => silverdawn(s, g),
        "skywardharp" => {
            stat(s, i, "skyward harp", -1, &[(CD, 0.15 + r * 0.05)]);
            on_field_dmg(s, g, &g.key("skyward-harp"), move |s, h| {
                if on(s, i, "skyward-harp-icd") || s.rng.float64() > 0.5 + 0.1 * r || h.dmg == 0.0 {
                    return;
                }
                let mut ai = proc(g, "Skyward Harp Proc", 1.25);
                ai.strike_type = StrikeType::Pierce;
                hit_enemy(s, ai, h.enemy, 3.0, 1);
                st(s, i, "skyward-harp-icd", 270 - 30 * ri);
            });
        }
        "slingshot" => atk_fn(s, i, "slingshot", -1, move |s, ai, _| {
            if !NACA.contains(&ai.attack_tag)
                || (g.k == "tartaglia" && ai.strike_type == StrikeType::Slash)
                || (g.k == "chasca" && ai.is_nightsoul())
            {
                return None;
            }
            Some(sv(&[(DMG_P, if s.f - ai.snapshot_frame > 18 { -0.1 } else { 0.3 + r * 0.06 })]))
        }),
        "snarehook" => on_react(s, ALL_REACTIONS, &g.key("snarehook"), move |s, e| {
            if e.enemy.is_some() && e.actor == i {
                stat_fn(s, i, "snarehook-em", 720, EM, move |s| {
                    let v = 45.0 + 15.0 * r;
                    Some(sv(&[(EM, if s.get_moonsign_level() >= 2 { v * 2.0 } else { v })]))
                });
            }
        }),
        "songofstillness" => on_heal(s, &g.key("songofstillness"), move |s, h| {
            if h.target == i {
                stat(s, i, "songofstillness-dmg-boost", 480, &[(DMG_P, 0.12 + r * 0.04)]);
            }
        }),
        "thestringless" => atk(s, i, "stringless", -1, ART_BURST, &[(DMG_P, 0.18 + r * 0.06)]),
        "thunderingpulse" => {
            // Go puts the ATK% bonus in the attack mod, not in the character's stats.
            let atkp = 0.15 + r * 0.05;
            on_dmg(s, g, &g.key("thundering-pulse"), move |s, h| {
                if h.is(NA) && h.dmg != 0.0 {
                    st(s, i, "thundering-pulse-normal", 300);
                }
            });
            on_own(s, g, EV_SKILL, &g.key("thundering-pulse"), move |s| st(s, i, "thundering-pulse-skill", 600));
            atk_fn(s, i, "thundering-pulse", -1, move |s, ai, _| {
                if ai.attack_tag != tag::NORMAL {
                    return Some(sv(&[(ATKP, atkp)]));
                }
                let c = &s.chars[i];
                let n = (c.energy < c.energy_max) as i32
                    + on(s, i, "thundering-pulse-normal") as i32
                    + on(s, i, "thundering-pulse-skill") as i32;
                let dmg = if n >= 3 { 0.3 + r * 0.1 } else { n as f64 * (0.09 + r * 0.03) };
                Some(sv(&[(ATKP, atkp), (DMG_P, dmg)]))
            });
        }
        "fadingtwilight" => {
            let cycle = var(0);
            let live = cycle.clone();
            atk_fn(s, i, "twilight-bonus-dmg", -1, move |_, _, _| {
                let v = match live.get() {
                    2 => 0.105 + r * 0.035,
                    1 => 0.075 + r * 0.025,
                    _ => 0.045 + r * 0.015,
                };
                Some(sv(&[(DMG_P, v)]))
            });
            on_dmg(s, g, &g.key("fadingtwilight"), move |s, _| {
                if icd(s, i, "twilight-icd", 420) {
                    cycle.set((cycle.get() + 1) % 3);
                }
            });
        }
        "theviridescenthunt" => on_field_dmg(s, g, &g.key("viridescent"), move |s, h| {
            if !h.is(NACA) || on(s, i, "viridescent-hunt-icd") || s.rng.float64() > 0.5 {
                return;
            }
            for t in (0..=240).step_by(30) {
                hit_enemy(s, proc(g, "Viridescent", 0.3 + r * 0.1), h.enemy, 3.0, t + 1);
            }
            st(s, i, "viridescent-hunt-icd", 900 - ri * 60);
        }),
        "windblumeode" => on_own(s, g, EV_SKILL, &g.key("windblume"), move |s| {
            stat(s, i, "windblume", 360, &[(ATKP, 0.12 + r * 0.04)]);
        }),
        _ => return false,
    }
    true
}

fn alley_hunter(s: &mut Sim, g: G) {
    let n = var(param(s, g.i, "stacks").unwrap_or(0).min(10));
    let active = var(false);
    let changed = var(0);
    let (live, per) = (n.clone(), 0.015 + g.r * 0.005);
    atk_fn(s, g.i, "alley-hunter", -1, move |_, _, _| Some(sv(&[(DMG_P, per * live.get() as f64)])));
    fn gain(s: &mut Sim, src: i32, n: Var, active: Var<bool>, changed: Var) {
        if !active.get() && n.get() < 10 && src == changed.get() {
            n.set(n.get() + 1);
            core_later(s, 60, move |s| gain(s, src, n, active, changed));
        }
    }
    fn lose(s: &mut Sim, i: usize, src: i32, n: Var, active: Var<bool>, changed: Var) {
        if active.get() && n.get() > 0 && src == changed.get() {
            n.set((n.get() - 2).max(0));
            later(s, i, 60, move |s| lose(s, i, src, n, active, changed));
        }
    }
    let (n1, a1, c1) = (n.clone(), active.clone(), changed.clone());
    on_swap(s, &g.key("alley-hunter"), move |s, prev, next| {
        let (n, a, c, src) = (n1.clone(), a1.clone(), c1.clone(), s.f);
        if next == g.i {
            a1.set(true);
            c1.set(src);
            later(s, g.i, 240, move |s| lose(s, g.i, src, n, a, c));
        } else if prev == g.i {
            a1.set(false);
            c1.set(src);
            core_later(s, 60, move |s| gain(s, src, n, a, c));
        }
    });
    on_init(s, g, move |s| {
        active.set(g.active(s));
        changed.set(s.f);
        if !active.get() {
            let src = s.f;
            core_later(s, 1, move |s| gain(s, src, n, active, changed));
        }
    });
}

fn daybreak(s: &mut Sim, g: G) {
    let slots: [(Var, Var); 3] = std::array::from_fn(|_| (var(6), var(0)));
    fn slot(t: i32) -> Option<usize> {
        match t {
            tag::NORMAL => Some(0),
            tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD => Some(1),
            tag::ELEMENTAL_BURST => Some(2),
            _ => None,
        }
    }
    fn decay(s: &mut Sim, i: usize, from: i32, n: Var, src: Var) {
        if n.get() == 0 || from != src.get() {
            return;
        }
        n.set(n.get() - 1);
        if n.get() != 0 {
            later(s, i, 60, move |s| decay(s, i, from, n, src));
        }
    }
    let live = slots.clone();
    let per = 0.075 + g.r * 0.025;
    atk_fn(s, g.i, "stirring-dawn-breeze", -1, move |_, ai, _| {
        slot(ai.attack_tag).map(|k| sv(&[(DMG_P, per * live[k].0.get() as f64)]))
    });
    for (n, src) in slots.clone() {
        let from = s.f;
        later(s, g.i, 60, move |s| decay(s, g.i, from, n, src));
    }
    on_hit(s, g, &g.key("daybreak-chronicles-buff-refresh"), move |s, _, ae| {
        let Some(k) = slot(ae.info.attack_tag) else { return };
        let (n, src) = slots[k].clone();
        let from = s.f;
        src.set(from);
        let n2 = n.clone();
        later(s, g.i, 60, move |s| decay(s, g.i, from, n2, src));
        let add = if s.get_hexerei_count() >= 2 { 2 } else { 1 };
        n.set((n.get() + add).min(6));
    });
}

fn flower_wreathed(s: &mut Sim, g: G) {
    let n = var(0);
    let left = var(0);
    let live = n.clone();
    let per = 0.045 + 0.015 * g.r;
    atk_fn(s, g.i, "flowerwreathedfeathers", -1, move |_, ai, _| {
        (ai.attack_tag == tag::EXTRA).then(|| sv(&[(DMG_P, per * live.get() as f64)]))
    });
    let (n1, l1) = (n.clone(), left.clone());
    on_own(s, g, EV_AIM_SHOOT, &g.key("flower-wreathed-aim"), move |s| {
        if icd(s, g.i, "flowerwreathedfeathers-icd", 30) {
            l1.set(-1);
            n1.set((n1.get() + 1).min(6));
        }
    });
    let leave = move |s: &mut Sim| {
        if left.get() != -1 {
            return;
        }
        let src = s.f;
        left.set(src);
        let (n, left) = (n.clone(), left.clone());
        later(s, g.i, 600, move |s| {
            if left.get() == src && !(g.active(s) && s.anim_state == AnimState::Aim) {
                n.set(0);
            }
        });
    };
    let leave2 = leave.clone();
    on_state(s, &g.key("flower-wreathed-state"), move |s, prev, next| {
        if g.active(s) && prev == AnimState::Aim && next != AnimState::Aim {
            leave(s);
        }
    });
    on_swap(s, &g.key("flower-wreathed-swap"), move |s, prev, _| {
        if prev == g.i {
            leave2(s);
        }
    });
}

fn golden_frostbound(s: &mut Sim, g: G) {
    const TRIGGERS: &[i32] =
        &[tag::ELEMENTAL_ART, tag::DIRECT_LUNAR_CRYSTALLIZE, tag::REACTION_LUNAR_CRYSTALLIZE];
    let i = g.i;
    stat(s, i, "golden-frostbound-oath-def", -1, &[(DEFP, 0.12 + 0.04 * g.r)]);
    let src = var(0);
    fn tick(s: &mut Sim, g: G, from: i32, src: Var) {
        if src.get() != from || !on(s, g.i, "golden-frostbound-oath-geo") {
            return;
        }
        let near = moondrift_within(s, 16.0);
        later(s, g.i, 60, move |s| tick(s, g, from, src));
        if !near {
            return;
        }
        let v = 0.15 + 0.05 * g.r;
        for c in 0..s.chars.len() {
            if c == g.i {
                continue;
            }
            for (k, geo) in [("golden-frostbound-oath-team-geo", true), ("golden-frostbound-oath-team-lcr", false)] {
                if on(s, c, k) {
                    let d = s.mod_duration(c, k);
                    s.extend_status(c, k, 120 - d);
                } else if geo {
                    stat(s, c, k, 120, &[(GEO_P, v)]);
                } else {
                    react_tags(s, c, k, 120, LCR, v);
                }
            }
        }
    }
    fn empower(s: &mut Sim, g: G) {
        const DURATION: i32 = 360;
        let v = 0.3 + 0.1 * g.r;
        let bonus = sv(&[(GEO_P, v)]);
        // Show the Geo bonus on the panel for its full duration. Apply it only
        // at impact so pre-buff snapshots benefit and later ones don't double dip.
        s.add_stat_mod(
            g.i,
            "golden-frostbound-oath-geo",
            DURATION,
            true,
            GEO_P,
            false,
            Box::new(|_, _| None),
            Some(Box::new(move |_, _| Some(bonus))),
        );
        atk_fn(s, g.i, "golden-frostbound-oath-hit", DURATION, move |_, _, _| Some(bonus));
        react_tags(s, g.i, "golden-frostbound-oath-lcr", DURATION, LCR, v);
    }
    // The triggering hit benefits even though its stat snapshot already exists.
    on_hit(s, g, &g.key("goldenfrostboundoath-hit"), move |s, _, ae| {
        if matches!(ae.info.attack_tag, tag::ELEMENTAL_ART | tag::DIRECT_LUNAR_CRYSTALLIZE) {
            empower(s, g);
        }
    });
    on_dmg(s, g, &g.key("goldenfrostboundoath"), move |s, h| {
        if !h.is(TRIGGERS) {
            return;
        }
        if h.tag == tag::REACTION_LUNAR_CRYSTALLIZE {
            empower(s, g);
        }
        // Check for Moondrifts after the hit has had a chance to create them.
        src.set(s.f);
        tick(s, g, s.f, src.clone());
    });
}

fn heartstrings(s: &mut Sim, g: G) {
    const KEYS: [&str; 3] = ["heartstrings-skill", "heartstrings-bond", "heartstrings-healing"];
    let i = g.i;
    fn stacks(s: &Sim, i: usize) -> i32 {
        KEYS.iter().filter(|k| on(s, i, k)).count() as i32
    }
    fn update(s: &mut Sim, i: usize, prev: &Var) {
        let n = stacks(s, i);
        if prev.get() == 3 && n < 3 {
            st(s, i, "heartstrings-cr-cancel", 240);
        }
        prev.set(n);
    }
    fn add(s: &mut Sim, i: usize, key: &'static str, dur: i32, prev: &Var) {
        st(s, i, key, dur);
        let p = prev.clone();
        later(s, i, dur + 1, move |s| {
            if !on(s, i, key) {
                update(s, i, &p);
            }
        });
        update(s, i, prev);
    }
    stat_fn(s, i, "heartstrings", -1, HPP, move |s| {
        let n = stacks(s, i);
        let extra = if n >= 3 { 0.03 + g.r * 0.01 } else { 0.0 };
        Some(sv(&[(HPP, (0.09 + g.r * 0.03) * n as f64 + extra)]))
    });
    let prev = var(0);
    let (p1, p2, p3) = (prev.clone(), prev.clone(), prev);
    on_own(s, g, EV_SKILL, &g.key("heartstrings"), move |s| add(s, i, KEYS[0], 1500, &p1));
    on_debt(s, &g.key("heartstrings"), move |s, c, amount| {
        if c == i && amount <= 0.0 {
            add(s, i, KEYS[1], 1500, &p2);
        }
    });
    on_heal(s, &g.key("heartstrings"), move |s, h| {
        if h.caller == i {
            add(s, i, KEYS[2], 1200, &p3);
        }
    });
    atk_fn(s, i, "heartstrings-cr", -1, move |s, ai, _| {
        (ai.attack_tag == tag::ELEMENTAL_BURST && (stacks(s, i) >= 3 || on(s, i, "heartstrings-cr-cancel")))
            .then(|| sv(&[(CR, 0.21 + g.r * 0.07)]))
    });
}

fn silverdawn(s: &mut Sim, g: G) {
    let i = g.i;
    let v = 0.28 + g.r * 0.12;
    let left = var(0);
    for ev in [EV_SKILL, EV_BURST] {
        let left = left.clone();
        on_own(s, g, ev, &g.key("silverdawn"), move |s| {
            stat(s, i, "silverdawn-atkp", 360, &[(ATKP, v)]);
            atk_fn(s, i, "silverdawn-cd", 360, move |_, ai, _| tag::is_stellar(ai.attack_tag).then(|| sv(&[(CD, v)])));
            left.set(8);
        });
    }
    on_contrib(s, g, &g.key("silverdawn"), move |s, _, ae| {
        if tag::is_stellar(ae.info.attack_tag) && on(s, i, "silverdawn-cd") {
            ae.snapshot.stats[CD] += v;
        }
    });
    let hit = move |s: &mut Sim| {
        if left.get() > 0 && on(s, i, "silverdawn-atkp") && !on(s, i, "silverdawn-extension") {
            s.add_status(i, "silverdawn-extension", 6, false);
            s.extend_status(i, "silverdawn-atkp", 180);
            s.extend_status(i, "silverdawn-cd", 180);
            left.set(left.get() - 1);
        }
        if icd(s, i, "silverdawn-energy-icd", 18 * 60) {
            energy(s, i, "silverdawn-energy", 9.5 + g.r * 0.5);
        }
    };
    let hit2 = hit.clone();
    on_dmg(s, g, &g.key("silverdawn"), move |s, h| {
        if tag::is_stellar(h.tag) {
            hit(s);
        }
    });
    on_react(s, &["stellar-conduct", "stellar-swirl"], &g.key("silverdawn"), move |s, e| {
        if e.enemy.is_some() && e.actor == i {
            hit2(s);
        }
    });
}
