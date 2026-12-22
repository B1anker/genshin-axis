use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::qiqi as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct QiqiKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(11, 21);
    t[0][ATTACK] = 14;
    t[1] = init_normal_cancel_slice(10, 22);
    t[1][ATTACK] = 21;
    t[2] = init_normal_cancel_slice(20, 33);
    t[3] = init_normal_cancel_slice(18, 28);
    t[3][CHARGE] = 26;
    t[4] = init_normal_cancel_slice(16, 53);
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[11], &[10], &[9, 20], &[8, 18], &[16]];
const ATTACK_HALT: [&[f64]; 5] = [&[0.03], &[0.03], &[0.03, 0.03], &[0.03, 0.03], &[0.12]];
const ATTACK_FACTOR: [&[f64]; 5] = [&[0.01], &[0.01], &[0.05, 0.05], &[0.05, 0.05], &[0.01]];
const ATTACK_RADIUS: [f64; 5] = [1.2, 1.4, 1.6, 1.6, 2.2];
const ATTACK_OFFSETS: [&[f64]; 5] = [&[0.8], &[0.0], &[1.0, 0.6], &[0.6, 0.6], &[1.0]];
const ATTACK_FAN: [&[f64]; 5] = [&[360.0], &[360.0], &[30.0, 360.0], &[360.0, 360.0], &[360.0]];

const SKILL_HITMARK: i32 = 32;
const SKILL_BUFF_KEY: &str = "qiqi-e";
const SKILL_ICD_KEY: &str = "qiqi-e-icd";
const SKILL_PARTICLE_ICD_KEY: &str = "qiqi-particle-icd";
const TALISMAN_KEY: &str = "qiqi-talisman";
const TALISMAN_ICD_KEY: &str = "qiqi-talisman-icd";
const BURST_HITMARK: i32 = 82;
use axis_core::stellar::{POLESTAR_FIELD_KEY, RADIANCE_SWIRL_KEY};
const STELLAR_CONDUCT_TEXT: &str = " (Stellar-Conduct)";
const C1_KEY: &str = "qiqi-c1";
const C1_ICD_KEY: &str = "qiqi-c1-icd";
const C2_KEY: &str = "qiqi-c2";
const C6_KEY: &str = "qiqi-c6";

#[derive(Clone, Copy, PartialEq, Eq)]
enum RadianceState {
    None,
    StellarConduct,
    StellarSwirl,
}

fn revelation_enabled(sim: &Sim, idx: usize) -> bool {
    sim.chars[idx].params.get("revelation").map(|&v| v > 0).unwrap_or(true)
}

fn get_radiance(sim: &Sim, idx: usize) -> RadianceState {
    if !revelation_enabled(sim, idx) {
        return RadianceState::None;
    }
    if sim.mod_active(idx, POLESTAR_FIELD_KEY) {
        return RadianceState::StellarConduct;
    }
    if sim.mod_active(idx, RADIANCE_SWIRL_KEY) {
        return RadianceState::StellarSwirl;
    }
    RadianceState::None
}

fn revelation_a4(sim: &Sim, idx: usize) -> (f64, i32) {
    if !revelation_enabled(sim, idx) || get_radiance(sim, idx) == RadianceState::None {
        (0.5, 30 * 60)
    } else {
        (1.0, 15 * 60)
    }
}

fn c1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 1 || !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        if e < sim.enemies.len() && sim.enemy_status_active(e, TALISMAN_KEY) {
            sim.add_energy(idx, C1_KEY, 2.0);
        }
    }))
}

fn c1_revelation_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 1
            || !revelation_enabled(sim, idx)
            || get_radiance(sim, idx) == RadianceState::None
            || !cb.target_is_enemy
            || sim.mod_active(idx, C1_ICD_KEY)
        {
            return;
        }
        sim.add_status(idx, C1_ICD_KEY, 6 * 60, true);
        sim.add_energy(idx, C1_KEY, 6.0);
    }))
}

