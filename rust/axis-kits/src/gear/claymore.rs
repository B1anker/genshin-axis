//! Claymore passives (Go `internal/weapons/claymore`).
use super::common::*;
use super::dsl::*;

/// Attach the passive of `key`; false when the claymore is unknown.
pub fn init(s: &mut Sim, g: G, key: &str) -> bool {
    let G { i, r, ri, .. } = g;
    match key {
        "oldmercspal" | "talkingstick" | "wastergreatsword" => {}
        "akuoumaru" => wavebreaker(s, g),
        "makhairaaquamarine" => em_share(s, g, "aquamarine", ATK, 0.18 + r * 0.06),
        "ateaspoonoftranscendence" => {
            stat(s, i, "a-teaspoon-of-transcendence-atk", -1, &[(ATKP, 0.21 + 0.07 * r)]);
            let n = var(0);
            on_hit(s, g, &g.key("a-teaspoon-of-transcendence-on-charge-hit"), move |s, _, ae| {
                if ae.info.attack_tag != tag::EXTRA || on(s, i, "a-teaspoon-of-transcendence-stack-icd") {
                    return;
                }
                stack(s, i, "a-teaspoon-of-transcendence-stellar", &n, 3);
                st(s, i, "a-teaspoon-of-transcendence-stack-icd", 12);
                let live = n.clone();
                react(s, i, "a-teaspoon-of-transcendence-stellar", 300, move |_, ai| {
                    if tag::is_stellar(ai.attack_tag) { (0.12 + 0.04 * r) * live.get() as f64 } else { 0.0 }
                });
            });
        }
        "athousandblazingsuns" => blazing_suns(s, g),
        "beaconofthereedsea" => {
            stat_fn(s, i, "beacon-of-the-reed-sea-hp", -1, HPP, move |s| {
                (!s.character_is_shielded(i, s.active)).then(|| sv(&[(HPP, 0.24 + r * 0.08)]))
            });
            let v = [(ATKP, 0.15 + r * 0.05)];
            on_dmg(s, g, &g.key("beacon-of-the-reed-sea-enemy"), move |s, h| {
                if h.is(ART) {
                    stat(s, i, "beacon-of-the-reed-sea-skill", 480, &v);
                }
            });
            on_hurt(s, &g.key("beacon-of-the-reed-sea-player"), move |s, c| {
                if c == i {
                    stat(s, i, "beacon-of-the-reed-sea-damaged", 480, &v);
                }
            });
        }
        "thebell" => {
            on_hurt(s, &g.key("bell"), move |s, _| {
                if icd(s, i, "bell-icd", 2700) {
                    let hp = (0.17 + r * 0.03) * s.char_max_hp(i);
                    s.add_shield(i, shield_type::BELL, "Bell", i as i32, hp, 600, Element::NoElement);
                }
            });
            stat_fn(s, i, "bell", -1, NO_STAT, move |s| {
                s.character_is_shielded(i, s.active).then(|| sv(&[(DMG_P, 0.09 + r * 0.03)]))
            });
        }
        "blackcliffslasher" => blackcliff(s, g),
        "bladeofatonement" => on_react(s, ALL_REACTIONS, &g.key("blade-of-atonement-on-reaction"), move |s, e| {
            if e.actor == i {
                stat(s, i, "blade-of-atonement-em", 720, &[(EM, 48.0 + r * 16.0)]);
                if STELLAR_KINDS.contains(&e.kind) {
                    stat(s, i, "blade-of-atonement-atk", 720, &[(ATKP, 0.12 + r * 0.04)]);
                }
            }
        }),
        "bloodtaintedgreatsword" => {
            vs_aura(s, g, "bloodtaintedgreatsword", &[Element::Pyro, Element::Electro], 0.09 + r * 0.03)
        }
        "debateclub" => {
            on_own(s, g, EV_SKILL, &g.key("debate-club-activation"), move |s| {
                s.delete_mod(i, "debate-club-icd");
                st(s, i, "debate-club-effect", 900);
            });
            on_field_dmg(s, g, &g.key("debate-club-proc"), move |s, h| {
                if on(s, i, "debate-club-effect") && h.is(NACA) && icd(s, i, "debate-club-icd", 180) {
                    hit_enemy(s, proc(g, "Debate Club Proc", 0.45 + r * 0.15), h.enemy, 3.0, 1);
                }
            });
        }
        "earthshaker" => {
            const KINDS: &[&str] =
                &["overload", "vaporize", "melt", "swirl-pyro", "crystallize-pyro", "burning", "burgeon"];
            on_react(s, KINDS, &g.key("earth-shaker"), move |s, e| {
                if e.enemy.is_some() || e.kind == "burgeon" {
                    atk(s, i, "earth-shaker", 480, ART, &[(DMG_P, 0.12 + r * 0.04)]);
                }
            });
        }
        "fangofthemountainking" => fang(s, g),
        "favoniusgreatsword" => favonius(s, g),
        "ferrousshadow" => atk_fn(s, i, "ferrousshadow", -1, move |s, ai, _| {
            (ai.attack_tag == tag::EXTRA && s.chars[i].hp_ratio <= 0.65 + r * 0.05)
                .then(|| sv(&[(DMG_P, 0.25 + r * 0.05)]))
        }),
        "flameforgedinsight" => {
            const KINDS: &[&str] = &[
                "electrocharged", "lunarcharged", "bloom", "lunarbloom", "crystallize-hydro", "crystallize-pyro",
                "crystallize-electro", "crystallize-cryo", "lunarcrystallize",
            ];
            on_react(s, KINDS, &g.key("flameforgedinsight"), move |s, e| {
                if e.enemy.is_some() && e.actor == i && icd(s, i, "flame-forged-insight-icd", 900) {
                    energy(s, i, "flameforgedinsight", 9.0 + r * 3.0);
                    stat(s, i, "flame-forged-insight-buff", 900, &[(EM, 45.0 + r * 15.0)]);
                }
            });
        }
        "forestregalia" => leaf(s, g, "forestregalia-icd", "forest-sanctuary", (EM, 45.0 + 15.0 * r)),
        "forgedbythegoldenmelody" => golden_melody(s, g),
        "fruitfulhook" => {
            let v = 0.12 + 0.04 * r;
            atk(s, i, "fruitful-hook-cr", -1, PLUNGE, &[(CR, v)]);
            on_dmg(s, g, &g.key("fruitful-hook"), move |s, h| {
                if h.is(PLUNGE) {
                    atk(s, i, "fruitful-hook-dmg%", 600, NACAPL, &[(DMG_P, v)]);
                }
            });
        }
        "gestofthemightywolf" => mighty_wolf(s, g),
        "lithicblade" => lithic(s, g),
        "mailedflower" => {
            let buff = move |s: &mut Sim| {
                if g.active(s) {
                    stat(s, i, "mailedflower", 480, &[(ATKP, 0.09 + r * 0.03), (EM, 36.0 + r * 12.0)]);
                }
            };
            on_dmg(s, g, &g.key("mailedflower-skill"), move |s, h| {
                if h.is(ART) {
                    buff(s);
                }
            });
            on_react(s, ALL_REACTIONS, &g.key("mailedflower"), move |s, e| {
                if e.actor == i {
                    buff(s);
                }
            });
        }
        "masterkey" => on_react(s, ALL_REACTIONS, &g.key("masterkey"), move |s, e| {
            if e.enemy.is_some() && e.actor == i {
                stat_fn(s, i, "masterkey-em", 720, EM, move |s| {
                    let v = 45.0 + 15.0 * r;
                    Some(sv(&[(EM, if s.get_moonsign_level() >= 2 { v * 2.0 } else { v })]))
                });
            }
        }),
        "katsuragikirinagamasa" => skill_energy(s, g, "nagamasa"),
        "songofbrokenpines" => {
            stat(s, i, "pines-atk", -1, &[(ATKP, 0.12 + r * 0.04)]);
            let n = var(0);
            on_field_dmg(s, g, &g.key("pines"), move |s, h| {
                if !h.is(NACA) || on(s, i, "songofbrokenpines-cooldown") || !icd(s, i, "songofbrokenpines-icd", 18) {
                    return;
                }
                n.set(n.get() + 1);
                if n.get() < 4 {
                    return;
                }
                n.set(0);
                st(s, i, "songofbrokenpines-cooldown", 1200);
                for c in all(s) {
                    stat_fn(s, c, "pines-proc", 720, ATK_SPD, move |s| {
                        (s.anim_state == AnimState::NormalAttack).then(|| sv(&[(ATK_SPD, 0.09 + 0.03 * r)]))
                    });
                    stat(s, c, MILLENNIAL_ATK, 720, &[(ATKP, 0.15 + 0.05 * r)]);
                }
            });
        }
        "portablepowersaw" => heal_symbols(s, g, "portable-power-saw", move |s, n| {
            stat(s, i, "portable-power-saw-em", 600, &[(EM, (30.0 + 10.0 * r) * n)]);
            later(s, i, 120, move |s| energy(s, i, "portable-power-saw-energy", (1.5 + 0.5 * r) * n));
        }),
        "prototypearchaic" => on_field_dmg(s, g, &g.key("prototype-archaic"), move |s, h| {
            if !on(s, i, "prototype-archaic-icd") && h.is(NACA) && s.rng.float64() < 0.5 {
                st(s, i, "prototype-archaic-icd", 900);
                hit_enemy(s, proc(g, "Prototype Archaic Proc", 1.8 + r * 0.6), h.enemy, 3.0, 1);
            }
        }),
        "rainslasher" => vs_aura(s, g, "rainslasher", &[Element::Hydro, Element::Electro], 0.16 + r * 0.04),
        "redhornstonethresher" => {
            stat(s, i, "redhorn-stonethrasher-def-boost", -1, &[(DEFP, 0.21 + 0.07 * r)]);
            on_hit(s, g, &g.key("redhorn"), move |s, _, ae| {
                if NACA.contains(&ae.info.attack_tag) {
                    ae.info.flat_dmg += crate::common::total_def(s, i) * (0.3 + 0.1 * r);
                }
            });
        }
        "royalgreatsword" => royal(s, g),
        "sacrificialgreatsword" => sacrificial(s, g),
        "luxurioussealord" => {
            atk(s, i, "luxurious-sea-lord", -1, BURST, &[(DMG_P, 0.09 + r * 0.03)]);
            on_field_dmg(s, g, &g.key("sealord"), move |s, h| {
                if h.is(BURST) && icd(s, i, "sealord-icd", 900) {
                    hit_enemy(s, proc(g, "Luxurious Sea-Lord Proc", 0.75 + r * 0.25), h.enemy, 3.0, 1);
                }
            });
        }
        "skyridergreatsword" => {
            let n = var(0);
            on_field_dmg(s, g, &g.key("skyrider-greatsword"), move |s, h| {
                if h.is(NACA) && !on(s, i, "skyrider-icd") {
                    let k = stack(s, i, "skyrider", &n, 4) as f64;
                    st(s, i, "skyrider-icd", 30);
                    stat(s, i, "skyrider", 360, &[(ATKP, (0.05 + r * 0.01) * k)]);
                }
            });
        }
        "skywardpride" => {
            stat(s, i, "skyward pride", -1, &[(DMG_P, 0.06 + r * 0.02)]);
            let n = var(0);
            let used = n.clone();
            on_own(s, g, EV_BURST, &g.key("skyward-pride"), move |s| {
                st(s, i, "skyward-pride-active", 1200);
                n.set(0);
            });
            on_dmg(s, g, &g.key("skyward-pride"), move |s, h| {
                if h.is(NACA) && on(s, i, "skyward-pride-active") && used.get() < 8 {
                    used.set(used.get() + 1);
                    hit_box(s, proc(g, "Skyward Pride Proc", 0.6 + r * 0.2), h.enemy, 0.1, 1);
                }
            });
        }
        "serpentspine" => {
            let n = var(param(s, i, "stacks").unwrap_or(0).min(5));
            fn gain(s: &mut Sim, g: G, n: Var) {
                if g.active(s) {
                    n.set((n.get() + 1).min(5));
                }
                later(s, g.i, 240, move |s| gain(s, g, n));
            }
            let first = n.clone();
            later(s, i, 240, move |s| gain(s, g, first));
            let lost = n.clone();
            on_hurt(s, &g.key("spine"), move |s, _| {
                if g.active(s) && icd(s, i, "spine-dmgtaken-icd", 60) {
                    lost.set((lost.get() - 1).max(0));
                }
            });
            stat_fn(s, i, "spine", -1, NO_STAT, move |_| {
                (n.get() > 0).then(|| sv(&[(DMG_P, n.get() as f64 * (0.05 + r * 0.01))]))
            });
        }
        "snowtombedstarsilver" => frozen_proc(s, g, "starsilver", "Starsilver Proc"),
        "tidalshadow" => on_heal(s, &g.key("tidalshadow"), move |s, h| {
            if h.target == i {
                stat(s, i, "tidal-shadow-atk-boost", 480, &[(ATKP, 0.18 + r * 0.06)]);
            }
        }),
        "torrentsofspring" => torrents(s, g),
        "ultimateoverlordsmegamagicsword" => {
            let extra = (param(s, i, "melusines").unwrap_or(6).min(6) as f64 / 6.0).max(0.0);
            stat(s, i, key, -1, &[(ATKP, (0.09 + r * 0.03) * (1.0 + extra))]);
        }
        "theunforged" => golden_majesty(s, g),
        "verdict" => verdict(s, g),
        "whiteblind" => {
            let n = var(0);
            on_field_dmg(s, g, &g.key("whiteblind"), move |s, h| {
                if h.is(NACA) && !on(s, i, "whiteblind-icd") {
                    let v = (0.045 + r * 0.015) * stack(s, i, "whiteblind", &n, 4) as f64;
                    st(s, i, "whiteblind-icd", 30);
                    stat(s, i, "whiteblind", 360, &[(ATKP, v), (DEFP, v)]);
                }
            });
        }
        "whiteirongreatsword" => on_kill(s, &g.key("whiteirongreatsword"), move |s, actor, _| {
            if actor == i && g.active(s) {
                heal_first_pct(s, "White Iron Greatsword (Proc)", 0.06 + ri as f64 * 0.02);
            }
        }),
        "wolfsgravestone" => {
            stat(s, i, "wolf-flat", -1, &[(ATKP, 0.15 + 0.05 * r)]);
            on_field_dmg(s, g, &g.key("wolf"), move |s, h| {
                let e = &s.enemies[h.enemy];
                if !s.flags.damage_mode || on(s, i, "wolf-gravestone-icd") || e.hp / e.max_hp > 0.3 {
                    return;
                }
                st(s, i, "wolf-gravestone-icd", 1800);
                for c in all(s) {
                    stat(s, c, "wolf-proc", 720, &[(ATKP, 0.3 + 0.1 * r)]);
                }
            });
        }
        _ => return false,
    }
    true
}

