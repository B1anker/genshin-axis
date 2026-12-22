use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::aratakiitto as T;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
pub struct AratakiIttoKit;
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(23, 33);
    t[1] = init_normal_cancel_slice(25, 36);
    t[2] = init_normal_cancel_slice(16, 43);
    t[3] = init_normal_cancel_slice(48, 83);
    t
};
const HITMARKS: [&[i32]; 4] = [&[23], &[25], &[16], &[48]];
fn skill_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, "itto-particle-icd") {
            return;
        }
        sim.add_status(idx, "itto-particle-icd", 12, true);
        let count = if sim.rng.float64() < 0.5 { 4.0 } else { 3.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("aratakiitto", count, Element::Geo, delay);
    }))
}
fn add_stacks(sim: &mut Sim, idx: usize, n: i32) {
    let count = (sim.ivar(idx, "superlative") + n).clamp(0, 5);
    sim.set_var(idx, "superlative", count as f64);
    if count > 0 {
        sim.add_status(idx, "itto-stacks", 360, true);
    }
}
impl CharacterKit for AratakiIttoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.subscribe(EV_CHARACTER_SWAP, "itto-exit", move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx {
                    sim.delete_mod(idx, "itto-q");
                    sim.delete_mod(idx, "itto-q-atkspd");
                    sim.infusions[idx] = None;
                }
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
    fn snapshot(&self, sim: &Sim, idx: usize, ai: &mut AttackInfo) {
        if sim.mod_active(idx, "itto-q") && matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA | tag::PLUNGE) {
            ai.element = Element::Geo;
        }
    }
    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let mut ai = attack_info(
                    idx,
                    format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Physical,
                    T::ATTACK[n][char_talent(sim, idx, 0)],
                );
                ai.strike_type = StrikeType::Blunt;
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = [4.8, 4.8, 6.0, 6.0][n];
                ai.can_be_defense_halted = true;
                let ap = sim.pat_circle_on_player(None, [3.0, 3.0, 3.5, 4.0][n]);
                sim.queue_attack(ai, ap, HITMARKS[n][0], HITMARKS[n][0], Vec::new());
                match n {
                    1 => add_stacks(sim, idx, 1),
                    3 => add_stacks(sim, idx, 2),
                    _ => {}
                }
                if sim.mod_active(idx, "itto-q") && matches!(n, 0 | 2) {
                    add_stacks(sim, idx, 1);
                }
                let info = normal_attack_info(sim, idx, &FRAMES, n, HITMARKS[n][0]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let stacks = sim.ivar(idx, "superlative");
                let prev = sim.ivar(idx, "slash_state");
                let state = if stacks <= 0 {
                    0
                } else if prev == 1 {
                    2
                } else if stacks <= 1 {
                    3
                } else {
                    1
                };
                let t = char_talent(sim, idx, 0);
                let (name, mult, hm, animation) = match state {
                    0 => ("Arataki Kesagiri (Initial)", T::SAICHISLASH[t], 89, 131),
                    1 => ("Arataki Kesagiri (Combo Left)", T::AKCOMBO[t], 51, 104),
                    2 => ("Arataki Kesagiri (Combo Right)", T::AKCOMBO[t], 24, 77),
                    _ => ("Arataki Kesagiri (Final)", T::AKFINAL[t], 71, 109),
                };
                let mut ai = attack_info(
                    idx,
                    name,
                    tag::EXTRA,
                    Element::Physical,
                    mult,
                );
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.strike_type = StrikeType::Blunt;
                if state != 0 && sim.chars[idx].ascension >= 4 {
                    ai.flat_dmg = stats_total_def(&sim.snapshot_stats(idx)) * 0.35;
                }
                let ap = sim.pat_circle_on_player(None, 3.5);
                sim.queue_attack(ai, ap, 0, hm, Vec::new());
                if state != 0 && !(sim.chars[idx].cons >= 6 && sim.rng.float64() < 0.5) {
                    add_stacks(sim, idx, -1);
                }
                sim.set_var(
                    idx,
                    "slash_state",
                    if state == 3 { 0.0 } else { state as f64 },
                );
                Ok(ActionInfo::abil(
                    simple_ability_frames(animation, hm),
                    hm,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                let mut ai = attack_info(
                    idx,
                    "Masatsu Zetsugi: Akaushi Burst!",
                    tag::ELEMENTAL_ART,
                    Element::Geo,
                    T::SKILL[char_talent(sim, idx, 1)],
                );
                ai.strike_type = StrikeType::Blunt;
                ai.hitlag_halt_frames = 1.2;
                ai.hitlag_factor = 0.01;
                ai.is_deployable = true;
                let ap = sim.pat_circle_player_to_primary(3.5);
                sim.queue_attack(ai, ap, 14, 18, vec![skill_particle_cb(idx)]);
                sim.add_task(Box::new(move |sim| add_stacks(sim, idx, 1)), 18);
                sim.set_cd_with_delay(idx, Action::Skill, 600, 14);
                let mut fr = init_abil_slice(42);
                fr[CHARGE] = 28;
                fr[SKILL] = 28;
                fr[DASH] = 28;
                fr[JUMP] = 28;
                fr[SWAP] = 41;
                Ok(ActionInfo::abil(fr, 28, AnimState::Skill))
            }
            Action::Burst => {
                if params.get("prestack").copied().unwrap_or(0) != 0 {
                    add_stacks(sim, idx, 1);
                }
                let def = stats_total_def(&sim.snapshot_stats(idx));
                let atk = def * T::DEFCONV[char_talent(sim, idx, 2)];
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[ATK] = atk;
                    Some(st)
                });
                sim.add_stat_mod(idx, "itto-q", 795, true, ATK, true, amount, None);
                let atk_spd: StatFn = Box::new(|sim, _| {
                    if sim.anim_state != AnimState::NormalAttack {
                        return None;
                    }
                    let mut st = new_stats();
                    st[ATK_SPD] = 0.1;
                    Some(st)
                });
                sim.add_stat_mod(idx, "itto-q-atkspd", 795, true, ATK_SPD, false, atk_spd, None);
                if sim.chars[idx].cons >= 1 {
                    sim.add_task(Box::new(move |sim| add_stacks(sim, idx, 2)), 75);
                }
                if sim.chars[idx].cons >= 2 {
                    sim.add_task(
                        Box::new(move |sim| {
                            sim.add_energy(idx, "itto-c2", 6.0);
                            sim.reduce_action_cooldown(idx, Action::Burst, 90);
                        }),
                        9,
                    );
                }
                if sim.chars[idx].cons >= 4 {
                    sim.add_task(
                        Box::new(move |sim| {
                            add_team_stat(sim, idx, "itto-c4", 600, DEFP, 0.2, true);
                            add_team_stat(sim, idx, "itto-c4-atk", 600, ATKP, 0.2, true);
                        }),
                        795,
                    );
                }
                sim.set_cd(idx, Action::Burst, 1080);
                sim.consume_energy(idx, 1);
                let mut fr = init_abil_slice(91);
                fr[DASH] = 84;
                fr[JUMP] = 85;
                fr[SWAP] = 90;
                Ok(ActionInfo::abil(fr, 84, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
