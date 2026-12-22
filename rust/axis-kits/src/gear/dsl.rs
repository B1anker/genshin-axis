//! Short helpers the weapon and artifact ports are written in. Names follow what the Go passive
//! does: `stat`/`atk`/`react` add modifiers, `on_*` subscribe to events.
//!
//! Every hook is a re-entrant `Fn` (see `Sim::on`), so passives keep their state in `Var`s.
pub use std::cell::Cell;
pub use std::rc::Rc;

pub use axis_core::action::AnimState;
pub use axis_core::combat::*;
pub use axis_core::events::*;
pub use axis_core::geometry::*;
pub use axis_core::sim::*;
pub use axis_core::stellar::{POLESTAR_FIELD_KEY, RADIANCE_SWIRL_KEY};
pub use axis_gcsl::attr::*;

pub type Var<T = i32> = Rc<Cell<T>>;
pub fn var<T>(v: T) -> Var<T> {
    Rc::new(Cell::new(v))
}

pub const ART: &[i32] = &[tag::ELEMENTAL_ART, tag::ELEMENTAL_ART_HOLD];
pub const BURST: &[i32] = &[tag::ELEMENTAL_BURST];
pub const ART_BURST: &[i32] = &[tag::ELEMENTAL_ART, tag::ELEMENTAL_ART_HOLD, tag::ELEMENTAL_BURST];
pub const NA: &[i32] = &[tag::NORMAL];
pub const CA: &[i32] = &[tag::EXTRA];
pub const PLUNGE: &[i32] = &[tag::PLUNGE];
pub const NACA: &[i32] = &[tag::NORMAL, tag::EXTRA];
pub const NACAPL: &[i32] = &[tag::NORMAL, tag::EXTRA, tag::PLUNGE];
pub const LCR: &[i32] = &[tag::DIRECT_LUNAR_CRYSTALLIZE, tag::REACTION_LUNAR_CRYSTALLIZE];
pub const LC: &[i32] = &[tag::DIRECT_LUNAR_CHARGED, tag::REACTION_LUNAR_CHARGE];
pub const ELES: [Element; 7] = [
    Element::Pyro,
    Element::Hydro,
    Element::Cryo,
    Element::Electro,
    Element::Anemo,
    Element::Geo,
    Element::Dendro,
];

/// Every reaction in Go's `ReactionEventStartDelim..ReactionEventEndDelim`.
pub const ALL_REACTIONS: &[&str] = &["*"];
pub const SWIRLS: &[&str] = &["swirl-hydro", "swirl-cryo", "swirl-electro", "swirl-pyro"];
pub const CRYSTALLIZES: &[&str] =
    &["crystallize-hydro", "crystallize-cryo", "crystallize-electro", "crystallize-pyro"];

/// The holder of a passive.
#[derive(Clone, Copy)]
pub struct G {
    pub i: usize,
    /// Refinement, as a number and as Go's `int`.
    pub r: f64,
    pub ri: i32,
    pub k: &'static str,
    pub el: Element,
}
impl G {
    pub fn new(s: &Sim, i: usize, refine: i32) -> G {
        G { i, r: refine as f64, ri: refine, k: canonical_char(&s.chars[i].key).unwrap_or(""), el: s.chars[i].element }
    }
    /// `prefix-<character>`, the usual subscription key.
    pub fn key(self, prefix: &str) -> String {
        format!("{prefix}-{}", self.k)
    }
    pub fn active(self, s: &Sim) -> bool {
        s.active == self.i
    }
}

pub fn sv(v: &[(usize, f64)]) -> Stats {
    let mut st = new_stats();
    for (k, x) in v {
        st[*k] += *x;
    }
    st
}
/// `x` in every elemental damage bonus column (not physical).
pub fn all_ele(x: f64) -> Stats {
    let mut st = new_stats();
    for k in PYRO_P..=DENDRO_P {
        st[k] = x;
    }
    st
}

