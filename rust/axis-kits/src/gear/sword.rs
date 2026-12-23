//! Sword passives (Go `internal/weapons/sword`).
use super::common::*;
use super::dsl::*;

/// Characters with an Arkhe alignment (Go `HasArkhe`).
const ARKHE: &[&str] = &[
    "navia", "charlotte", "emilie", "freminet", "clorinde", "lynette", "lyney", "chevreuse", "wriothesley",
    "furina", "sigewinne", "neuvillette", "aetherhydro", "luminehydro",
];

/// Attach the passive of `key`; false when the sword is unknown.
pub fn init(s: &mut Sim, g: G, key: &str) -> bool {
    let G { i, r, ri, .. } = g;
    match key {
        "dullblade" | "silversword" => {}
        "absolution" => {
            stat(s, i, "absolution-crit-dmg", -1, &[(CD, 0.15 + 0.05 * r)]);
            let n = var(0);
            on_debt(s, &g.key("absolution"), move |s, c, change| {
                if c == i && change < 0.0 {
                    let v = sv(&[(DMG_P, (0.12 + 0.04 * r) * stack(s, i, "absolution-dmg-bonus", &n, 3) as f64)]);
                    atk_fn(s, i, "absolution-dmg-bonus", 360, move |_, _, _| Some(v));
                }
            });
        }
        "thealleyflash" => {
            on_hurt(s, &g.key("alleyflash"), move |s, c| {
                if c == i {
                    st(s, i, "alley-flash-lockout", 300);
                }
            });
            stat_fn(s, i, "alleyflash", -1, NO_STAT, move |s| {
                (!on(s, i, "alley-flash-lockout")).then(|| sv(&[(DMG_P, 0.09 + 0.03 * r)]))
            });
        }
        "amenomakageuchi" => {
            const SEEDS: [&str; 3] = ["amenoma-seed-0", "amenoma-seed-1", "amenoma-seed-2"];
            on_own(s, g, EV_SKILL, &g.key("amenoma-skill"), move |s| {
                if on(s, i, "amenoma-icd") {
                    return;
                }
                let mut seed = SEEDS[0];
                for k in SEEDS {
                    if s.chars[i].mod_expiry(k) < s.chars[i].mod_expiry(seed) {
                        seed = k;
                    }
                }
                st(s, i, seed, 30 * 60);
                st(s, i, "amenoma-icd", 300);
            });
            on_own(s, g, EV_BURST, &g.key("amenoma-burst"), move |s| {
                let mut n = 0;
                for k in SEEDS {
                    n += on(s, i, k) as i32;
                    s.delete_mod(i, k);
                }
                if n > 0 {
                    later(s, i, 180, move |s| energy(s, i, "amenoma", (4.5 + 1.5 * r) * n as f64));
                }
            });
        }
        "aquilafavonia" => {
            stat(s, i, "aquila favonia", -1, &[(ATKP, 0.15 + 0.05 * r)]);
            on_hurt(s, &g.key("aquila"), move |s, c| {
                if c != i || !icd(s, i, "aquila-icd", 900) {
                    return;
                }
                let mut ai = proc(g, "Aquila Favonia", 1.7 + 0.3 * r);
                let snap = s.make_snapshot(i, &mut ai);
                let atk = snap.stats[BASE_ATK] * (1.0 + snap.stats[ATKP]) + snap.stats[ATK];
                let pat = s.pat_circle_on_player(None, 6.0);
                s.queue_attack_with_snap(ai, snap, pat, 1, Vec::new());
                let bonus = s.stat(i, HEAL);
                s.heal(i, s.active, "Aquila Favonia", atk * (0.85 + 0.15 * r), bonus);
            });
        }
        "athameartis" => athame(s, g),
        "azurelight" => on_own(s, g, EV_SKILL, &g.key("azurelight"), move |s| {
            stat_fn(s, i, "azurelight-buff", 12 * 60, NO_STAT, move |s| {
                let atkp = 0.18 + 0.06 * r;
                Some(if s.chars[i].energy == 0.0 {
                    sv(&[(ATKP, atkp * 2.0), (CD, 0.3 + 0.1 * r)])
                } else {
                    sv(&[(ATKP, atkp)])
                })
            });
        }),
        "beyondthechrysalis" => {
            const TAGS: &[i32] = &[tag::DIRECT_STELLAR_SWIRL, tag::REACTION_STELLAR_SWIRL];
            let n = var(0);
            for ev in [EV_SKILL, EV_BURST] {
                let n = n.clone();
                on_own(s, g, ev, &g.key("beyond-the-chrysalis"), move |s| {
                    match n.get() {
                        0 => stat(s, i, "beyond-the-chrysalis-crit-dmg", 600, &[(CD, 0.4 + 0.16 * r)]),
                        1 => react_tags(s, i, "beyond-the-chrysalis-stellar-buff", 600, TAGS, 0.27 + 0.09 * r),
                        _ => {
                            if !on(s, i, "beyond-the-chrysalis-energy-icd") {
                                energy(s, i, "beyond-the-chrysalis-energy", 4.5 + 0.5 * r);
                                st(s, i, "beyond-the-chrysalis-energy-icd", 240);
                            }
                        }
                    }
                    n.set((n.get() + 1) % 3);
                });
            }
            on_swap(s, &g.key("beyond-the-chrysalis-swap"), move |s, prev, _| {
                if prev == i {
                    n.set(0);
                    for k in ["crit-dmg", "stellar-buff", "energy-icd"] {
                        s.delete_mod(i, &format!("beyond-the-chrysalis-{k}"));
                    }
                }
            });
        }
        "blackclifflongsword" => blackcliff(s, g),
        "theblacksword" => {
            atk(s, i, "blacksword", -1, NACA, &[(DMG_P, 0.15 + 0.05 * r)]);
            on_field_dmg(s, g, &g.key("black-sword"), move |s, h| {
                if h.is(NACA) && h.crit && !on(s, i, "black-sword-icd") {
                    let bonus = s.stat(i, HEAL);
                    s.heal(i, s.active, "The Black Sword", (0.5 + 0.1 * r) * h.atk, bonus);
                    st(s, i, "black-sword-icd", 300);
                }
            });
        }
        "calamityofeshu" => atk_fn(s, i, "calamityofeshu", -1, move |s, ai, _| {
            (s.character_is_shielded(i, s.active) && NACA.contains(&ai.attack_tag))
                .then(|| sv(&[(DMG_P, 0.15 + 0.05 * r), (CR, 0.06 + 0.02 * r)]))
        }),
        "cinnabarspindle" => on_hit(s, g, &g.key("cinnabar"), move |s, _, ae| {
            if !ART.contains(&ae.info.attack_tag) || on(s, i, "cinnabar-icd") {
                return;
            }
            if !on(s, i, "cinnabar-buff-active") {
                later(s, i, 6, move |s| s.add_status(i, "cinnabar-icd", 90, false));
                s.add_status(i, "cinnabar-buff-active", 6, false);
            }
            ae.info.flat_dmg += crate::common::total_def(s, i) * (0.3 + 0.1 * r);
        }),
        "coolsteel" => vs_aura(s, g, "coolsteel", &[Element::Hydro, Element::Cryo], 0.09 + 0.03 * r),
        "darkironsword" => {
            const KINDS: &[&str] = &[
                "overload", "superconduct", "stellar-conduct", "electrocharged", "lunarcharged", "quicken",
                "aggravate", "hyperbloom", "swirl-electro",
            ];
            on_react(s, KINDS, &g.key("darkironsword"), move |s, e| {
                if e.actor == i && g.active(s) && (e.enemy.is_some() || e.kind == "hyperbloom") {
                    stat(s, i, "darkironsword", 720, &[(ATKP, 0.15 + 0.05 * r)]);
                }
            });
        }
        "thedockhandsassistant" => heal_symbols(s, g, "dockhands-assistant", move |s, n| {
            stat(s, i, "dockhands-assistant-em", 600, &[(EM, (30.0 + 10.0 * r) * n)]);
            later(s, i, 120, move |s| energy(s, i, "dockhands-assistant-energy", (1.5 + 0.5 * r) * n));
        }),
        "emberwell" => {
            on_react(s, ALL_REACTIONS, &g.key("emberwell"), move |s, e| {
                if e.actor != i {
                    return;
                }
                stat(s, i, "emberwell-atk", 720, &[(ATKP, 0.12 + 0.04 * r)]);
                if STELLAR_KINDS.contains(&e.kind) {
                    react(s, i, "emberwell-stellar", 720, move |_, ai| {
                        if tag::is_stellar(ai.attack_tag) { 0.12 + 0.04 * r } else { 0.0 }
                    });
                }
            });
        }
        "exaiphanesblade" => {
            if !(g.k.starts_with("aether") || g.k.starts_with("lumine")) {
                return true;
            }
            let (atkp, e) = if ri >= 3 { (r * 0.08, 5.0) } else { (0.12 + r * 0.04, 3.0) };
            on_hit(s, g, &g.key("exaiphanes-blade-on-hit"), move |s, _, _| {
                if icd(s, i, "exaiphanes-blade-on-hit-icd", 300) {
                    stat(s, i, "exaiphanes-blade-atk", 480, &[(ATKP, atkp)]);
                    energy(s, i, "exaiphanes-blade", e);
                }
            });
            if ri >= 2 {
                let n = param(s, i, "elements").unwrap_or(7).clamp(1, 7);
                stat(s, i, "exaiphanes-blade-cd", -1, &[(CD, n as f64 * 0.06)]);
            }
        }
        "favoniussword" => favonius(s, g),
        "festeringdesire" => atk(s, i, "festering", -1, ART, &[(CR, 0.045 + 0.015 * r), (DMG_P, 0.12 + 0.04 * r)]),
        "filletblade" => on_field_dmg(s, g, &g.key("fillet-blade"), move |s, h| {
            if on(s, i, "fillet-blade-icd") || s.rng.float64() > 0.5 || h.dmg == 0.0 {
                return;
            }
            hit_one(s, proc(g, "Fillet Blade Proc", 2.0 + 0.4 * r), h.enemy_key, 1);
            st(s, i, "fillet-blade-icd", 960 - 60 * ri);
        }),
        "finaleofthedeep" => {
            on_own(s, g, EV_SKILL, &g.key("finaleofthedeep-atk"), move |s| {
                if icd(s, i, "finaleofthedeep-icd", 600) {
                    stat(s, i, "finaleofthedeep-atk-boost", 900, &[(ATKP, 0.09 + 0.03 * r)]);
                    let debt = 0.25 * s.char_max_hp(i);
                    s.modify_hp_debt(i, debt);
                }
            });
            let collected = var(0.0);
            on_debt(s, &g.key("finaleofthedeep-flatatk"), move |s, c, change| {
                if c != i {
                    return;
                }
                if change < 0.0 {
                    collected.set(collected.get() - change);
                }
                if s.chars[i].hp_debt > 0.0 || collected.get() < 0.0001 {
                    return;
                }
                let v = (collected.replace(0.0) * (0.018 + 0.006 * r)).min(112.5 + 37.5 * r);
                stat(s, i, "finaleofthedeep-bond-flatatk-boost", 900, &[(ATK, v)]);
            });
        }
        "fleuvecendreferryman" => {
            atk(s, i, "fleuvecendreferryman-cr", -1, ART, &[(CR, 0.06 + 0.02 * r)]);
            on_own(s, g, EV_SKILL, &g.key("fleuvecendreferryman"), move |s| {
                stat(s, i, "fleuvecendreferryman-er", 300, &[(ER, 0.12 + 0.04 * r)]);
            });
        }
        "theflute" => {
            let n = var(0);
            on_field_dmg(s, g, &g.key("flute"), move |s, h| {
                if !h.is(NACA) || !icd(s, i, "flute-icd", 30) {
                    return;
                }
                let k = stack(s, i, "flute-stack-duration", &n, 5);
                st(s, i, "flute-stack-duration", 1800);
                if k == 5 {
                    n.set(0);
                    s.delete_mod(i, "flute-stack-duration");
                    hit_enemy(s, proc(g, "Flute Proc", 0.75 + 0.25 * r), h.enemy, 4.0, 1);
                }
            });
        }
        "fluteofezpitzal" => on_own(s, g, EV_SKILL, &g.key("flute-of-ezpitzal-def"), move |s| {
            stat(s, i, "flute-of-ezpitzal-def-boost", 900, &[(DEFP, 0.12 + 0.04 * r)]);
        }),
        "lightoffoliarincision" => {
            stat(s, i, "foliar-crit-rate", -1, &[(CR, 0.03 + 0.01 * r)]);
            let n = var(0);
            on_hit(s, g, &g.key("foliarincision"), move |s, _, ae| {
                let t = ae.info.attack_tag;
                if !g.active(s) || !(t == tag::NORMAL || ART.contains(&t)) {
                    return;
                }
                if !on(s, i, "foliar-icd") && t == tag::NORMAL && ae.info.element != Element::Physical {
                    st(s, i, "foliar-whitemoon-bristle", 720);
                    st(s, i, "foliar-icd", 720);
                    n.set(28);
                    return;
                }
                if !on(s, i, "foliar-whitemoon-bristle") {
                    return;
                }
                ae.info.flat_dmg += s.stat(i, EM) * (0.9 + 0.3 * r);
                n.set(n.get() - 1);
                if n.get() <= 0 {
                    s.delete_mod(i, "foliar-whitemoon-bristle");
                }
            });
        }
        "freedomsworn" => {
            stat(s, i, "freedom-dmg", -1, &[(DMG_P, 0.075 + 0.025 * r)]);
            let n = var(0);
            on_react(s, ALL_REACTIONS, &g.key("freedom"), move |s, e| {
                if e.actor != i || on(s, i, "freedom-sworn-cooldown") || !icd(s, i, "freedom-sworn-sigil-icd", 30) {
                    return;
                }
                n.set(n.get() + 1);
                if n.get() < 2 {
                    return;
                }
                n.set(0);
                st(s, i, "freedom-sworn-cooldown", 1200);
                for c in all(s) {
                    stat(s, c, MILLENNIAL_ATK, 720, &[(ATKP, 0.15 + 0.05 * r)]);
                    atk(s, c, "freedomsworn", 720, NACAPL, &[(DMG_P, 0.12 + 0.04 * r)]);
                }
            });
        }
        "harangeppakufutsu" => {
            stat_v(s, i, "haran-ele-bonus", -1, all_ele(0.09 + 0.03 * r));
            let n = var(0);
            on_ev(s, EV_SKILL, &g.key("wavespike"), move |s| {
                if !g.active(s) {
                    if icd(s, i, "haran-icd", 18) {
                        n.set((n.get() + 1).min(2));
                    }
                } else if n.get() > 0 {
                    let v = (0.15 + 0.05 * r) * n.replace(0) as f64;
                    atk(s, i, "ripping-upheaval", 480, NA, &[(DMG_P, v)]);
                }
            });
        }
        "harbingerofdawn" => stat_fn(s, i, "harbinger", -1, CR, move |s| {
            (s.chars[i].hp_ratio >= 0.9).then(|| sv(&[(CR, 0.105 + 0.035 * r)]))
        }),
        "hereticsmoltenblade" => heretics(s, g),
        "ironsting" => {
            let n = var(0);
            on_field_dmg(s, g, &g.key("ironsting"), move |s, h| {
                if h.ele != Element::Physical && icd(s, i, "ironsting-icd", 60) {
                    let k = stack(s, i, "ironsting", &n, 2) as f64;
                    stat_v(s, i, "ironsting", 360, sv(&[(DMG_P, (0.045 + 0.015 * r) * k)]));
                }
            });
        }
        "kagotsurubeisshin" => on_field_dmg(s, g, &g.key("kagotsurube-isshin"), move |s, h| {
            if h.is(NACAPL) && !on(s, i, "kagotsurube-isshin-icd") {
                stat(s, i, "kagotsurube-isshin", 480, &[(ATKP, 0.15)]);
                hit_enemy(s, proc(g, "Kagotsurube Isshin Proc", 1.8), h.enemy, 3.0, 1);
                st(s, i, "kagotsurube-isshin-icd", 480);
            }
        }),
        "keyofkhajnisut" => {
            stat(s, i, "khaj-nisut", -1, &[(HPP, 0.15 + 0.05 * r)]);
            let n = var(0);
            on_field_dmg(s, g, &g.key("khaj-nisut"), move |s, h| {
                if !h.is(ART) || on(s, i, "khaj-nisut-icd") {
                    return;
                }
                let k = stack(s, i, "khaj-nisut-buff", &n, 3);
                let v = s.char_max_hp(i) * (0.0009 + 0.0003 * r) * k as f64;
                stat_extra(s, i, "khaj-nisut-buff", 1200, EM, move |_| v);
                if k == 3 {
                    let v = s.char_max_hp(i) * (0.0015 + 0.0005 * r);
                    for c in all(s) {
                        stat_extra(s, c, "khaj-nisut-team-buff", 1200, EM, move |_| v);
                    }
                }
                st(s, i, "khaj-nisut-icd", 18);
            });
        }
        "lightbearingmoonshard" => {
            stat(s, i, "lightbearing-moonshard-def", -1, &[(DEFP, 0.15 + 0.05 * r)]);
            on_own(s, g, EV_SKILL, &g.key("lightbearingmoonshard"), move |s| {
                react_tags(s, i, "lightbearing-moonshard", 300, LCR, 0.48 + 0.16 * r);
            });
        }
        "lionsroar" => vs_aura(s, g, "lionsroar", &[Element::Electro, Element::Pyro], 0.16 + 0.04 * r),
        "mistsplitterreforged" => {
            on_dmg(s, g, &g.key("mistsplitter"), move |s, h| {
                if h.is(NACA) && h.ele != Element::Physical {
                    st(s, i, "mistsplitter-normal", 300);
                }
            });
            on_own(s, g, EV_BURST, &g.key("mistsplitter"), move |s| st(s, i, "mistsplitter-burst", 600));
            let own = g.el.dmg_stat();
            stat_fn(s, i, "mistsplitter", -1, NO_STAT, move |s| {
                let c = &s.chars[i];
                let n = (c.energy < c.energy_max || c.energy_max == 0.0) as i32
                    + on(s, i, "mistsplitter-normal") as i32
                    + on(s, i, "mistsplitter-burst") as i32;
                let mut v = n as f64 * (0.06 + 0.02 * r);
                if n >= 3 {
                    v += 0.03 + 0.01 * r;
                }
                let base = 0.09 + 0.03 * r;
                let mut m = all_ele(base);
                m[own] = base + v;
                Some(m)
            });
        }
        "moonweaversdawn" => {
            let cost = s.chars[i].energy_max;
            let extra = match cost {
                c if c <= 40.0 => 0.21 + 0.07 * r,
                c if c <= 60.0 => 0.12 + 0.04 * r,
                _ => 0.0,
            };
            atk(s, i, "moonweavers-dawn", -1, BURST, &[(DMG_P, 0.15 + 0.05 * r + extra)]);
        }
        "newbough" => new_bough(s, g),
        "peakpatrolsong" => {
            let n = var(0);
            on_dmg(s, g, &g.key("peakpatrolsong-hit"), move |s, h| {
                if !h.is(&[tag::NORMAL, tag::PLUNGE]) || on(s, i, "peakpatrolsong-buff-icd") {
                    return;
                }
                let k = stack(s, i, "peakpatrolsong-buff", &n, 2) as f64;
                let mut m = all_ele((0.075 + 0.025 * r) * k);
                m[DEFP] = (0.06 + 0.02 * r) * k;
                stat_v(s, i, "peakpatrolsong-buff", 360, m);
                if k == 2.0 {
                    let def = crate::common::total_def_non_extra(s, i);
                    let v = ((0.06 + 0.02 * r) * def / 1000.0).min(0.192 + 0.064 * r);
                    for c in all(s) {
                        stat_v(s, c, "peakpatrolsong-team-buff", 900, all_ele(v));
                    }
                }
                st(s, i, "peakpatrolsong-buff-icd", 6);
            });
        }
        "primordialjadecutter" => {
            stat(s, i, "jadecutter-hp", -1, &[(HPP, 0.15 + 0.05 * r)]);
            stat_fn(s, i, "jadecutter-atk-buff", -1, ATK, move |s| {
                Some(sv(&[(ATK, (0.009 + 0.003 * r) * s.char_max_hp(i))]))
            });
        }
        "prototyperancour" => {
            let n = var(0);
            on_field_dmg(s, g, &g.key("prototype-rancour"), move |s, h| {
                if h.is(NACA) && icd(s, i, "prototype-rancour-icd", 18) {
                    let v = (0.03 + 0.01 * r) * stack(s, i, "prototype-rancour", &n, 4) as f64;
                    stat(s, i, "prototype-rancour", 360, &[(ATKP, v), (DEFP, v)]);
                }
            });
        }
        "royallongsword" => royal(s, g),
        "sacrificialsword" => sacrificial(s, g),
        "sapwoodblade" => leaf(s, g, "sapwoodblade-icd", "forest-sanctuary", (EM, 45.0 + 15.0 * r)),
        "serenityscall" => on_react(s, ALL_REACTIONS, &g.key("serenityscall"), move |s, e| {
            if e.enemy.is_some() && e.actor == i {
                stat_fn(s, i, "serenityscall-hp", 720, HPP, move |s| {
                    let v = 0.12 + 0.04 * r;
                    Some(sv(&[(HPP, if s.get_moonsign_level() >= 2 { v * 2.0 } else { v })]))
                });
            }
        }),
        "silverlight" => {
            let n = var(0);
            on_own(s, g, EV_SKILL, &g.key("silver-light-on-skill"), move |s| {
                if !on(s, i, "silver-light-stack-icd") {
                    stat_v(s, i, &format!("silver-light-em-{}", n.get() + 1), 720, sv(&[(EM, 39.0 + 13.0 * r)]));
                    st(s, i, "silver-light-stack-icd", 12);
                    n.set((n.get() + 1) % 2);
                }
            });
        }
        "skyridersword" => on_own(s, g, EV_BURST, &g.key("skyrider-sword"), move |s| {
            stat(s, i, "skyrider", 900, &[(ATKP, 0.09 + 0.03 * r)]);
        }),
        "skywardblade" => {
            stat(s, i, "skyward-blade-crit", -1, &[(CR, 0.03 + 0.01 * r)]);
            on_own(s, g, EV_BURST, &g.key("skyward-blade"), move |s| {
                stat(s, i, "skyward-blade", 720, &[(ATK_SPD, 0.1)]);
            });
            on_dmg(s, g, &g.key("skyward-blade"), move |s, h| {
                if h.is(NACA) && on(s, i, "skyward-blade") && h.dmg != 0.0 {
                    hit_one(s, proc(g, "Skyward Blade Proc", 0.15 + 0.05 * r), h.enemy_key, 1);
                }
            });
        }
        "splendoroftranquilwaters" => splendor(s, g),
        "sturdybone" => {
            s.add_stam_percent_mod("sturdy-bone", -1, Box::new(|_, _| (-0.15, false)));
            let n = var(0);
            let left = n.clone();
            on_own(s, g, EV_DASH, &g.key("sturdybone"), move |s| {
                n.set(18);
                st(s, i, "sturdy-bone", 420);
            });
            on_hit(s, g, &g.key("sturdybone"), move |s, _, ae| {
                if g.active(s) && ae.info.attack_tag == tag::NORMAL && on(s, i, "sturdy-bone") && left.get() > 0 {
                    ae.info.flat_dmg += s.stat(i, ATK) * (0.12 + 0.4 * r);
                    left.set(left.get() - 1);
                }
            });
        }
        "summitshaper" => golden_majesty(s, g),
        "swordofdescension" => {
            if param(s, i, "passive").unwrap_or(1) != 1 {
                return true;
            }
            if s.chars[i].zone == "ASSOC_TYPE_MAINACTOR" {
                stat(s, i, "swordofdescension", -1, &[(ATK, 66.0)]);
            }
            on_field_dmg(s, g, &g.key("swordofdescension"), move |s, h| {
                if !h.is(NACA) || on(s, i, "swordofdescension-icd") || s.rng.float64() < 0.5 || h.dmg == 0.0 {
                    return;
                }
                st(s, i, "swordofdescension-icd", 600);
                hit_enemy(s, proc(g, "Sword of Descension Proc", 2.0), h.enemy, 1.5, 1);
            });
        }
        "swordofnarzissenkreuz" => {
            if ARKHE.contains(&g.k) {
                return true;
            }
            on_field_dmg(s, g, &g.key("swordofnarzissenkreuz"), move |s, h| {
                if h.is(NACAPL) && icd(s, i, "swordofnarzissenkreuz-icd", 720) {
                    let e = h.enemy;
                    later(s, i, 6, move |s| {
                        hit_enemy(s, proc(g, "Sword of Narzissenkreuz", 1.2 + 0.4 * r), e, 3.0, 0)
                    });
                }
            });
        }
        "toukaboushigure" => {
            const CURSE: &str = "toukaboushigure-cursed-parasol";
            atk_fn(s, i, "toukaboushigure", -1, move |s, _, e| {
                s.enemy_status_active(e?, CURSE).then(|| sv(&[(DMG_P, 0.12 + 0.04 * r)]))
            });
            on_dmg(s, g, &g.key("toukaboushigure"), move |s, h| {
                if icd(s, i, "toukaboushigure-icd", 900) {
                    s.add_enemy_status(h.enemy, CURSE, 600, true);
                }
            });
            s.on(EV_TARGET_DIED, &g.key("toukaboushigure-reset"), move |s, ev| {
                if let Event::TargetDied { enemy, .. } = ev {
                    if s.enemy_status_active(*enemy, CURSE) && on(s, i, "toukaboushigure-icd") {
                        s.delete_mod(i, "toukaboushigure-icd");
                    }
                }
            });
        }
        "travelershandysword" => on_own(s, g, EV_PARTICLE_RECEIVED, &g.key("travelershandysword"), move |s| {
            heal_first_pct(s, "Traveler's Handy Sword (Proc)", 0.0075 + 0.0025 * r);
        }),
        "urakumisugiri" => {
            const BUFF: &str = "urakumisugiri-increase-buff";
            for (key, tags, v) in
                [("urakumisugiri-na", NA, 0.12 + 0.04 * r), ("urakumisugiri-skill", ART, 0.18 + 0.06 * r)]
            {
                atk_fn(s, i, key, -1, move |s, ai, _| {
                    let v = if on(s, i, BUFF) { v * 2.0 } else { v };
                    tags.contains(&ai.attack_tag).then(|| sv(&[(DMG_P, v)]))
                });
            }
            stat(s, i, "urakumisugiri-def", -1, &[(DEFP, 0.15 + 0.05 * r)]);
            on_any_dmg(s, &g.key("urakumisugiri"), move |s, h| {
                if h.ele == Element::Geo {
                    st(s, i, BUFF, 900);
                }
            });
        }
        "whitelakefrostfeather" => frostfeather(s, g),
        "wolffang" => {
            atk(s, i, "wolf-fang", -1, ART_BURST, &[(DMG_P, 0.12 + 0.04 * r)]);
            for (name, tags) in [("wolf-fang-skill", ART), ("wolf-fang-burst", BURST)] {
                let n = var(0);
                on_field_dmg(s, g, &g.key(name), move |s, h| {
                    if h.is(tags) && icd(s, i, &format!("{name}-icd"), 6) {
                        let v = (0.015 + 0.005 * r) * stack(s, i, name, &n, 4) as f64;
                        atk(s, i, name, 600, tags, &[(CR, v)]);
                    }
                });
            }
        }
        "xiphosmoonlight" => em_share(s, g, "xiphos", ER, 0.00027 + 0.00009 * r),
        _ => return false,
    }
    true
}

