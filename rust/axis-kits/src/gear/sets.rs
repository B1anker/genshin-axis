//! Artifact set bonuses (Go `internal/artifacts`).
use super::dsl::*;

/// Characters whose own Noblesse buff arrives one frame late (Go `hacks.RegisterNOSpecialChar`).
const NOBLESSE_SPECIAL: &[&str] = &["aetheranemo", "aethercryo", "aloy", "beidou", "ganyu", "lumineanemo", "luminecryo", "ningguang", "sayu"];
const SUPERCONDUCT_SHRED_KEY: &str = "superconduct-phys-shred";

/// The unconditional stat bonus of a 2-piece: `(set, modifier key, stat, amount)`.
const TWO_PIECE: &[(&str, &str, usize, f64)] = &[
    ("adaycarvedfromrisingwinds", "a-day-carved-from-rising-winds-2pc", ATKP, 0.18),
    ("archaicpetra", "archaic-2pc", GEO_P, 0.15),
    ("berserker", "berserker-2pc", CR, 0.12),
    ("blizzardstrayer", "bs-2pc", CRYO_P, 0.15),
    ("bloodstainedchivalry", "bloodstained-2pc", PHY_P, 0.25),
    ("braveheart", "braveheart-2pc", ATKP, 0.18),
    ("celestialgift", "celestialgift-2pc", ER, 0.2),
    ("crimsonwitchofflames", "crimson-2pc", PYRO_P, 0.15),
    ("deepwoodmemories", "dm-2pc", DENDRO_P, 0.15),
    ("defenderswill", "defenderswill-2pc", DEFP, 0.30),
    ("desertpavilionchronicle", "desert-2pc", ANEMO_P, 0.15),
    ("disenchantmentindeepshadow", "disenchantment-2pc", ATKP, 0.18),
    ("echoesofanoffering", "echoes-2pc", ATKP, 0.18),
    ("emblemofseveredfate", "emblem-2pc", ER, 0.20),
    ("empyreansojourn", "empyrean-2pc", ER, 0.20),
    ("epochaladvent", "epochal-2pc", ATKP, 0.18),
    ("finaleofthedeepgalleries", "deep-galleries-2pc", CRYO_P, 0.15),
    ("flowerofparadiselost", "flower-2pc", EM, 80.0),
    ("fragmentofharmonicwhimsy", "fragmentofharmonicwhimsy-2pc", ATKP, 0.18),
    ("gildeddreams", "gd-2pc", EM, 80.0),
    ("gladiatorsfinale", "glad-2pc", ATKP, 0.18),
    ("heartofdepth", "hod-2pc", HYDRO_P, 0.15),
    ("heartofthefurnace", "furnace-2pc", ATKP, 0.18),
    ("huskofopulentdreams", "husk-2pc", DEFP, 0.30),
    ("instructor", "instructor-2pc", EM, 80.0),
    ("maidenbeloved", "maiden-2pc", HEAL, 0.15),
    ("nighttimewhispersintheechoingwoods", "nighttimewhispers-2pc", ATKP, 0.18),
    ("nymphsdream", "nd-2pc", HYDRO_P, 0.15),
    ("oceanhuedclam", "ohc-2pc", HEAL, 0.15),
    ("paleflame", "pf-2pc", PHY_P, 0.25),
    ("resolutionofsojourner", "sojourner-2pc", ATKP, 0.18),
    ("scarletproof", "scarletproof-2pc", ATKP, 0.18),
    ("scholar", "scholar-2pc", ER, 0.20),
    ("shimenawasreminiscence", "shim-2pc", ATKP, 0.18),
    ("songofdayspast", "sodp-2pc", HEAL, 0.15),
    ("tenacityofthemillelith", "tom-2pc", HPP, 0.20),
    ("theexile", "exile-2pc", ER, 0.20),
    ("thunderingfury", "tf-2pc", ELECTRO_P, 0.15),
    ("unfinishedreverie", "unfinishedreverie-2pc", ATKP, 0.18),
    ("vermillionhereafter", "verm-2pc", ATKP, 0.18),
    ("viridescentvenerer", "vv-2pc", ANEMO_P, 0.15),
    ("vourukashasglow", "vg-2pc", HPP, 0.20),
    ("wandererstroupe", "wt-2pc", EM, 80.0),
];

/// Attach the bonuses of `count` pieces of set `key`.
pub fn init(s: &mut Sim, idx: usize, key: &str, count: i32) {
    let g = G::new(s, idx, 1);
    if count >= 2 {
        match TWO_PIECE.iter().find(|x| x.0 == key) {
            Some((_, k, st, v)) => stat(s, idx, k, -1, &[(*st, *v)]),
            None => two(s, g, key),
        }
    }
    if count >= 4 {
        four(s, g, key);
    }
}

fn two(s: &mut Sim, g: G, key: &str) {
    let i = g.i;
    match key {
        "aubadeofmorningstarandmoon" => on_init(s, g, move |s| stat(s, i, "aubade-2pc", -1, &[(EM, 80.0)])),
        "nightoftheskysunveiling" => on_init(s, g, move |s| stat(s, i, "skys-unveiling-2pc", -1, &[(EM, 80.0)])),
        "silkenmoonsserenade" => on_init(s, g, move |s| stat(s, i, "silken-moon-2pc", -1, &[(ER, 0.2)])),
        "retracingbolide" => s.add_shield_bonus_mod("bolide-2pc", -1, Box::new(|| (0.35, false))),
        "gambler" => atk(s, i, "gambler-2pc", -1, &[tag::ELEMENTAL_ART], &[(DMG_P, 0.20)]),
        "goldentroupe" => atk(s, i, "troupe-2pc", -1, ART, &[(DMG_P, 0.2)]),
        "longnightsoath" => atk(s, i, "longnightsoath-2pc", -1, PLUNGE, &[(DMG_P, 0.25)]),
        "marechausseehunter" => atk(s, i, "mh-2pc", -1, NACA, &[(DMG_P, 0.15)]),
        "martialartist" => atk(s, i, "martialartist-2pc", -1, NACA, &[(DMG_P, 0.15)]),
        "noblesseoblige" => atk(s, i, "nob-2pc", -1, BURST, &[(DMG_P, 0.20)]),
        "obsidiancodex" => stat_fn(s, i, "obsidiancodex-2pc", -1, NO_STAT, move |s| {
            (s.ns_has_blessing(i) && s.active == i).then(|| sv(&[(DMG_P, 0.15)]))
        }),
        "scrolloftheheroofcindercity" => {
            on_ev(s, EV_NIGHTSOUL_BURST, &g.key("scroll-2pc"), move |s| energy(s, i, "scroll-2pc", 6.0))
        }
        // lavawalker and thundersoother only raise resistance, which Go leaves out.
        _ => {}
    }
}