fn blazing_suns(s: &mut Sim, g: G) {
    const BUFF: &str = "athousandblazingsuns-buff";
    let i = g.i;
    let (extended, src) = (var(0), var(0));
    for ev in [EV_SKILL, EV_BURST] {
        let extended = extended.clone();
        on_own(s, g, ev, &g.key("athousandblazingsuns"), move |s| {
            if !icd(s, i, "athousandblazingsuns-buff-icd", 600) {
                return;
            }
            extended.set(0);
            stat_fn(s, i, BUFF, 360, NO_STAT, move |s| {
                let k = if s.ns_has_blessing(i) { 1.75 } else { 1.0 };
                Some(sv(&[(ATKP, (0.21 + 0.07 * g.r) * k), (CD, (0.15 + 0.05 * g.r) * k)]))
            });
        });
    }
    on_field_dmg(s, g, &g.key("athousandblazingsuns-damage"), move |s, h| {
        if !h.is(NACA) || matches!(h.ele, Element::Physical | Element::NoElement) || extended.get() >= 3 {
            return;
        }
        if on(s, i, BUFF) && icd(s, i, "athousandblazingsuns-extend-icd", 60) {
            extended.set(extended.get() + 1);
            s.extend_mod(i, BUFF, 120);
        }
    });
    fn off_field(s: &mut Sim, i: usize, src: Var, own: i32) {
        if src.get() != own || (s.ns_has_blessing(i) && !s.extend_mod(i, BUFF, 18)) {
            return;
        }
        core_later(s, 18, move |s| off_field(s, i, src, own));
    }
    on_swap(s, &g.key("thousand-blazing-suns-swap"), move |s, prev, next| {
        if prev == i && on(s, i, BUFF) {
            src.set(s.f);
            off_field(s, i, src.clone(), s.f);
        } else if next == i {
            src.set(-1);
        }
    });
}