fn athame(s: &mut Sim, g: G) {
    const BUFF: &str = "blade-of-the-daylight-hours-buff";
    const TEAM: &str = "athameartis-team-buff";
    fn refresh(s: &mut Sim, g: G, src: Var, own: i32, team: f64) {
        if src.get() != own || !on(s, g.i, BUFF) {
            return;
        }
        let next = src.clone();
        later(s, g.i, 60, move |s| refresh(s, g, next, own, team));
        let a = s.active;
        if a == g.i {
            return;
        }
        let dur = if s.get_hexerei_count() >= 2 { 120 } else { 180 };
        if on(s, a, TEAM) {
            let left = s.mod_duration(a, TEAM);
            s.extend_mod(a, TEAM, dur - left);
        } else {
            stat(s, a, TEAM, dur, &[(ATKP, team)]);
        }
    }
    on_init(s, g, move |s| {
        let scale = if s.get_hexerei_count() >= 2 { 1.75 } else { 1.0 };
        let (own, team) = ((0.15 + 0.05 * g.r) * scale, (0.12 + 0.04 * g.r) * scale);
        atk(s, g.i, "athame-burst-cd", -1, BURST, &[(CD, 0.12 + 0.04 * g.r)]);
        let src = var(0);
        on_hit(s, g, &g.key("athame"), move |s, _, ae| {
            if ae.info.attack_tag != tag::ELEMENTAL_BURST {
                return;
            }
            let fresh = !on(s, g.i, BUFF);
            stat_nh(s, g.i, BUFF, 180, &[(ATKP, own)]);
            if fresh {
                src.set(s.f);
                refresh(s, g, src.clone(), s.f, team);
            }
        });
    });
}