thread_local! {
    static SKILL_HEAL_SNAP: RefCell<HashMap<usize, Snapshot>> = RefCell::new(HashMap::new());
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        let rev = sim.chars[idx].params.get("revelation").map(|&v| v > 0).unwrap_or(true);
        if !rev || !cb.target_is_enemy || sim.mod_active(idx, SKILL_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, SKILL_PARTICLE_ICD_KEY, 360, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("qiqi", 2.0, Element::Cryo, delay);
    }))
}

fn skill_heal_tick(sim: &mut Sim, idx: usize, src: i32) {
    if !sim.mod_active(idx, SKILL_BUFF_KEY) || sim.ivar(idx, "skill_last_used") > src {
        return;
    }
    if let Some(snap) = SKILL_HEAL_SNAP.with(|m| m.borrow().get(&idx).cloned()) {
        let talent = char_talent(sim, idx, 1);
        let heal_src = T::SKILLHEALCONTPER[talent] * stats_total_atk(&snap.stats) + T::SKILLHEALCONTFLAT[talent];
        let active = sim.active;
        sim.heal(idx, active, "Herald of Frost (Tick)", heal_src, snap.stats[HEAL]);
    }
    sim.add_task(Box::new(move |sim| skill_heal_tick(sim, idx, src)), 270);
}

fn skill_dmg_tick(sim: &mut Sim, idx: usize, src: i32, ai: AttackInfo, snap: Snapshot, last_dur: i32) {
    if !sim.mod_active(idx, SKILL_BUFF_KEY) || sim.ivar(idx, "skill_last_used") > src {
        return;
    }
    let ap = sim.pat_circle_on_player(None, 2.5);
    sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap, 0, vec![particle_cb(idx), c1_cb(idx), c1_revelation_cb(idx)]);
    let next_tick = if last_dur == 60 { 135 } else { 60 };
    sim.add_task(Box::new(move |sim| skill_dmg_tick(sim, idx, src, ai, snap, next_tick)), next_tick);
}

fn skill_heal_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || !sim.mod_active(idx, SKILL_BUFF_KEY) {
            return;
        }
        if let Some(snap) = SKILL_HEAL_SNAP.with(|m| m.borrow().get(&idx).cloned()) {
            let talent = char_talent(sim, idx, 1);
            let heal_src = T::SKILLHEALONHITPER[talent] * stats_total_atk(&snap.stats) + T::SKILLHEALONHITFLAT[talent];
            let bonus = snap.stats[HEAL];
            let n = sim.chars.len();
            for ch in 0..n {
                sim.heal(idx, ch, "Herald of Frost (Attack)", heal_src, bonus);
            }
        }
    }))
}

