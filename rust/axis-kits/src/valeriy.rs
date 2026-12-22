use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::Point;
use axis_core::sim::*;
use axis_core::stellar::POLESTAR_FIELD_KEY;
use axis_data::talents::valeriy as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ValeriyKit;

const PARTICLE_ICD_KEY: &str = "valeriy-particle-icd";
const CA_BUFF_KEY: &str = "valeriy-ca-buff";
const BURST_KEY: &str = "valeriy-burst";
const C1_ICD_KEY: &str = "valeriy-c1-icd";
const C2_KEY: &str = "valeriy-c2";
const C6_KEY: &str = "valeriy-c6";

const MAX_MOMENTUM: f64 = 100.0;
const REQ_MOMENTUM: f64 = 40.0;

const CHARGE_HITMARK: i32 = 39;
const SPECIAL_CHARGE_HITMARK: i32 = 46;
const SKILL_GAIN_SHIELD: i32 = 29;
const SKILL_HITMARK: i32 = 27;
const SKILL_DUR: i32 = 18 * 60;
const BURST_HITMARK: i32 = 47;
const BURST_DUR: i32 = 12 * 60;
const BURST_TICK_DELAY: f64 = 0.15;

const A1_LIMIT: f64 = 80.0;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(13, 31);
    t[0][ATTACK] = 16;
    t[0][CHARGE] = 15;
    t[1] = init_normal_cancel_slice(6, 27);
    t[1][ATTACK] = 20;
    t[1][CHARGE] = 17;
    t[2] = init_normal_cancel_slice(33, 62);
    t[2][ATTACK] = 43;
    t[2][CHARGE] = 40;
    t
};
const ATTACK_HITMARKS: [i32; 3] = [13, 6, 33];
const ATTACK_HITLAG: [f64; 3] = [0.03, 0.03, 0.1];
const ATTACK_HITBOXES: [f64; 3] = [1.7, 1.5, 1.8];
const ATTACK_OFFSETS: [f64; 3] = [0.8, 1.2, 0.5];

const CHARGE_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(50);
const SPECIAL_CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(69);
    t[SKILL] = 68;
    t[DASH] = 68;
    t[JUMP] = 68;
    t[WALK] = 68;
    t[SWAP] = 67;
    t
};

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(33);
    t[BURST] = 32;
    t[DASH] = 32;
    t[WALK] = 32;
    t[SWAP] = 31;
    t
};

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(58);
    t[ATTACK] = 56;
    t[WALK] = 57;
    t[SWAP] = 56;
    t
};

/// Go `burstTicks`.
const BURST_TICKS: [[f64; 3]; 6] = [
    [0.46, 0.51, 0.2],
    [0.66, 0.46, 0.2],
    [0.48, 0.69, 0.2],
    [0.61, 0.61, 0.2],
    [0.36, 0.91, 0.2],
    [0.71, 0.61, 0.2],
];

fn momentum(sim: &Sim, idx: usize) -> f64 {
    sim.var(idx, "momentum")
}

fn ca_stacks(sim: &Sim, idx: usize) -> i32 {
    sim.ivar(idx, "ca_stacks")
}

fn c4_bonus_momentum(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 4 {
        0.0
    } else {
        0.3
    }
}

fn c4_bonus_max_momentum(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 4 {
        0.0
    } else {
        30.0
    }
}

fn c4_a1_bonus_limit(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 4 {
        0.0
    } else {
        A1_LIMIT * 0.3
    }
}

/// Go `addMomentum`.
fn add_momentum(sim: &mut Sim, idx: usize, amount: f64) -> f64 {
    let starting = momentum(sim, idx);
    let amount = amount * (1.0 + c4_bonus_momentum(sim, idx));
    let capped = (momentum(sim, idx) + amount).min(MAX_MOMENTUM + c4_bonus_max_momentum(sim, idx));
    sim.set_var(idx, "momentum", capped);
    if sim.debug {
        let e = sim.log_new("character", idx as i32, format!("Valeriy add momentum ({})", sim.var(idx, "momentum")));
        sim.log_w(e, "starting", starting);
        sim.log_w(e, "amount", capped - starting);
    }
    sim.var(idx, "momentum") - starting
}