fn fang(s: &mut Sim, g: G) {
    let i = g.i;
    let stacks = Rc::new(RefreshStacks::new(6));
    let gain = move |s: &mut Sim, n: i32| {
        for _ in 0..n {
            RefreshStacks::add(&stacks, s, i, 360);
        }
        let live = stacks.clone();
        atk_fn(s, i, "canopy-favor", 360, move |_, ai, _| {
            ART_BURST
                .contains(&ai.attack_tag)
                .then(|| sv(&[(DMG_P, (0.1 + (g.r - 1.0) * 0.025) * live.count() as f64)]))
        });
    };
    let react_gain = gain.clone();
    on_react(s, &["burning", "burgeon"], &g.key("fangofthemountainking"), move |s, e| {
        if (e.enemy.is_some() || e.kind == "burgeon") && icd(s, i, "fotmk-react-icd", 120) {
            react_gain(s, 3);
        }
    });
    on_field_dmg(s, g, &g.key("fangofthemountainking-ondmg"), move |s, h| {
        if h.is(ART) && !on(s, i, "fotmk-skill-icd") {
            s.add_status(i, "fotmk-skill-icd", 30, false);
            gain(s, 1);
        }
    });
}

fn golden_melody(s: &mut Sim, g: G) {
    let i = g.i;
    let cur = var(param(s, i, "buff_type").unwrap_or(0) % 3);
    fn apply(s: &mut Sim, g: G, kind: i32, middle: &str, dur: i32) {
        match kind {
            0 => stat(s, g.i, &format!("golden-melody{middle}-atk"), dur, &[(ATKP, 0.135 + g.r * 0.045)]),
            1 => stat(s, g.i, &format!("golden-melody{middle}-em"), dur, &[(EM, 90.0 + g.r * 30.0)]),
            _ => react(s, g.i, &format!("golden-melody{middle}-stellar"), dur, move |_, ai| {
                if tag::is_stellar(ai.attack_tag) { 0.21 + g.r * 0.07 } else { 0.0 }
            }),
        }
    }
    fn switch(s: &mut Sim, g: G, cur: Var) {
        cur.set((cur.get() + 1) % 3);
        apply(s, g, cur.get(), "", 600);
        later(s, g.i, 600, move |s| switch(s, g, cur));
    }
    apply(s, g, cur.get(), "", 600);
    let next = cur.clone();
    later(s, i, 600, move |s| switch(s, g, next));
    on_react(s, STELLAR_KINDS, &g.key("forged-by-the-golden-melody-on-stellar"), move |s, e| {
        if e.actor == i && icd(s, i, "golden-melody-contrapuntal-icd", 720) {
            apply(s, g, cur.get(), "-contrapuntal", 720);
        }
    });
}