fn four(s: &mut Sim, g: G, key: &str) {
    let i = g.i;
    match key {
        "adaycarvedfromrisingwinds" => on_dmg(s, g, &g.key("a-day-carved-from-rising-winds-4pc"), move |s, h| {
            if !h.is(NACA) && !h.is(ART_BURST) {
                return;
            }
            stat(s, i, "blessing-of-pastoral-winds", 360, &[(ATKP, 0.25)]);
            if s.chars[i].is_hexerei {
                stat(s, i, "resolve-of-pastoral-winds", 360, &[(CR, 0.2)]);
            }
        }),
        "archaicpetra" => {
            fn enable(s: &mut Sim, i: usize, ele: Element) {
                let l = s.log_new("artifact", i as i32, "archaic petra proc'd");
                s.log_w(l, "ele", ele as i32);
                let st = sv(&[(ele.dmg_stat(), 0.35)]);
                for c in all(s) {
                    stat_v(s, c, "archaic-4pc", 600, st);
                }
            }
            s.on(EV_SHIELDED, &g.key("archaic-4pc"), move |s, ev| {
                let Event::Shielded { typ, .. } = ev else { return };
                if s.active != i || *typ != shield_type::CRYSTALLIZE {
                    return;
                }
                if let Some(ele) = s.shield_of_type(*typ).map(|x| x.ele) {
                    enable(s, i, ele);
                }
            });
            on_react(s, &["lunarcrystallize"], &g.key("archaic-4pc"), move |s, _| {
                if s.active == i {
                    enable(s, i, Element::Hydro);
                }
            });
        }
        "aubadeofmorningstarandmoon" => on_init(s, g, move |s| {
            const FIELD: &str = "aubade-4pc-onfield";
            let buff = if s.get_moonsign_level() >= 2 { 0.2 + 0.4 } else { 0.2 };
            on_swap(s, &g.key("aubade-4pc"), move |s, prev, next| {
                if prev == i {
                    s.delete_mod(i, FIELD);
                } else if next == i {
                    // The swap frame is time zero. The last hit at three
                    // full seconds still benefits. Status expiry is exclusive.
                    st(s, i, FIELD, 3 * 60 + 1);
                }
            });
            react(s, i, "aubade-4pc-dmg", -1, move |s, ai| {
                if (s.active == i && !on(s, i, FIELD)) || !tag::is_lunar(ai.attack_tag) { 0.0 } else { buff }
            });
        }),
        "berserker" => atk_fn(s, i, "berserker-4pc", -1, move |s, _, _| {
            (s.chars[i].hp_ratio <= 0.7).then(|| sv(&[(CR, 0.24)]))
        }),
        "blizzardstrayer" => {
            fn crit(s: &Sim, e: usize) -> f64 {
                if s.enemies[e].aura_dura(mod_key::FROZEN) > ZERO_DUR {
                    0.4
                } else if aura(s, e, &[Element::Cryo]) {
                    0.2
                } else {
                    0.0
                }
            }
            atk_fn(s, i, "bs-4pc", -1, |s, _, e| {
                let cr = e.map_or(0.0, |e| crit(s, e));
                (cr > 0.0).then(|| sv(&[(CR, cr)]))
            });
            on_contrib(s, g, &g.key("bs-4pc-lunarcharge"), |s, e, ae| ae.snapshot.stats[CR] += crit(s, e));
        }
        "bloodstainedchivalry" => on_kill(s, &g.key("bloodstained-4pc"), move |s, actor, _| {
            if actor != i || s.active != i {
                return;
            }
            atk(s, i, "bloodstained-4pc-dmg%", 600, CA, &[(DMG_P, 0.50)]);
            s.add_stam_percent_mod(
                "bloodstained-4pc-stamina",
                600,
                Box::new(|_, a| (if a == Action::Charge { -1.0 } else { 0.0 }, false)),
            );
        }),
        "retracingbolide" => atk_fn(s, i, "bolide-4pc", -1, move |s, ai, _| {
            (NACA.contains(&ai.attack_tag) && s.character_is_shielded(i, s.active)).then(|| sv(&[(DMG_P, 0.4)]))
        }),
        "braveheart" => {
            if s.flags.damage_mode {
                atk_fn(s, i, "braveheart-4pc", -1, |s, _, e| {
                    let e = &s.enemies[e?];
                    (e.hp / e.max_hp > 0.5).then(|| sv(&[(DMG_P, 0.30)]))
                });
            }
        }
        "celestialgift" => on_init(s, g, move |s| celestial_gift(s, g)),
        "crimsonwitchofflames" => {
            const STACKS: &str = "crimson-4pc-stacks";
            let n = var(0);
            on_own(s, g, EV_SKILL, &format!("{}-cw-4pc", g.k), move |s| {
                let n = stack(s, i, STACKS, &n, 3);
                note(s, i, "crimson witch 4pc adding stack", "current stacks", n);
                stat(s, i, STACKS, 600, &[(PYRO_P, 0.15 * 0.5 * n as f64)]);
            });
            react(s, i, "crimson-4pc", -1, |_, ai| match ai.attack_tag {
                tag::OVERLOAD_DAMAGE | tag::BURNING_DAMAGE | tag::BURGEON => 0.4,
                _ if ai.amped => 0.15,
                _ => 0.0,
            });
        }
        "deepwoodmemories" => on_dmg(s, g, &g.key("dm-4pc"), move |s, h| {
            if h.is(ART_BURST) {
                s.add_enemy_resist_mod(h.enemy, "dm-4pc", Element::Dendro, -0.3, 480, true);
                note(s, i, "dm 4pc proc", "char", i as i32);
            }
        }),
        "desertpavilionchronicle" => on_dmg(s, g, &g.key("desert-4pc"), move |s, h| {
            if !h.is(CA) {
                return;
            }
            stat_fn(s, i, "desert-4pc-spd", 900, NO_STAT, |s| {
                (s.anim_state == AnimState::NormalAttack).then(|| sv(&[(ATK_SPD, 0.1)]))
            });
            atk(s, i, "desert-4pc-dmg", 900, NACAPL, &[(DMG_P, 0.4)]);
        }),
        "disenchantmentindeepshadow" => {
            fn shredded(s: &Sim, e: usize) -> bool {
                s.enemy_status_active(e, SUPERCONDUCT_SHRED_KEY)
                    || s.enemy_status_active(e, axis_core::stellar::STELLAR_CONDUCT_SHRED_KEY)
            }
            react(s, i, "disenchantment-4pc-dmg", -1, |_, ai| match ai.attack_tag {
                tag::SUPERCONDUCT_DAMAGE => 0.8,
                tag::DIRECT_STELLAR_CONDUCT => 0.4,
                _ => 0.0,
            });
            atk_fn(s, i, "disenchantment-4pc-cr", -1, |s, _, e| shredded(s, e?).then(|| sv(&[(CR, 0.16)])));
            on_contrib(s, g, &g.key("disenchantment-4pc-superconduct"), |s, e, ae| {
                if shredded(s, e) {
                    ae.snapshot.stats[CR] += 0.16;
                }
            });
        }
        "echoesofanoffering" => echoes(s, g),
        "emblemofseveredfate" => atk_fn(s, i, "emblem-4pc", -1, move |s, ai, _| {
            BURST.contains(&ai.attack_tag).then(|| sv(&[(DMG_P, (0.25 * s.non_extra_stat(i, ER)).min(0.75))]))
        }),
        "empyreansojourn" => atk(s, i, "empyrean-4pc-self", -1, ART_BURST, &[(DMG_P, 0.25)]),
        "epochaladvent" => epochal(s, g),
        "theexile" => on_own(s, g, EV_BURST, &g.key("exile-4pc"), move |s| {
            if all(s).any(|c| on(s, c, "exile-4pc")) {
                return;
            }
            for c in all(s).filter(|c| *c != i) {
                st(s, c, "exile-4pc", 360);
                for t in [120, 240, 360] {
                    later(s, c, t, move |s| energy(s, c, "exile-4pc", 2.0));
                }
            }
        }),
        "finaleofthedeepgalleries" => {
            const NORMAL: &str = "deep-galleries-4pc-normal-debuff";
            const BURST_OFF: &str = "deep-galleries-4pc-burst-debuff";
            atk_fn(s, i, "deep-galleries-4pc", -1, move |s, ai, _| {
                let off = match ai.attack_tag {
                    tag::NORMAL => NORMAL,
                    tag::ELEMENTAL_BURST => BURST_OFF,
                    _ => return None,
                };
                (s.chars[i].energy == 0.0 && !on(s, i, off)).then(|| sv(&[(DMG_P, 0.6)]))
            });
            on_dmg(s, g, &g.key("deep-galleries-4pc"), move |s, h| {
                let (key, field) = match h.tag {
                    tag::NORMAL => (BURST_OFF, "burst_buff_stop_expiry"),
                    tag::ELEMENTAL_BURST => (NORMAL, "normal_buff_stop_expiry"),
                    _ => return,
                };
                st(s, i, key, 360);
                let f = s.f + 360;
                note(s, i, "deep galleries 4pc stop playing", field, f);
            });
        }
        "flowerofparadiselost" => {
            const BUFF: &str = "flower-4pc-buff";
            fn bonus(t: i32) -> f64 {
                match t {
                    tag::BLOOM | tag::HYPERBLOOM | tag::BURGEON => 0.4,
                    tag::DIRECT_LUNAR_BLOOM => 0.1,
                    _ => 0.0,
                }
            }
            react(s, i, "flower-4pc", -1, |_, ai| bonus(ai.attack_tag));
            let n = var(0);
            on_react(s, &["bloom", "hyperbloom", "burgeon", "lunarbloom"], &g.key("flower-4pc"), move |s, e| {
                if (e.kind == "bloom" && e.enemy.is_none()) || e.actor != i || !icd(s, i, "flower-4pc-icd", 60) {
                    return;
                }
                let c = stack(s, i, BUFF, &n, 4);
                note(s, i, "flower of paradise lost 4pc adding stack", "stacks", c);
                let n = n.clone();
                react(s, i, BUFF, 600, move |_, ai| bonus(ai.attack_tag) * n.get() as f64 * 0.25);
            });
        }
        "fragmentofharmonicwhimsy" => {
            const BUFF: &str = "fragmentofharmonicwhimsy-4pc";
            let n = var(0);
            on_debt(s, &g.key("fragmentofharmonicwhimsy-hp-debt"), move |s, c, amt| {
                if c == i && amt != 0.0 {
                    let v = 0.18 * stack(s, i, BUFF, &n, 3) as f64;
                    stat_v(s, i, BUFF, 360, sv(&[(DMG_P, v)]));
                }
            });
        }
        "gambler" => on_kill(s, &g.key("gambler-4pc"), move |s, actor, _| {
            if on(s, i, "gambler-4pc-icd") || actor != i || s.active != i {
                return;
            }
            s.reset_action_cooldown(i, Action::Skill);
            s.log_new("artifact", i as i32, "gambler-4pc proc'd");
            st(s, i, "gambler-4pc-icd", 900);
        }),
        "gildeddreams" => on_react(s, ALL_REACTIONS, &g.key("gd-4pc"), move |s, e| {
            if e.actor != i || !icd(s, i, "gd-4pc-icd", 480) {
                return;
            }
            let (same, other) = others_by_element(s, g);
            let (em, atkp) = (50.0 * other.min(3) as f64, 0.14 * same.min(3) as f64);
            stat_v(s, i, "gd-4pc", 480, sv(&[(EM, em), (ATKP, atkp)]));
            let l = s.log_new("artifact", i as i32, "gilded dreams proc'd");
            s.log_w(l, "em", em);
            s.log_w(l, "atk", atkp);
        }),
        "gladiatorsfinale" => on_init(s, g, move |s| {
            if matches!(s.chars[i].weapon_class, WeaponClass::Spear | WeaponClass::Sword | WeaponClass::Claymore) {
                atk(s, i, "glad-4pc", -1, NA, &[(DMG_P, 0.35)]);
            }
        }),
        "goldentroupe" => {
            let v = var(0.25);
            let last = var(-1);
            fn gain(s: &mut Sim, i: usize, v: &Var<f64>) {
                v.set(0.5);
                s.log_new("artifact", i as i32, "golden troupe 4pc proc'd");
            }
            let (v1, v2) = (v.clone(), v.clone());
            on_swap(s, &g.key("troupe-4pc"), move |s, prev, next| {
                if prev == i {
                    last.set(-1);
                    gain(s, i, &v1);
                } else if next == i {
                    let src = s.f;
                    last.set(src);
                    let (last, v) = (last.clone(), v1.clone());
                    core_later(s, 120, move |s| {
                        if last.get() == src && s.active == i {
                            v.set(0.25);
                            s.log_new("artifact", i as i32, "golden troupe 4pc lost");
                        }
                    });
                }
            });
            atk_fn(s, i, "troupe-4pc", -1, move |_, ai, _| {
                ART.contains(&ai.attack_tag).then(|| sv(&[(DMG_P, v2.get())]))
            });
            on_init(s, g, move |s| {
                if s.active != i {
                    gain(s, i, &v);
                }
            });
        }
        "heartofdepth" => on_own(s, g, EV_SKILL, &format!("{}-hod-4pc", g.k), move |s| {
            atk(s, i, "hod-4pc", 900, NACA, &[(DMG_P, 0.30)])
        }),
        "heartofthefurnace" => {
            let add = move |s: &mut Sim| {
                stat(s, i, "furnace-4pc-atk", 720, &[(ATKP, 0.12)]);
                for c in all(s) {
                    react(s, c, "furnace-4pc-react", 720, |_, ai| if tag::is_stellar(ai.attack_tag) { 0.50 } else { 0.0 });
                }
            };
            on_react(s, STELLAR_KINDS, &g.key("furnace-4pc"), move |s, e| {
                if e.actor == i {
                    add(s);
                }
            });
            on_dmg(s, g, &g.key("furnace-4pc"), move |s, h| {
                if tag::is_stellar(h.tag) {
                    add(s);
                }
            });
        }
        "huskofopulentdreams" => husk(s, g),
        "instructor" => on_react(s, ALL_REACTIONS, &g.key("instructor-4pc"), move |s, e| {
            if s.active == i && e.actor == i {
                for c in all(s) {
                    stat(s, c, "instructor-4pc", 480, &[(EM, 120.0)]);
                }
            }
        }),
        "lavawalker" => atk_fn(s, i, "lavawalker-4pc", -1, |s, _, e| {
            aura(s, e?, &[Element::Pyro]).then(|| sv(&[(DMG_P, 0.35)]))
        }),
        "longnightsoath" => {
            let n = Rc::new(RefreshStacks::new(5));
            let live = n.clone();
            on_dmg(s, g, &g.key("longnightsoath-4pc"), move |s, h| {
                let (key, add) = match h.tag {
                    tag::PLUNGE => ("longnightsoath-icd-plunge", 1),
                    tag::EXTRA => ("longnightsoath-icd-charge", 2),
                    tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD => ("longnightsoath-icd-skill", 2),
                    _ => return,
                };
                if !icd(s, i, key, 60) {
                    return;
                }
                for _ in 0..add {
                    RefreshStacks::add(&n, s, i, 360);
                }
                let l = s.log_new("artifact", i as i32, "adding long night's oath stacks");
                s.log_w(l, "count", add);
                s.log_w(l, "total", n.count());
            });
            atk_fn(s, i, "longnightsoath-4pc", -1, move |_, ai, _| {
                PLUNGE.contains(&ai.attack_tag).then(|| sv(&[(DMG_P, 0.15 * live.count() as f64)]))
            });
        }
        "maidenbeloved" => {
            for ev in [EV_BURST, EV_SKILL] {
                on_own(s, g, ev, &g.key("maiden-4pc"), move |s| {
                    for c in all(s) {
                        s.add_heal_bonus_mod_for(c, "maiden-4pc", 600, true, Box::new(|_, _| 0.2));
                    }
                    let f = s.f + 600;
                    note(s, i, "maiden 4pc proc", "expiry (without hitlag)", f);
                });
            }
        }
        "marechausseehunter" => {
            let n = var(0);
            let change = move |s: &mut Sim| {
                stack(s, i, "mh-4pc", &n, 3);
                let n = n.clone();
                stat_fn(s, i, "mh-4pc", 300, CR, move |_| Some(sv(&[(CR, 0.12 * n.get() as f64)])));
            };
            let c2 = change.clone();
            on_drain(s, &g.key("mh-4pc-drain"), move |s, c, amt| {
                if c == i && s.active == i && amt > 0.0 {
                    change(s);
                }
            });
            on_heal(s, &g.key("mh-4pc-heal"), move |s, h| {
                if s.active == i && h.target == i && h.amount > 0.0 && (h.amount - h.overheal).abs() > 1e-9 {
                    c2(s);
                }
            });
        }
        "martialartist" => on_own(s, g, EV_SKILL, &g.key("martialartist-4pc"), move |s| {
            atk(s, i, "martialartist-4pc", 480, NACA, &[(DMG_P, 0.25)])
        }),
        "nightoftheskysunveiling" => on_init(s, g, move |s| {
            const INTENT: &str = "gleaming-moon-intent-cr";
            let cr = [0.0, 0.15, 0.30][s.get_moonsign_level().clamp(0, 2) as usize];
            on_react(s, &["lunarcrystallize", "lunarcharged", "lunarbloom"], &g.key("skys-unveiling-4pc-lc"), move |s, e| {
                if e.enemy.is_some() && s.active == i {
                    stat_nh(s, i, INTENT, 240, &[(CR, cr)]);
                }
            });
            moon_team_bonus(s, "gleaming-moon-intent-reaction", INTENT);
        }),
        "nighttimewhispersintheechoingwoods" => nighttime(s, g),
        "noblesseoblige" => on_own(s, g, EV_BURST, &g.key("nob-4pc"), move |s| {
            for c in all(s) {
                let late = c == i && NOBLESSE_SPECIAL.contains(&g.k);
                later(s, c, late as i32, move |s| stat(s, c, "nob-4pc", 720, &[(ATKP, 0.2)]));
            }
            let f = s.f + 720;
            note(s, i, "noblesse 4pc proc", "expiry (without hitlag)", f);
        }),
        "nymphsdream" => {
            const KEYS: [&str; 5] = ["nd-normal", "nd-charged", "nd-plunge", "nd-skill", "nd-burst"];
            stat_fn(s, i, "nd-4pc", -1, NO_STAT, move |s| {
                let n = KEYS.iter().filter(|k| on(s, i, k)).count().min(3);
                Some(match n {
                    0 => new_stats(),
                    _ => sv(&[(ATKP, 0.09 * n as f64 - 0.02), (HYDRO_P, [0.04, 0.04 + 0.05, 0.04 + 0.05 + 0.06][n - 1])]),
                })
            });
            on_field_dmg(s, g, &format!("{}-nd-4pc", g.k), move |s, h| {
                let k = match h.tag {
                    tag::NORMAL => KEYS[0],
                    tag::EXTRA => KEYS[1],
                    tag::PLUNGE => KEYS[2],
                    tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD => KEYS[3],
                    tag::ELEMENTAL_BURST => KEYS[4],
                    _ => return,
                };
                st(s, i, k, 480);
            });
        }
        "obsidiancodex" => {
            let used = var(0.0);
            s.on(EV_NIGHTSOUL_CONSUME, &g.key("obsidiancodex-4pc"), move |s, ev| {
                let Event::NightsoulConsume { char_idx, amount } = ev else { return };
                if *char_idx != i || s.active != i || on(s, i, "obsidiancodex-4pc-icd") {
                    return;
                }
                used.set(used.get() + *amount);
                if used.get() >= 1.0 {
                    used.set(0.0);
                    st(s, i, "obsidiancodex-4pc-icd", 60);
                    stat_v(s, i, "obsidiancodex-4pc", 360, sv(&[(CR, 0.4)]));
                }
            });
        }
        "oceanhuedclam" => clam(s, g),
        "paleflame" => {
            const BUFF: &str = "pf-4pc";
            let n = var(0);
            on_field_dmg(s, g, &g.key("pf4"), move |s, h| {
                if !h.is(ART) || on(s, i, "pf-4pc-icd") {
                    return;
                }
                let n = stack(s, i, BUFF, &n, 2);
                note(s, i, "paleflame gained stack", "stacks", n);
                st(s, i, "pf-4pc-icd", 18);
                let phys = if n == 2 { 0.25 } else { 0.0 };
                stat_v(s, i, BUFF, 420, sv(&[(PHY_P, phys), (ATKP, 0.09 * n as f64)]));
            });
        }
        "resolutionofsojourner" => atk(s, i, "sojourner-4pc", -1, CA, &[(CR, 0.30)]),
        "scarletproof" => on_react(s, &["stellar-swirl"], &g.key("scarletproof-4pc"), move |s, e| {
            if e.actor == i {
                stat(s, i, "scarletproof-4pc-cr", 600, &[(CR, 0.16)]);
                react_tags(s, i, "scarletproof-4pc-dmg", 600, &[tag::REACTION_STELLAR_SWIRL, tag::DIRECT_STELLAR_SWIRL], 0.40);
            }
        }),
        "scholar" => on_own(s, g, EV_PARTICLE_RECEIVED, &g.key("scholar-4pc"), move |s| {
            if !icd(s, i, "scholar-4pc-icd", 180) {
                return;
            }
            for c in all(s) {
                if matches!(s.chars[c].weapon_class, WeaponClass::Bow | WeaponClass::Catalyst) {
                    energy(s, c, "scholar-4pc", 3.0);
                }
            }
        }),
        "scrolloftheheroofcindercity" => scroll(s, g),
        "shimenawasreminiscence" => on_own(s, g, EV_SKILL, &g.key("shim-4pc"), move |s| {
            if s.chars[i].energy < 15.0 || !icd(s, i, "shim-4pc-icd", 600) {
                return;
            }
            core_later(s, 10, move |s| energy(s, i, "shim-4pc", -15.0));
            atk(s, i, "shim-4pc", 600, NACAPL, &[(DMG_P, 0.50)]);
        }),
        "silkenmoonsserenade" => on_init(s, g, move |s| {
            const DEVOTION: &str = "gleaming-moon-devotion-em";
            let em = [0.0, 60.0, 120.0][s.get_moonsign_level().clamp(0, 2) as usize];
            if em == 0.0 {
                return;
            }
            on_dmg(s, g, &g.key("silken-moon-4pc-dmg"), move |s, h| {
                if ELES.contains(&h.ele) {
                    for c in all(s) {
                        stat_nh(s, c, DEVOTION, 480, &[(EM, em)]);
                    }
                }
            });
            moon_team_bonus(s, "gleaming-moon-devotion-reaction", DEVOTION);
        }),
        "songofdayspast" => song(s, g),
        "tenacityofthemillelith" => on_dmg(s, g, &g.key("tom4"), move |s, h| {
            if !h.is(ART) || !icd(s, i, "tom-4pc-icd", 30) {
                return;
            }
            for c in all(s) {
                stat(s, c, "tom-4pc", 180, &[(ATKP, 0.2)]);
            }
            s.add_shield_bonus_mod("tom-4pc", 180, Box::new(|| (0.30, false)));
            let f = s.f;
            let l = s.log_new("artifact", i as i32, "tom 4pc proc");
            s.log_w(l, "expiry (without hitlag)", f + 180);
            s.log_w(l, "icd (without hitlag)", f);
        }),
        "thunderingfury" => {
            react(s, i, "tf-4pc", -1, |_, ai| {
                if ai.catalyzed && ai.catalyzed_type == "aggravate" {
                    return 0.2;
                }
                match ai.attack_tag {
                    tag::OVERLOAD_DAMAGE | tag::EC_DAMAGE | tag::SUPERCONDUCT_DAMAGE | tag::HYPERBLOOM => 0.4,
                    tag::DIRECT_LUNAR_CHARGED | tag::REACTION_LUNAR_CHARGE | tag::DIRECT_STELLAR_CONDUCT => 0.2,
                    _ => 0.0,
                }
            });
            const KINDS: &[&str] = &[
                "overload", "electrocharged", "lunarcharged", "superconduct", "stellar-conduct", "hyperbloom", "quicken",
                "aggravate",
            ];
            on_react(s, KINDS, &g.key("tf-4pc"), move |s, e| {
                if (e.enemy.is_none() && e.kind != "hyperbloom") || e.actor != i || s.active != i || !icd(s, i, "tf-4pc-icd", 48) {
                    return;
                }
                s.reduce_action_cooldown(i, Action::Skill, 60);
                let cd = s.cooldown(i, Action::Skill);
                note(s, i, "thunderfury 4pc proc", "new cd", cd);
            });
        }
        "thundersoother" => atk_fn(s, i, "ts-4pc", -1, |s, _, e| {
            aura(s, e?, &[Element::Electro]).then(|| sv(&[(DMG_P, 0.35)]))
        }),
        "unfinishedreverie" => {
            let n = var(5);
            let live = n.clone();
            later(s, i, 30, move |s| reverie_check(s, i, n, var(-1), var(-1)));
            stat_fn(s, i, "unfinishedreverie-4pc", -1, NO_STAT, move |_| Some(sv(&[(DMG_P, 0.1 * live.get() as f64)])));
        }
        "vermillionhereafter" => {
            const BUFF: &str = "verm-4pc";
            let n = var(0);
            let (n1, n2) = (n.clone(), n.clone());
            on_own(s, g, EV_BURST, &g.key(BUFF), move |s| {
                n1.set(0);
                let live = n1.clone();
                stat_fn(s, i, BUFF, 960, ATKP, move |_| Some(sv(&[(ATKP, 0.08 + live.get() as f64 * 0.1)])));
            });
            // Go uses the same key for every holder, so only the last one keeps these two.
            on_drain(s, "Stack-on-hurt", move |s, _, amt| {
                if amt <= 0.0 || !on(s, i, BUFF) || on(s, i, "verm-4pc-icd") || n2.get() == 4 {
                    return;
                }
                n2.set(n2.get() + 1);
                st(s, i, "verm-4pc-icd", 48);
                note(s, i, "Vermillion stack gained", "stacks", n2.get());
            });
            on_swap(s, "char-exit", move |s, _, _| {
                s.delete_mod(i, BUFF);
                n.set(0);
            });
        }
        "viridescentvenerer" => viridescent(s, g),
        "vourukashasglow" => {
            let n = var(0);
            on_hurt(s, &g.key("vg-4pc"), move |s, c| {
                if c == i {
                    atk(s, i, &format!("vg-4pc-{}-stack", n.get() + 1), 300, ART_BURST, &[(DMG_P, 0.08)]);
                    n.set((n.get() + 1) % 5);
                }
            });
            atk(s, i, "vg-4pc", -1, ART_BURST, &[(DMG_P, 0.1)]);
        }
        "wandererstroupe" => on_init(s, g, move |s| {
            if matches!(s.chars[i].weapon_class, WeaponClass::Catalyst | WeaponClass::Bow) {
                atk(s, i, "wt-4pc", -1, CA, &[(DMG_P, 0.35)]);
            }
        }),
        // defenderswill raises resistance, which Go leaves out.
        _ => {}
    }
}

