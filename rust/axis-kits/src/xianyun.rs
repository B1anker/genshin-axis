//! Limited C0 burst support, needed to exercise teammates' boosted plunges.
//! Other Xianyun actions are rejected until her complete kit is migrated.
use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::xianyun as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub struct XianyunBurstKit;
const AIRBORNE: &str = "xianyun-airborne-buff";
fn total_atk(sim: &Sim, idx: usize) -> f64 {
    stats_total_atk(&sim.snapshot_stats(idx))
}
fn a4_update(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "xianyun-a4-src") != src {
        return;
    }
    sim.set_var(idx, "xianyun-a4-atk", total_atk(sim, idx));
    sim.add_task(Box::new(move |sim| a4_update(sim, idx, src)), 30);
}
fn heal_dot(sim: &mut Sim, idx: usize) {
    let lvl = char_talent(sim, idx, 2);
    let amount = t::HEALDOTP[lvl] * total_atk(sim, idx) + t::HEALDOTFLAT[lvl];
    let bonus = sim.stat(idx, HEAL);
    for target in 0..sim.chars.len() {
        sim.heal(idx, target, "Starwicker Heal", amount, bonus)
    }
}
impl CharacterKit for XianyunBurstKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons != 0 {
            return Err("xianyun: only C0 burst support is implemented".into());
        }
        sim.set_var(idx, "xianyun-a4-src", -1.0);
        if sim.chars[idx].ascension >= 4 {
            sim.enemy_hit_hooks.push(Rc::new(RefCell::new(
                move |sim: &mut Sim, attack: &mut AttackEvent, _enemy: usize| {
                    if attack.info.attack_tag != tag::PLUNGE
                        || attack.info.durability == 0.0
                        || !sim.mod_active(idx, "xianyun-a4-window")
                        || sim.mod_active(idx, "xianyun-a4-icd")
                    {
                        return;
                    }
                    let amount = (2.0 * sim.var(idx, "xianyun-a4-atk")).min(9000.0);
                    attack.info.flat_dmg += amount;
                    if sim.tracing {
                        attack.info.trace_flat.push(TraceSource::base(
                            "xianyun-starwicker-hook",
                            "event",
                            amount,
                        ));
                    }
                    sim.add_status(idx, "xianyun-a4-icd", 24, true);
                },
            )));
        }
        sim.subscribe(EV_APPLY_ATTACK, "xianyun-starwicker", move |sim, event| {
            let Event::ApplyAttack {
                actor,
                attack_tag,
                durability,
            } = event
            else {
                return;
            };
            if *attack_tag != tag::PLUNGE
                || *durability == 0.0
                || *actor != sim.active
                || !sim.mod_active(sim.active, AIRBORNE)
                || sim.mod_active(idx, "xianyun-burst-loss-icd")
            {
                return;
            }
            let stacks = sim.ivar(idx, "xianyun-stacks");
            if stacks <= 0 {
                return;
            }
            sim.add_status(idx, "xianyun-burst-loss-icd", 3, false);
            let mut ai = AttackInfo::new(idx, "Starwicker", tag::ELEMENTAL_BURST, Element::Anemo);
            ai.icd_tag = icd_tag::ELEMENTAL_BURST;
            ai.durability = 25.0;
            ai.mult = t::BURSTDOT[char_talent(sim, idx, 2)];
            let pat = sim.pat_circle_on_player(None, 4.8);
            sim.queue_attack(ai, pat, 5, 5, Vec::new());
            sim.set_var(idx, "xianyun-stacks", (stacks - 1) as f64);
            if stacks == 1 {
                for target in 0..sim.chars.len() {
                    sim.delete_mod(target, AIRBORNE)
                }
            }
            sim.add_status(idx, "xianyun-a4-window", 1, false);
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
        if action != Action::Burst {
            return Err(format!(
                "xianyun: {} not implemented (C0 burst support only)",
                action.name()
            ));
        }
        sim.set_cd(idx, Action::Burst, 1080);
        sim.consume_energy(idx, 18);
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                let lvl = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "Stars Gather at Dusk (Initial)",
                    tag::ELEMENTAL_BURST,
                    Element::Anemo,
                );
                ai.durability = 25.0;
                ai.mult = t::BURST[lvl];
                let pat = sim.pat_circle_on_player(None, 7.0);
                sim.queue_attack(ai, pat, 0, 0, Vec::new());
                let heal = t::HEALINSTANTP[lvl] * total_atk(sim, idx) + t::HEALINSTANTFLAT[lvl];
                let bonus = sim.stat(idx, HEAL);
                for target in 0..sim.chars.len() {
                    sim.heal(
                        idx,
                        target,
                        "Stars Gather at Dusk Heal (Initial)",
                        heal,
                        bonus,
                    )
                }
                sim.add_status(idx, "xianyun-burst", 960, false);
                for target in 0..sim.chars.len() {
                    sim.add_status(target, AIRBORNE, 960, false)
                }
                sim.set_var(idx, "xianyun-stacks", 8.0);
                for delay in (4..=964).step_by(150) {
                    sim.add_task(Box::new(move |sim| heal_dot(sim, idx)), delay)
                }
                if sim.chars[idx].ascension >= 4 {
                    let src = sim.f;
                    sim.set_var(idx, "xianyun-a4-src", src as f64);
                    a4_update(sim, idx, src)
                }
            }),
            75,
        );
        let mut f = init_abil_slice(103);
        f[ATTACK] = 101;
        f[CHARGE] = 102;
        f[SKILL] = 101;
        f[DASH] = 101;
        f[WALK] = 101;
        f[SWAP] = 99;
        Ok(ActionInfo::abil(f, 99, AnimState::Burst))
    }
}
