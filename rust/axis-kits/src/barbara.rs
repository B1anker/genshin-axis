use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::mechanics;
use axis_core::sim::*;
use axis_data::talents::barbara as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct BarbaraKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(6, 23);
    t[0][ATTACK] = 15;
    t[0][CHARGE] = 18;
    t[1] = init_normal_cancel_slice(11, 28);
    t[1][ATTACK] = 21;
    t[1][CHARGE] = 24;
    t[2] = init_normal_cancel_slice(12, 30);
    t[2][ATTACK] = 22;
    t[2][CHARGE] = 28;
    t[3] = init_normal_cancel_slice(32, 60);
    t[3][DASH] = 2;
    t[3][JUMP] = 3;
    t[3][SWAP] = 2;
    t[3][WALK] = 57;
    t
};
const ATTACK_HITMARKS: [i32; 4] = [6, 11, 12, 32];
const ATTACK_RADIUS: [f64; 4] = [1.0, 1.0, 1.0, 2.0];

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(89);
    t[DASH] = 56;
    t[JUMP] = 56;
    t[SWAP] = 55;
    t[SKILL] = 88;
    t[BURST] = 87;
    t[CHARGE] = 88;
    t
};
const CHARGE_HITMARK: i32 = 55;

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(55);
    t[WALK] = 54;
    t[DASH] = 4;
    t[JUMP] = 5;
    t[SWAP] = 53;
    t[SKILL] = 54;
    t[ATTACK] = 54;
    t[CHARGE] = 54;
    t
};
const SKILL_HITMARKS: [i32; 2] = [42, 78];
const SKILL_DURATION: i32 = 15 * 60 + 1;
const SKILL_KEY: &str = "barbara-e";
const SKILL_CD_START: i32 = 3;

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(195);
    t[ATTACK] = 141;
    t[CHARGE] = 140;
    t[SKILL] = 141;
    t[DASH] = 160;
    t[JUMP] = 160;
    t
};

const DASH_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(21);
    t[SWAP] = 20;
    t[SKILL] = 2;
    t[BURST] = 1;
    t[CHARGE] = 20;
    t
};

// A1: 12% stamina consumption reduction while the Melody Loop is up.
fn a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.add_stam_percent_mod("barb-a1-stam", SKILL_DURATION, Box::new(|_a| (-0.12, false)));
}

// A4: each Elemental Orb/Particle gained by the active character extends the
// Melody Loop by 1s, up to 5s.
fn setup_a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    sim.subscribe(EV_PARTICLE_RECEIVED, "barbara-a4", move |sim, _ev| {
        if sim.core_status_duration(SKILL_KEY) == 0 {
            return;
        }
        if sim.ivar(idx, "barbara-a4-extend") == 5 {
            return;
        }
        sim.add_var(idx, "barbara-a4-extend", 1.0);
        sim.extend_core_status(SKILL_KEY, 60);
    });
}

// C1: regenerates 1 energy every 10s.
fn c1(sim: &mut Sim, idx: usize, delay: i32) {
    sim.add_task(
        Box::new(move |sim| {
            sim.add_energy(idx, "barbara-c1", 1.0);
            c1(sim, idx, 0);
        }),
        delay + 10 * 60,
    );
}

// C6: when someone other than Barbara takes HP drain, revive them at 1 HP
// (once every 15min).
fn setup_c6(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    sim.subscribe(EV_PLAYER_HP_DRAIN, "barbara-c6", move |sim, ev| {
        let Event::PlayerHpDrain { amount, .. } = ev else {
            return;
        };
        if *amount <= 0.0 {
            return;
        }
        if sim.active == idx {
            return;
        }
        let f = sim.f;
        let icd = sim.ivar(idx, "barbara-c6-icd");
        if f < icd && icd != 0 {
            return;
        }
        let active = sim.active;
        if sim.chars[active].hp_ratio <= 0.0 {
            sim.chars[active].hp_ratio = 1.0 / sim.char_max_hp(active);
        }
        sim.set_var(idx, "barbara-c6-icd", (f + 60 * 60 * 15) as f64);
    });
}

