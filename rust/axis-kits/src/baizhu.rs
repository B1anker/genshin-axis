use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::baizhu as T;
use axis_gcsl::attr::*;

use crate::kit::*;

pub struct BaizhuKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(17, 33);
    t[0][ATTACK] = 22;
    t[0][CHARGE] = 19;
    t[1] = init_normal_cancel_slice(25, 39);
    t[1][ATTACK] = 33;
    t[1][CHARGE] = 31;
    t[2] = init_normal_cancel_slice(35, 46);
    t[2][ATTACK] = 40;
    t[2][CHARGE] = 39;
    t[3] = init_normal_cancel_slice(30, 67);
    t[3][WALK] = 62;
    t[3][CHARGE] = 57;
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[17], &[25], &[23, 35], &[30]];
const ATTACK_WIDTHS: [f64; 4] = [2.0, 2.0, 2.4, 3.2];
const ATTACK_HEIGHTS: [f64; 4] = [3.0, 3.0, 3.0, 3.0];

const SKILL_FIRST_HITMARK: i32 = 13;
const SKILL_TICK_INTERVAL: i32 = 48;
const SKILL_RETURN_TRAVEL: i32 = 51;
const BURST_FIRST_SHIELD: i32 = 81;
const BURST_FIRST_REFRESH: i32 = 142;
const BURST_REFRESH_RATE: i32 = 146;
const BURST_SHIELD_EXPIRY: i32 = 152;
const BURST_TICK_RELEASE: i32 = 21;
const BURST_TICK_TRAVEL: i32 = 8;
const SHIELD_KEY: &str = "baizhu-burst-shield";

thread_local! {
    static SKILL_ATK: RefCell<HashMap<usize, (AttackInfo, Snapshot)>> = RefCell::new(HashMap::new());
}

fn skill_healing(sim: &mut Sim, idx: usize) {
    sim.add_task(
        Box::new(move |sim| {
            let talent = char_talent(sim, idx, 2);
            let src = T::SKILLHEALPP[talent] * sim.char_max_hp(idx) + T::SKILLHEALFLAT[talent];
            let bonus = sim.stat(idx, HEAL);
            sim.heal_party(idx, "Universal Diagnosis Healing", src, bonus);
        }),
        SKILL_RETURN_TRAVEL,
    );
}

fn chain_cb(idx: usize, src: i32, count: i32) -> Vec<AttackCallback> {
    if count == 3 {
        return Vec::new();
    }
    vec![Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        let hit = sim.enemies.iter().find(|e| e.key == cb.target_key).map(|e| e.pos);
        let gadget = || sim.gadgets.iter().find(|g| g.key == cb.target_key).map(|g| g.pos);
        let Some(center) = hit.or_else(gadget) else { return };
        let Some(next) = sim.random_enemy_within_area(&pat_circle_on_pos(center, 10.0)) else {
            skill_healing(sim, idx);
            return;
        };
        let next_key = sim.enemies[next].key;
        let delay = SKILL_TICK_INTERVAL + if next_key != cb.target_key { 6 } else { 0 };
        let Some((ai, snap)) = SKILL_ATK.with(|m| m.borrow().get(&idx).cloned()) else {
            return;
        };
        let ap = sim.pat_circle_on_enemy(next, 0.6);
        let cbs = chain_cb(idx, src, count + 1);
        if cbs.is_empty() {
            sim.add_task(Box::new(move |sim| skill_healing(sim, idx)), delay);
        }
        let ae = AttackEvent {
            info: ai,
            pattern: ap,
            snapshot: snap,
            source_frame: src,
            callbacks: cbs,
            reacted: false,
            trace_reactions: Vec::new(),
            attack_sequence: 0,
            attack_id: 0,
            special_reaction: None,
        };
        sim.queue_dmg(ae, delay);
    }))]
}

/// The first target hit refreshes the shield.
fn c6_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    let done = var(false);
    (sim.chars[idx].cons >= 6).then(|| -> AttackCallback {
        Rc::new(RefCell::new(move |s: &mut Sim, _: &AttackCB| {
            if !done.replace(true) {
                summon_seamless_shield(s, idx);
            }
        }))
    })
}

