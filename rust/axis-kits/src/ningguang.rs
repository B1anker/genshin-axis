use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::ningguang as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct NingguangKit;

const SCREEN_KIND: i32 = 3;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(15, 61);
    t[0][CHARGE] = 42;
    t[0][WALK] = 44;
    t[1] = init_normal_cancel_slice(5, 56);
    t[1][CHARGE] = 40;
    t[1][WALK] = 41;
    t[2] = init_normal_cancel_slice(13, 66);
    t[2][CHARGE] = 40;
    t[2][WALK] = 42;
    t
};
const ATTACK_HITMARKS: [i32; 3] = [29, 19, 27];

const CHARGE_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_abil_slice(52);
    t[0][ATTACK] = 46;
    t[0][CHARGE] = 47;
    t[0][SKILL] = 48;
    t[0][BURST] = 47;
    t[0][DASH] = 32;
    t[0][JUMP] = 32;
    t[0][SWAP] = 46;
    t[1] = init_abil_slice(74);
    t[1][ATTACK] = 68;
    t[1][CHARGE] = 69;
    t[1][SKILL] = 72;
    t[1][BURST] = 69;
    t[1][DASH] = 54;
    t[1][JUMP] = 54;
    t[1][SWAP] = 67;
    t[2] = init_abil_slice(82);
    t[2][ATTACK] = 76;
    t[2][CHARGE] = 76;
    t[2][SKILL] = 77;
    t[2][BURST] = 77;
    t[2][DASH] = 61;
    t[2][JUMP] = 62;
    t[2][SWAP] = 76;
    t
};
const CHARGE_HITMARKS: [i32; 3] = [35, 58, 66];
const CHARGE_JADE_HITMARKS: [i32; 3] = [45, 66, 74];
const CHARGE_C6_HITMARKS: [i32; 3] = [40, 58, 67];

const SKILL_HITMARK: i32 = 17;
const BURST_HITMARKS: [i32; 6] = [62, 97, 106, 110, 116, 124];

fn attack_type_name(t: i32) -> &'static str {
    match t {
        0 => "Left",
        1 => "Right",
        _ => "Twirl",
    }
}

fn attack_options(prev: i32) -> [i32; 2] {
    match prev {
        0 => [1, 2],
        1 => [0, 2],
        _ => [0, 1],
    }
}

fn jade_gain_cb(idx: usize, done: Rc<Cell<bool>>) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if sim.active != idx {
            return;
        }
        if done.get() {
            return;
        }
        let count = sim.ivar(idx, "jade_count");
        if count != 7 {
            let mut c = count + 1;
            if c > 3 {
                c = 3;
            }
            sim.set_var(idx, "jade_count", c as f64);
        }
        done.set(true);
    }))
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, "ningguang-particle-icd") {
            return;
        }
        sim.add_status(idx, "ningguang-particle-icd", 6 * 60, true);
        let mut count = 3.0;
        if sim.rng.float64() < 0.33 {
            count = 4.0;
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("ningguang", count, Element::Geo, delay);
    }))
}

fn screen_alive(sim: &Sim, idx: usize) -> bool {
    let src = sim.ivar(idx, "screen_src");
    sim.gadgets
        .iter()
        .any(|g| g.kind == SCREEN_KIND && g.owner == idx && g.src == src && g.alive)
}

fn c2_on_destruct(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    let f = sim.f;
    if sim.var(idx, "c2reset") <= (f - 360) as f64 && sim.cooldown(idx, Action::Skill) > 0 {
        sim.set_var(idx, "c2reset", f as f64);
        sim.reset_action_cooldown(idx, Action::Skill);
    }
}

// Destroys the active Jade Screen (construct OnDestruct -> C2 reset). Returns false if none active.
fn destroy_screen(sim: &mut Sim, idx: usize) -> bool {
    if !screen_alive(sim, idx) {
        return false;
    }
    let src = sim.ivar(idx, "screen_src");
    for g in sim.gadgets.iter_mut() {
        if g.kind == SCREEN_KIND && g.owner == idx && g.src == src && g.alive {
            g.alive = false;
            break;
        }
    }
    sim.set_var(idx, "screen_src", -1.0);
    c2_on_destruct(sim, idx);
    true
}

