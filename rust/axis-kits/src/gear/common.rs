//! Passives shared by a weapon series (Go `internal/weapons/common`).
use super::dsl::*;

/// Shared team buff key of the "Millennial Movement" weapons.
pub const MILLENNIAL_ATK: &str = "millennial-atk%";

pub fn blackcliff(s: &mut Sim, g: G) {
    const STACKS: [&str; 3] = ["blackcliff-stack-1", "blackcliff-stack-2", "blackcliff-stack-3"];
    let next = var(0);
    let per = 0.09 + g.r * 0.03;
    on_kill(s, &g.key("blackcliff"), move |s, actor, _| {
        if actor != g.i || !g.active(s) {
            return;
        }
        st(s, g.i, STACKS[next.get() as usize], 1800);
        stat_fn(s, g.i, "blackcliff", 1800, ATKP, move |s| {
            let n = STACKS.iter().filter(|k| on(s, g.i, k)).count();
            Some(sv(&[(ATKP, per * n as f64)]))
        });
        next.set((next.get() + 1) % 3);
    });
}

pub fn favonius(s: &mut Sim, g: G) {
    let prob = 0.5 + g.r * 0.1;
    let cd = 810 - g.ri * 90;
    on_field_dmg(s, g, &g.key("favo"), move |s, h| {
        if h.dmg == 0.0 || !h.crit || on(s, g.i, "favonius-cd") {
            return;
        }
        if s.rng.float64() > prob {
            return;
        }
        s.log_new("weapon", g.i as i32, "favonius proc'd");
        let delay = s.chars[g.i].particle_delay;
        s.queue_particle(&g.key("favonius"), 3.0, Element::NoElement, delay);
        st(s, g.i, "favonius-cd", cd);
    });
}

pub fn golden_majesty(s: &mut Sim, g: G) {
    let shield = 0.15 + g.r * 0.05;
    s.add_shield_bonus_mod(&g.key("golden-majesty"), -1, Box::new(move || (shield, false)));
    let n = var(0);
    let per = 0.03 + g.r * 0.01;
    on_field_dmg(s, g, &g.key("golden-majesty"), move |s, _| {
        if !icd(s, g.i, "golden-majesty-icd", 18) {
            return;
        }
        stack(s, g.i, "golden-majesty", &n, 5);
        let n = n.clone();
        stat_fn(s, g.i, "golden-majesty", 480, NO_STAT, move |s| {
            let mut v = per * n.get() as f64;
            if s.character_is_shielded(g.i, s.active) {
                v *= 2.0;
            }
            Some(sv(&[(ATKP, v)]))
        });
    });
}

pub fn lithic(s: &mut Sim, g: G) {
    on_ev(s, EV_INITIALIZE, &g.key("lithic"), move |s| {
        let n = count(s, |c| c.zone == "ASSOC_TYPE_LIYUE" || c.key == "zibai") as f64;
        stat(s, g.i, "lithic", -1, &[(CR, (0.02 + g.r * 0.01) * n), (ATKP, (0.06 + g.r * 0.01) * n)]);
    });
}

pub fn royal(s: &mut Sim, g: G) {
    let n = var(0);
    let live = n.clone();
    let rate = 0.06 + g.r * 0.02;
    on_dmg(s, g, &g.key("royal"), move |s, h| {
        if h.dmg == 0.0 {
            return;
        }
        if h.crit {
            n.set(0);
        } else if icd(s, g.i, "royal-icd", 18) {
            n.set((n.get() + 1).min(5));
        }
    });
    stat_fn(s, g.i, "royal", -1, NO_STAT, move |_| Some(sv(&[(CR, live.get() as f64 * rate)])));
}

pub fn sacrificial(s: &mut Sim, g: G) {
    let prob = 0.3 + g.r * 0.1;
    let cd = if g.ri >= 4 { (19 - (g.ri - 4) * 3) * 60 } else { (34 - g.ri * 4) * 60 };
    on_field_dmg(s, g, &g.key("sac"), move |s, h| {
        if h.tag != tag::ELEMENTAL_ART || on(s, g.i, "sacrificial-cd") {
            return;
        }
        if s.cooldown(g.i, Action::Skill) == 0 || h.dmg == 0.0 {
            return;
        }
        if s.rng.float64() < prob {
            s.reset_action_cooldown(g.i, Action::Skill);
            st(s, g.i, "sacrificial-cd", cd);
            s.log_new("weapon", g.i as i32, "sacrificial proc'd");
        }
    });
}

pub fn wavebreaker(s: &mut Sim, g: G) {
    on_ev(s, EV_INITIALIZE, &g.key("wavebreaker"), move |s| {
        let total: f64 = s.chars.iter().map(|c| c.energy_max).sum();
        let bonus = ((0.09 + 0.03 * g.r) * total / 100.0).min(0.3 + 0.1 * g.r);
        atk(s, g.i, "wavebreaker", -1, BURST, &[(DMG_P, bonus)]);
    });
}