// C2: party members other than Barbara get 15% Hydro DMG bonus for the Melody Loop duration.
fn c2(sim: &mut Sim, idx: usize) {
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[HYDRO_P] = 0.15;
            Some(st)
        });
        sim.add_stat_mod(ci, "barbara-c2", SKILL_DURATION, false, NO_STAT, false, amount, None);
    }
}

fn skill_chain_active(sim: &Sim, idx: usize, skill_init_f: i32) -> bool {
    if sim.ivar(idx, "barbara-skill-init") != skill_init_f {
        return false;
    }
    sim.core_status_duration(SKILL_KEY) > 0
}

// Self tick: heal the active character every 5s. Go also applies a hydro
// self-infusion (wet) to the player, which the prototype has no way to represent.
fn self_tick(sim: &mut Sim, idx: usize, skill_init_f: i32, heal: f64, hpplus: f64) {
    if !skill_chain_active(sim, idx, skill_init_f) {
        return;
    }
    let active = sim.active;
    sim.heal(idx, active, "Melody Loop (Tick)", heal, hpplus);
    sim.add_task(
        Box::new(move |sim| self_tick(sim, idx, skill_init_f, heal, hpplus)),
        5 * 60,
    );
}

// Melody Loop tick: 0 damage hydro hit on nearby enemies (hitlag only).
fn melody_tick(sim: &mut Sim, idx: usize, skill_init_f: i32, ai: AttackInfo) {
    if !skill_chain_active(sim, idx, skill_init_f) {
        return;
    }
    let ap = sim.pat_circle_on_player(None, 1.0);
    sim.queue_attack(ai.clone(), ap, -1, 0, Vec::new());
    sim.add_task(
        Box::new(move |sim| melody_tick(sim, idx, skill_init_f, ai)),
        (1.5 * 60.0) as i32,
    );
}