fn mighty_wolf(s: &mut Sim, g: G) {
    const STACKS: &str = "gest-of-the-mighty-wolf-stacks";
    let i = g.i;
    let normal = var(false);
    let speed = g.key("gest-of-the-mighty-wolf-atkspd");
    let set = normal.clone();
    on_ev(s, EV_ATTACK, &speed, move |s| set.set(g.active(s)));
    for ev in [EV_CHARGE_ATTACK, EV_SKILL, EV_BURST, EV_PLUNGE] {
        let clear = normal.clone();
        on_ev(s, ev, &speed, move |_| clear.set(false));
    }
    let live = normal.clone();
    stat_fn(s, i, "gest-of-the-mighty-wolf-atkspd", -1, ATK_SPD, move |s| {
        (live.get() && g.active(s)).then(|| sv(&[(ATK_SPD, 0.1)]))
    });
    let (n, last) = (var(0), var(0));
    let gain = move |s: &mut Sim, amount: i32| {
        if n.get() > 0 && last.get() == s.f {
            return;
        }
        last.set(s.f);
        if !on(s, i, STACKS) {
            n.set(0);
        }
        let live = n.clone();
        s.add_stat_mod(
            i,
            STACKS,
            240,
            false,
            NO_STAT,
            false,
            Box::new(move |s, _| {
                let v = (0.055 + 0.02 * g.r) * live.get() as f64;
                Some(if s.get_hexerei_count() >= 2 { sv(&[(DMG_P, v), (CD, v)]) } else { sv(&[(DMG_P, v)]) })
            }),
            None,
        );
        n.set((n.get() + amount).min(4));
    };
    let (on_charge, on_skill) = (gain.clone(), gain.clone());
    on_field_dmg(s, g, &g.key("gest-of-the-mighty-wolf-on-normal-attack"), move |s, h| {
        if h.is(NA) {
            gain(s, 1);
        }
    });
    s.on(EV_STATE_CHANGE, &g.key("gest-of-the-mighty-wolf-on-charge"), move |s, ev| {
        if let Event::StateChange { next, segmented, .. } = ev {
            normal.set(*next == AnimState::NormalAttack && g.active(s));
            if g.active(s) && *next == AnimState::ChargeAttack && !segmented {
                on_charge(s, 2);
            }
        }
    });
    on_own(s, g, EV_SKILL, &g.key("gest-of-the-mighty-wolf-on-skill"), move |s| on_skill(s, 2));
}

