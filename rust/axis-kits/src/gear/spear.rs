//! Polearm passives (Go `internal/weapons/spear`).
use super::common::*;
use super::dsl::*;

/// Attach the passive of `key`; false when the polearm is unknown.
pub fn init(s: &mut Sim, g: G, key: &str) -> bool {
    let G { i, r, .. } = g;
    match key {
        "beginnersprotector" | "blacktassel" | "ironpoint" => {}
        "balladofthefjords" => on_init(s, g, move |s| {
            if ELES.iter().filter(|e| count(s, |c| c.element == **e) > 0).count() >= 3 {
                stat(s, i, "balladofthefjords", -1, &[(EM, 90.0 + 30.0 * r)]);
            }
        }),
        "blackcliffpole" => blackcliff(s, g),
        "bloodsoakedruins" => {
            on_own(s, g, EV_BURST, &g.key("bloodsoakedruins-burst"), move |s| {
                react_tags(s, i, "bloodsoakedruins-lc", 210, LC, 0.24 + r * 0.12);
            });
            on_react(s, &["lunarcharged"], &g.key("bloodsoakedruins-lunarcharged"), move |s, e| {
                if !g.active(s) || e.actor != i {
                    return;
                }
                stat(s, i, "bloodsoakedruins-cd", 360, &[(CD, 0.21 + r * 0.07)]);
                if icd(s, i, "bloodsoakedruins-energy-icd", 840) {
                    energy(s, i, "bloodsoakedruins", 11.0 + r);
                }
            });
        }
        "calamityqueller" => calamity(s, g),
        "thecatch" => {
            atk(s, i, "the-catch", -1, BURST, &[(DMG_P, 0.12 + 0.04 * r), (CR, 0.045 + 0.015 * r)]);
        }
        "crescentpike" => {
            on_own(s, g, EV_PARTICLE_RECEIVED, &g.key("cp"), move |s| st(s, i, "crescent-pike-buff", 300));
            on_dmg(s, g, &g.key("cpp"), move |s, h| {
                if h.is(NACA) && h.dmg != 0.0 && on(s, i, "crescent-pike-buff") {
                    hit_one(s, proc(g, "Crescent Pike Proc", 0.15 + r * 0.05), h.enemy_key, 1);
                }
            });
        }
        "crimsonmoonssemblance" => {
            // any character's Charged Attack counts while the holder is on field
            s.events.enemy_hit.subscribe(
                &g.key("crimsonmoonssemblance-hit"),
                Rc::new(move |s, _, ae| {
                    if ae.info.attack_tag == tag::EXTRA && g.active(s) && icd(s, i, "crimsonmoonssemblance-icd", 840) {
                        let debt = 0.25 * s.char_max_hp(i);
                        s.modify_hp_debt(i, debt);
                    }
                }),
            );
            stat_fn(s, i, "crimsonmoonssemblance-bonus", -1, DMG_P, move |s| {
                let debt = s.chars[i].hp_debt;
                let mut v = 0.0;
                if debt > 0.0 {
                    v += 0.08 + 0.04 * r;
                }
                if debt >= 0.3 * s.char_max_hp(i) {
                    v += 0.16 + 0.08 * r;
                }
                Some(sv(&[(DMG_P, v)]))
            });
        }
        "deathmatch" => deathmatch(s, g),
        "dialoguesofthedesertsages" => on_heal(s, &g.key("dialoguesofthedesertsages"), move |s, h| {
            if h.caller == i && icd(s, i, "dialoguesofthedesertsages-icd", 600) {
                energy(s, i, "dialoguesofthedesertsages", 6.0 + r * 2.0);
            }
        }),
        "disasterandremorse" => disaster(s, g),
        "dragonsbane" => vs_aura(s, g, "dragonbane", &[Element::Hydro, Element::Pyro], 0.16 + r * 0.04),
        "dragonspinespear" => frozen_proc(s, g, "dragonspine-spear", "Dragonspine Proc"),
        "engulfinglightning" => {
            let amount = move |s: &Sim| {
                let er = (s.non_extra_stat(i, ER) - 1.0).max(0.0);
                Some(sv(&[(ATKP, ((0.21 + 0.07 * r) * er).min(0.7 + 0.1 * r))]))
            };
            s.add_stat_mod(
                i,
                "engulfing-lightning",
                -1,
                false,
                ATKP,
                false,
                Box::new(move |s, _| amount(s)),
                Some(Box::new(move |s, _| amount(s))),
            );
            let log = move |s: &mut Sim| {
                if s.debug {
                    let er = (s.non_extra_stat(i, ER) - 1.0).max(0.0);
                    let event = s.log_new("weapon", i as i32, "engulfing lightning snapshot");
                    s.log_w(event, "er", er);
                }
            };
            s.set_mod_hooks(i, "engulfing-lightning", ModHooks { on_snapshot: Some(Rc::new(log)), ..Default::default() });
            on_own(s, g, EV_BURST, &g.key("engulfing"), move |s| {
                stat(s, i, "engulfing-er", 720, &[(ER, 0.25 + 0.05 * r)]);
            });
        }
        "favoniuslance" => favonius(s, g),
        "footprintoftherainbow" => on_own(s, g, EV_SKILL, &g.key("footprint"), move |s| {
            stat(s, i, "footprint-def", 900, &[(DEFP, 0.12 + r * 0.04)]);
        }),
        "fracturedhalo" => {
            for ev in [EV_BURST, EV_SKILL] {
                on_own(s, g, ev, &g.key("fracturedhalo"), move |s| {
                    stat_v(s, i, "fracturedhalo-atkp", 1200, sv(&[(ATKP, 0.18 + r * 0.06)]));
                });
            }
            for c in all(s) {
                react(s, c, "fracturedhalo-lc-dmg", -1, move |s, ai| {
                    if !LC.contains(&ai.attack_tag) {
                        return 0.0;
                    }
                    all(s)
                        .filter(|&h| on(s, h, "fracturedhalo-lc-buff"))
                        .map(|h| 0.3 + s.chars[h].weapon_refine as f64 * 0.1)
                        .fold(0.0_f64, f64::max)
                });
            }
            on_shielded(s, &g.key("fracturedhalo-shield"), move |s, owner| {
                if owner == i && on(s, i, "fracturedhalo-atkp") {
                    st(s, i, "fracturedhalo-lc-buff", 1200);
                }
            });
        }
        "frostbreath" => {
            on_init(s, g, move |s| {
                let trigger = move |s: &mut Sim, actor: usize| {
                    if actor != i || !icd(s, i, "frostbreath-buff-icd", 960) {
                        return;
                    }
                    stat(s, i, "frostbreath-atk", 900, &[(ATKP, 0.15 + r * 0.05)]);
                    for c in all(s) {
                        if icd(s, c, "frostbreath-energy-icd", 18) {
                            energy(s, c, "frostbreath-energy", 4.5 + r * 1.5);
                        }
                    }
                };
                for ev_id in [
                    EV_MELT, EV_FROZEN, EV_SUPERCONDUCT, EV_CRYSTALLIZE_CRYO,
                    EV_CRYSTALLIZE_HYDRO, EV_VAPORIZE, EV_ELECTROCHARGED,
                    EV_LUNAR_CHARGED, EV_LUNAR_BLOOM, EV_LUNAR_CRYSTALLIZE,
                ] {
                    s.subscribe(ev_id, &g.key("frostbreath-on-hydro-or-cryo-reaction"), move |s, ev| {
                        let actor = match ev {
                            Event::Melt { actor, .. }
                            | Event::Frozen { actor, .. }
                            | Event::Superconduct { actor, .. }
                            | Event::CrystallizeCryo { actor, .. }
                            | Event::CrystallizeHydro { actor, .. }
                            | Event::Vaporize { actor, .. }
                            | Event::ElectroCharged { actor, .. }
                            | Event::LunarCharged { actor, .. }
                            | Event::LunarBloom { actor, .. }
                            | Event::LunarCrystallize { actor, .. } => *actor,
                            _ => return,
                        };
                        trigger(s, actor);
                    });
                }
                const EXTRA: &[&str] = &["bloom", "swirl-cryo", "swirl-hydro", "shatter", "stellar-conduct", "stellar-swirl"];
                on_react(s, EXTRA, &g.key("frostbreath-on-hydro-or-cryo-reaction-extra"), move |s, e| {
                    trigger(s, e.actor);
                });
            });
        }
        "halberd" => on_dmg(s, g, &g.key("halberd"), move |s, h| {
            if h.is(NA) && icd(s, i, "halberd-icd", 600) {
                let mut ai = proc(g, "Halberd Proc", 1.2 + r * 0.4);
                ai.attack_tag = tag::NONE;
                hit_one(s, ai, h.enemy_key, 1);
            }
        }),
        "staffofhoma" => {
            stat(s, i, "homa-hp", -1, &[(HPP, 0.15 + r * 0.05)]);
            stat_extra(s, i, "homa-atk-buff", -1, ATK, move |s| {
                let low = if s.chars[i].hp_ratio <= 0.5 { 0.008 + r * 0.002 } else { 0.0 };
                (0.006 + r * 0.002 + low) * s.char_max_hp(i)
            });
        }
        "kitaincrossspear" => skill_energy(s, g, "kitain"),
        "lithicspear" => lithic(s, g),
        "lumidouceelegy" => {
            stat(s, i, "lumidouceelegy-atk-buff", -1, &[(ATKP, 0.11 + 0.04 * r)]);
            let n = var(0);
            let gain = move |s: &mut Sim| {
                let k = stack(s, i, "lumidouceelegy-bonus-buff", &n, 2);
                if k == 2 && icd(s, i, "lumidouceelegy-energy-icd", 720) {
                    energy(s, i, "lumidouceelegy-energy", r + 11.0);
                }
                let v = sv(&[(DMG_P, (0.05 * r + 0.13) * k as f64)]);
                atk_fn(s, i, "lumidouceelegy-bonus-buff", 480, move |_, _, _| Some(v));
            };
            let react_gain = gain.clone();
            on_react(s, &["burning"], &g.key("lumidouceelegy-on-burning"), move |s, e| {
                if e.enemy.is_some() && e.actor == i {
                    react_gain(s);
                }
            });
            on_dmg(s, g, &g.key("lumidouceelegy-on-damage"), move |s, h| {
                if h.ele == Element::Dendro && burning(s, h.enemy) {
                    gain(s);
                }
            });
        }
        "missivewindspear" => on_react(s, ALL_REACTIONS, &g.key("missive"), move |s, e| {
            if e.actor == i && g.active(s) {
                stat(s, i, "missive", 600, &[(ATKP, 0.09 + r * 0.03), (EM, 36.0 + r * 12.0)]);
            }
        }),
        "moonpiercer" => leaf(s, g, "moonpiercer-icd", "stillwood-moonshadow", (ATKP, 0.12 + r * 0.04)),
        "mountainbracingbolt" => {
            let v = [(DMG_P, 0.09 + r * 0.03)];
            atk(s, i, "mountain-bracing-bolt-base", -1, ART, &v);
            on_ev(s, EV_SKILL, &g.key("mountain-bracing-bolt"), move |s| {
                if !g.active(s) {
                    atk(s, i, "mountain-bracing-bolt-other", 480, ART, &v);
                }
            });
        }
        "primordialjadewingedspear" => {
            let n = var(0);
            on_field_dmg(s, g, &g.key("primordial"), move |s, _| {
                if on(s, i, "primordial-jade-spear-icd") {
                    return;
                }
                let k = stack(s, i, "primordial", &n, 7);
                st(s, i, "primordial-jade-spear-icd", 18);
                let dmg = if k == 7 { 0.09 + r * 0.03 } else { 0.0 };
                stat(s, i, "primordial", 360, &[(ATKP, k as f64 * (r * 0.007 + 0.025)), (DMG_P, dmg)]);
            });
        }
        "prospectorsdrill" => heal_symbols(s, g, "prospectors-drill", move |s, n| {
            let mut v = all_ele((0.055 + 0.015 * r) * n);
            v[ATKP] = (0.02 + 0.01 * r) * n;
            stat_v(s, i, "prospectors-drill", 600, v);
        }),
        "prospectorsshovel" => react(s, i, "prospectors-shovel", -1, move |s, ai| {
            let v = 0.09 + 0.03 * r;
            match ai.attack_tag {
                tag::EC_DAMAGE => v * 4.0,
                t if LC.contains(&t) => {
                    if s.get_moonsign_level() >= 2 {
                        v * 2.0
                    } else {
                        v
                    }
                }
                _ => 0.0,
            }
        }),
        "prototypestarglitter" => {
            let n = var(0);
            on_own(s, g, EV_SKILL, &g.key("prototype-starglitter"), move |s| {
                let k = stack(s, i, "prototype", &n, 2) as f64;
                atk(s, i, "prototype", 720, NACA, &[(ATKP, (0.06 + 0.02 * r) * k)]);
            });
        }
        "rightfulreward" => on_heal(s, &g.key("rightfulreward"), move |s, h| {
            if h.target == i && icd(s, i, "rightfulreward-icd", 600) {
                energy(s, i, "rightfulreward", 6.0 + r * 2.0);
            }
        }),
        "royalspear" => royal(s, g),
        "sacrificersstaff" => {
            let n = var(0);
            on_dmg(s, g, &g.key("sacrificersstaff"), move |s, h| {
                if h.is(ART) {
                    let k = stack(s, i, "sacrificersstaff-buff", &n, 3) as f64;
                    let v = [(ATKP, (0.06 + 0.02 * r) * k), (ER, (0.045 + 0.015 * r) * k)];
                    stat(s, i, "sacrificersstaff-buff", 300, &v);
                }
            });
        }
        "staffofthescarletsands" => {
            stat_extra(s, i, "scarletsands", -1, ATK, move |s| (0.39 + 0.13 * r) * s.non_extra_stat(i, EM));
            let (n, recent) = (var(0), var(0));
            on_field_dmg(s, g, &g.key("scarletsands"), move |s, h| {
                if !h.is(ART) || recent.get() >= 3 {
                    return;
                }
                recent.set(recent.get() + 1);
                let rc = recent.clone();
                later(s, i, 18, move |_| rc.set(rc.get() - 1));
                stack(s, i, "scarletsands-skill", &n, 3);
                let live = n.clone();
                stat_extra(s, i, "scarletsands-skill", 600, ATK, move |s| {
                    (0.21 + 0.07 * r) * s.non_extra_stat(i, EM) * live.get() as f64
                });
            });
        }
        "skywardspine" => {
            stat(s, i, "skyward spine", -1, &[(CR, 0.06 + r * 0.02), (ATK_SPD, 0.12)]);
            on_field_dmg(s, g, &g.key("skyward-spine"), move |s, h| {
                if h.is(NACA) && !on(s, i, "skyward-spine-icd") && s.rng.float64() <= 0.5 {
                    hit_box(s, proc(g, "Skyward Spine Proc", 0.25 + 0.15 * r), h.enemy, 0.1, 1);
                    st(s, i, "skyward-spine-icd", 120);
                }
            });
        }
        "songofthevigil" => on_react(s, ALL_REACTIONS, &g.key("song-of-the-vigil-on-reaction"), move |s, e| {
            if e.actor != i {
                return;
            }
            if icd(s, i, "song-of-the-vigil-energy-icd", 540) {
                energy(s, i, "song-of-the-vigil-energy", 3.0 + r);
            }
            if STELLAR_KINDS.contains(&e.kind) {
                stat(s, i, "song-of-the-vigil-atk", 720, &[(ATKP, 0.15 + r * 0.05)]);
            }
        }),
        "symphonistofscents" => {
            stat_fn(s, i, "symphonist-atkp", -1, ATKP, move |s| {
                let v = 0.09 + r * 0.03;
                Some(sv(&[(ATKP, if g.active(s) { v } else { v * 2.0 })]))
            });
            on_heal(s, &g.key("symphonist-of-scents"), move |s, h| {
                if h.caller != i {
                    return;
                }
                let v = [(ATKP, 0.24 + r * 0.08)];
                stat(s, i, "symphonist-chanson-de-baies", 180, &v);
                if h.target != i {
                    stat(s, h.target, "symphonist-chanson-de-baies", 180, &v);
                }
            });
        }
        "tamayurateinoohanashi" => on_own(s, g, EV_SKILL, &g.key("tamayuratei"), move |s| {
            stat_v(s, i, "tamayuratei", 600, sv(&[(ATKP, 0.15 + r * 0.05)]));
        }),
        "vortexvanquisher" => golden_majesty(s, g),
        "wavebreakersfin" => wavebreaker(s, g),
        "whitetassel" => atk(s, i, "whitetassel", -1, NA, &[(DMG_P, 0.18 + 0.06 * r)]),
        _ => return false,
    }
    true
}

