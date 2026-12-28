//! Catalyst passives (Go `internal/weapons/catalyst`).
use super::common::*;
use super::dsl::*;

/// Attach the passive of `key`; false when the catalyst is unknown.
pub fn init(s: &mut Sim, g: G, key: &str) -> bool {
    let G { i, r, ri, .. } = g;
    match key {
        "apprenticesnotes" | "pocketgrimoire" => {}
        "angelosheptades" => angelos(s, g),
        "ashgravendrinkinghorn" => on_field_dmg(s, g, &g.key("ashgraven"), move |s, h| {
            if icd(s, i, "ash-graven-drinking-horn-icd", 900) {
                let mut ai = proc(g, "Ash-Graven Drinking Horn Proc", 0.0);
                ai.flat_dmg = s.char_max_hp(i) * (0.3 + r * 0.1);
                hit_enemy(s, ai, h.enemy, 3.0, 1);
            }
        }),
        "athousandfloatingdreams" => {
            let buff = var(new_stats());
            let live = buff.clone();
            stat_fn(s, i, "a-thousand-floating-dreams", -1, NO_STAT, move |_| Some(live.get()));
            on_init(s, g, move |s| {
                for c in 0..s.chars.len() {
                    if c != i {
                        stat(s, c, &g.key("a-thousand-floating-dreams-party"), -1, &[(EM, 38.0 + r * 2.0)]);
                    }
                }
                let (same, different) = others_by_element(s, g);
                buff.set(sv(&[
                    (EM, (24.0 + r * 8.0) * same as f64),
                    (g.el.dmg_stat(), (0.06 + r * 0.04) * different as f64),
                ]));
            });
        }
        "balladoftheboundlessblue" => {
            const BUFF: &str = "ballad-of-the-boundless-blue-dmgp";
            let n = var(0);
            on_field_dmg(s, g, &g.key("ballad-of-the-boundless-blue"), move |s, h| {
                if !icd(s, i, "ballad-of-the-boundless-blue-icd", 18) {
                    return;
                }
                stack(s, i, BUFF, &n, 3);
                if h.is(NACA) {
                    let n = n.clone();
                    atk_fn(s, i, BUFF, 360, move |_, ai, _| {
                        let per = match ai.attack_tag {
                            tag::NORMAL => 0.06 + 0.02 * r,
                            tag::EXTRA => 0.045 + 0.015 * r,
                            _ => return None,
                        };
                        Some(sv(&[(DMG_P, per * n.get() as f64)]))
                    });
                }
            });
        }
        "blackcliffagate" => blackcliff(s, g),
        "blackmarrowlantern" => react(s, i, "blackmarrow-lantern", -1, move |s, ai| {
            let v = 0.09 + 0.03 * r;
            match ai.attack_tag {
                tag::BLOOM => v * 4.0,
                tag::DIRECT_LUNAR_BLOOM if s.get_moonsign_level() >= 2 => v * 2.0,
                tag::DIRECT_LUNAR_BLOOM => v,
                _ => 0.0,
            }
        }),
        "cashflowsupervision" => {
            stat(s, i, "cashflow-supervision-atkp", -1, &[(ATKP, 0.12 + 0.04 * r)]);
            let n = var(0);
            on_hp_change(s, g, "cashflow", move |s| {
                if on(s, i, "cashflow-icd") {
                    return;
                }
                stack(s, i, "cashflow-buff", &n, 3);
                st(s, i, "cashflow-icd", 18);
                let (na, ca) = (0.12 + 0.04 * r, 0.105 + 0.035 * r);
                let live = n.clone();
                atk_fn(s, i, "cashflow-buff", 240, move |_, ai, _| {
                    let per = match ai.attack_tag {
                        tag::NORMAL => na,
                        tag::EXTRA => ca,
                        _ => return None,
                    };
                    Some(sv(&[(DMG_P, per * live.get() as f64)]))
                });
                let live = n.clone();
                react(s, i, "cashflow-stellar", 240, move |_, ai| {
                    if ai.attack_tag == tag::DIRECT_STELLAR_CONDUCT { ca * live.get() as f64 } else { 0.0 }
                });
                if n.get() == 3 {
                    stat_fn(s, i, "cashflow-atkspd", 240, ATK_SPD, move |s| {
                        (s.anim_state == AnimState::NormalAttack).then(|| sv(&[(ATK_SPD, 0.06 + r * 0.02)]))
                    });
                }
            });
        }
        "clashofkings" => {
            const CA_EXT: &str = "clash-of-kings-ca-extension";
            on_own(s, g, EV_SKILL, &g.key("clash-of-kings-on-skill"), move |s| {
                if icd(s, i, "clash-of-kings-icd", 720) {
                    st(s, i, CA_EXT, 720);
                    stat(s, i, "clash-of-kings", 360, &[(ATKP, 0.15 + r * 0.05), (EM, 75.0 + r * 25.0)]);
                }
            });
            on_hit(s, g, &g.key("clash-of-kings-on-charge-hit"), move |s, _, ae| {
                if g.active(s) && ae.info.attack_tag == tag::EXTRA && on(s, i, "clash-of-kings") && on(s, i, CA_EXT) {
                    s.delete_mod(i, CA_EXT);
                    s.extend_status(i, "clash-of-kings", 360);
                }
            });
        }
        "cranesechoingcall" => on_any_dmg(s, &g.key("crane-onhit"), move |s, h| {
            if !h.is(PLUNGE) {
                return;
            }
            if h.actor == i {
                for c in 0..s.chars.len() {
                    atk(s, c, "crane-dmg%", 1200, PLUNGE, &[(DMG_P, 0.15 + r * 0.13)]);
                }
            }
            if icd(s, i, "crane-energy-icd", 42) {
                energy(s, i, "crane", 2.25 + r * 0.25);
            }
        }),
        "dawningfrost" => on_field_dmg(s, g, &g.key("dawning-frost-ondamage"), move |s, h| {
            if h.is(CA) {
                stat(s, i, "dawning-frost-ca", 600, &[(EM, 54.0 + r * 18.0)]);
            } else if h.is(ART) {
                stat(s, i, "dawning-frost-skill", 600, &[(EM, 36.0 + r * 12.0)]);
            }
        }),
        "dodocotales" => on_field_dmg(s, g, &g.key("dodoco"), move |s, h| {
            if h.is(NA) {
                atk(s, i, "dodoco-ca", 360, CA, &[(DMG_P, 0.12 + r * 0.04)]);
            } else if h.is(CA) {
                stat(s, i, "dodoco-atk", 360, &[(ATKP, 0.06 + r * 0.02)]);
            }
        }),
        "echoesoftheheart" => {
            on_react(s, ALL_REACTIONS, &g.key("echoes-of-the-heart"), move |s, e| {
                if e.actor != i {
                    return;
                }
                stat(s, i, "echoes-of-the-heart-em", 720, &[(EM, 45.0 + r * 15.0)]);
                if matches!(e.kind, "stellar-conduct" | "stellar-swirl") {
                    react(s, i, "echoes-of-the-heart-stellar", 720, move |_, ai| {
                        if tag::is_stellar(ai.attack_tag) { 0.12 + r * 0.04 } else { 0.0 }
                    });
                }
            });
        }
        "emeraldorb" => {
            const KINDS: &[&str] =
                &["vaporize", "electrocharged", "lunarcharged", "freeze", "swirl-hydro", "bloom", "lunarbloom"];
            on_react(s, KINDS, &g.key("emeraldorb"), move |s, e| {
                if e.enemy.is_some() && e.actor == i && g.active(s) {
                    stat(s, i, "emeraldorb", 720, &[(ATKP, 0.15 + r * 0.05)]);
                }
            });
        }
        "tomeoftheeternalflow" => {
            stat(s, i, "eternalflow-hpp", -1, &[(HPP, 0.12 + r * 0.04)]);
            let n = var(0);
            on_hp_change(s, g, "eternalflow", move |s| {
                if on(s, i, "eternalflow-icd") {
                    return;
                }
                stack(s, i, "eternalflow-buff", &n, 3);
                st(s, i, "eternalflow-icd", 18);
                atk(s, i, "eternalflow-buff", 240, CA, &[(DMG_P, (0.1 + 0.04 * r) * n.get() as f64)]);
                if n.get() == 3 && !on(s, i, "eternalflow-energy-icd") {
                    energy(s, i, "eternalflow-energy", 7.0 + r);
                    st(s, i, "eternalflow-energy-icd", 720);
                }
            });
        }
        "etherlightspindlelute" => on_own(s, g, EV_SKILL, &g.key("etherlight"), move |s| {
            stat(s, i, "etherlight", 1200, &[(EM, 75.0 + 25.0 * r)]);
        }),
        "favoniuscodex" => favonius(s, g),
        "flowingpurity" => flowing_purity(s, g),
        "frostbearer" => on_field_dmg(s, g, &g.key("frostbearer"), move |s, h| {
            if on(s, i, "frostbearer-icd") || !h.is(NACA) || s.rng.float64() >= 0.5 + r * 0.1 {
                return;
            }
            st(s, i, "frostbearer-icd", 600);
            let frozen = aura(s, h.enemy, &[Element::Cryo, Element::Frozen]);
            let mult = if frozen { 1.6 + r * 0.4 } else { 0.65 + r * 0.15 };
            hit_enemy(s, proc(g, "Frostbearer Proc", mult), h.enemy, 3.0, 1);
        }),
        "fruitoffulfillment" => {
            let n = var(0);
            let live = n.clone();
            stat_fn(s, i, "fruitoffulfillment", -1, NO_STAT, move |_| {
                let k = live.get() as f64;
                Some(sv(&[(EM, (21.0 + r * 3.0) * k), (ATKP, -0.05 * k)]))
            });
            let last = var(0);
            fn lose(s: &mut Sim, i: usize, src: i32, n: Var, last: Var) {
                if last.get() != src {
                    return;
                }
                n.set(n.get() - 1);
                if n.get() > 0 {
                    later(s, i, 360, move |s| lose(s, i, src, n, last));
                }
            }
            on_react(s, ALL_REACTIONS, &g.key("fruitoffulfillment"), move |s, e| {
                if e.actor == i && icd(s, i, "fruitoffulfillment-icd", 18) {
                    n.set((n.get() + 1).min(5));
                    let src = s.f;
                    last.set(src);
                    let (n, last) = (n.clone(), last.clone());
                    later(s, i, 360, move |s| lose(s, i, src, n, last));
                }
            });
        }
        "hakushinring" => {
            const KINDS: &[&str] = &[
                "crystallize-electro", "swirl-electro", "electrocharged", "lunarcharged", "overload",
                "superconduct", "stellar-conduct", "quicken", "aggravate", "hyperbloom",
            ];
            on_react(s, KINDS, &g.key("hakushin-ring"), move |s, e| {
                if (e.kind == "hyperbloom") != e.enemy.is_none() || !g.active(s) || e.actor != i {
                    return;
                }
                let other = match e.kind {
                    "crystallize-electro" => Element::Geo,
                    "swirl-electro" => Element::Anemo,
                    "electrocharged" | "lunarcharged" => Element::Hydro,
                    "overload" => Element::Pyro,
                    "superconduct" | "stellar-conduct" => Element::Cryo,
                    _ => Element::Dendro,
                };
                let mut hit = Vec::new();
                for c in 0..s.chars.len() {
                    let el = s.chars[c].element;
                    if (el != Element::Electro && el != other) || on(s, i, &format!("hakushin-{}-icd", el.name())) {
                        continue;
                    }
                    stat(s, c, &format!("hakushin-{}-buff", el.name()), 360, &[(el.dmg_stat(), 0.075 + r * 0.025)]);
                    hit.push(el);
                }
                for el in hit {
                    st(s, i, &format!("hakushin-{}-icd", el.name()), 60);
                }
            });
        }
        "jadefallssplendor" => {
            let src = var(0);
            let buff = move |s: &mut Sim| {
                let from = s.f;
                src.set(from);
                let live = src.clone();
                later(s, i, 142, move |s| {
                    if live.get() == from {
                        energy(s, i, "jadefall-energy", 4.0 + r * 0.5);
                    }
                });
                let v = (s.char_max_hp(i) * 0.001 * (0.001 + r * 0.002)).min(0.04 + r * 0.08);
                stat(s, i, "jadefall-buff", 180, &[(g.el.dmg_stat(), v)]);
            };
            on_own(s, g, EV_BURST, &g.key("jadefall-onburst"), buff.clone());
            on_shielded(s, &g.key("jadefall-onshielded"), move |s, owner| {
                if owner == i {
                    buff(s);
                }
            });
        }
        "kagurasverity" => {
            let n = var(0);
            let per = 0.12 + 0.03 * (r - 1.0);
            on_own(s, g, EV_SKILL, &g.key("kaguradance"), move |s| {
                let k = stack(s, i, "kaguras-verity-stacks", &n, 3);
                st(s, i, "kaguras-verity-stacks", 1440);
                let ele = if k == 3 { all_ele(per) } else { new_stats() };
                atk_fn(s, i, "kaguras-verity", 1440, move |_, ai, _| {
                    let mut v = ele;
                    if ART.contains(&ai.attack_tag) {
                        v[DMG_P] = per * k as f64;
                    }
                    Some(v)
                });
                react_tags(s, i, "kaguras-verity-stellar", 1440, &[tag::DIRECT_STELLAR_CONDUCT], per * k as f64);
            });
        }
        "hymnofthemaelstrom" => maelstrom(s, g),
        "magicguide" => atk_fn(s, i, "magic-guide", -1, move |s, _, e| {
            aura(s, e?, &[Element::Hydro, Element::Electro, Element::Cryo]).then(|| sv(&[(DMG_P, 0.09 + r * 0.03)]))
        }),
        "mappamare" => {
            let n = var(0);
            on_react(s, ALL_REACTIONS, &g.key("mappa-mare"), move |s, e| {
                if e.actor == i && g.active(s) {
                    let k = stack(s, i, "mappa-mare", &n, 2);
                    stat_v(s, i, "mappa-mare", 600, all_ele((0.06 + r * 0.02) * k as f64));
                }
            });
        }
        "memoryofdust" => golden_majesty(s, g),
        "everlastingmoonglow" => {
            stat(s, i, "moonglow-heal-bonus", -1, &[(HEAL, 0.075 + r * 0.025)]);
            on_hit(s, g, &g.key("moonglow-nabuff"), move |s, _, ae| {
                if ae.info.attack_tag == tag::NORMAL {
                    ae.info.flat_dmg += s.char_max_hp(i) * (0.005 + r * 0.005);
                }
            });
            on_own(s, g, EV_BURST, &g.key("moonglow-onburst"), move |s| st(s, i, "moonglow-postburst", 720));
            on_dmg(s, g, &g.key("moonglow-energy"), move |s, h| {
                if h.is(NA) && on(s, i, "moonglow-postburst") && !on(s, i, "moonglow-energy-icd") {
                    energy(s, i, "moonglow", 0.6);
                    st(s, i, "moonglow-energy-icd", 6);
                }
            });
        }
        "nightweaverslookingglass" => {
            const PRAYER: &str = "prayer-of-the-far-north";
            const NEW_MOON: &str = "new-moon-verse";
            on_init(s, g, move |s| {
                let v = 0.3 + r * 0.1;
                for c in 0..s.chars.len() {
                    react(s, c, "nightweavers", -1, move |s, ai| {
                        if !on(s, i, PRAYER) || !on(s, i, NEW_MOON) {
                            return 0.0;
                        }
                        match ai.attack_tag {
                            tag::BLOOM | tag::BOUNTIFUL_CORE => v * 3.0,
                            tag::HYPERBLOOM | tag::BURGEON => v * 2.0,
                            tag::DIRECT_LUNAR_BLOOM => v,
                            _ => 0.0,
                        }
                    });
                }
            });
            let em = 45.0 + r * 15.0;
            on_dmg(s, g, &g.key(PRAYER), move |s, h| {
                if h.is(ART) && matches!(h.ele, Element::Hydro | Element::Dendro) {
                    stat(s, i, PRAYER, 270, &[(EM, em)]);
                }
            });
            on_react(s, &["lunarbloom"], &g.key(NEW_MOON), move |s, e| {
                if e.enemy.is_some() {
                    stat(s, i, NEW_MOON, 600, &[(EM, em)]);
                }
            });
        }
        "nocturnescurtaincall" => nocturne(s, g),
        "oathsworneye" => on_own(s, g, EV_SKILL, &g.key("oathsworn"), move |s| {
            stat(s, i, "oathsworn", 600, &[(ER, 0.18 + 0.06 * r)]);
        }),
        "otherworldlystory" => on_own(s, g, EV_PARTICLE_RECEIVED, &g.key("otherworldlystory"), move |s| {
            heal_first_pct(s, "Otherworldly Story (Proc)", 0.0075 + r * 0.0025);
        }),
        "eyeofperception" => eye_of_perception(s, g),
        "lostprayertothesacredwinds" => {
            let n = var(param(s, i, "stacks").unwrap_or(0).min(4));
            fn tick(s: &mut Sim, g: G, n: Var) {
                if g.active(s) {
                    n.set((n.get() + 1).min(4));
                }
                later(s, g.i, 240, move |s| tick(s, g, n));
            }
            let (n1, n2) = (n.clone(), n.clone());
            later(s, i, 240, move |s| tick(s, g, n1));
            on_swap(s, &g.key("lostprayer"), move |s, _, _| {
                if !g.active(s) {
                    n2.set(0);
                }
            });
            stat_fn(s, i, "lost-prayer", -1, NO_STAT, move |_| {
                (n.get() != 0).then(|| all_ele((0.06 + r * 0.02) * n.get() as f64))
            });
        }
        "prototypeamber" => on_own(s, g, EV_BURST, &g.key("prototype-amber"), move |s| {
            let e = 3.5 + r * 0.5;
            for t in [120, 240, 360] {
                later(s, i, t, move |s| energy(s, i, "prototype-amber", e));
            }
            for c in 0..s.chars.len() {
                for t in [120, 240, 360] {
                    later(s, c, t, move |s| {
                        let (hp, bonus) = (s.char_max_hp(c), s.stat(i, HEAL));
                        s.heal(i, c, "Prototype Amber", hp * e / 100.0, bonus);
                    });
                }
            }
        }),
        "reliquaryoftruth" => {
            const LIES: &str = "reliquary-secretoflies";
            const TRUTH: &str = "reliquary-moonoftruth";
            stat(s, i, "reliquary-cr", -1, &[(CR, 0.06 + 0.02 * r)]);
            on_own(s, g, EV_SKILL, &g.key(LIES), move |s| {
                stat_fn(s, i, LIES, 720, EM, move |s| {
                    Some(sv(&[(EM, (60.0 + 20.0 * r) * if on(s, i, TRUTH) { 1.5 } else { 1.0 })]))
                });
            });
            on_dmg(s, g, &g.key(TRUTH), move |s, h| {
                if h.tag == tag::DIRECT_LUNAR_BLOOM {
                    stat_fn(s, i, TRUTH, 240, CD, move |s| {
                        Some(sv(&[(CD, (0.18 + 0.06 * r) * if on(s, i, LIES) { 1.5 } else { 1.0 })]))
                    });
                }
            });
        }
        "ringofyaxche" => on_own(s, g, EV_SKILL, &g.key("ring-of-yaxche"), move |s| {
            let v = (0.12 + 0.04 * r).min(s.char_max_hp(i) * 0.001 * (0.005 + 0.001 * r));
            atk_nh(s, i, "ring-of-yaxche", 600, NA, &[(DMG_P, v)]);
        }),
        "royalgrimoire" => royal(s, g),
        "sacrificialfragments" => sacrificial(s, g),
        "sacrificialjade" => {
            let has = var(param(s, i, "stacks") == Some(1));
            let last = var(-1);
            let live = has.clone();
            stat_fn(s, i, "sacrificial-jade", -1, NO_STAT, move |_| {
                Some(if live.get() { sv(&[(HPP, 0.24 + 0.08 * r), (EM, 30.0 + 10.0 * r)]) } else { new_stats() })
            });
            let toggle = move |s: &mut Sim, leaving: bool| {
                let src = s.f;
                last.set(src);
                let (last, has) = (last.clone(), has.clone());
                core_later(s, if leaving { 300 } else { 600 }, move |s| {
                    if last.get() == src && g.active(s) != leaving {
                        has.set(leaving);
                    }
                });
            };
            let t2 = toggle.clone();
            on_swap(s, &g.key("sacrificial-jade"), move |s, prev, next| {
                if prev == i || next == i {
                    toggle(s, prev == i);
                }
            });
            on_init(s, g, move |s| {
                if !g.active(s) {
                    t2(s, true);
                }
            });
        }
        "skywardatlas" => {
            let travel = param(s, i, "travel").unwrap_or(10);
            on_field_dmg(s, g, &g.key("skyward-atlas"), move |s, h| {
                if !h.is(NA) || on(s, i, "skyward-atlas-icd") || s.rng.float64() < 0.5 {
                    return;
                }
                let mut ai = proc(g, "Skyward Atlas Proc", 1.2 + r * 0.4);
                let snap = s.make_snapshot(i, &mut ai);
                for k in 1..=6 {
                    let (ai, snap) = (ai.clone(), snap.clone());
                    core_later(s, k * 147, move |s| {
                        if let Some(e) = closest(s, s.player_pos, 15.0, |_, _| true) {
                            let pat = s.pat_circle_on_enemy(e, 1.2);
                            s.queue_attack_with_snap(ai, snap, pat, travel, Vec::new());
                        }
                    });
                }
                st(s, i, "skyward-atlas-icd", 1800);
            });
            stat_v(s, i, "skyward-atlas", -1, all_ele(0.09 + r * 0.03));
        }
        "solarpearl" => on_field_dmg(s, g, &g.key("solar"), move |s, h| {
            let v = [(DMG_P, 0.15 + r * 0.05)];
            if h.is(ART_BURST) {
                atk(s, i, "solar-na-buff", 360, NA, &v);
            } else if h.is(NA) {
                atk(s, i, "solar-skill-burst-buff", 360, ART_BURST, &v);
            }
        }),
        "starcallerswatch" => {
            stat(s, i, "starcallerswatch-em", -1, &[(EM, 75.0 + 25.0 * r)]);
            let last = var(0);
            on_shielded(s, &g.key("starcallerswatch-onshielded"), move |s, owner| {
                if owner != i || !g.active(s) || !icd(s, i, "starcallerswatch-icd", 14 * 60) {
                    return;
                }
                st(s, i, "starcallerswatch", 900);
                let src = s.f;
                last.set(src);
                let last = last.clone();
                later(s, i, 900, move |s| {
                    if last.get() == src {
                        for c in 0..s.chars.len() {
                            s.delete_mod(c, "starcallerswatch-buff");
                        }
                    }
                });
                for c in 0..s.chars.len() {
                    s.add_attack_mod_owned(
                        c,
                        i,
                        "starcallerswatch-buff",
                        -1,
                        false,
                        Box::new(move |s, _, _, _, _| (s.active == c).then(|| sv(&[(DMG_P, 0.21 + 0.07 * r)]))),
                    );
                    let trace = move |_: &Sim, src: &mut TraceSource| {
                        if src.column == DMG_P {
                            (src.stacks, src.rate, src.extra, src.factor) = (r, 0.07, 0.21, 1.0);
                        }
                    };
                    s.set_mod_hooks(c, "starcallerswatch-buff", ModHooks { trace: Some(Rc::new(trace)), ..Default::default() });
                }
            });
        }
        "starsealededict" => {
            const BUFF: &str = "starsealed-em-buff";
            let m = 0.75 + 0.25 * r;
            let n = var(0);
            stat(s, i, "starsealed-cd", -1, &[(CD, 0.24 * m)]);
            let n1 = n.clone();
            on_own(s, g, EV_SKILL, &g.key("starsealed-on-skill"), move |s| {
                n1.set(0);
                let live = n1.clone();
                stat_fn(s, i, BUFF, 1200, NO_STAT, move |_| {
                    Some(sv(&[(EM, 48.0 * m + 24.0 * m * live.get() as f64)]))
                });
            });
            let n2 = n.clone();
            on_react(s, ALL_REACTIONS, &g.key("starsealed-reaction"), move |s, e| {
                if e.enemy.is_some() && on(s, i, BUFF) {
                    n2.set((n2.get() + 1).min(3));
                }
            });
            atk_fn(s, i, "starsealed-ssc-cd", -1, move |s, ai, _| {
                (on(s, i, BUFF)
                    && on(s, i, POLESTAR_FIELD_KEY)
                    && ai.attack_tag == tag::DIRECT_STELLAR_CONDUCT
                    && n.get() != 0)
                    .then(|| sv(&[(CD, 0.12 * m * n.get() as f64)]))
            });
        }
        "sunnymorningsleepin" => {
            const KINDS: &[&str] = &["swirl-electro", "swirl-cryo", "stellar-swirl", "swirl-hydro", "swirl-pyro"];
            let m = 0.75 + 0.25 * r;
            let last = var(-1);
            on_react(s, KINDS, &g.key("sunny-morning"), move |s, e| {
                if e.enemy.is_some() && e.actor == i && g.active(s) && last.get() != s.f {
                    last.set(s.f);
                    stat(s, i, "sunny-morning-swirl", 360, &[(EM, 120.0 * m)]);
                }
            });
            on_hit(s, g, &g.key("sunny-morning-hit"), move |s, _, ae| {
                if !g.active(s) {
                    return;
                }
                if ART.contains(&ae.info.attack_tag) {
                    stat(s, i, "sunny-morning-skill", 540, &[(EM, 96.0 * m)]);
                } else if ae.info.attack_tag == tag::ELEMENTAL_BURST {
                    stat_nh(s, i, "sunny-morning-burst", 1800, &[(EM, 32.0 * m)]);
                }
            });
        }
        "surfsup" => {
            const BUFF: &str = "surfs-up-buff";
            stat(s, i, "surfs-up-hp%", -1, &[(HPP, 0.15 + r * 0.05)]);
            let n = var(0);
            let (n1, n2) = (n.clone(), n.clone());
            on_own(s, g, EV_SKILL, &g.key("surfs-up-skill"), move |s| {
                if !icd(s, i, "surfs-up-icd", 900) {
                    return;
                }
                n1.set(4);
                let live = n1.clone();
                atk_fn(s, i, BUFF, 840, move |_, ai, _| {
                    (ai.attack_tag == tag::NORMAL)
                        .then(|| sv(&[(DMG_P, (0.09 + r * 0.03) * live.get().min(4) as f64)]))
                });
            });
            on_react(s, &["vaporize"], &g.key("surfs-up-vape"), move |s, e| {
                if e.enemy.is_none() || e.actor != i || !g.active(s) || !on(s, i, BUFF) || on(s, i, "surfs-up-stack-gain-icd") {
                    return;
                }
                n2.set((n2.get() + 1).min(5));
                if n2.get() == 5 {
                    let n = n2.clone();
                    later(s, i, 30, move |_| n.set(4));
                }
                st(s, i, "surfs-up-stack-gain-icd", 90);
            });
            on_field_dmg(s, g, &g.key("surfs-up-dmg"), move |s, h| {
                if h.is(NA) && on(s, i, BUFF) && icd(s, i, "surfs-up-stack-loss-icd", 90) {
                    n.set((n.get() - 1).max(0));
                }
            });
        }
        "thrillingtalesofdragonslayers" => on_swap(s, &g.key("ttds-swap"), move |s, prev, next| {
            if next == i && s.mod_duration(i, "ttds-icd") < 60 {
                s.delete_mod(i, "ttds-icd");
            }
            if prev != i || !icd(s, i, "ttds-icd", 21 * 60) {
                return;
            }
            let c = s.active;
            if !on(s, c, "ttds") {
                stat(s, c, "ttds", 600, &[(ATKP, 0.18 + r * 0.06)]);
            }
        }),
        "tulaytullahsremembrance" => tulaytullah(s, g),
        "twinnephrite" => on_kill(s, &g.key("twinnephrite"), move |s, actor, _| {
            if actor == i && g.active(s) {
                stat(s, i, "twinnephrite", 900, &[(ATKP, 0.1 + r * 0.02)]);
            }
        }),
        "vividnotions" => {
            const PLUNGE_BUFF: &str = "dawns-first-hue";
            const CAST_BUFF: &str = "twilights-splendor";
            stat(s, i, "vividnotions-atk", -1, &[(ATKP, 0.21 + r * 0.07)]);
            atk_fn(s, i, "vividnotions-cd", -1, move |s, ai, _| {
                if ai.attack_tag != tag::PLUNGE {
                    return None;
                }
                let a = if on(s, i, PLUNGE_BUFF) { 0.21 + r * 0.07 } else { 0.0 };
                let b = if on(s, i, CAST_BUFF) { 0.3 + r * 0.1 } else { 0.0 };
                Some(sv(&[(CD, a + b)]))
            });
            on_state(s, &g.key("vividnotions-plunge"), move |s, _, next| {
                if next == AnimState::PlungeAttack {
                    st(s, i, PLUNGE_BUFF, 900);
                }
            });
            // Go does not check who cast the skill or burst.
            for ev in [EV_SKILL, EV_BURST] {
                on_ev(s, ev, &g.key("vividnotions-cast"), move |s| st(s, i, CAST_BUFF, 900));
            }
            on_dmg(s, g, &g.key("vividnotions"), move |s, h| {
                if !h.is(PLUNGE) || h.dur == 0.0 {
                    return;
                }
                let had = [PLUNGE_BUFF, CAST_BUFF].map(|k| (k, s.chars[i].mod_expiry(k)));
                later(s, i, 6, move |s| {
                    for (k, exp) in had {
                        if exp == s.chars[i].mod_expiry(k) {
                            s.delete_mod(i, k);
                        }
                    }
                });
            });
        }
        "wanderingevenstar" => {
            fn update(s: &mut Sim, g: G) {
                let v = (0.18 + g.r * 0.06) * s.non_extra_stat(g.i, EM);
                for c in 0..s.chars.len() {
                    let own = c == g.i;
                    let key = if own { "wanderingevenstar".to_string() } else { g.key("wanderingevenstar") };
                    let st = sv(&[(ATK, if own { v } else { v * 0.3 })]);
                    s.add_stat_mod(c, &key, 720, true, ATK, true, Box::new(move |_, _| Some(st)), None);
                }
                later(s, g.i, 600, move |s| update(s, g));
            }
            on_init(s, g, move |s| update(s, g));
        }
        "waveridingwhirl" => {
            let hydro = var(0);
            let h2 = hydro.clone();
            on_ev(s, EV_INITIALIZE, &g.key("waveridingwhirl"), move |s| {
                h2.set(count(s, |c| c.element == Element::Hydro).min(2));
            });
            on_own(s, g, EV_SKILL, &g.key("waveridingwhirl-skill"), move |s| {
                if icd(s, i, "waveridingwhirl-icd", 900) {
                    let v = 0.15 + 0.05 * r + (0.09 + 0.03 * r) * hydro.get() as f64;
                    stat(s, i, "waveridingwhirl-buff", 600, &[(HPP, v)]);
                }
            });
        }
        "thewidsith" => on_swap(s, &g.key("width"), move |s, _, next| {
            if next == i && icd(s, i, "widsith-icd", 1800) {
                let v = match s.rng.intn(3) {
                    0 => sv(&[(EM, 180.0 + r * 60.0)]),
                    1 => all_ele(0.36 + r * 0.12),
                    _ => sv(&[(ATKP, 0.45 + r * 0.15)]),
                };
                stat_v(s, i, "widsith", 600, v);
            }
        }),
        "wineandsong" => {
            on_own(s, g, EV_DASH, &g.key("wineandsong"), move |s| {
                stat(s, i, "wineandsong", 300, &[(ATKP, 0.15 + r * 0.05)]);
            });
            on_field_dmg(s, g, &g.key("wineandsong"), move |s, h| {
                if h.is(NA) {
                    let v = -(0.12 + r * 0.02);
                    s.add_stam_percent_mod(
                        &g.key("wineandsong"),
                        300,
                        Box::new(move |_, a| (if a == Action::Dash { v } else { 0.0 }, false)),
                    );
                }
            });
        }
        "wintersheavyheart" => on_init(s, g, move |s| {
            let cryo = count(s, |c| c.element == Element::Cryo).min(4);
            let electro = count(s, |c| c.element == Element::Electro).min(4 - cryo);
            let (cryo, electro) = (cryo as f64, electro as f64);
            let radiance = move |s: &Sim| on(s, i, POLESTAR_FIELD_KEY) || on(s, i, RADIANCE_SWIRL_KEY);
            stat_fn(s, i, "wintersheavyheart", -1, NO_STAT, move |s| {
                Some(if radiance(s) {
                    sv(&[(EM, (15.0 + 5.0 * r) * (cryo + electro))])
                } else {
                    sv(&[(EM, (18.0 + 6.0 * r) * cryo), (ATKP, (0.036 + 0.012 * r) * electro)])
                })
            });
            react(s, i, "wintersheavyheart-react", -1, move |s, ai| {
                if radiance(s) && tag::is_stellar(ai.attack_tag) {
                    (0.045 + 0.015 * r) * (cryo + electro)
                } else {
                    0.0
                }
            });
        }),
        _ => return false,
    }
    let _ = ri;
    true
}

