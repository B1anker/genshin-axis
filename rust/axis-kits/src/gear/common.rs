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
        }
    });
}

pub fn wavebreaker(s: &mut Sim, g: G) {
    on_init(s, g, move |s| {
        let total: f64 = s.chars.iter().map(|c| c.energy_max).sum();
        let bonus = ((0.09 + 0.03 * g.r) * total / 100.0).min(0.3 + 0.1 * g.r);
        atk(s, g.i, "wavebreaker", -1, BURST, &[(DMG_P, bonus)]);
    });
}