/// Go `c6CB`: mark the enemy hit by a Valeriy-special attack.
fn c6_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 6 || !cb.target_is_enemy {
            return;
        }
        let Some(e) = sim.enemies.iter().position(|e| e.key == cb.target_key) else {
            return;
        };
        sim.add_enemy_status(e, C6_KEY, 7 * 60, true);
    }))
}

/// Go `chargeInit`: the CA buff adds flat Electro damage to the active char's hits.
fn charge_init(sim: &mut Sim, idx: usize) {
    sim.subscribe_enemy_hit("valeriy-charge", move |sim, _enemy, ae: &mut AttackEvent| {
        if ae.info.element != Element::Electro {
            return;
        }
        if ca_stacks(sim, idx) <= 0 {
            return;
        }
        if ae.info.actor_index != sim.active {
            return;
        }
        if !sim.mod_active(idx, CA_BUFF_KEY) {
            return;
        }
        let talent = char_talent(sim, idx, 0);
        let scaling = if sim.mod_active(idx, POLESTAR_FIELD_KEY) {
            if ae.info.attack_tag != tag::DIRECT_STELLAR_CONDUCT {
                return;
            }
            T::SSC[talent] + 0.009 * sim.var(idx, "a4_momentum")
        } else {
            if !matches!(
                ae.info.attack_tag,
                tag::ELEMENTAL_BURST
                    | tag::ELEMENTAL_ART
                    | tag::ELEMENTAL_ART_HOLD
                    | tag::NORMAL
                    | tag::EXTRA
                    | tag::PLUNGE
            ) {
                return;
            }
            T::ELECTRO[talent] + 0.003 * sim.var(idx, "a4_momentum")
        };
        let amt = scaling * total_atk(sim, idx);
        if sim.debug {
            let e = sim.log_new("damage", ae.info.actor_index as i32, "Valeriy CA buff proc dmg add");
            sim.log_w(e, "before", ae.info.flat_dmg);
            sim.log_w(e, "scaling", scaling);
            sim.log_w(e, "addition", amt);
            sim.log_w(e, "ca_stacks", ca_stacks(sim, idx));
        }
        ae.info.flat_dmg += amt;
        sim.set_var(idx, "ca_stacks", (ca_stacks(sim, idx) - 1) as f64);
    });
}

/// Go `a1Init`: every Electro hit by the active char during the burst adds momentum.
fn a1_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.subscribe_enemy_hit("valeriy-a1", move |sim, _enemy, ae: &mut AttackEvent| {
        if ae.info.actor_index != sim.active {
            return;
        }
        if ae.info.element != Element::Electro {
            return;
        }
        if !sim.mod_active(idx, BURST_KEY) {
            return;
        }
        if sim.var(idx, "a1_momentum") >= A1_LIMIT + c4_a1_bonus_limit(sim, idx) {
            return;
        }
        // assume that when reaching cap, it doesn't take up the 80 limit
        let gained = add_momentum(sim, idx, 5.0);
        sim.set_var(idx, "a1_momentum", sim.var(idx, "a1_momentum") + gained);
    });
}

/// Go `c2OnSkill`: EM for the whole party.
fn c2_on_skill(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    for ci in 0..sim.chars.len() {
        sim.add_stat_mod(
            ci,
            C2_KEY,
            15 * 60,
            true,
            EM,
            false,
            Box::new(move |_sim, _ci| {
                let mut m = new_stats();
                m[EM] = 100.0;
                Some(m)
            }),
            None,
        );
    }
}