fn c2(s: &mut Sim, i: usize, e: usize) {
    if on(s, i, "baizhu-c2-icd") {
        return;
    }
    let mut ai = attack_info(i, "Gossamer Sprite: Splice. (C2)", tag::ELEMENTAL_ART, Element::Dendro, 2.5);
    ai.icd_group = icd_group::BAIZHU_C2;
    let ap = s.pat_circle_on_enemy(e, 0.6);
    let cbs = c6_cb(s, i).into_iter().collect();
    s.queue_attack(ai, ap, 0, SKILL_FIRST_HITMARK, cbs);
    core_later(s, SKILL_RETURN_TRAVEL, move |s| {
        let t = char_talent(s, i, 1);
        let src = (T::SKILLHEALPP[t] * s.char_max_hp(i) + T::SKILLHEALFLAT[t]) * 0.2;
        let bonus = s.stat(i, HEAL);
        s.heal(i, s.active, "Baizhu's C2: Healing", src, bonus);
    });
    s.add_status(i, "baizhu-c2-icd", 300, false);
}

fn summon_spiritvein(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Spiritvein Damage", tag::ELEMENTAL_BURST, Element::Dendro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURSTATK[talent];
    if sim.chars[idx].cons >= 6 {
        ai.flat_dmg = sim.char_max_hp(idx) * 0.08;
    }
    let primary = sim.primary_enemy_idx();
    let ap = sim.pat_circle_on_enemy(primary, 1.5);
    sim.queue_attack(ai, ap, BURST_TICK_RELEASE, BURST_TICK_RELEASE + BURST_TICK_TRAVEL, Vec::new());
}

fn summon_seamless_shield(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 2);
    let amt = T::BURSTSHIELDPP[talent] * sim.char_max_hp(idx) + T::BURSTSHIELDFLAT[talent];
    if sim.shield_active(SHIELD_KEY) {
        summon_spiritvein(sim, idx);
    }
    sim.add_shield(idx, shield_type::BAIZHU_BURST, SHIELD_KEY, -1, amt, BURST_SHIELD_EXPIRY, Element::Dendro);
}

fn summon_seamless_shield_healing(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 2);
    let active = sim.active;
    let src = T::BURSTHEALPP[talent] * sim.char_max_hp(idx) + T::BURSTHEALFLAT[talent];
    let bonus = sim.stat(idx, HEAL);
    sim.heal(idx, active, "Seamless Shield Healing", src, bonus);
    if sim.chars[idx].ascension >= 4 {
        let f: ReactFn = Box::new(move |sim, _, ai| {
            let hp_k = (sim.char_max_hp(idx) / 1000.0).min(50.0);
            if ai.catalyzed && (ai.catalyzed_type == "aggravate" || ai.catalyzed_type == "spread") {
                return hp_k * 0.008;
            }
            match ai.attack_tag {
                tag::BLOOM | tag::HYPERBLOOM | tag::BURGEON | tag::BURNING_DAMAGE => hp_k * 0.02,
                tag::DIRECT_LUNAR_BLOOM => hp_k * 0.007,
                _ => 0.0,
            }
        });
        sim.add_react_bonus_mod(active, "baizhu-a4", 360, true, f);
    }
}