impl CharacterKit for QiqiKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "skill_last_used", 0.0);
        sim.set_var(idx, "c6_stacks", 0.0);
        SKILL_HEAL_SNAP.with(|m| {
            m.borrow_mut().remove(&idx);
        });
        let rev = revelation_enabled(sim, idx);
        if rev {
            let n = sim.chars.len();
            for ch in 0..n {
                sim.add_react_bonus_mod(
                    ch,
                    "qiqi-revelation-ssc",
                    -1,
                    false,
                    Box::new(move |sim, _, ai| {
                        if !sim.mod_active(idx, SKILL_BUFF_KEY)
                            || get_radiance(sim, idx) != RadianceState::StellarConduct
                        {
                            return 0.0;
                        }
                        if matches!(ai.attack_tag, tag::DIRECT_STELLAR_CONDUCT | tag::SUPERCONDUCT_DAMAGE) {
                            0.5
                        } else {
                            0.0
                        }
                    }),
                );
                sim.add_react_bonus_mod(
                    ch,
                    "qiqi-revelation-ssw",
                    -1,
                    false,
                    Box::new(move |sim, _, ai| {
                        if !sim.mod_active(idx, SKILL_BUFF_KEY)
                            || get_radiance(sim, idx) != RadianceState::StellarSwirl
                        {
                            return 0.0;
                        }
                        if matches!(
                            ai.attack_tag,
                            tag::DIRECT_STELLAR_SWIRL | tag::REACTION_STELLAR_SWIRL | tag::SWIRL_CRYO
                        ) {
                            0.5
                        } else {
                            0.0
                        }
                    }),
                );
            }
            sim.subscribe(EV_ENEMY_HIT, &format!("qiqi-e-hook-{idx}"), move |sim, ev| {
                let Event::EnemyHit { enemy, actor, attack_tag, .. } = ev else {
                    return;
                };
                if sim.active != *actor {
                    return;
                }
                if matches!(*attack_tag, tag::EC_DAMAGE | tag::BURNING_DAMAGE | tag::SWIRL_HYDRO) {
                    return;
                }
                if !sim.mod_active(idx, SKILL_BUFF_KEY) {
                    return;
                }
                let active = sim.active;
                if sim.mod_active(active, SKILL_ICD_KEY) {
                    return;
                }
                sim.add_status(active, SKILL_ICD_KEY, 132, true);
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Herald of Frost: Coordinated Attack", tag::ELEMENTAL_ART, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILLCOORD[talent];
                ai.hitlag_factor = 0.05;
                ai.hitlag_halt_frames = 0.05 * 60.0;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                let ap = sim.pat_circle_on_enemy(*enemy, 2.0);
                sim.queue_attack(ai, ap, 1, 1, vec![particle_cb(idx), c1_cb(idx), c1_revelation_cb(idx)]);
            });
        }
        if sim.chars[idx].cons >= 2 {
            let mut m = [0.0; STAT_COUNT];
            m[DMG_P] = 0.15;
            sim.add_attack_mod(
                idx,
                C2_KEY,
                -1,
                false,
                Box::new(move |sim, _, ai, target_key, is_enemy| {
                    if !is_enemy || !matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA) {
                        return None;
                    }
                    let e = sim.enemies.iter().find(|e| e.key == target_key)?;
                    if e.has_aura(Element::Cryo) || e.has_aura(Element::Frozen) {
                        Some(m)
                    } else {
                        None
                    }
                }),
            );
            if rev {
                let mut m_ssc = [0.0; STAT_COUNT];
                m_ssc[ATKP] = 0.5;
                sim.add_stat_mod(
                    idx,
                    &format!("{C2_KEY}-radiance"),
                    -1,
                    false,
                    ATKP,
                    false,
                    Box::new(move |sim, _| {
                        if get_radiance(sim, idx) == RadianceState::None {
                            None
                        } else {
                            Some(m_ssc)
                        }
                    }),
                    None,
                );
            }
        }
        if sim.chars[idx].cons >= 6 && rev {
            sim.add_pre_dmg_hook(
                &format!("{C6_KEY}-dmg-{idx}"),
                Rc::new(RefCell::new(move |sim: &mut Sim, ae: &mut AttackEvent, _enemy: usize| {
                    let stacks = sim.ivar(idx, "c6_stacks");
                    if stacks <= 0
                        || ae.info.actor_index == idx
                        || ae.info.actor_index != sim.active
                        || !sim.mod_active(idx, C6_KEY)
                        || !matches!(
                            ae.info.attack_tag,
                            tag::DIRECT_STELLAR_CONDUCT | tag::DIRECT_STELLAR_SWIRL
                        )
                    {
                        return;
                    }
                    sim.set_var(idx, "c6_stacks", (stacks - 1) as f64);
                    ae.info.flat_dmg += 6.0 * total_atk(sim, idx);
                })),
            );
        }
        if sim.chars[idx].ascension >= 1 {
            crate::kit::on_react(sim, crate::kit::ALL_REACTIONS, &format!("qiqi-a1-{idx}"), move |sim, r| {
                if !sim.mod_active(idx, SKILL_BUFF_KEY) {
                    return;
                }
                let active = sim.active;
                if r.actor != active {
                    return;
                }
                sim.add_heal_bonus_mod_for(active, "qiqi-a1", 8 * 60, true, Box::new(|_, _| 0.2));
            });
        }
        if sim.chars[idx].ascension >= 4 {
            sim.subscribe_enemy_hit(&format!("qiqi-a4-{idx}"), move |sim, e, ae| {
                if ae.info.actor_index != idx {
                    return;
                }
                if !matches!(ae.info.attack_tag, tag::NORMAL | tag::EXTRA) {
                    return;
                }
                if sim.mod_active(idx, "qiqi-a4-icd") {
                    return;
                }
                let (chance, cd) = revelation_a4(sim, idx);
                if sim.rng.float64() > chance {
                    return;
                }
                let exp = sim.enemies[e].mods.iter().find(|m| m.key == TALISMAN_KEY).map(|m| m.exp()).unwrap_or(-1);
                if exp < sim.f + 360 {
                    sim.add_enemy_status(e, TALISMAN_KEY, 360, true);
                    sim.add_status(idx, "qiqi-a4-icd", cd, true);
                }
            });
        }
        sim.subscribe(EV_ENEMY_DAMAGE, &format!("qiqi-talisman-heal-{idx}"), move |sim, ev| {
            let Event::EnemyDamage { enemy, actor, .. } = ev else {
                return;
            };
            let e = *enemy;
            if !sim.enemy_status_active(e, TALISMAN_KEY) {
                return;
            }
            if *sim.enemies[e].tags.get(TALISMAN_ICD_KEY).unwrap_or(&-1) >= sim.f {
                return;
            }
            let talent = char_talent(sim, idx, 2);
            let heal_src = T::BURSTHEALFLAT[talent] + total_atk(sim, idx) * T::BURSTHEALPER[talent];
            let bonus = sim.stat(idx, HEAL);
            sim.heal(idx, *actor, "Fortune-Preserving Talisman", heal_src, bonus);
            sim.enemies[e].tags.insert(TALISMAN_ICD_KEY.to_string(), sim.f + 60);
            if sim.chars[idx].cons >= 4 && revelation_enabled(sim, idx) {
                let mut lowest_idx = idx;
                let mut lowest_hp = sim.chars[idx].hp_ratio;
                for i in 0..sim.chars.len() {
                    if sim.chars[i].hp_ratio < lowest_hp {
                        lowest_idx = i;
                        lowest_hp = sim.chars[i].hp_ratio;
                    }
                }
                let c4_heal = 1.8 * total_atk(sim, idx);
                sim.heal(idx, lowest_idx, "Fortune-Preserving Talisman (C4)", c4_heal, bonus);
            }
        });
        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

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
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_factor = ATTACK_FACTOR[nc][i];
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = true;
                    let ap = if nc == 1 {
                        sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc][i])), 1.4, 2.2)
                    } else {
                        sim.pat_circle_fan_on_player(
                            Some(Point::new(0.0, ATTACK_OFFSETS[nc][i])),
                            ATTACK_RADIUS[nc],
                            ATTACK_FAN[nc][i],
                        )
                    };
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, vec![skill_heal_cb(idx)])),
                        hm,
                    );
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                sim.add_status(idx, SKILL_BUFF_KEY, 901, false);
                let src = sim.f;
                sim.set_var(idx, "skill_last_used", src as f64);
                let rev = sim.chars[idx].params.get("revelation").map(|&v| v > 0).unwrap_or(true);
                sim.add_task(
                    Box::new(move |sim| {
                        let talent = char_talent(sim, idx, 1);
                        let mut ai = AttackInfo::new(idx, "Herald of Frost: Initial Damage", tag::ELEMENTAL_ART, Element::Cryo);
                        ai.icd_tag = icd_tag::ELEMENTAL_ART;
                        ai.icd_group = icd_group::DEFAULT;
                        ai.strike_type = StrikeType::Default;
                        ai.durability = 25.0;
                        ai.mult = T::SKILLINITIALDMG[talent];
                        ai.hitlag_factor = 0.05;
                        ai.hitlag_halt_frames = 0.05 * 60.0;
                        ai.can_be_defense_halted = true;
                        let snap = snap_for(sim, idx, &mut ai);
                        let heal_src = T::SKILLHEALCONTPER[talent] * stats_total_atk(&snap.stats) + T::SKILLHEALCONTFLAT[talent];
                        let active = sim.active;
                        sim.heal(idx, active, "Herald of Frost (Tick)", heal_src, snap.stats[HEAL]);
                        SKILL_HEAL_SNAP.with(|m| {
                            m.borrow_mut().insert(idx, snap.clone());
                        });
                        sim.add_task(Box::new(move |sim| skill_heal_tick(sim, idx, src)), 270);
                        let mut ai_tick = ai.clone();
                        ai_tick.abil = "Herald of Frost: Skill Damage".to_string();
                        ai_tick.mult = T::SKILLDMGCONT[talent];
                        ai_tick.is_deployable = true;
                        let snap_tick = snap_for(sim, idx, &mut ai_tick);
                        sim.add_task(
                            Box::new(move |sim| skill_dmg_tick(sim, idx, src, ai_tick, snap_tick, 60)),
                            64,
                        );
                        let ap = sim.pat_circle_on_player(None, 2.5);
                        sim.queue_attack_with_snap(ai, snap, ap, 0, Vec::new());
                    }),
                    SKILL_HITMARK,
                );
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.set_cd(idx, Action::Skill, 1800);
                        if rev {
                            sim.reduce_action_cooldown(idx, Action::Skill, 900);
                        }
                    }),
                    3,
                );
                let mut fr = init_abil_slice(58);
                fr[ATTACK] = 57;
                fr[DASH] = 6;
                fr[JUMP] = 5;
                fr[SWAP] = 57;
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Skill))
            }
            Action::Burst => {
                let mut tal_ai = AttackInfo::new(idx, "Fortune-Preserving Talisman (Talisman application)", tag::NONE, Element::Physical);
                tal_ai.icd_tag = icd_tag::NONE;
                tal_ai.icd_group = icd_group::DEFAULT;
                let ap = sim.pat_circle_on_player(None, 7.0);
                let tcb: AttackCallback = Rc::new(RefCell::new(|sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy {
                        return;
                    }
                    let e = (cb.target_key - 1).max(0) as usize;
                    if e < sim.enemies.len() {
                        sim.add_enemy_status(e, TALISMAN_KEY, 900, true);
                    }
                }));
                sim.queue_attack(tal_ai, ap.clone(), 40, 40, vec![tcb]);
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Fortune-Preserving Talisman", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::BURSTDMG[talent];
                sim.queue_attack(ai.clone(), ap.clone(), BURST_HITMARK, BURST_HITMARK, Vec::new());
                if revelation_enabled(sim, idx) && get_radiance(sim, idx) == RadianceState::StellarConduct {
                    ai.abil.push_str(STELLAR_CONDUCT_TEXT);
                    ai.mult = T::BURSTSSC[talent];
                    ai.attack_tag = tag::DIRECT_STELLAR_CONDUCT;
                    ai.ignore_def_percent = 1.0;
                    ai.durability = 0.0;
                    ai.icd_tag = icd_tag::NONE;
                    sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());
                }
                if sim.chars[idx].cons >= 6 && revelation_enabled(sim, idx) {
                    sim.add_status(idx, C6_KEY, 12 * 60, true);
                    sim.set_var(idx, "c6_stacks", 4.0);
                }
                sim.set_cd(idx, Action::Burst, 1200);
                sim.consume_energy(idx, 8);
                let mut fr = init_abil_slice(115);
                fr[ATTACK] = 113;
                fr[SKILL] = 113;
                fr[JUMP] = 114;
                fr[SWAP] = 112;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            Action::Charge => {
                for i in 0..2 {
                    let mult = T::CHARGE[i][char_talent(sim, idx, 0)];
                    let mut ai = attack_info(idx, format!("Charge {i}"), tag::EXTRA, Element::Physical, mult);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, [0.5, 1.0][i])), [2.0, 2.8][i]);
                    let delay = [15, 29][i];
                    sim.queue_attack(ai, ap, delay, delay, vec![skill_heal_cb(idx)]);
                }
                Ok(ActionInfo::abil(abil_frames(76, [(SKILL, 67), (BURST, 67), (DASH, 32), (JUMP, 30), (SWAP, 29)]), 29, AnimState::ChargeAttack))
            }
            other => make_ability(other),
        }
    }
}