/// The holder's HP changed on field: a drain, or a heal that was not all overheal.
fn on_hp_change(s: &mut Sim, g: G, key: &str, f: impl Fn(&mut Sim) + Clone + 'static) {
    let f2 = f.clone();
    on_drain(s, &g.key(&format!("{key}-drain")), move |s, c, amount| {
        if g.active(s) && c == g.i && amount > 0.0 {
            f(s);
        }
    });
    on_heal(s, &g.key(&format!("{key}-heal")), move |s, h| {
        if g.active(s) && h.target == g.i && h.amount > 0.0 && (h.amount - h.overheal).abs() > 1e-9 {
            f2(s);
        }
    });
}

fn angelos(s: &mut Sim, g: G) {
    const BUFF: &str = "angelos-heptades-buff";
    let i = g.i;
    let src = var(-1);
    let amount = var(0.0);
    stat(s, i, "angelos-heptades-atk", -1, &[(ATKP, 0.09 + g.r * 0.03)]);
    let live = amount.clone();
    on_init(s, g, move |s| {
        for c in 0..s.chars.len() {
            let live = live.clone();
            atk_fn(s, c, "pathfinders-light", -1, move |s, _, _| {
                if !on(s, i, BUFF) {
                    return None;
                }
                if c == s.active {
                    return Some(sv(&[(DMG_P, live.get())]));
                }
                s.chars[c].is_hexerei.then(|| sv(&[(DMG_P, live.get() * 0.5)]))
            });
        }
    });
    fn update(s: &mut Sim, g: G, from: i32, src: Var, amount: Var<f64>) {
        if src.get() != from {
            return;
        }
        if !on(s, g.i, BUFF) {
            amount.set(0.0);
            return;
        }
        amount.set((atk_non_extra(s, g.i) / 1000.0 * (0.07 + g.r * 0.03)).min(0.18 + g.r * 0.08));
        core_later(s, 30, move |s| update(s, g, from, src, amount));
    }
    on_shielded(s, &g.key("angelos-heptades-shielded"), move |s, owner| {
        if owner != i {
            return;
        }
        src.set(s.f);
        st(s, i, BUFF, 1200);
        update(s, g, s.f, src.clone(), amount.clone());
        if icd(s, i, "angelos-heptades-energy-icd", 14 * 60) {
            energy(s, i, "angelos-heptades-energy", 13.0 + g.r);
        }
    });
}