// ---- modifiers. A positive duration is extended by hitlag; -1 is permanent. ----
pub fn stat(s: &mut Sim, i: usize, key: &str, dur: i32, v: &[(usize, f64)]) {
    let affected = if let [(k, _)] = v { *k } else { NO_STAT };
    let st = sv(v);
    s.add_stat_mod(i, key, dur, dur > 0, affected, false, Box::new(move |_, _| Some(st)), None);
}
pub fn stat_v(s: &mut Sim, i: usize, key: &str, dur: i32, st: Stats) {
    s.add_stat_mod(i, key, dur, dur > 0, NO_STAT, false, Box::new(move |_, _| Some(st)), None);
}
pub fn stat_fn(s: &mut Sim, i: usize, key: &str, dur: i32, affected: usize, f: impl Fn(&Sim) -> Option<Stats> + 'static) {
    s.add_stat_mod(i, key, dur, dur > 0, affected, false, Box::new(move |s, _| f(s)), None);
}
pub fn atk(s: &mut Sim, i: usize, key: &str, dur: i32, tags: &'static [i32], v: &[(usize, f64)]) {
    let st = sv(v);
    atk_fn(s, i, key, dur, move |_, ai, _| tags.contains(&ai.attack_tag).then_some(st));
}
pub fn atk_fn(s: &mut Sim, i: usize, key: &str, dur: i32, f: impl Fn(&Sim, &AttackInfo, Option<usize>) -> Option<Stats> + 'static) {
    s.add_attack_mod(
        i,
        key,
        dur,
        dur > 0,
        Box::new(move |s, _, ai, ek, is_enemy| {
            let e = if is_enemy { s.enemies.iter().position(|e| e.key == ek) } else { None };
            f(s, ai, e)
        }),
    );
}
pub fn react(s: &mut Sim, i: usize, key: &str, dur: i32, f: impl Fn(&Sim, &AttackInfo) -> f64 + 'static) {
    s.add_react_bonus_mod(i, key, dur, dur > 0, Box::new(move |s, _, ai| f(s, ai)));
}

// ---- statuses ----
pub fn on(s: &Sim, i: usize, key: &str) -> bool {
    s.mod_active(i, key)
}
pub fn st(s: &mut Sim, i: usize, key: &str, dur: i32) {
    s.add_status(i, key, dur, true);
}
/// Start cooldown `key` unless it is running; true when the passive may trigger.
pub fn icd(s: &mut Sim, i: usize, key: &str, dur: i32) -> bool {
    if s.mod_active(i, key) {
        return false;
    }
    s.add_status(i, key, dur, true);
    true
}
/// Stack counter that restarts once its status or modifier `key` has lapsed.
pub fn stack(s: &Sim, i: usize, key: &str, n: &Var, max: i32) -> i32 {
    if !s.mod_active(i, key) {
        n.set(0);
    }
    n.set((n.get() + 1).min(max));
    n.get()
}
pub fn aura(s: &Sim, e: usize, eles: &[Element]) -> bool {
    eles.iter().any(|x| s.enemies[e].has_aura(*x))
}
pub fn later(s: &mut Sim, i: usize, delay: i32, f: impl FnOnce(&mut Sim) + 'static) {
    s.queue_char_task(i, Box::new(f), delay);
}
pub fn core_later(s: &mut Sim, delay: i32, f: impl FnOnce(&mut Sim) + 'static) {
    s.add_task(Box::new(f), delay);
}
/// Go `NonExtraStat`-based `TotalATK`.
pub fn atk_non_extra(s: &Sim, i: usize) -> f64 {
    crate::common::total_atk_non_extra(s, i)
}
/// Heal character 0 from character 0, what a Go `HealInfo` without `Caller`/`Target` does.
pub fn heal_first_pct(s: &mut Sim, msg: &str, pct: f64) {
    let hp = s.char_max_hp(0);
    s.heal(0, 0, msg, hp * pct, 0.0);
}