fn calamity(s: &mut Sim, g: G) {
    let i = g.i;
    stat_v(s, i, "calamity-dmg", -1, all_ele(0.09 + 0.03 * g.r));
    let (n, last) = (var(0), var(0));
    fn gain(s: &mut Sim, i: usize, n: Var) {
        if n.get() < 6 {
            n.set(n.get() + 1);
            if n.get() != 6 {
                later(s, i, 60, move |s| gain(s, i, n));
            }
        }
    }
    on_own(s, g, EV_SKILL, &g.key("calamity-queller"), move |s| {
        let src = s.f;
        last.set(src);
        let (m, l) = (n.clone(), last.clone());
        later(s, i, 1200, move |_| {
            if l.get() == src {
                m.set(0);
            }
        });
        let m = n.clone();
        later(s, i, 60, move |s| gain(s, i, m));
        let live = n.clone();
        stat_fn(s, i, "calamity-consummation", 1200, NO_STAT, move |s| {
            let v = (0.024 + g.r * 0.008) * live.get() as f64;
            Some(sv(&[(ATKP, if g.active(s) { v } else { v * 2.0 })]))
        });
    });
}

fn deathmatch(s: &mut Sim, g: G) {
    let i = g.i;
    let (src, many) = (var(s.f), var(false));
    fn check(s: &mut Sim, g: G, src: Var, own: i32, many: Var<bool>) {
        if src.get() != own || !g.active(s) {
            return;
        }
        let pat = s.pat_circle_on_player(None, 8.0);
        let two = s.enemies_within_area(&pat).len() >= 2;
        let m = many.clone();
        later(s, g.i, 48, move |s| {
            if g.active(s) {
                m.set(two);
            }
        });
        later(s, g.i, 60, move |s| check(s, g, src, own, many));
    }
    let (a, own, m) = (src.clone(), s.f, many.clone());
    later(s, i, 60, move |s| check(s, g, a, own, m));
    let m = many.clone();
    on_swap(s, &g.key("deathmatch"), move |s, _, _| {
        if g.active(s) {
            src.set(s.f);
            let (a, own, m) = (src.clone(), s.f, m.clone());
            later(s, i, 60, move |s| check(s, g, a, own, m));
        }
    });
    stat_fn(s, i, "deathmatch", -1, NO_STAT, move |_| {
        let v = 0.12 + 0.04 * g.r;
        Some(if many.get() { sv(&[(ATKP, v), (DEFP, v)]) } else { sv(&[(ATKP, 0.18 + 0.06 * g.r)]) })
    });
}