fn torrents(s: &mut Sim, g: G) {
    const WINDOW: &str = "torrents-of-spring";
    const UPGRADE: &str = "torrents-of-spring-extra-atk";
    let i = g.i;
    let atkp = 0.16 + 0.04 * (g.r - 1.0);
    let bonus = 0.2 + 0.05 * (g.r - 1.0);
    stat_nh(s, i, "torrents-of-spring-atk", -1, &[(ATKP, atkp)]);
    let apply = move |s: &mut Sim, dur: i32, enhanced: bool| {
        if enhanced {
            stat_nh(s, i, UPGRADE, dur, &[(ATKP, atkp)]);
        }
        let v = if enhanced { bonus * 2.0 } else { bonus };
        for c in all(s) {
            s.add_react_bonus_mod(
                c,
                "torrents-of-spring-stellar-conduct",
                dur,
                false,
                Box::new(move |s, _, ai| {
                    let hit = ai.actor_index == s.active && ai.attack_tag == tag::DIRECT_STELLAR_CONDUCT;
                    if hit { v } else { 0.0 }
                }),
            );
        }
    };
    let enhance = move |s: &mut Sim| {
        let left = s.mod_duration(i, WINDOW);
        if left > 0 && s.mod_duration(i, UPGRADE) == 0 {
            apply(s, left, true);
        }
    };
    on_hit(s, g, &g.key(WINDOW), move |s, _, ae| {
        let t = ae.info.attack_tag;
        if tag::is_reaction(t) && !tag::is_direct(t) {
            return;
        }
        let direct = t == tag::DIRECT_STELLAR_CONDUCT;
        if ae.info.element == Element::Electro {
            s.add_status(i, WINDOW, 900, false);
            let up = direct || s.mod_duration(i, UPGRADE) > 0;
            apply(s, 900, up);
        } else if direct {
            enhance(s);
        }
    });
    on_react(s, &["stellar-conduct"], &g.key(WINDOW), move |s, e| {
        if e.actor == i {
            enhance(s);
        }
    });
}