// ---- events ----
#[derive(Clone, Copy)]
pub struct Hit {
    pub enemy: usize,
    pub enemy_key: i32,
    pub actor: usize,
    pub tag: i32,
    pub ele: Element,
    pub strike: StrikeType,
    pub dmg: f64,
    pub crit: bool,
    pub dur: f64,
    pub weak: bool,
}
impl Hit {
    pub fn is(&self, tags: &[i32]) -> bool {
        tags.contains(&self.tag)
    }
}
/// `OnEnemyDamage` for any attacker.
pub fn on_any_dmg(s: &mut Sim, key: &str, f: impl Fn(&mut Sim, &Hit) + 'static) {
    s.on(EV_ENEMY_DAMAGE, key, move |s, ev| {
        if let Event::EnemyDamage { enemy, enemy_key, actor, attack_tag, element, strike_type, dmg, crit, durability, weak_point, .. } = ev {
            let h = Hit {
                enemy: *enemy,
                enemy_key: *enemy_key,
                actor: *actor,
                tag: *attack_tag,
                ele: *element,
                strike: *strike_type,
                dmg: *dmg,
                crit: *crit,
                dur: *durability,
                weak: *weak_point,
            };
            f(s, &h);
        }
    });
}
/// `OnEnemyDamage` dealt by the holder.
pub fn on_dmg(s: &mut Sim, g: G, key: &str, f: impl Fn(&mut Sim, &Hit) + 'static) {
    on_any_dmg(s, key, move |s, h| {
        if h.actor == g.i {
            f(s, h);
        }
    });
}
/// `OnEnemyDamage` dealt by the holder while on field.
pub fn on_field_dmg(s: &mut Sim, g: G, key: &str, f: impl Fn(&mut Sim, &Hit) + 'static) {
    on_dmg(s, g, key, move |s, h| {
        if s.active == g.i {
            f(s, h);
        }
    });
}
/// `OnEnemyHit` by the holder; the attack may still be changed.
pub fn on_hit(s: &mut Sim, g: G, key: &str, f: impl Fn(&mut Sim, usize, &mut AttackEvent) + 'static) {
    s.events.subscribe_enemy_hit(
        key,
        Rc::new(move |s, e, ae| {
            if ae.info.actor_index == g.i {
                f(s, e, ae);
            }
        }),
    );
}
/// `OnSpecialReactionContrib` of the holder.
pub fn on_contrib(s: &mut Sim, g: G, key: &str, f: impl Fn(&mut Sim, usize, &mut AttackEvent) + 'static) {
    s.events.subscribe_special_contrib(
        key,
        Rc::new(move |s, e, ae| {
            if ae.info.actor_index == g.i {
                f(s, e, ae);
            }
        }),
    );
}
/// Any argument-free event (`EV_SKILL`, `EV_BURST`, `EV_DASH`, ...).
pub fn on_ev(s: &mut Sim, ev: usize, key: &str, f: impl Fn(&mut Sim) + 'static) {
    s.on(ev, key, move |s, _| f(s));
}
/// The same, only while the holder is on field.
pub fn on_own(s: &mut Sim, g: G, ev: usize, key: &str, f: impl Fn(&mut Sim) + 'static) {
    s.on(ev, key, move |s, _| {
        if s.active == g.i {
            f(s);
        }
    });
}
pub fn on_swap(s: &mut Sim, key: &str, f: impl Fn(&mut Sim, usize, usize) + 'static) {
    s.on(EV_CHARACTER_SWAP, key, move |s, ev| {
        if let Event::CharacterSwap { prev, next } = ev {
            f(s, *prev, *next);
        }
    });
}
#[derive(Clone, Copy)]
pub struct Healed {
    pub caller: usize,
    pub target: usize,
    pub amount: f64,
    pub overheal: f64,
    pub before_debt: f64,
}
pub fn on_heal(s: &mut Sim, key: &str, f: impl Fn(&mut Sim, Healed) + 'static) {
    s.on(EV_HEAL, key, move |s, ev| {
        if let Event::Heal { caller, target, amount, overheal, before_debt, .. } = ev {
            f(s, Healed { caller: *caller, target: *target, amount: *amount, overheal: *overheal, before_debt: *before_debt });
        }
    });
}
/// `OnPlayerHPDrain`: `(target, amount)`.
pub fn on_drain(s: &mut Sim, key: &str, f: impl Fn(&mut Sim, usize, f64) + 'static) {
    s.on(EV_HP_DRAIN, key, move |s, ev| {
        if let Event::HpDrain { target, amount, .. } = ev {
            f(s, *target, *amount);
        }
    });
}
/// `OnHPDebt`: `(target, change)`; a gained bond is negative.
pub fn on_debt(s: &mut Sim, key: &str, f: impl Fn(&mut Sim, usize, f64) + 'static) {
    s.on(EV_HP_DEBT, key, move |s, ev| {
        if let Event::HpDebt { target, change } = ev {
            f(s, *target, *change);
        }
    });
}
pub fn on_shielded(s: &mut Sim, key: &str, f: impl Fn(&mut Sim, usize) + 'static) {
    s.on(EV_SHIELDED, key, move |s, ev| {
        if let Event::Shielded { owner, .. } = ev {
            f(s, *owner);
        }
    });
}
/// `OnTargetDied`: `(killer, attack tag)`.
pub fn on_kill(s: &mut Sim, key: &str, f: impl Fn(&mut Sim, usize, i32) + 'static) {
    s.on(EV_TARGET_DIED, key, move |s, ev| {
        if let Event::TargetDied { actor, attack_tag, .. } = ev {
            f(s, *actor, *attack_tag);
        }
    });
}
#[derive(Clone, Copy)]
pub struct Reacted {
    pub kind: &'static str,
    /// `None` when a gadget reacted (hyperbloom, burgeon).
    pub enemy: Option<usize>,
    pub actor: usize,
    pub tag: i32,
    pub ele: Element,
}
/// Reactions in `kinds` (or `ALL_REACTIONS`) triggered by anyone.
pub fn on_react(s: &mut Sim, kinds: &'static [&'static str], key: &str, f: impl Fn(&mut Sim, Reacted) + 'static) {
    let key = format!("{key}@{}", kinds.join(","));
    s.on(EV_REACT, &key, move |s, ev| {
        if let Event::React { kind, enemy, actor, attack_tag, element } = ev {
            if kinds == ALL_REACTIONS || kinds.contains(kind) {
                f(s, Reacted { kind, enemy: *enemy, actor: *actor, tag: *attack_tag, ele: *element });
            }
        }
    });
}
pub fn on_energy(s: &mut Sim, key: &str, f: impl Fn(&mut Sim, usize, f64, bool) + 'static) {
    s.on(EV_ENERGY_CHANGE, key, move |s, ev| {
        if let Event::EnergyChange { char_idx, amount, is_particle, .. } = ev {
            f(s, *char_idx, *amount, *is_particle);
        }
    });
}
pub fn on_state(s: &mut Sim, key: &str, f: impl Fn(&mut Sim, AnimState, AnimState) + 'static) {
    s.on(EV_STATE_CHANGE, key, move |s, ev| {
        if let Event::StateChange { prev, next } = ev {
            f(s, *prev, *next);
        }
    });
}
/// Go gear `Init()`: runs right after the holder's own kit init.
pub fn on_init(s: &mut Sim, g: G, f: impl FnOnce(&mut Sim) + 'static) {
    s.gear_init[g.i].push(Box::new(f));
}

