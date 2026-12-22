//! Weapon passives, batch 12.
//!
//! Weapons: amenomakageuchi aquilafavonia athousandfloatingdreams beyondthechrysalis calamityqueller dialoguesofthedesertsages emberwell prospectorsdrill scionoftheblazingsun sunnymorningsleepin thealleyflash travelershandysword whiteirongreatsword whitetassel
//!
//! `init` returns whether `key` belongs to this batch; stat-stick weapons without a
//! passive (Go `common.NewNoEffect()`) have no entry.
use std::cell::{Cell, RefCell};
use std::rc::Rc;

use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

/// Go `w.incStacks()` in calamity.go: increment up to 6, re-queue every `icd` frames
/// while not maxed, and log each check.
fn calamity_inc_stacks(sim: &mut Sim, idx: usize, stacks: &Rc<Cell<i32>>, icd: i32) {
    if stacks.get() < 6 {
        stacks.set(stacks.get() + 1);
        if stacks.get() != 6 {
            let st = stacks.clone();
            sim.queue_char_task(idx, Box::new(move |s| calamity_inc_stacks(s, idx, &st, icd)), icd);
        }
    }
    if sim.debug {
        let e = sim.log_new("weapon", idx as i32, "calamity gained stack");
        sim.log_w(e, "stacks", stacks.get());
    }
}

/// Go `onSkillOrBurst` in beyondthechrysalis.go: cycle the 3-stage buff on every
/// skill/burst while active.
fn chrysalis_trigger(
    sim: &mut Sim,
    idx: usize,
    count: &Rc<Cell<i32>>,
    crit_dmg: f64,
    stellar: f64,
    energy: f64,
) {
    if sim.active != idx {
        return;
    }
    match count.get() {
        0 => {
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[CD] = crit_dmg;
                Some(st)
            });
            sim.add_stat_mod(
                idx,
                "beyond-the-chrysalis-crit-dmg",
                10 * 60,
                true,
                NO_STAT,
                false,
                amount,
                None,
            );
        }
        1 => {
            let amount: ReactFn = Box::new(move |_, _, info| match info.attack_tag {
                tag::DIRECT_STELLAR_SWIRL | tag::REACTION_STELLAR_SWIRL => stellar,
                _ => 0.0,
            });
            sim.add_react_bonus_mod(
                idx,
                "beyond-the-chrysalis-stellar-buff",
                10 * 60,
                true,
                amount,
            );
        }
        2 => {
            if !sim.mod_active(idx, "beyond-the-chrysalis-energy-icd") {
                sim.add_energy(idx, "beyond-the-chrysalis-energy", energy);
                sim.add_status(idx, "beyond-the-chrysalis-energy-icd", 4 * 60, true);
            }
        }
        _ => {}
    }
    count.set((count.get() + 1) % 3);
}