/// Artifact log entry with a single integer field.
fn note(s: &mut Sim, i: usize, msg: &str, field: &str, v: i32) {
    let l = s.log_new("artifact", i as i32, msg);
    s.log_w(l, field, v);
}

/// +10% Lunar reaction damage for the party while anyone holds `buff`.
fn moon_team_bonus(s: &mut Sim, key: &str, buff: &'static str) {
    for c in all(s) {
        react(s, c, key, -1, move |s, ai| {
            if tag::is_lunar(ai.attack_tag) && all(s).any(|c| on(s, c, buff)) { 0.1 } else { 0.0 }
        });
    }
}

fn celestial_gift(s: &mut Sim, g: G) {
    const HOLDER: &str = "celestialgift-4pc-holder";
    const ACTIVE: &str = "celestialgift-4pc-active";
    const ACTIVE_BUFF: &str = "celestialgift-4pc-active-buff";
    let i = g.i;
    if !s.chars[i].is_hexerei {
        return;
    }
    fn drop_active(s: &mut Sim) {
        for c in all(s) {
            s.delete_mod(c, ACTIVE_BUFF);
        }
    }
    let secret_rite = s.get_hexerei_count() >= 2;
    let v = if secret_rite { 0.4 } else { 0.2 };
    on_own(s, g, EV_SKILL, &g.key(HOLDER), move |s| {
        st(s, i, ACTIVE, 1200);
        if all(s).any(|c| c != i && on(s, c, HOLDER) && s.chars[c].element == g.el) {
            return;
        }
        st(s, i, HOLDER, 1200);
        for c in all(s) {
            stat(s, c, &format!("{HOLDER}-{}", g.el.name()), 1200, &[(g.el.dmg_stat(), v)]);
        }
        drop_active(s);
    });
    if !secret_rite {
        return;
    }
    on_swap(s, ACTIVE, move |s, _, _| {
        drop_active(s);
        let left = all(s).map(|c| s.mod_duration(c, ACTIVE)).max().unwrap_or(0);
        let el = s.chars[s.active].element;
        if left == 0 || all(s).any(|c| on(s, c, HOLDER) && s.chars[c].element == el) {
            return;
        }
        let k = el.dmg_stat();
        for c in all(s) {
            stat_fn(s, c, ACTIVE_BUFF, left, k, move |s| all(s).any(|c| on(s, c, ACTIVE)).then(|| sv(&[(k, v)])));
        }
    });
}