// ---- procs ----
/// 100-durability physical weapon proc; adjust the fields that differ.
pub fn proc(g: G, abil: &str, mult: f64) -> AttackInfo {
    let mut ai = AttackInfo::new(g.i, abil, tag::WEAPON_SKILL, Element::Physical);
    ai.durability = 100.0;
    ai.mult = mult;
    ai
}
/// Queue `ai` in a circle on enemy `e`, snapshotting now and landing after `delay`.
pub fn hit_enemy(s: &mut Sim, ai: AttackInfo, e: usize, radius: f64, delay: i32) {
    let pat = s.pat_circle_on_enemy(e, radius);
    s.queue_attack(ai, pat, 0, delay, Vec::new());
}
/// Go `AddEnergy` from a passive.
pub fn energy(s: &mut Sim, i: usize, src: &str, e: f64) {
    s.add_energy(i, src, e);
}
/// How many party members (including the holder) match.
pub fn count(s: &Sim, f: impl Fn(&Char) -> bool) -> i32 {
    s.chars.iter().filter(|c| f(c)).count() as i32
}
/// `(same, different)` element counts of the other party members.
pub fn others_by_element(s: &Sim, g: G) -> (i32, i32) {
    let same = count(s, |c| c.element == g.el) - 1;
    (same, s.chars.len() as i32 - 1 - same)
}