fn heretics(s: &mut Sim, g: G) {
    const BUFF: &str = "heretics-molten-blade-atk";
    #[derive(Clone)]
    struct State {
        src: Var,
        dist: Var<f64>,
        atkp: Var<f64>,
    }
    let (min, max) = (0.135 + 0.045 * g.r, 0.27 + 0.09 * g.r);
    fn tick(s: &mut Sim, g: G, w: State, src: i32, min: f64, max: f64) {
        if w.src.get() != src || !on(s, g.i, BUFF) {
            return;
        }
        w.atkp.set(min + (max - min) * (w.dist.replace(0.0) / 7.0).min(1.0));
        later(s, g.i, 60, move |s| tick(s, g, w, src, min, max));
    }
    let w = State { src: var(0), dist: var(0.0), atkp: var(0.0) };
    let on_skill = w.clone();
    on_own(s, g, EV_SKILL, &g.key("heretics-molten-blade-on-skill"), move |s| {
        if !icd(s, g.i, "heretics-molten-blade-icd", 840) {
            return;
        }
        let w = on_skill.clone();
        let src = s.f;
        w.src.set(src);
        w.dist.set(0.0);
        w.atkp.set(min);
        let live = w.atkp.clone();
        stat_fn(s, g.i, BUFF, 840, ATKP, move |_| Some(sv(&[(ATKP, live.get())])));
        later(s, g.i, 60, move |s| tick(s, g, w, src, min, max));
    });
    let dist = w.dist.clone();
    s.on(EV_MOVEMENT, &g.key("heretics-molten-blade-movement"), move |s, ev| {
        if let Event::Movement { distance } = ev {
            if on(s, g.i, BUFF) && *distance > 0.0 {
                dist.set(dist.get() + distance);
            }
        }
    });
    on_swap(s, &g.key("heretics-molten-blade-swap"), move |s, prev, _| {
        if prev == g.i {
            s.delete_mod(g.i, BUFF);
            w.src.set(-1);
        }
    });
}