fn verdict(s: &mut Sim, g: G) {
    const SEAL: &str = "verdict-skill-dmg";
    let i = g.i;
    stat(s, i, "verdict-atk", -1, &[(ATKP, 0.15 + g.r * 0.05)]);
    let n = var(0);
    let seal = {
        let n = n.clone();
        move |s: &mut Sim| {
            stack(s, i, SEAL, &n, 2);
            st(s, i, SEAL, 900);
        }
    };
    let on_shard = seal.clone();
    s.on(EV_SHIELDED, &g.key("verdict-seal"), move |s, ev| {
        if let Event::Shielded { typ: shield_type::CRYSTALLIZE, .. } = ev {
            on_shard(s);
        }
    });
    on_react(s, &["lunarcrystallize"], &g.key("verdict-seal"), move |s, _| {
        if icd(s, i, "verdict-lcr-icd", 60) {
            seal(s);
        }
    });
    on_hit(s, g, &g.key("verdict-onhit"), move |s, _, ae| {
        if !ART.contains(&ae.info.attack_tag) || !on(s, i, SEAL) {
            return;
        }
        if icd(s, i, "verdict-dmg-window", 12) {
            let n = n.clone();
            later(s, i, 12, move |s| {
                s.delete_mod(i, SEAL);
                n.set(0);
            });
        }
        ae.snapshot.stats[DMG_P] += (0.135 + g.r * 0.045) * n.get() as f64;
    });
}