fn flowing_purity(s: &mut Sim, g: G) {
    const BOND: &str = "flowingpurity-bond";
    let i = g.i;
    let debt = var(0.0);
    let bonus = var(0.0);
    let b2 = bonus.clone();
    on_own(s, g, EV_SKILL, &g.key("flowingpurity-eledmg"), move |s| {
        if !icd(s, i, "flowingpurity-icd", 600) {
            return;
        }
        stat_v(s, i, "flowingpurity-eledmg-boost", 900, all_ele(0.06 + g.r * 0.02));
        if !on(s, i, BOND) {
            debt.set(0.0);
        }
        st(s, i, BOND, -1);
        let owed = 0.24 * s.char_max_hp(i);
        s.modify_hp_debt(i, owed);
        debt.set(debt.get() + s.chars[i].hp_debt);
        b2.set((debt.get() / 1000.0 * (0.015 + g.r * 0.005)).min(0.09 + g.r * 0.03));
    });
    on_heal(s, &g.key("flowingpurity-bondeledmg"), move |s, h| {
        if h.target == i && s.chars[i].hp_debt <= 0.0 && on(s, i, BOND) {
            s.delete_mod(i, BOND);
            let live = bonus.clone();
            stat_fn(s, i, "flowingpurity-bond-eledmg-boost", 900, NO_STAT, move |_| Some(all_ele(live.get())));
        }
    });
}