/// Leaf of Consciousness/Revival: `v` for whoever is on field `pickup_delay` after a Dendro reaction.
pub fn leaf(s: &mut Sim, g: G, icd_key: &'static str, buff: &'static str, v: (usize, f64)) {
    const KINDS: &[&str] =
        &["burning", "quicken", "aggravate", "spread", "bloom", "lunarbloom", "hyperbloom", "burgeon"];
    let delay = param(s, g.i, "pickup_delay").unwrap_or(0);
    on_react(s, KINDS, &g.key(icd_key), move |s, e| {
        let gadget = matches!(e.kind, "hyperbloom" | "burgeon");
        if e.actor != g.i || (!gadget && e.enemy.is_none()) || !icd(s, g.i, icd_key, 1200) || delay <= 0 {
            return;
        }
        core_later(s, delay, move |s| stat(s, s.active, buff, 720, &[v]));
    });
}

/// Heals grant up to 3 symbols that the next Skill or Burst spends: `f(sim, symbols)`.
pub fn heal_symbols(s: &mut Sim, g: G, name: &'static str, f: impl Fn(&mut Sim, f64) + 'static) {
    let (symbol, cd) = (format!("{name}-symbol"), format!("{name}-icd"));
    let n = var(0);
    let (gain, sym) = (n.clone(), symbol.clone());
    on_heal(s, &g.key(&format!("{name}-heal")), move |s, h| {
        if (h.caller == g.i || h.target == g.i) && h.amount > 0.0 {
            stack(s, g.i, &sym, &gain, 3);
            st(s, g.i, &sym, 30 * 60);
        }
    });
    let spend = Rc::new(move |s: &mut Sim| {
        if on(s, g.i, &symbol) && !on(s, g.i, &cd) {
            st(s, g.i, &cd, 15 * 60);
            s.delete_mod(g.i, &symbol);
            f(s, n.replace(0) as f64);
        }
    });
    for ev in [EV_BURST, EV_SKILL] {
        let spend = spend.clone();
        on_own(s, g, ev, &g.key(name), move |s| spend(s));
    }
}

/// Elemental Skill damage up; its hits trade 3 energy for three delayed refunds.
pub fn skill_energy(s: &mut Sim, g: G, name: &'static str) {
    atk(s, g.i, &format!("{name}-skill-dmg-buff"), -1, ART, &[(DMG_P, 0.045 + g.r * 0.015)]);
    on_dmg(s, g, &g.key(name), move |s, h| {
        if h.is(ART) && icd(s, g.i, &format!("{name}-icd"), 600) {
            energy(s, g.i, name, -3.0);
            for t in [120, 240, 360] {
                later(s, g.i, t, move |s| energy(s, g.i, name, 2.5 + g.r * 0.5));
            }
        }
    });
}

/// More damage against enemies carrying one of `eles`.
pub fn vs_aura(s: &mut Sim, g: G, key: &str, eles: &'static [Element], dmg: f64) {
    atk_fn(s, g.i, key, -1, move |s, _, e| aura(s, e?, eles).then(|| sv(&[(DMG_P, dmg)])));
}

/// Non-extra Elemental Mastery turned into `k` for the holder and 30% of it for the others.
pub fn em_share(s: &mut Sim, g: G, name: &'static str, k: usize, rate: f64) {
    fn update(s: &mut Sim, g: G, name: &'static str, k: usize, rate: f64) {
        let v = rate * s.non_extra_stat(g.i, EM);
        stat_extra(s, g.i, name, 12 * 60, k, move |_| v);
        for c in all(s).filter(|c| *c != g.i) {
            stat_extra(s, c, &g.key(name), 12 * 60, k, move |_| v * 0.3);
        }
        later(s, g.i, 10 * 60, move |s| update(s, g, name, k, rate));
    }
    on_init(s, g, move |s| update(s, g, name, k, rate));
}

/// Dragonspine weapons: a chance at an icicle, stronger on enemies affected by Cryo.
pub fn frozen_proc(s: &mut Sim, g: G, name: &'static str, abil: &'static str) {
    on_field_dmg(s, g, &g.key(name), move |s, h| {
        let cd = format!("{name}-icd");
        if on(s, g.i, &cd) || !h.is(NACA) || s.rng.float64() >= 0.5 + g.r * 0.1 {
            return;
        }
        st(s, g.i, &cd, 600);
        let mult =
            if aura(s, h.enemy, &[Element::Cryo, Element::Frozen]) { 1.6 + g.r * 0.4 } else { 0.65 + g.r * 0.15 };
        hit_enemy(s, proc(g, abil, mult), h.enemy, 3.0, 1);
    });
}