fn new_bough(s: &mut Sim, g: G) {
    const BUFF: &str = "newbough-verdant";
    let i = g.i;
    let (atk_n, em_n) = (0.03 + 0.01 * g.r, 15.0 + 5.0 * g.r);
    let (atk_rad, dmg_rad) = (0.045 + 0.015 * g.r, 0.06 + 0.02 * g.r);
    let n = var(0);
    let proc = var((0, 0.0, 0.0));
    on_own(s, g, EV_SKILL, &g.key("newbough-skill"), move |s| st(s, i, "newbough-skill", 720));
    on_hit(s, g, &g.key("newbough-verdant"), move |s, _, ae| {
        if !on(s, i, "newbough-skill") {
            return;
        }
        let (seq, atk, em) = proc.get();
        if seq != 0 && ae.attack_sequence == seq {
            ae.snapshot.stats[ATKP] += atk;
            ae.snapshot.stats[EM] += em;
            return;
        }
        if on(s, i, "newbough-icd") {
            return;
        }
        let before = if on(s, i, BUFF) { n.get() } else { 0 };
        stack(s, i, BUFF, &n, 3);
        let t = ae.info.attack_tag;
        if before < 3 && (!tag::is_reaction(t) || tag::is_direct(t)) {
            // All targets of the triggering hit get the same new stack.
            let (atk, em) = if radiance(s, i) { (atk_rad, 0.0) } else { (atk_n, em_n) };
            proc.set((ae.attack_sequence, atk, em));
            ae.snapshot.stats[ATKP] += atk;
            ae.snapshot.stats[EM] += em;
        }
        let live = n.clone();
        stat_fn(s, i, BUFF, 360, NO_STAT, move |s| {
            let k = live.get() as f64;
            Some(if radiance(s, i) { sv(&[(ATKP, atk_rad * k)]) } else { sv(&[(ATKP, atk_n * k), (EM, em_n * k)]) })
        });
        let live = n.clone();
        react(s, i, "newbough-verdant-stellar", 360, move |s, ai| {
            if radiance(s, i) && tag::is_stellar(ai.attack_tag) { dmg_rad * live.get() as f64 } else { 0.0 }
        });
        st(s, i, "newbough-icd", 60);
    });
}