fn maelstrom(s: &mut Sim, g: G) {
    const BUFF: &str = "maelstrom-buff";
    const BONUS: &str = "maelstrom-bonus";
    let (i, r) = (g.i, g.r);
    let n = var(0);
    let live = n.clone();
    on_init(s, g, move |s| {
        for c in 0..s.chars.len() {
            let live = live.clone();
            stat_fn(s, c, "maelstrom-atkp-bonus", -1, ATKP, move |s| {
                if s.active != c || !on(s, i, BUFF) {
                    return None;
                }
                let hp = (s.char_max_hp(i) - 40000.0).max(0.0);
                let v = ((0.003 + r * 0.001) / 1000.0 * hp).min(0.06 + r * 0.02) * live.get() as f64;
                Some(sv(&[(ATKP, if on(s, i, BONUS) { v * 1.75 } else { v })]))
            });
        }
    });
    stat(s, i, "maelstrom-heal-bonus", -1, &[(HEAL, 0.03 + r * 0.01)]);
    on_heal(s, &g.key("maelstrom-heal"), move |s, h| {
        if h.caller != i {
            return;
        }
        stack(s, i, BUFF, &n, 3);
        let n = n.clone();
        stat_fn(s, i, BUFF, 600, HPP, move |s| {
            let v = (0.03 + r * 0.01) * n.get() as f64;
            Some(sv(&[(HPP, if on(s, i, BONUS) { v * 1.75 } else { v })]))
        });
    });
    on_react(s, &["freeze", "stellar-swirl"], &g.key("maelstrom-bonus-hook"), move |s, e| {
        if e.enemy.is_some() {
            st(s, i, BONUS, 300);
        }
    });
}