fn echoes(s: &mut Sim, g: G) {
    let i = g.i;
    let prob = var(0.36);
    let ready = var(0);
    let expire = var(0);
    on_hit(s, g, &g.key("echoes-4pc"), move |s, _, ae| {
        if s.active != i || ae.info.attack_tag != tag::NORMAL {
            return;
        }
        let add = crate::common::total_atk(s, i) * 0.7;
        if s.f >= expire.get() {
            if s.f < ready.get() {
                note(s, i, "echoes 4pc failed to proc due icd", "icd_up", ready.get());
                return;
            }
            let miss = s.rng.float64() > prob.get();
            ready.set(s.f + 12);
            if miss {
                prob.set(prob.get() + 0.2);
                let l = s.log_new("artifact", i as i32, "echoes 4pc failed to proc due to chance");
                s.log_w(l, "probability_now", prob.get());
                s.log_w(l, "icd_up", ready.get());
                return;
            }
            expire.set(s.f + 3);
            prob.set(0.36);
        }
        ae.info.flat_dmg += add;
        let l = s.log_new("artifact", i as i32, "echoes 4pc adding dmg");
        s.log_w(l, "dmg_added", add);
        s.log_w(l, "buff_expiry", expire.get());
        s.log_w(l, "icd_up", ready.get());
    });
}