fn splendor(s: &mut Sim, g: G) {
    let i = g.i;
    let (skill, hp) = (var(0), var(0));
    let changed = Rc::new(move |s: &mut Sim, who: usize| {
        if who == i {
            if icd(s, i, "splendoroftranquilwaters-skill-buff-icd", 12) {
                let k = stack(s, i, "splendoroftranquilwaters-skill-buff", &skill, 3) as f64;
                atk(s, i, "splendoroftranquilwaters-skill-buff", 360, ART, &[(DMG_P, (0.06 + 0.02 * g.r) * k)]);
            }
        } else if icd(s, i, "splendoroftranquilwaters-hp-icd", 12) {
            let k = stack(s, i, "splendoroftranquilwaters-hp-buff", &hp, 2) as f64;
            stat(s, i, "splendoroftranquilwaters-hp-buff", 360, &[(HPP, (0.105 + 0.035 * g.r) * k)]);
        }
    });
    let healed = changed.clone();
    on_drain(s, &g.key("splendoroftranquilwaters-drain"), move |s, c, amount| {
        if amount > 0.0 {
            changed(s, c);
        }
    });
    on_heal(s, &g.key("splendoroftranquilwaters-heal"), move |s, h| {
        if h.amount > 0.0 && (h.amount - h.overheal).abs() > 1e-9 {
            healed(s, h.target);
        }
    });
}