fn nocturne(s: &mut Sim, g: G) {
    const CD_KEY: &str = "nocturnes-curtain-call-buff-cd";
    let (i, r) = (g.i, g.r);
    let crit = 0.4 + r * 0.2;
    stat(s, i, "nocturnes-curtain-call-hp", -1, &[(HPP, 0.08 + r * 0.02)]);
    let buff = move |s: &mut Sim| {
        if !on(s, i, "nocturnes-curtain-call-icd") {
            energy(s, i, "nocturnes-curtain-call", 13.0 + r);
            st(s, i, "nocturnes-curtain-call-icd", 18 * 60);
        }
        stat(s, i, "nocturnes-curtain-call-buff-hp", 720, &[(HPP, 0.12 + r * 0.02)]);
        atk_fn(s, i, CD_KEY, 720, move |_, ai, _| tag::is_lunar(ai.attack_tag).then(|| sv(&[(CD, crit)])));
    };
    let key = g.key("nocturnes-curtain-call-buff");
    on_contrib(s, g, &key, move |s, _, ae| {
        if tag::is_lunar(ae.info.attack_tag) && on(s, i, CD_KEY) {
            ae.snapshot.stats[CD] += crit;
        }
    });
    on_dmg(s, g, &key, move |s, h| {
        if tag::is_lunar(h.tag) {
            buff(s);
        }
    });
    on_react(s, &["lunarcharged", "lunarbloom", "lunarcrystallize"], &key, move |s, e| {
        if e.actor == i {
            buff(s);
        }
    });
}