fn epochal(s: &mut Sim, g: G) {
    let i = g.i;
    let n = var(0);
    let src = var(0);
    fn tick(s: &mut Sim, i: usize, n: Var, src: Var, own: i32) {
        later(s, i, 180, move |s| {
            if s.active != i || src.get() != own {
                return;
            }
            n.set(n.get() - 1);
            if n.get() > 0 {
                tick(s, i, n, src, own);
            }
        });
    }
    let live = n.clone();
    atk_fn(s, i, "epochal-4pc", -1, move |_, ai, _| {
        (ai.element == Element::Cryo && live.get() != 0)
            .then(|| sv(&[(CR, if tag::is_stellar(ai.attack_tag) { 0.4 } else { 0.2 })]))
    });
    for ev in [EV_SKILL, EV_BURST, EV_ATTACK] {
        let (n, src) = (n.clone(), src.clone());
        on_own(s, g, ev, &g.key("epochal-4pc"), move |s| {
            n.set((n.get() + 1).min(2));
            src.set(s.f);
            tick(s, i, n.clone(), src.clone(), s.f);
        });
    }
    on_swap(s, &g.key("epochal-4pc"), move |s, _, next| {
        if next == i && n.get() != 0 {
            src.set(s.f);
            tick(s, i, n.clone(), src.clone(), s.f);
        }
    });
}