/// Go `c6Init`.
fn c6_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    sim.add_attack_mod(
        idx,
        &format!("{C6_KEY}-self"),
        -1,
        false,
        Box::new(move |_sim, _ci, info: &AttackInfo, _target_key: i32, _is_enemy: bool| {
            if !info.additional_tags.contains(&tag::VALERIY_SPECIAL) {
                return None;
            }
            let mut m = new_stats();
            m[DMG_P] = 1.0;
            Some(m)
        }),
    );
    for ci in 0..sim.chars.len() {
        sim.add_attack_mod(
            ci,
            C6_KEY,
            -1,
            false,
            Box::new(move |sim, _ci, info: &AttackInfo, target_key: i32, is_enemy: bool| {
                if info.element != Element::Electro || !is_enemy {
                    return None;
                }
                let Some(e) = sim.enemies.iter().position(|e| e.key == target_key) else {
                    return None;
                };
                if !sim.enemy_status_active(e, C6_KEY) {
                    return None;
                }
                let mut m2 = new_stats();
                m2[CR] = 0.1;
                m2[CD] = if info.attack_tag == tag::DIRECT_STELLAR_CONDUCT { 0.4 } else { 0.0 };
                Some(m2)
            }),
        );
    }
}

fn burst_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "burst_src") != src {
        return;
    }
    if !sim.mod_active(idx, BURST_KEY) {
        return;
    }
    let delays = BURST_TICKS[(sim.rng.int63() % BURST_TICKS.len() as i64) as usize];
    for &d in &[0.0, delays[0], delays[0] + delays[1]] {
        sim.add_task(
            Box::new(move |sim| {
                if sim.ivar(idx, "burst_src") != src || !sim.mod_active(idx, BURST_KEY) {
                    return;
                }
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Burst (Tick)", tag::ELEMENTAL_BURST, Element::Electro);
                ai.additional_tags.push(tag::VALERIY_SPECIAL);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::VALERIY_BURST;
                ai.durability = 25.0;
                ai.mult = T::BURSTDOT[talent];
                let ap = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, ap, 0, 0, vec![c6_cb(idx)]);
            }),
            ((d + BURST_TICK_DELAY) * 60.0 + 0.5) as i32,
        );
    }
    sim.add_task(
        Box::new(move |sim| burst_ticker(sim, idx, src)),
        ((delays[0] + delays[1] + delays[2]) * 60.0 + 0.5) as i32,
    );
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 18, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("valeriy", 3.0, Element::Electro, delay);
    }))
}