fn eye_of_perception(s: &mut Sim, g: G) {
    const BOUNCE: &str = "eye-of-perception-bounce";
    fn bounce(s: &mut Sim, from: Point, n: i32, ai: AttackInfo, snap: Snapshot) {
        let Some(e) = closest(s, from, 8.0, |s, e| !s.enemy_status_active(e, BOUNCE)) else { return };
        s.add_enemy_status(e, BOUNCE, 36, true);
        let pat = s.pat_circle_on_enemy(e, 0.6);
        let (ai2, snap2) = (ai.clone(), snap.clone());
        let done = Cell::new(false);
        let next = on_land(move |s, e, _| {
            if !done.replace(true) {
                bounce(s, s.enemies[e].pos, n + 1, ai2.clone(), snap2.clone());
            }
        });
        s.queue_attack_with_snap(ai, snap, pat, 10, if n == 4 { Vec::new() } else { vec![next] });
    }
    on_dmg(s, g, &g.key("perception"), move |s, h| {
        if h.is(NACA) && icd(s, g.i, "perception-icd", (13 - g.ri) * 60) {
            let mut ai = proc(g, "Eye of Preception Proc", 2.1 * g.r * 0.3);
            let snap = s.make_snapshot(g.i, &mut ai);
            bounce(s, s.player_pos, 0, ai, snap);
        }
    });
}