impl CharacterKit for BarbaraKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        setup_a4(sim, idx);
        setup_c6(sim, idx);
        if sim.chars[idx].cons >= 1 {
            c1(sim, idx, 1);
        }
        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

    // Charging right after the last normal attack of the string is invalid
    // (N4 resets the counter).
    fn next_queue_item_valid(
        &self,
        sim: &Sim,
        _idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Option<Result<(), String>> {
        if action == Action::Charge
            && sim.last_action.kind == Action::Attack
            && sim.active_char().normal_counter == 0
        {
            return Some(Err("invalid charge action".to_string()));
        }
        None
    }

    fn dash(&mut self, sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
        // same CD + stamina handling as the default dash (girl body: length 20)
        mechanics::apply_dash_cd(sim, idx);
        let p = params.clone();
        sim.add_task(
            Box::new(move |sim: &mut Sim| {
                let req = sim.abil_stam_cost(idx, Action::Dash, &p);
                sim.use_stam(req, Action::Dash);
            }),
            19,
        );
        Ok(ActionInfo::abil(DASH_FRAMES, DASH_FRAMES[BURST], AnimState::Dash))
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
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Hydro);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];
                let ap = sim.pat_circle_player_to_primary(ATTACK_RADIUS[n]);
                let healed = Rc::new(Cell::new(false));
                let heal_cb: AttackCallback = Rc::new(RefCell::new({
                    let healed = healed.clone();
                    move |sim: &mut Sim, cb: &AttackCB| {
                        if !cb.target_is_enemy || healed.get() {
                            return;
                        }
                        if sim.core_status_duration(SKILL_KEY) > 0 {
                            healed.set(true);
                            let talent = char_talent(sim, idx, 1);
                            let src = T::PROCHPP[talent] * sim.char_max_hp(idx) + T::PROCHP[talent];
                            let bonus = sim.stat(idx, HEAL);
                            sim.heal_all(idx, "Melody Loop (Normal Attack)", src, bonus);
                        }
                    }
                }));
                sim.queue_attack(ai, ap, ATTACK_HITMARKS[n], ATTACK_HITMARKS[n], vec![heal_cb]);
                let atk_spd = sim.stat(idx, ATK_SPD);
                let info = ActionInfo {
                    frames: Frames::Normal { table: &ATTACK_FRAMES, row: n, atk_spd },
                    animation_length: ATTACK_FRAMES[n][INVALID],
                    can_queue_after: ATTACK_FRAMES[n][DASH],
                    state: AnimState::NormalAttack,
                    queued: Vec::new(),
                    on_removed: None,
                    paused_char: None,
                };
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Hydro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];

                let healed = Rc::new(Cell::new(false));
                let heal_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || healed.get() {
                        return;
                    }
                    if sim.core_status_duration(SKILL_KEY) > 0 {
                        healed.set(true);
                        let talent = char_talent(sim, idx, 1);
                        let src =
                            4.0 * (T::PROCHPP[talent] * sim.char_max_hp(idx) + T::PROCHP[talent]);
                        let bonus = sim.stat(idx, HEAL);
                        sim.heal_all(idx, "Melody Loop (Charged Attack)", src, bonus);
                    }
                }));
                let mut cbs = vec![heal_cb];
                if sim.chars[idx].cons >= 4 {
                    let count = Rc::new(Cell::new(0));
                    cbs.push(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                        if !cb.target_is_enemy {
                            return;
                        }
                        if sim.core_status_duration(SKILL_KEY) > 0 && count.get() < 5 {
                            sim.add_energy(idx, "barbara-c4", 1.0);
                            count.set(count.get() + 1);
                        }
                    })));
                }

                // skip CA windup if we're in NA animation
                let windup = if matches!(sim.anim_state, AnimState::NormalAttack) { 14 } else { 0 };
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 5.0)), 3.0);
                sim.queue_attack(ai, ap, CHARGE_HITMARK - windup, CHARGE_HITMARK - windup, cbs);
                Ok(ActionInfo::abil_offset(
                    CHARGE_FRAMES,
                    -windup,
                    CHARGE_HITMARK - windup,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                // restart a4 counter
                sim.set_var(idx, "barbara-a4-extend", 0.0);
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    "Let the Show Begin♪ (Droplet)",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];

                // 2 droplets
                let ap = sim.pat_circle_on_player(None, 3.0);
                for hitmark in SKILL_HITMARKS {
                    sim.queue_attack(ai.clone(), ap.clone(), 5, hitmark, Vec::new());
                }

                let skill_init_f = sim.f;
                sim.set_var(idx, "barbara-skill-init", skill_init_f as f64);

                let stats = sim.snapshot_stats(idx);
                let hpplus = stats[HEAL];
                let heal = T::SKILLHP[talent] + T::SKILLHPP[talent] * sim.char_max_hp(idx);

                let mut melody = ai.clone();
                melody.abil = "Let the Show Begin♪ (Melody Loop)".to_string();
                melody.attack_tag = tag::NONE;
                melody.mult = 0.0;
                melody.hitlag_factor = 0.05;
                melody.hitlag_halt_frames = 0.05 * 60.0;
                melody.can_be_defense_halted = true;
                melody.is_deployable = true;

                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_core_status(SKILL_KEY, SKILL_DURATION);
                        a1(sim, idx);
                        self_tick(sim, idx, skill_init_f, heal, hpplus);
                        melody_tick(sim, idx, skill_init_f, melody);
                    }),
                    SKILL_CD_START,
                );

                if sim.chars[idx].cons >= 2 {
                    c2(sim, idx);
                    sim.set_cd_with_delay(idx, Action::Skill, (32.0 * 60.0 * 0.85) as i32, SKILL_CD_START);
                } else {
                    sim.set_cd_with_delay(idx, Action::Skill, 32 * 60, SKILL_CD_START);
                }

                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let stats = sim.snapshot_stats(idx);
                sim.add_task(
                    Box::new(move |sim| {
                        let src = T::BURSTHP[talent] + T::BURSTHPP[talent] * sim.char_max_hp(idx);
                        sim.heal_all(idx, "Shining Miracle♪", src, stats[HEAL]);
                    }),
                    77,
                );
                sim.consume_energy(idx, 6);
                sim.set_cd_with_delay(idx, Action::Burst, 20 * 60, 1);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[CHARGE], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