impl CharacterKit for NingguangKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "prev_attack", 0.0);
        sim.set_var(idx, "jade_count", 0.0);
        sim.set_var(idx, "screen_src", -1.0);
        sim.set_var(idx, "c2reset", -9999.0);
        sim.subscribe(EV_CHARACTER_SWAP, "ningguang-exit", move |sim, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx {
                    sim.set_var(idx, "jade_count", 0.0);
                }
            }
        });
        if sim.chars[idx].ascension >= 4 {
            // Go hooks OnDash, which this core does not emit (dash is not executable yet).
            sim.subscribe(EV_ACTION_EXEC, "ningguang-a4", move |sim, ev| {
                let action = match ev {
                    Event::ActionExec { action, .. } => *action,
                    _ => return,
                };
                if action != Action::Dash {
                    return;
                }
                if !screen_alive(sim, idx) {
                    return;
                }
                let active = sim.active;
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[GEO_P] = 0.12;
                    Some(st)
                });
                sim.add_stat_mod(active, "ning-screen", 600, true, GEO_P, false, amount, None);
            });
        }
        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("jadeCount") => Some(Ok(sim.ivar(idx, "jade_count") as f64)),
            Some("prevAttack") => Some(Ok(sim.ivar(idx, "prev_attack") as f64)),
            _ => None,
        }
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge {
            if sim.chars[idx].ascension >= 1 && sim.ivar(idx, "jade_count") > 0 {
                return Some(0.0);
            }
            return Some(50.0);
        }
        None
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
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let travel = *params.get("travel").unwrap_or(&10);
                let r = if sim.chars[idx].cons >= 1 { 3.5 } else { 0.5 };
                let prev = sim.ivar(idx, "prev_attack");
                let mut next = attack_options(prev)[sim.rng.intn(2) as usize];
                if sim.anim_state == AnimState::Dash {
                    next = 0;
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Normal ({})", attack_type_name(next)),
                    tag::NORMAL,
                    Element::Geo,
                );
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 45.0;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[talent];
                let ap = sim.pat_circle_player_to_primary(r);
                let done = Rc::new(Cell::new(false));
                let hm = ATTACK_HITMARKS[next as usize];
                for _ in 0..2 {
                    sim.queue_attack(
                        ai.clone(),
                        ap.clone(),
                        hm,
                        hm + travel,
                        vec![jade_gain_cb(idx, done.clone())],
                    );
                }
                sim.set_var(idx, "prev_attack", next as f64);
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, next as usize, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let travel = *params.get("travel").unwrap_or(&10);
                let prev = sim.ivar(idx, "prev_attack");
                // Go consumes the RNG roll even when normal-attack state overrides the type.
                let mut ct = attack_options(prev)[sim.rng.intn(2) as usize];
                if sim.anim_state == AnimState::NormalAttack {
                    ct = if prev == 1 { 1 } else { 0 };
                }
                let windup = if sim.anim_state == AnimState::NormalAttack
                    || sim.anim_state == AnimState::ChargeAttack
                {
                    15
                } else {
                    0
                };
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Charge ({})", attack_type_name(ct)),
                    tag::EXTRA,
                    Element::Geo,
                );
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 45.0;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                let hm = CHARGE_HITMARKS[ct as usize];
                let ap = sim.pat_circle_player_to_primary(1.5);
                sim.queue_attack(ai, ap, hm - windup, hm - windup + travel, Vec::new());

                let mut ai_gem = AttackInfo::new(
                    idx,
                    &format!("Charge Gem ({})", attack_type_name(ct)),
                    tag::EXTRA,
                    Element::Geo,
                );
                ai_gem.icd_tag = icd_tag::EXTRA_ATTACK;
                ai_gem.icd_group = icd_group::DEFAULT;
                ai_gem.strike_type = StrikeType::Blunt;
                ai_gem.poise_dmg = 30.0;
                ai_gem.durability = 50.0;
                ai_gem.mult = T::JADE[talent];
                ai_gem.can_be_defense_halted = true;
                ai_gem.is_deployable = true;
                let jades = sim.ivar(idx, "jade_count");
                let jade_hitmarks = if jades == 7 {
                    &CHARGE_C6_HITMARKS
                } else {
                    &CHARGE_JADE_HITMARKS
                };
                let jhm = jade_hitmarks[ct as usize];
                let jade_ap = sim.pat_circle_player_to_primary(0.5);
                for _ in 0..jades.max(0) {
                    sim.queue_attack(
                        ai_gem.clone(),
                        jade_ap.clone(),
                        jhm - windup,
                        jhm - windup + travel,
                        Vec::new(),
                    );
                }
                sim.set_var(idx, "jade_count", 0.0);

                let mut fr = CHARGE_FRAMES[ct as usize];
                for f in fr.iter_mut() {
                    *f -= windup;
                }
                let can_queue = *fr.iter().min().unwrap();
                Ok(ActionInfo::abil(fr, can_queue, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let ai = {
                    let mut ai = AttackInfo::new(idx, "Jade Screen", tag::ELEMENTAL_ART, Element::Geo);
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 133.2;
                    ai.durability = 25.0;
                    ai.mult = T::SKILL[talent];
                    ai.hitlag_halt_frames = 0.05 * 60.0;
                    ai.hitlag_factor = 0.05;
                    ai.can_be_defense_halted = true;
                    ai.is_deployable = true;
                    ai
                };
                let screen_dir = sim.player_dir;
                let screen_pos = calc_offset_point(sim.player_pos, Point::new(0.0, 3.0), screen_dir);
                let screen_src = sim.f;
                let ap = AttackPattern::new_circle(screen_pos, 5.0, default_direction(), 360.0);
                let task_ai = ai.clone();
                let task_ap = ap.clone();
                sim.add_task(
                    Box::new(move |sim| {
                        let mut ai = task_ai;
                        let snap = snap_for(sim, idx, &mut ai);
                        for g in sim.gadgets.iter_mut() {
                            if g.kind == SCREEN_KIND && g.owner == idx && g.src == screen_src {
                                g.snapshot = snap.clone();
                            }
                        }
                        sim.queue_attack_with_snap(ai, snap, task_ap, 0, vec![particle_cb(idx)]);
                    }),
                    SKILL_HITMARK,
                );
                sim.set_cd(idx, Action::Skill, 720);

                // replacing an existing screen runs its OnDestruct (C2); skill snapshot persists across casts
                let prev_snap = sim
                    .gadgets
                    .iter()
                    .rev()
                    .find(|g| g.kind == SCREEN_KIND && g.owner == idx)
                    .map(|g| g.snapshot.clone())
                    .unwrap_or_else(Snapshot::empty);
                if screen_alive(sim, idx) {
                    destroy_screen(sim, idx);
                }
                for g in sim.gadgets.iter_mut() {
                    if g.kind == SCREEN_KIND && g.owner == idx && g.alive {
                        g.alive = false;
                    }
                }
                sim.set_var(idx, "screen_src", screen_src as f64);
                let g = Gadget {
                    key: 0,
                    owner: idx,
                    pos: screen_pos,
                    radius: 5.0,
                    direction: screen_dir,
                    alive: true,
                    duration: 1800,
                    timer: 0,
                    src: screen_src,
                    info: ai,
                    snapshot: prev_snap,
                    guoba_flame_range: 0.0,
                    callbacks: Vec::new(),
                    kind: SCREEN_KIND,
                    core_actor: idx,
                    core_src: screen_src,
                    char_src: screen_src,
                    ele: Element::Geo,
                    earliest_pickup: 0,
                    shield_hp: 0.0,
            shield_em_bonus: 0.0,
                on_hit: None,
                on_tick: None,
                    typ: 0,
                    think_interval: 0,
                    since_last_think: 0,
                    on_think: None,
                    on_kill: None,
                    on_expiry: None,
                    stellar: None,
                    bountiful: false,
                    proxy: None,
                };
                sim.add_gadget(g);
                sim.add_task(
                    Box::new(move |sim| {
                        if sim.ivar(idx, "screen_src") == screen_src {
                            sim.set_var(idx, "screen_src", -1.0);
                            c2_on_destruct(sim, idx);
                        }
                    }),
                    1800,
                );

                if params.get("noscreen").map(|v| *v != 0).unwrap_or(false) {
                    sim.add_task(Box::new(move |sim| { destroy_screen(sim, idx); }), 1);
                }

                let mut fr = init_abil_slice(62);
                fr[DASH] = 28;
                fr[JUMP] = 29;
                fr[WALK] = 53;
                fr[SWAP] = 60;
                Ok(ActionInfo::abil(fr, 28, AnimState::Skill))
            }
            Action::Burst => {
                let travel = *params.get("travel").unwrap_or(&0);
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Starshatter", tag::ELEMENTAL_BURST, Element::Geo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 30.0;
                ai.durability = 50.0;
                ai.mult = T::BURST[talent];
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                let ap = sim.pat_circle_player_to_primary(0.5);

                let jade = *params.get("jade").unwrap_or(&6);
                for i in 0..jade.max(0).min(BURST_HITMARKS.len() as i32) {
                    sim.queue_attack(
                        ai.clone(),
                        ap.clone(),
                        0,
                        BURST_HITMARKS[i as usize] + travel,
                        Vec::new(),
                    );
                }

                let src = sim.ivar(idx, "screen_src");
                let screen_snap = sim
                    .gadgets
                    .iter()
                    .rev()
                    .find(|g| g.kind == SCREEN_KIND && g.owner == idx && g.src == src && g.alive)
                    .map(|g| g.snapshot.clone());
                if let Some(snap) = screen_snap {
                    destroy_screen(sim, idx);
                    let screen = *params.get("screen").unwrap_or(&6);
                    let mut ai_screen = ai.clone();
                    ai_screen.abil = "Starshatter (Jade Screen Gems)".to_string();
                    for _ in 0..screen.max(0) {
                        sim.queue_attack_with_snap(
                            ai_screen.clone(),
                            snap.clone(),
                            ap.clone(),
                            BURST_HITMARKS[BURST_HITMARKS.len() - 1] + 30 + travel,
                            Vec::new(),
                        );
                    }
                }

                if sim.chars[idx].cons >= 6 {
                    sim.set_var(idx, "jade_count", 7.0);
                }
                sim.consume_energy(idx, 3);
                sim.set_cd(idx, Action::Burst, 720);
                let mut fr = init_abil_slice(127);
                fr[DASH] = 99;
                fr[JUMP] = 100;
                fr[WALK] = 99;
                fr[SWAP] = 98;
                Ok(ActionInfo::abil(fr, 98, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