fn tulaytullah(s: &mut Sim, g: G) {
    const BUFF: &str = "tulaytullahsremembrance-na-dmg";
    let (i, r) = (g.i, g.r);
    let n = var(0);
    let src = var(0);
    stat_fn(s, i, "tulaytullahsremembrance-atkspd", -1, NO_STAT, move |s| {
        (s.anim_state == AnimState::NormalAttack).then(|| sv(&[(ATK_SPD, 0.075 + r * 0.025)]))
    });
    fn gain(s: &mut Sim, i: usize, from: i32, n: Var, src: Var) {
        if n.get() > 9 || src.get() != from {
            return;
        }
        n.set(n.get() + 1);
        later(s, i, 60, move |s| gain(s, i, from, n, src));
    }
    let (n1, s1) = (n.clone(), src.clone());
    on_own(s, g, EV_SKILL, &g.key("tulaytullahsremembrance"), move |s| {
        let from = s.f;
        n1.set(0);
        s1.set(from);
        let (n, src, live) = (n1.clone(), s1.clone(), n1.clone());
        later(s, i, 60, move |s| gain(s, i, from, n, src));
        atk_fn(s, i, BUFF, 840, move |_, ai, _| {
            (ai.attack_tag == tag::NORMAL).then(|| sv(&[(DMG_P, (0.036 + r * 0.012) * live.get() as f64)]))
        });
    });
    let n2 = n.clone();
    on_dmg(s, g, &g.key("tulaytullahsremembrance-ondmg"), move |s, h| {
        if h.is(NA) && icd(s, i, "tulaytullahsremembrance-icd", 18) {
            n2.set((n2.get() + 2).min(10));
        }
    });
    on_swap(s, &g.key("tulaytullahsremembrance-exit"), move |s, prev, _| {
        if prev == i && on(s, i, BUFF) {
            n.set(0);
            src.set(-1);
            s.delete_mod(i, BUFF);
        }
    });
}