impl CharacterKit for ValeriyKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        charge_init(sim, idx);
        a1_init(sim, idx);
        c6_init(sim, idx);
        Ok(())
    }

    /// Go `NextQueueItemIsValid`: with enough momentum the special CA skips the
    /// attack-first rule (the core exposes this as `allow_charge_without_normal`).
    fn allow_charge_without_normal(&self, sim: &Sim, idx: usize) -> bool {
        momentum(sim, idx) >= REQ_MOMENTUM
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
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
                ai.can_be_defense_halted = true;
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[n])), ATTACK_HITBOXES[n]);
                sim.queue_attack(ai, ap, ATTACK_HITMARKS[n], ATTACK_HITMARKS[n], Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, ATTACK_HITMARKS[n]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                if momentum(sim, idx) >= REQ_MOMENTUM {
                    return self.special_charge_attack(sim, idx);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 2.2);
                sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_FRAMES[SWAP], AnimState::ChargeAttack))
            }
            Action::Skill => {
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let bonus = if sim.chars[idx].cons >= 1 && sim.ivar(idx, "c1_skill_used") == 0 {
                            sim.set_var(idx, "c1_skill_used", 1.0);
                            0.5
                        } else {
                            0.0
                        };
                        add_momentum(sim, idx, 40.0 * (1.0 + bonus));
                        // Go shield.go `addShield`
                        let talent = char_talent(sim, idx, 1);
                        let hp = T::SKILLSHIELDATK[talent] * total_atk(sim, idx) + T::SKILLSHIELDFLAT[talent];
                        sim.add_typed_shield(Shield {
                            key: "Valeriy Skill".into(),
                            target: -1,
                            owner: idx,
                            typ: shield_type::VALERIY_SKILL,
                            hp,
                            expiry: sim.f + SKILL_DUR,
                            ele: Element::Electro,
                            em_bonus: 0.0,
                        });
                    }),
                    SKILL_GAIN_SHIELD,
                );
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let talent = char_talent(sim, idx, 1);
                        let mut ai = AttackInfo::new(idx, "Skill", tag::ELEMENTAL_ART, Element::Electro);
                        ai.icd_tag = icd_tag::NONE;
                        ai.icd_group = icd_group::DEFAULT;
                        ai.durability = 25.0;
                        ai.mult = T::SKILL[talent];
                        let ap = sim.pat_circle_on_player(None, 5.0);
                        sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
                        c2_on_skill(sim, idx);
                    }),
                    SKILL_HITMARK,
                );
                sim.set_cd_with_delay(idx, Action::Skill, 10 * 60, 25);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[SWAP], AnimState::Skill))
            }
            Action::Burst => {
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let talent = char_talent(sim, idx, 2);
                        let mut ai = AttackInfo::new(idx, "Burst", tag::ELEMENTAL_BURST, Element::Electro);
                        ai.icd_tag = icd_tag::NONE;
                        ai.icd_group = icd_group::DEFAULT;
                        ai.durability = 25.0;
                        ai.mult = T::BURST[talent];
                        let ap = sim.pat_circle_on_player(None, 5.0);
                        sim.queue_attack(ai, ap, 0, 0, Vec::new());

                        sim.add_status(idx, BURST_KEY, BURST_DUR, true);
                        let src = sim.f;
                        sim.set_var(idx, "burst_src", src as f64);
                        burst_ticker(sim, idx, src);

                        if sim.chars[idx].ascension >= 1 {
                            sim.set_var(idx, "a1_momentum", 0.0);
                        }
                    }),
                    BURST_HITMARK,
                );
                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 7);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            Action::Dash => Ok(sim.default_dash(idx, _params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}

impl ValeriyKit {
    /// Go `specialChargeAttack`.
    fn special_charge_attack(&self, sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Special Charge", tag::EXTRA, Element::Electro);
                ai.additional_tags.push(tag::VALERIY_SPECIAL);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::SPECIALCHARGE[talent];
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.1)), 5.0, 8.0);
                sim.queue_attack(ai, ap, 0, 0, vec![c6_cb(idx)]);

                sim.set_var(idx, "ca_stacks", 15.0);
                sim.add_status(idx, CA_BUFF_KEY, 18 * 60, true);
                if sim.chars[idx].ascension >= 4 {
                    sim.set_var(idx, "a4_momentum", momentum(sim, idx));
                }
                // Go `c1OnMomentumConsume`
                if sim.chars[idx].cons >= 1 && !sim.mod_active(idx, C1_ICD_KEY) {
                    sim.add_status(idx, C1_ICD_KEY, 15 * 60, true);
                    let m = momentum(sim, idx);
                    let amt = (6.0 + (m - REQ_MOMENTUM) / 10.0 * 1.5).min(15.0);
                    sim.add_energy(idx, "valeriy-c1", amt);
                }
                if sim.debug {
                    let e = sim.log_new(
                        "character",
                        idx as i32,
                        format!("Valeriy consumed momentum ({})", momentum(sim, idx)),
                    );
                    let _ = e;
                }
                sim.set_var(idx, "momentum", 0.0);
            }),
            SPECIAL_CHARGE_HITMARK,
        );
        Ok(ActionInfo::abil(SPECIAL_CHARGE_FRAMES, SPECIAL_CHARGE_FRAMES[SWAP], AnimState::ChargeAttack))
    }
}