pub fn init(
    sim: &mut axis_core::sim::Sim,
    idx: usize,
    key: &str,
    refine: i32,
    params: &std::collections::HashMap<String, i32>,
) -> bool {
    let _ = params;
    let r = refine as f64;
    let holder = sim.chars[idx].key.clone();
    match key {
        "amenomakageuchi" => {
            let refund = 4.5 + 1.5 * r;
            let sub = format!("amenoma-skill-{}", holder);
            sim.subscribe(EV_SKILL, &sub, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                if sim.mod_active(idx, "amenoma-icd") {
                    return;
                }
                // find oldest seed to overwrite (Go StatusExpiry: 0 when missing)
                let mut index = 0usize;
                for i in 0..3 {
                    let a = sim.chars[idx].mod_expiry(&format!("amenoma-seed-{}", i));
                    let b = sim.chars[idx].mod_expiry(&format!("amenoma-seed-{}", index));
                    if a < b {
                        index = i;
                    }
                }
                sim.add_status(idx, &format!("amenoma-seed-{}", index), 30 * 60, true);
                if sim.debug {
                    let e = sim.log_new("weapon", idx as i32, "amenoma proc'd");
                    sim.log_w(e, "index", index as i32);
                }
                sim.add_status(idx, "amenoma-icd", 300, true); // 5 sec icd
            });
            let sub = format!("amenoma-burst-{}", holder);
            sim.subscribe(EV_BURST, &sub, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                let mut count = 0;
                for i in 0..3 {
                    let s = format!("amenoma-seed-{}", i);
                    if sim.mod_active(idx, &s) {
                        count += 1;
                    }
                    sim.delete_mod(idx, &s);
                }
                if count == 0 {
                    return;
                }
                // regen energy after 2 seconds
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.add_energy(idx, "amenoma", refund * count as f64);
                    }),
                    120 + 60,
                );
            });
        }
        "aquilafavonia" => {
            let atkp = 0.15 + 0.05 * r;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[ATKP] = atkp;
                Some(st)
            });
            sim.add_stat_mod(idx, "aquila favonia", -1, false, NO_STAT, false, amount, None);

            let dmg = 1.7 + 0.3 * r;
            let heal = 0.85 + 0.15 * r;
            let sub = format!("aquila-{}", holder);
            sim.subscribe(EV_PLAYER_HP_DRAIN, &sub, move |sim, ev| {
                let Event::PlayerHpDrain { actor, amount, .. } = ev else {
                    return;
                };
                // Go also requires di.External; the prototype has no external flag on
                // drains and no source of enemy damage, so any drain is treated as
                // external (unreachable in fixtures either way).
                if *amount <= 0.0 {
                    return;
                }
                if *actor != idx {
                    return;
                }
                if sim.mod_active(idx, "aquila-icd") {
                    return;
                }
                sim.add_status(idx, "aquila-icd", 900, true); // 15 sec
                let mut ai = AttackInfo::new(
                    idx,
                    "Aquila Favonia",
                    tag::WEAPON_SKILL,
                    Element::Physical,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 100.0;
                ai.mult = dmg;
                let snap = sim.make_snapshot(idx, &mut ai);
                let heal_src = stats_total_atk(&snap.stats) * heal;
                let pat = sim.pat_circle_on_player(None, 6.0);
                sim.queue_attack_with_snap(ai, snap, pat, 1, Vec::new());

                let bonus = sim.stat(idx, HEAL);
                sim.heal(idx, sim.active, "Aquila Favonia", heal_src, bonus);
            });
        }
        "athousandfloatingdreams" => {
            let em_bonus = 24.0 + r * 8.0;
            let dmg_bonus = 0.06 + r * 0.04;
            let team_em = 38.0 + r * 2.0;
            let ele = sim.chars[idx].element;
            // Go attributes.EleToDmgP
            let dmg_stat = match ele {
                Element::Anemo => ANEMO_P,
                Element::Cryo => CRYO_P,
                Element::Electro => ELECTRO_P,
                Element::Geo => GEO_P,
                Element::Hydro => HYDRO_P,
                Element::Pyro => PYRO_P,
                Element::Dendro => DENDRO_P,
                Element::Physical => PHY_P,
                _ => NO_STAT,
            };
            // self buff first (Go NewWeapon adds it before Init runs)
            let mut same_count = 0;
            let mut diff_count = 0;
            let n = sim.chars.len();
            for i in 0..n {
                if i == idx {
                    continue;
                }
                if sim.chars[i].element == ele {
                    same_count += 1;
                } else {
                    diff_count += 1;
                }
            }
            // party buffs go on every teammate; Go adds them in the weapon Init phase
            // (after all build-phase mods, still before the first tick), which is the
            // same vec position this immediate add produces.
            let party_holder = holder.clone();
            for i in 0..n {
                if i == idx {
                    continue;
                }
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[EM] = team_em;
                    Some(st)
                });
                sim.add_stat_mod(
                    i,
                    &format!("a-thousand-floating-dreams-party-{}", party_holder),
                    -1,
                    false,
                    NO_STAT,
                    false,
                    amount,
                    None,
                );
            }
            let mut buff = new_stats();
            buff[EM] = em_bonus * same_count as f64;
            buff[dmg_stat] = dmg_bonus * diff_count as f64;
            let amount: StatFn = Box::new(move |_, _| Some(buff));
            sim.add_stat_mod(
                idx,
                "a-thousand-floating-dreams",
                -1,
                false,
                NO_STAT,
                false,
                amount,
                None,
            );
        }
        "beyondthechrysalis" => {
            let count = Rc::new(Cell::new(0i32));
            let crit_dmg = 0.4 + 0.16 * r;
            let stellar = 0.27 + 0.09 * r;
            let energy = 4.5 + 0.5 * r;

            let c1 = count.clone();
            let sub = format!("beyond-the-chrysalis-on-skill-{}", holder);
            sim.subscribe(EV_SKILL, &sub, move |sim, _ev| {
                chrysalis_trigger(sim, idx, &c1, crit_dmg, stellar, energy);
            });
            let c2 = count.clone();
            let sub = format!("beyond-the-chrysalis-on-burst-{}", holder);
            sim.subscribe(EV_BURST, &sub, move |sim, _ev| {
                chrysalis_trigger(sim, idx, &c2, crit_dmg, stellar, energy);
            });

            let c3 = count.clone();
            let sub = format!("beyond-the-chrysalis-swap-{}", holder);
            sim.subscribe(EV_CHARACTER_SWAP, &sub, move |sim, ev| {
                let Event::CharacterSwap { prev, next: _ } = ev else {
                    return;
                };
                if *prev != idx {
                    return;
                }
                c3.set(0);
                sim.delete_mod(idx, "beyond-the-chrysalis-crit-dmg");
                sim.delete_mod(idx, "beyond-the-chrysalis-stellar-buff");
                sim.delete_mod(idx, "beyond-the-chrysalis-energy-icd");
            });
        }
        "calamityqueller" => {
            // fixed elemental dmg bonus
            let dmg = 0.09 + r * 0.03;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[PYRO_P] = dmg;
                st[HYDRO_P] = dmg;
                st[CRYO_P] = dmg;
                st[ELECTRO_P] = dmg;
                st[ANEMO_P] = dmg;
                st[GEO_P] = dmg;
                st[DENDRO_P] = dmg;
                Some(st)
            });
            sim.add_stat_mod(idx, "calamity-dmg", -1, false, NO_STAT, false, amount, None);

            let stacks = Rc::new(Cell::new(0i32));
            let last_buff_gain = Rc::new(Cell::new(-1i32));
            let buff_duration = 1200; // 20s * 60
            let icd = 60; // 1s * 60
            let atkbonus = 0.024 + r * 0.008;

            let st = stacks.clone();
            let lbg = last_buff_gain.clone();
            let sub = format!("calamity-queller-{}", holder);
            sim.subscribe(EV_SKILL, &sub, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                // assumes that stacks are not reset on refreshing calamity buff
                let src = sim.f;
                lbg.set(src);
                // Go QueueCharTask(w.checkBuffExpiry(c.F), buffDuration)
                let st_exp = st.clone();
                let lbg_exp = lbg.clone();
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        if lbg_exp.get() != src {
                            if sim.debug {
                                let e = sim.log_new(
                                    "weapon",
                                    idx as i32,
                                    "calamity buff expiry check ignored, src diff",
                                );
                                sim.log_w(e, "src", src);
                                sim.log_w(e, "new src", lbg_exp.get());
                            }
                            return;
                        }
                        st_exp.set(0);
                        if sim.debug {
                            let e = sim.log_new("weapon", idx as i32, "calamity buff expired");
                            sim.log_w(e, "src", src);
                            sim.log_w(e, "lastBuffGain", lbg_exp.get());
                        }
                    }),
                    buff_duration,
                );
                // Go QueueCharTask(w.incStacks(), w.icd)
                let st_inc = st.clone();
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| calamity_inc_stacks(sim, idx, &st_inc, icd)),
                    icd,
                );

                let st_amt = st.clone();
                let amount: StatFn = Box::new(move |sim, ci| {
                    let mut atk = atkbonus * st_amt.get() as f64;
                    // double bonus if not on field
                    if sim.active != ci {
                        atk *= 2.0;
                    }
                    let mut st = new_stats();
                    st[ATKP] = atk;
                    Some(st)
                });
                sim.add_stat_mod(
                    idx,
                    "calamity-consummation",
                    buff_duration,
                    true,
                    NO_STAT,
                    false,
                    amount,
                    None,
                );
            });
        }
        "dialoguesofthedesertsages" => {
            let energy_restore = 6.0 + r * 2.0;
            let sub = format!("dialoguesofthedesertsages-{}", holder);
            sim.subscribe(EV_HEAL, &sub, move |sim, ev| {
                let Event::Heal { caller, .. } = ev else {
                    return;
                };
                if *caller != idx {
                    return;
                }
                if sim.mod_active(idx, "dialoguesofthedesertsages-icd") {
                    return;
                }
                sim.add_status(idx, "dialoguesofthedesertsages-icd", 10 * 60, true);
                sim.add_energy(idx, "dialoguesofthedesertsages", energy_restore);
            });
        }
        "emberwell" => {
            let atkp = 0.12 + r * 0.04;
            // Go subscribes to every event between ReactionEventStartDelim and
            // ReactionEventEndDelim; the prototype has no event consts for hyperbloom,
            // burgeon, lunar and stellar reactions.
            for ev in [
                EV_OVERLOAD,
                EV_SUPERCONDUCT,
                EV_MELT,
                EV_VAPORIZE,
                EV_FROZEN,
                EV_ELECTROCHARGED,
                EV_SWIRL_HYDRO,
                EV_SWIRL_CRYO,
                EV_SWIRL_ELECTRO,
                EV_SWIRL_PYRO,
                EV_CRYSTALLIZE_HYDRO,
                EV_CRYSTALLIZE_CRYO,
                EV_CRYSTALLIZE_ELECTRO,
                EV_CRYSTALLIZE_PYRO,
                EV_AGGRAVATE,
                EV_SPREAD,
                EV_QUICKEN,
                EV_BLOOM,
                EV_BURNING,
                EV_SHATTER,
            ] {
                let sub = format!("emberwell-on-reaction-{}", holder);
                sim.subscribe(ev, &sub, move |sim, ev| {
                    let actor = match ev {
                        Event::Overload { actor, .. }
                        | Event::Superconduct { actor, .. }
                        | Event::Melt { actor, .. }
                        | Event::Vaporize { actor, .. }
                        | Event::Frozen { actor, .. }
                        | Event::ElectroCharged { actor, .. }
                        | Event::Swirl { actor, .. }
                        | Event::Crystallize { actor, .. }
                        // Go OnAggravate / OnSpread: the prototype names both Catalyze
                        | Event::Catalyze { actor, .. }
                        | Event::Quicken { actor, .. }
                        | Event::Bloom { actor, .. }
                        | Event::Burning { actor, .. }
                        | Event::Shatter { actor, .. } => actor,
                        _ => return,
                    };
                    if *actor != idx {
                        return;
                    }
                    let amount: StatFn = Box::new(move |_, _| {
                        let mut st = new_stats();
                        st[ATKP] = atkp;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "emberwell-atk", 12 * 60, true, ATKP, false, amount, None);
                });
            }
            // Go also subscribes OnStellarConduct / OnStellarSwirl (react bonus on
            // stellar attacks); the prototype has no stellar reaction events.
        }
        "prospectorsdrill" => {
            let stacks = Rc::new(Cell::new(0i32));
            // gain symbols
            let st = stacks.clone();
            let sub = format!("prospectors-drill-heal-{}", holder);
            sim.subscribe(EV_HEAL, &sub, move |sim, ev| {
                let Event::Heal {
                    caller, target, amount, ..
                } = ev
                else {
                    return;
                };
                // heal others and get healed including wielder
                if *caller != idx && *target != idx {
                    return;
                }
                if *amount <= 0.0 {
                    return;
                }
                if !sim.mod_active(idx, "prospectors-drill-symbol") {
                    st.set(0);
                }
                if st.get() < 3 {
                    st.set(st.get() + 1);
                }
                if sim.debug {
                    let e = sim.log_new("weapon", idx as i32, "prospectors-drill adding stack");
                    sim.log_w(e, "stacks", st.get());
                }
                sim.add_status(idx, "prospectors-drill-symbol", 30 * 60, true);
            });

            // consume symbols
            let base_ele = 0.055 + 0.015 * r;
            let atk = 0.02 + 0.01 * r;
            let st = stacks.clone();
            let sub = format!("prospectors-drill-struggle-{}", holder);
            for ev in [EV_BURST, EV_SKILL] {
                let st = st.clone();
                let sub = format!("{}-{}", sub, ev);
                sim.subscribe(ev, &sub, move |sim, _ev| {
                    // skip if no symbols (status not active implies symbols == 0)
                    if !sim.mod_active(idx, "prospectors-drill-symbol") {
                        return;
                    }
                    // skip if trigger on icd
                    if sim.mod_active(idx, "prospectors-drill-icd") {
                        return;
                    }
                    // check for active before deleting symbol
                    if sim.active != idx {
                        return;
                    }
                    // add icd
                    sim.add_status(idx, "prospectors-drill-icd", 15 * 60, true);

                    // consume symbols
                    let count = st.get();
                    sim.delete_mod(idx, "prospectors-drill-symbol");
                    st.set(0);

                    // add buff
                    let ele = base_ele * count as f64;
                    let amount: StatFn = Box::new(move |_, _| {
                        let mut m = new_stats();
                        m[ATKP] = atk * count as f64;
                        m[PYRO_P] = ele;
                        m[HYDRO_P] = ele;
                        m[CRYO_P] = ele;
                        m[ELECTRO_P] = ele;
                        m[ANEMO_P] = ele;
                        m[GEO_P] = ele;
                        m[DENDRO_P] = ele;
                        Some(m)
                    });
                    sim.add_stat_mod(
                        idx,
                        "prospectors-drill",
                        10 * 60,
                        true,
                        NO_STAT,
                        false,
                        amount,
                        None,
                    );
                });
            }
        }
        "scionoftheblazingsun" => {
            let sunfire_mult = 0.45 + r * 0.15;
            let dmgp = 0.21 + 0.07 * r;
            let amount: AttackFn = Box::new(move |sim, _ci, info, target_key, is_enemy| {
                if !is_enemy {
                    return None;
                }
                let e = (target_key - 1) as usize;
                if !sim.enemy_status_is_active(e, "scion-heartsearer") {
                    return None;
                }
                if info.attack_tag != tag::EXTRA {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = dmgp;
                Some(st)
            });
            sim.add_attack_mod(idx, "scion", -1, false, amount);

            let sub = format!("scion-{}", holder);
            sim.subscribe(EV_ENEMY_DAMAGE, &sub, move |sim, ev| {
                let Event::EnemyDamage {
                    enemy,
                    actor,
                    attack_tag,
                    ..
                } = ev
                else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                if sim.mod_active(idx, "scion-icd") {
                    return;
                }
                if *attack_tag != tag::EXTRA {
                    return;
                }
                let mut ai =
                    AttackInfo::new(idx, "Sunfire Arrow", tag::WEAPON_SKILL, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 100.0;
                ai.mult = sunfire_mult;
                let apply_debuff: AttackCallback = Rc::new(RefCell::new(
                    move |sim: &mut Sim, cb: &AttackCB| {
                        if !cb.target_is_enemy {
                            return;
                        }
                        let e = (cb.target_key - 1) as usize;
                        sim.enemy_add_status(e, "scion-heartsearer", 10 * 60, true);
                    },
                ));
                let pat = sim.pat_circle_on_enemy(*enemy, 3.5);
                sim.queue_attack(ai, pat, 15, 15, vec![apply_debuff]); // 0.25s snapshot and delay
                sim.add_status(idx, "scion-icd", 10 * 60, true);
            });
        }
        "sunnymorningsleepin" => {
            let multiplier = 0.75 + 0.25 * r;
            let em_swirl = 120.0 * multiplier;
            let em_skill = 96.0 * multiplier;
            let em_burst = 32.0 * multiplier;
            let frame_swirl_applied = Rc::new(Cell::new(-1i32));

            for ev in [EV_SWIRL_ELECTRO, EV_SWIRL_CRYO, EV_SWIRL_HYDRO, EV_SWIRL_PYRO] {
                let fa = frame_swirl_applied.clone();
                let sub = format!("sunny-morning-{}-ele-{}-swirl", holder, ev);
                sim.subscribe(ev, &sub, move |sim, ev| {
                    // the prototype's swirl events always name an enemy target
                    let Event::Swirl { actor, .. } = ev else {
                        return;
                    };
                    // only the wielder swirls trigger
                    if *actor != idx {
                        return;
                    }
                    if sim.active != idx {
                        return;
                    }
                    if fa.get() == sim.f {
                        // avoid doing this 2 times on double swirls
                        return;
                    }
                    fa.set(sim.f);
                    let amount: StatFn = Box::new(move |_, _| {
                        let mut st = new_stats();
                        st[EM] = em_swirl;
                        Some(st)
                    });
                    sim.add_stat_mod(
                        idx,
                        "sunny-morning-swirl",
                        6 * 60,
                        true,
                        NO_STAT,
                        false,
                        amount,
                        None,
                    );
                });
            }

            let sub = format!("sunny-morning-{}-skill-hit", holder);
            sim.subscribe(EV_ENEMY_HIT, &sub, move |sim, ev| {
                let Event::EnemyHit {
                    actor, attack_tag, ..
                } = ev
                else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                if *attack_tag != tag::ELEMENTAL_ART && *attack_tag != tag::ELEMENTAL_ART_HOLD {
                    return;
                }
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[EM] = em_skill;
                    Some(st)
                });
                sim.add_stat_mod(idx, "sunny-morning-skill", 9 * 60, true, NO_STAT, false, amount, None);
            });

            let sub = format!("sunny-morning-{}-burst-hit", holder);
            sim.subscribe(EV_ENEMY_HIT, &sub, move |sim, ev| {
                let Event::EnemyHit {
                    actor, attack_tag, ..
                } = ev
                else {
                    return;
                };
                if *actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                if *attack_tag != tag::ELEMENTAL_BURST {
                    return;
                }
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[EM] = em_burst;
                    Some(st)
                });
                sim.add_stat_mod(idx, "sunny-morning-burst", 30 * 60, false, NO_STAT, false, amount, None);
            });
            // Go also subscribes swirlFunc to OnStellarSwirl; the prototype has no
            // stellar swirl event.
        }
        "thealleyflash" => {
            let sub = format!("alleyflash-{}", holder);
            sim.subscribe(EV_PLAYER_HP_DRAIN, &sub, move |sim, ev| {
                let Event::PlayerHpDrain { actor, amount, .. } = ev else {
                    return;
                };
                // Go also requires di.External; see aquilafavonia above.
                if *amount <= 0.0 {
                    return;
                }
                if *actor != idx {
                    return;
                }
                sim.add_status(idx, "alley-flash-lockout", 300, true);
            });

            let dmgp = 0.09 + 0.03 * r;
            let amount: StatFn = Box::new(move |sim, ci| {
                if sim.mod_active(ci, "alley-flash-lockout") {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = dmgp;
                Some(st)
            });
            sim.add_stat_mod(idx, "alleyflash", -1, false, NO_STAT, false, amount, None);
        }
        "travelershandysword" => {
            let ratio = 0.0075 + r * 0.0025;
            let sub = format!("travelershandysword-{}", holder);
            sim.subscribe(EV_PARTICLE_RECEIVED, &sub, move |sim, _ev| {
                // ignore if character not on field
                if sim.active != idx {
                    return;
                }
                // Go HealInfo{Type: HealTypePercent, Src: ratio} with zero Caller/Target:
                // heals char 0 for MaxHP(char 0) * ratio.
                let src = sim.char_max_hp(0) * ratio;
                sim.heal(0, 0, "Traveler's Handy Sword (Proc)", src, 0.0);
            });
        }
        "whiteirongreatsword" => {
            let ratio = 0.06 + r * 0.02;
            let sub = format!("whiteirongreatsword-{}", holder);
            sim.subscribe(EV_TARGET_DIED, &sub, move |sim, _ev| {
                // Go checks the target is an enemy (the prototype event only fires for
                // enemies), that the holder dealt the killing blow (no killer info on
                // the prototype event; unreachable without damage mode anyway) and
                // that the holder is on field.
                if sim.active != idx {
                    return;
                }
                // Go HealInfo{Type: HealTypePercent, Src: ratio} with zero Caller/Target.
                let src = sim.char_max_hp(0) * ratio;
                sim.heal(0, 0, "White Iron Greatsword (Proc)", src, 0.0);
            });
        }
        "whitetassel" => {
            let dmgp = 0.18 + 0.06 * r;
            let amount: AttackFn = Box::new(move |_sim, _ci, info, _key, _is_enemy| {
                if info.attack_tag == tag::NORMAL {
                    let mut st = new_stats();
                    st[DMG_P] = dmgp;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "whitetassel", -1, false, amount);
        }
        _ => return false,
    }
    true
}