fn frostfeather(s: &mut Sim, g: G) {
    const CRIT: &str = "whitelake-frostfeather-stellar";
    let i = g.i;
    let cd = 0.35 + 0.15 * g.r;
    let n = var(0);
    let key = |k: i32| format!("whitelake-frostfeather-atk-{k}");
    on_hit(s, g, &g.key("whitelake-frostfeather-on-skill-hit"), move |s, _, ae| {
        if on(s, i, "whitelake-frostfeather-stack-icd") || !ART.contains(&ae.info.attack_tag) {
            return;
        }
        stat_v(s, i, &key(n.get() + 1), 480, sv(&[(ATKP, 0.06 + 0.02 * g.r)]));
        st(s, i, "whitelake-frostfeather-stack-icd", 6);
        let oldest = key((n.get() + 1) % 3 + 1);
        n.set((n.get() + 1) % 3);
        if on(s, i, &oldest) {
            let left = s.mod_duration(i, &oldest);
            atk_fn(s, i, CRIT, left, move |_, ai, _| {
                tag::is_stellar_direct(ai.attack_tag).then(|| sv(&[(CD, cd)]))
            });
        }
    });
    let refund = move |s: &mut Sim| {
        if !on(s, i, "whitelake-frostfeather-energy-icd") {
            energy(s, i, "whitelake-frostfeather-energy", 3.5 + 0.5 * g.r);
            st(s, i, "whitelake-frostfeather-energy-icd", 210);
        }
    };
    on_dmg(s, g, &g.key("whitelake-frostfeather-on-stellar-damage"), move |s, h| {
        if tag::is_stellar(h.tag) {
            refund(s);
        }
    });
    on_react(s, STELLAR_KINDS, &g.key("whitelake-frostfeather-on-stellar-reaction"), move |s, e| {
        if e.actor == i {
            refund(s);
        }
    });
    on_contrib(s, g, &g.key("whitelake-frostfeather-on-stellar-reaction-dmg"), move |s, _, ae| {
        if on(s, i, CRIT) && tag::is_stellar_react(ae.info.attack_tag) {
            ae.snapshot.stats[CD] += cd;
        }
    });
}