impl CharacterKit for BaizhuKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        SKILL_ATK.with(|m| {
            m.borrow_mut().remove(&idx);
        });
        if sim.chars[idx].ascension >= 1 {
            let fh: StatFn = Box::new(|sim, _| {
                if sim.chars[sim.active].hp_ratio < 0.5 {
                    let mut st = new_stats();
                    st[HEAL] = 0.2;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_stat_mod(idx, "baizhu-a1-heal-bonus", -1, false, HEAL, false, fh, None);
            let fd: StatFn = Box::new(|sim, _| {
                if sim.chars[sim.active].hp_ratio >= 0.5 {
                    let mut st = new_stats();
                    st[DENDRO_P] = 0.25;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_stat_mod(idx, "baizhu-a1-dendro-dmg", -1, false, DENDRO_P, false, fd, None);
        }
        if sim.chars[idx].cons >= 1 {
            sim.set_num_charges(idx, Action::Skill, 2);
        }
        if sim.chars[idx].cons >= 2 {
            on_any_dmg(sim, "baizhu-c2", move |s, h| {
                if h.actor == s.active {
                    c2(s, idx, h.enemy);
                }
            });
        }
        sim.on_shield(shield_type::BAIZHU_BURST, move |s, what| {
            if matches!(what, ShieldHook::Expire | ShieldHook::Damage { broke: true, .. }) {
                summon_seamless_shield_healing(s, idx);
                summon_spiritvein(s, idx);
            }
        });
        Ok(())
    }

    as_any!();

    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hms = ATTACK_HITMARKS[nc];
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Dendro);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_factor = 0.01;
                    let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.2)), ATTACK_WIDTHS[nc], ATTACK_HEIGHTS[nc]);
                    sim.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Dendro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                let windup = if sim.anim_state == AnimState::NormalAttack { 14 } else { 0 };
                let ap = sim.pat_circle_player_to_primary(2.3);
                sim.queue_attack(ai, ap, 59 - windup, 59 - windup, Vec::new());
                let mut fr = init_abil_slice(75);
                fr[ATTACK] = 70;
                fr[CHARGE] = 70;
                fr[SKILL] = 69;
                fr[BURST] = 70;
                fr[DASH] = 53;
                fr[JUMP] = 53;
                fr[SWAP] = 68;
                for f in fr.iter_mut() {
                    *f -= windup;
                }
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Universal Diagnosis", tag::ELEMENTAL_ART, Element::Dendro);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILLDAMAGE[talent];
                let snap = snap_for(sim, idx, &mut ai);
                SKILL_ATK.with(|m| {
                    m.borrow_mut().insert(idx, (ai.clone(), snap.clone()));
                });
                let done = Rc::new(Cell::new(false));
                let pcb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || done.get() {
                        return;
                    }
                    done.set(true);
                    let count = if sim.rng.float64() < 0.5 { 4.0 } else { 3.0 };
                    let delay = sim.chars[idx].particle_delay;
                    sim.queue_particle("baizhu", count, Element::Dendro, delay);
                }));
                let mut cbs = vec![pcb];
                cbs.extend(chain_cb(idx, sim.f, 1));
                cbs.extend(c6_cb(sim, idx));
                let primary = sim.primary_enemy_idx();
                let ap = sim.pat_circle_on_enemy(primary, 0.6);
                sim.queue_attack_with_snap(ai, snap, ap, SKILL_FIRST_HITMARK, cbs);
                sim.set_cd_with_delay(idx, Action::Skill, 600, 23);
                let mut fr = init_abil_slice(49);
                fr[CHARGE] = 48;
                fr[SKILL] = 40;
                fr[BURST] = 30;
                fr[DASH] = 29;
                fr[JUMP] = 29;
                fr[WALK] = 47;
                fr[SWAP] = 28;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Skill))
            }
            Action::Burst => {
                sim.add_task(Box::new(move |sim| summon_seamless_shield(sim, idx)), BURST_FIRST_SHIELD);
                for i in 0..=4 {
                    sim.add_task(
                        Box::new(move |sim| {
                            summon_seamless_shield(sim, idx);
                            summon_seamless_shield_healing(sim, idx);
                        }),
                        BURST_FIRST_SHIELD + BURST_FIRST_REFRESH + BURST_REFRESH_RATE * i,
                    );
                }
                if sim.chars[idx].cons >= 4 {
                    let n = sim.chars.len();
                    for ch in 0..n {
                        let f: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[EM] = 80.0;
                            Some(st)
                        });
                        sim.add_stat_mod(ch, "baizhu-c4", 900, true, EM, false, f, None);
                    }
                }
                sim.set_cd(idx, Action::Burst, 1200);
                sim.consume_energy(idx, 5);
                let mut fr = init_abil_slice(105);
                fr[ATTACK] = 104;
                fr[SKILL] = 104;
                fr[JUMP] = 104;
                fr[WALK] = 104;
                fr[SWAP] = 102;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