struct Husk {
    n: Var,
    last_gain: Var,
    last_swap: Var,
}

fn husk(s: &mut Sim, g: G) {
    fn log(s: &mut Sim, i: usize, h: &Husk, msg: &str) -> usize {
        let l = s.log_new("artifact", i as i32, msg);
        s.log_w(l, "stacks", h.n.get());
        s.log_w(l, "last_swap", h.last_swap.get());
        s.log_w(l, "last_stack_change", h.last_gain.get());
        l
    }
    /// Lose a stack every 6s without gaining one.
    fn loss(s: &mut Sim, i: usize, h: Rc<Husk>, src: i32) {
        later(s, i, 360, move |s| {
            if h.last_gain.get() != src {
                let l = s.log_new("character", i as i32, "husk stack loss check ignored, src diff");
                s.log_w(l, "src", src);
                s.log_w(l, "new src", h.last_gain.get());
                return;
            }
            h.n.set(h.n.get() - 1);
            log(s, i, &h, "Husk lost stack");
            if h.n.get() > 0 {
                loss(s, i, h, src);
            }
        });
    }
    fn off_field(s: &mut Sim, i: usize, h: Rc<Husk>, src: i32) {
        core_later(s, 180, move |s| {
            let l = log(s, i, &h, "Husk check for off-field stack");
            s.log_w(l, "source", src);
            if s.active == i || h.last_swap.get() != src {
                return;
            }
            h.n.set((h.n.get() + 1).min(4));
            log(s, i, &h, "Husk gained off-field stack");
            off_field(s, i, h.clone(), src);
            h.last_gain.set(s.f);
            let f = s.f;
            loss(s, i, h, f);
        });
    }
    let i = g.i;
    let start = s.cfg.characters[i].set_params.get("huskofopulentdreams").and_then(|p| p.get("stacks")).copied().unwrap_or(0);
    let h = Rc::new(Husk { n: var(start.min(4)), last_gain: var(-1), last_swap: var(-1) });
    let (h1, h2, h3) = (h.clone(), h.clone(), h.clone());
    on_swap(s, &g.key("husk-4pc-off-field-gain"), move |s, prev, _| {
        if prev == i {
            h1.last_swap.set(s.f);
            let f = s.f;
            off_field(s, i, h1.clone(), f);
        }
    });
    on_field_dmg(s, g, &g.key("husk-4pc"), move |s, a| {
        if on(s, i, "husk-4pc-stack-gain-icd") || a.ele != Element::Geo {
            return;
        }
        h2.n.set((h2.n.get() + 1).min(4));
        log(s, i, &h2, "Husk gained on-field stack");
        st(s, i, "husk-4pc-stack-gain-icd", 18);
        h2.last_gain.set(s.f);
        let f = s.f;
        loss(s, i, h2.clone(), f);
    });
    stat_fn(s, i, "husk-4pc", -1, NO_STAT, move |_| {
        let v = 0.06 * h3.n.get() as f64;
        Some(sv(&[(DEFP, v), (GEO_P, v)]))
    });
    on_init(s, g, move |s| {
        if s.active != i {
            let src = h.last_swap.get();
            off_field(s, i, h, src);
        }
    });
}