fn disaster(s: &mut Sim, g: G) {
    const PATH: &str = "path-of-conflict";
    // (modifier, attacks it buffs and that extend the other one, extension cooldown)
    const SIDES: [(&str, &[i32], &str); 2] = [
        ("unforgivable", NACA, "disaster-remorse-na-ca-icd"),
        ("irreparable", ART_BURST, "disaster-remorse-skill-burst-icd"),
    ];
    let i = g.i;
    let bonus = 0.4 + 0.1 * (g.r - 1.0);
    let clear = move |s: &mut Sim| {
        for (key, _, _) in SIDES {
            s.delete_mod(i, key);
        }
    };
    let key = g.key("disaster-remorse");
    on_own(s, g, EV_SKILL, &key, move |s| {
        if !icd(s, i, "disaster-remorse-proc", 1080) {
            return;
        }
        st(s, i, PATH, 1020);
        for (key, tags, _) in SIDES {
            atk_fn(s, i, key, 180, move |s, ai, _| {
                let v = if s.get_hexerei_count() >= 2 { bonus * 1.75 } else { bonus };
                tags.contains(&ai.attack_tag).then(|| sv(&[(DMG_P, v)]))
            });
        }
        later(s, i, 1020, clear);
    });
    on_hit(s, g, &format!("{key}-extend"), move |s, _, ae| {
        if !on(s, i, PATH) {
            return;
        }
        for (k, (_, tags, cd)) in SIDES.iter().enumerate() {
            if tags.contains(&ae.info.attack_tag) && icd(s, i, cd, 6) {
                s.extend_mod(i, SIDES[1 - k].0, 60);
            }
        }
    });
    on_swap(s, &format!("{key}-swap"), move |s, prev, _| {
        if prev == i {
            clear(s);
            s.delete_mod(i, PATH);
        }
    });
}