/// Go runs this off the 2-piece as well, but without the 4-piece nothing reads it.
fn nighttime(s: &mut Sim, g: G) {
    const BUFF: &str = "nighttimewhispers-4pc";
    const MOONDRIFT: &str = "nighttimewhispers-4pc-moondrift";
    let i = g.i;
    let ticker = var(0);
    let last = var(0);
    fn tick(s: &mut Sim, i: usize, ticker: Var, last: Var, src: i32) {
        if ticker.get() != src || s.active != i || !on(s, i, BUFF) {
            return;
        }
        if moondrift_within(s, 20.0) {
            s.add_core_status(MOONDRIFT, 120);
            last.set(s.f + 120);
        } else if s.core_status_duration(MOONDRIFT) > 0 {
            s.add_core_status(MOONDRIFT, 60);
            last.set(s.f + 60);
        }
        core_later(s, 120, move |s| tick(s, i, ticker, last, src));
    }
    fn crystal_expiry(s: &Sim) -> Option<i32> {
        s.shield_of_type(shield_type::CRYSTALLIZE).map(|x| x.expiry)
    }
    let l = last.clone();
    s.on(EV_SHIELDED, &g.key(BUFF), move |s, ev| {
        if s.active == i && matches!(ev, Event::Shielded { typ: shield_type::CRYSTALLIZE, .. }) {
            if let Some(x) = crystal_expiry(s) {
                l.set(x);
            }
        }
    });
    let l = last.clone();
    s.on(EV_SHIELD_BREAK, &g.key(BUFF), move |s, ev| {
        if s.active == i && matches!(ev, Event::ShieldBreak { typ: shield_type::CRYSTALLIZE }) {
            l.set(s.f + 60);
        }
    });
    let (t, l) = (ticker.clone(), last.clone());
    on_swap(s, &g.key(BUFF), move |s, prev, next| {
        let moon = s.f + s.core_status_duration(MOONDRIFT);
        let Some(exp) = crystal_expiry(s) else { return };
        if next == i {
            let f = s.f;
            t.set(f);
            tick(s, i, t.clone(), l.clone(), f);
            l.set(exp.max(moon));
        } else if prev == i {
            l.set(s.f + 60);
        }
    });
    on_own(s, g, EV_SKILL, &g.key(BUFF), move |s| {
        let f = s.f;
        ticker.set(f);
        tick(s, i, ticker.clone(), last.clone(), f);
        let l = last.clone();
        stat_fn(s, i, BUFF, 600, GEO_P, move |s| Some(sv(&[(GEO_P, if s.f <= l.get() { 0.2 * 2.5 } else { 0.20 })])));
    });
}

fn clam(s: &mut Sim, g: G) {
    /// Index of the holder whose bubble is up, or -1.
    const OWNER: &str = "OHCActiveChar";
    let i = g.i;
    on_init(s, g, |s| s.set_custom(OWNER, -1.0));
    let healed = var(0.0);
    let pops = var(0);
    let next = var(0.0);
    on_heal(s, &g.key("ohc-4pc-heal-accumulation"), move |s, h| {
        let owner = s.custom(OWNER);
        if h.caller != i || (owner != -1.0 && owner != i as f64) {
            return;
        }
        healed.set((healed.get() + h.before_debt).min(30000.0));
        if next.get() < s.f as f64 {
            pops.set(s.f + 180);
            next.set(s.f as f64 + 210.0);
            s.set_custom(OWNER, i as f64);
            let healed = healed.clone();
            core_later(s, 180, move |s| {
                let mut ai = AttackInfo::new(i, "Sea-Dyed Foam", tag::NONE_STAT, Element::Physical);
                ai.ignore_def_percent = 1.0;
                ai.flat_dmg = ai.trace_scale(s.tracing, "ohc-4pc", "skill", i, "heal", healed.get(), 0.9, None);
                let pat = s.pat_circle_on_player(None, 6.0);
                s.queue_attack(ai, pat, -1, 1, Vec::new());
                s.set_custom(OWNER, -1.0);
                healed.set(0.0);
            });
            let l = s.log_new("artifact", i as i32, "ohc bubble activated");
            s.log_w(l, "bubble_pops_at", pops.get());
            s.log_w(l, "ohc_icd_expiry", next.get());
        }
        let l = s.log_new("artifact", i as i32, "ohc bubble accumulation");
        s.log_w(l, "bubble_pops_at", pops.get());
        s.log_w(l, "bubble_total", healed.get());
    });
}

fn scroll(s: &mut Sim, g: G) {
    use Element::*;
    fn elements(kind: &str) -> &'static [Element] {
        match kind {
            "overload" => &[Electro, Pyro],
            "superconduct" | "stellar-conduct" => &[Electro, Cryo],
            "melt" => &[Pyro, Cryo],
            "vaporize" => &[Pyro, Hydro],
            "freeze" => &[Cryo, Hydro],
            "electrocharged" | "lunarcharged" => &[Electro, Hydro],
            "swirl-hydro" => &[Anemo, Hydro],
            "swirl-cryo" | "stellar-swirl" => &[Anemo, Cryo],
            "swirl-electro" => &[Anemo, Electro],
            "swirl-pyro" => &[Anemo, Pyro],
            "crystallize-hydro" | "lunarcrystallize" => &[Geo, Hydro],
            "crystallize-cryo" => &[Geo, Cryo],
            "crystallize-electro" => &[Geo, Electro],
            "crystallize-pyro" => &[Geo, Pyro],
            "aggravate" | "quicken" | "hyperbloom" => &[Dendro, Electro],
            "spread" => &[Dendro],
            "bloom" | "lunarbloom" => &[Dendro, Hydro],
            "burgeon" | "burning" => &[Dendro, Pyro],
            _ => &[],
        }
    }
    let i = g.i;
    on_react(s, ALL_REACTIONS, &g.key("scroll-4pc"), move |s, e| {
        let els = elements(e.kind);
        let gadget = matches!(e.kind, "hyperbloom" | "burgeon");
        if e.actor != i || gadget == e.enemy.is_some() || !els.contains(&g.el) {
            return;
        }
        let blessed = s.ns_has_blessing(i);
        for c in all(s) {
            for el in els {
                let k = el.dmg_stat();
                let mut add = |key: String, dur: i32, v: f64| {
                    let st = sv(&[(k, v)]);
                    s.add_stat_mod_owned(c, i, &key, dur, true, k, false, Box::new(move |_, _| Some(st)), None);
                };
                add(format!("scroll-4pc-{}", el.name()), 900, 0.12);
                if blessed {
                    add(format!("scroll-4pc-nightsoul-{}", el.name()), 1200, 0.28);
                }
            }
        }
    });
}

fn song(s: &mut Sim, g: G) {
    const YEARNING: &str = "yearning-effect";
    const HEALED: &str = "sodp-heal-stacks";
    const SNAP: &str = "sodp-heal-snap";
    const WAVES: &str = "waves-of-days-past";
    let i = g.i;
    on_heal(s, &g.key("sodp-4pc-heal-accumulation"), move |s, h| {
        if h.caller != i {
            return;
        }
        s.set_custom(HEALED, (s.custom(HEALED) + h.before_debt).min(15000.0));
        if s.core_status_duration(YEARNING) == 0 {
            s.add_core_status(YEARNING, 360);
            core_later(s, 360, |s| {
                s.set_custom(SNAP, s.custom(HEALED));
                s.set_custom(HEALED, 0.0);
                s.add_core_status(WAVES, 600);
                s.set_custom(WAVES, 5.0);
            });
        }
    });
    s.events.subscribe_enemy_hit(
        &g.key(WAVES),
        Rc::new(|s: &mut Sim, _, ae: &mut AttackEvent| {
            let t = ae.info.attack_tag;
            if (!NACAPL.contains(&t) && !ART_BURST.contains(&t))
                || s.core_status_duration(WAVES) == 0
                || ae.info.actor_index != s.active
            {
                return;
            }
            if s.custom(WAVES) > 0.0 {
                s.set_custom(WAVES, s.custom(WAVES) - 1.0);
                let add = s.custom(SNAP) * 0.08;
                ae.info.flat_dmg += add;
                let l = s.log_new("artifact", ae.info.actor_index as i32, "sodp 4pc adding dmg");
                s.log_w(l, "dmg_added", add);
            }
            if s.custom(WAVES) == 0.0 {
                s.delete_core_status(WAVES);
            }
        }),
    );
}

fn reverie_check(s: &mut Sim, i: usize, n: Var, last_burn: Var, ready: Var) {
    let area = s.pat_circle_on_player(None, 8.0);
    if s.enemies_within_area(&area).into_iter().any(|e| burning(s, e)) {
        last_burn.set(s.f);
    }
    if s.f > ready.get() {
        if s.f - last_burn.get() > 360 && n.get() > 0 {
            n.set(n.get() - 1);
            ready.set(s.f + 60);
        } else if s.f == last_burn.get() && n.get() < 5 {
            n.set(n.get() + 1);
            ready.set(s.f + 60);
        }
    }
    later(s, i, 30, move |s| reverie_check(s, i, n, last_burn, ready));
}

fn viridescent(s: &mut Sim, g: G) {
    let i = g.i;
    react(s, i, "vv-4pc", -1, |_, ai| {
        if ai.amped || ai.catalyzed {
            return 0.0;
        }
        match ai.attack_tag {
            tag::SWIRL_CRYO | tag::SWIRL_ELECTRO | tag::SWIRL_HYDRO | tag::SWIRL_PYRO => 0.6,
            tag::DIRECT_STELLAR_SWIRL | tag::REACTION_STELLAR_SWIRL => 0.2,
            _ => 0.0,
        }
    });
    let shred = move |s: &mut Sim, e: usize, el: Element| {
        let key = format!("vv{}", el.name());
        s.add_enemy_resist_mod(e, &key, el, -0.4, 600, true);
        let l = s.log_new("artifact", i as i32, format!("vv 4pc proc: {key}"));
        s.log_w(l, "reaction", key);
        s.log_w(l, "char", i);
        s.log_w(l, "target", s.enemies[e].key);
    };
    const KINDS: &[&str] = &["swirl-cryo", "stellar-swirl", "swirl-electro", "swirl-hydro", "swirl-pyro"];
    on_react(s, KINDS, &g.key("vv-4pc"), move |s, r| {
        let Some(e) = r.enemy else { return };
        if r.actor != i || s.active != i {
            return;
        }
        let el = match r.kind {
            "swirl-electro" => Element::Electro,
            "swirl-hydro" => Element::Hydro,
            "swirl-pyro" => Element::Pyro,
            _ => Element::Cryo,
        };
        shred(s, e, el);
    });
    on_field_dmg(s, g, &g.key("vv-4pc-secondary"), move |s, h| {
        if h.is(&[tag::SWIRL_CRYO, tag::SWIRL_ELECTRO, tag::SWIRL_HYDRO, tag::SWIRL_PYRO]) {
            shred(s, h.enemy, h.ele);
        }
    });
}
