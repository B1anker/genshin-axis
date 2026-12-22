// Candace C0 port.
// Approximations/omissions:
// - The temporary skill shield is a typed core shield (shield_type::CANDACE_SKILL)
//   lasting until the skill hitmark.
// - A1 (instant hold charge when hit) is not implemented in Go either.
// - C2/C6 are out of scope for C0.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::candace as T;
use axis_gcsl::attr::*;

use super::particle_cb;
use crate::common::*;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(11, 32);
    t[0][ATTACK] = 20;
    t[1] = init_normal_cancel_slice(16, 33);
    t[2] = init_normal_cancel_slice(39, 48);
    t[2][CHARGE] = 43;
    t[3] = init_normal_cancel_slice(43, 69);
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[11], &[16], &[16, 39], &[43]];
const ATTACK_HITLAG: [&[f64]; 4] = [&[0.03], &[0.03], &[0.0, 0.03], &[0.04]];
const ATTACK_DEFHALT: [&[bool]; 4] = [&[true], &[true], &[false, true], &[true]];
const ATTACK_STRIKE: [&[StrikeType]; 4] = [
    &[StrikeType::Slash],
    &[StrikeType::Blunt],
    &[StrikeType::Slash, StrikeType::Slash],
    &[StrikeType::Spear],
];
const ATTACK_POISE: [f64; 4] = [60.08, 59.76, 38.08, 94.8];
const ATTACK_OFFSETS: [f64; 4] = [-0.3, -0.1, 0.3, -0.1];
const ATTACK_FAN: [f64; 4] = [360.0, 360.0, 270.0, 360.0];

const BURST_KEY: &str = "candace-q";

fn burst_infuse_fn(sim: &mut Sim, idx: usize, char_idx: usize, src: i32) {
    if sim.ivar(idx, "candace_burst_src") != src {
        return;
    }
    if sim.active != char_idx {
        return;
    }
    if !sim.mod_active(idx, BURST_KEY) {
        return;
    }
    let wc = sim.chars[char_idx].weapon_class;
    if matches!(wc, WeaponClass::Claymore | WeaponClass::Spear | WeaponClass::Sword) {
        sim.infusions[char_idx] = Some(Infusion {
            key: "candace-q-infuse".to_string(),
            ele: Element::Hydro,
            tags: vec![tag::NORMAL, tag::EXTRA, tag::PLUNGE],
            expiry: (sim.f + 60) as f64,
            ignore_override: false,
});
    }
    sim.queue_char_task(
        idx,
        Box::new(move |sim| burst_infuse_fn(sim, idx, char_idx, src)),
        30,
    );
}

// The shared core does not extend infusions on hitlag; mirror Go's
// Player.ApplyHitlag -> ExtendInfusion for attacks that can trigger hitlag.
fn extend_infusion_cb(idx: usize, halt: f64, factor: f64, can_def: bool) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        if sim.active != idx || !sim.flags.enable_hitlag {
            return;
        }
        let mut dur = halt;
        if sim.flags.def_halt && can_def {
            dur += 3.6;
        }
        if dur <= 0.0 {
            return;
        }
        done.set(true);
        if let Some(inf) = &mut sim.infusions[idx] {
            if inf.expiry != -1.0 && !(inf.expiry < sim.f as f64) {
                inf.expiry += dur * (1.0 - factor);
            }
        }
    }))
}

pub fn init(sim: &mut Sim, idx: usize) {
    let n = sim.chars.len();
    // Sacred Rite: Wagtail's Tide normal-attack DMG bonus (all party members).
    for ci in 0..n {
        let amount: AttackFn = Box::new(move |sim, _actor, ai, _key, _is_enemy| {
            if !sim.mod_active(idx, BURST_KEY) {
                return None;
            }
            if ai.attack_tag != tag::NORMAL {
                return None;
            }
            if matches!(ai.element, Element::Physical | Element::NoElement) {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = 0.2;
            Some(st)
        });
        sim.add_attack_mod(ci, "candace-q-dmg", -1, false, amount);
    }
    if sim.chars[idx].ascension >= 4 {
        // A4: elemental normal attacks while the burst is active gain 0.5% DMG
        // per 1,000 Max HP.
        for ci in 0..n {
            let amount: AttackFn = Box::new(move |sim, _actor, ai, _key, _is_enemy| {
                if !sim.mod_active(idx, BURST_KEY) {
                    return None;
                }
                if ai.attack_tag != tag::NORMAL {
                    return None;
                }
                if matches!(ai.element, Element::Physical | Element::NoElement) {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 0.005 * sim.char_max_hp(idx) / 1000.0;
                Some(st)
            });
            sim.add_attack_mod(ci, "candace-a4", -1, false, amount);
        }
    }
    sim.subscribe(EV_CHARACTER_SWAP, "candace-q-swap", move |sim, ev| {
        let next = match ev {
            Event::CharacterSwap { next, .. } => *next,
            _ => return,
        };
        if !sim.mod_active(idx, BURST_KEY) {
            return;
        }
        let src = sim.ivar(idx, "candace_burst_src");
        burst_infuse_fn(sim, idx, next, src);
        let wave = sim.ivar(idx, "candace_wave_count");
        if wave > 2 {
            return;
        }
        let talent = char_talent(sim, idx, 2);
        let mut ai = AttackInfo::new(
            idx,
            "Sacred Rite: Wagtail's Tide (Wave)",
            tag::ELEMENTAL_BURST,
            Element::Hydro,
        );
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = 0.0;
        ai.flat_dmg = T::BURSTWAVEDMG[talent] * sim.char_max_hp(idx);
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = true;
        let ap = sim.pat_circle_on_player(None, 3.5);
        sim.queue_attack(ai, ap, 1, 1, Vec::new());
        sim.set_var(idx, "candace_wave_count", (wave + 1) as f64);
    });
}

fn normal(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    for (i, &hm) in ATTACK_HITMARKS[n].iter().enumerate() {
        let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = ATTACK_STRIKE[n][i];
        ai.poise_dmg = ATTACK_POISE[n];
        ai.durability = 25.0;
        ai.mult = T::ATTACK[n][i][talent];
        ai.hitlag_factor = 0.01;
        ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
        ai.can_be_defense_halted = ATTACK_DEFHALT[n][i];
        let off = Point::new(0.0, ATTACK_OFFSETS[n]);
        let ap = if n == 1 || n == 3 {
            let h = if n == 1 { 3.0 } else { 7.0 };
            sim.pat_box_on_player(Some(off), 2.2, h)
        } else {
            sim.pat_circle_fan_on_player(Some(off), 2.5, ATTACK_FAN[n])
        };
        let cb = extend_infusion_cb(
            idx,
            ai.hitlag_halt_frames,
            ai.hitlag_factor,
            ai.can_be_defense_halted,
        );
        sim.queue_attack(ai, ap, hm, hm, vec![cb]);
    }
    let last = *ATTACK_HITMARKS[n].last().unwrap();
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
    advance_normal(sim, idx);
    Ok(info)
}

fn charge(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
    ai.icd_tag = icd_tag::EXTRA_ATTACK;
    ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
    ai.strike_type = StrikeType::Spear;
    ai.durability = 25.0;
    ai.mult = T::CHARGE[talent];
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;
    ai.is_deployable = true;
    let ei = sim.primary_enemy_idx();
    let ap = sim.pat_circle_on_enemy(ei, 0.8);
    sim.queue_attack(ai, ap, 0, 25, Vec::new());
    let mut fr = init_abil_slice(53);
    fr[SKILL] = 52;
    fr[BURST] = 52;
    fr[DASH] = 29;
    fr[JUMP] = 28;
    fr[SWAP] = 51;
    Ok(ActionInfo::abil(fr, 28, AnimState::ChargeAttack))
}

fn skill(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let mut charge_level = (*params.get("hold").unwrap_or(&0)).min(1) as usize;
    let mut windup = 0;
    if *params.get("perfect").unwrap_or(&0) != 0 {
        charge_level = 1;
        windup = 55;
    }
    let talent = char_talent(sim, idx, 1);
    let abil = if charge_level == 0 {
        "Sacred Rite: Heron's Sanctum"
    } else {
        "Sacred Rite: Heron's Sanctum (Charged)"
    };
    let mut ai = AttackInfo::new(idx, abil, tag::ELEMENTAL_ART, Element::Hydro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.durability = 25.0;
    ai.mult = 0.0;
    ai.flat_dmg = T::SKILLDMG[charge_level][talent] * sim.char_max_hp(idx);
    ai.poise_dmg = if charge_level == 0 { 150.0 } else { 300.0 };
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = 0.05 * 60.0;
    ai.can_be_defense_halted = true;
    let hitmark = [16, 91][charge_level] - windup;
    let ap = if charge_level == 0 {
        sim.pat_box_on_player(Some(Point::new(0.0, -0.1)), 3.0, 4.5)
    } else {
        sim.pat_circle_on_player(Some(Point::new(0.0, 0.3)), 4.0)
    };
    let particles = if charge_level == 0 { 2.0 } else { 3.0 };
    let cbs: Vec<AttackCallback> = vec![
        particle_cb(
            "candace",
            Element::Hydro,
            "candace-particle-icd",
            30,
            true,
            particles,
            0.0,
            0.0,
        ),
        extend_infusion_cb(idx, ai.hitlag_halt_frames, ai.hitlag_factor, true),
    ];
    sim.queue_attack(ai, ap, hitmark, hitmark, cbs);
    let shield_hp = T::SKILLSHIELDPCT[talent] * sim.char_max_hp(idx) + T::SKILLSHIELDFLAT[talent];
    sim.add_typed_shield(Shield {
        key: "candace-shield".to_string(),
        target: idx as i32,
        owner: idx,
        typ: shield_type::CANDACE_SKILL,
        hp: shield_hp,
        expiry: sim.f + hitmark,
        ele: Element::Hydro,
    });
    let mut cd = [360, 540][charge_level];
    if sim.chars[idx].cons >= 4 {
        cd = 360;
    }
    sim.set_cd_with_delay(idx, Action::Skill, cd, [14, 89][charge_level]);
    let base = if charge_level == 0 {
        let mut f = init_abil_slice(26);
        f[BURST] = 25;
        f[SWAP] = 25;
        f
    } else {
        let mut f = init_abil_slice(113);
        f[ATTACK] = 112;
        f[BURST] = 112;
        f[JUMP] = 111;
        f[SWAP] = 110;
        f
    };
    let mut fr = base;
    if windup != 0 {
        for v in fr.iter_mut() {
            *v -= windup;
        }
    }
    Ok(ActionInfo {
        frames: Frames::Abil(fr),
        animation_length: base[INVALID],
        can_queue_after: base[SWAP],
        state: AnimState::Skill,
        queued: Vec::new(),
        paused_char: None,
    })
}

fn burst(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "Sacred Rite: Wagtail's Tide (Initial)",
        tag::ELEMENTAL_BURST,
        Element::Hydro,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = 0.0;
    ai.flat_dmg = T::BURSTDMG[talent] * sim.char_max_hp(idx);
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;
    let ap = sim.pat_circle_on_player(None, 3.5);
    sim.queue_attack(ai, ap, 33, 33, Vec::new());
    let duration = if sim.chars[idx].cons >= 1 { 720 } else { 540 };
    let src = sim.f;
    sim.set_var(idx, "candace_burst_src", src as f64);
    sim.set_var(idx, "candace_wave_count", 0.0);
    sim.add_task(
        Box::new(move |sim| {
            sim.add_status(idx, BURST_KEY, duration, true);
            burst_infuse_fn(sim, idx, idx, src);
        }),
        33,
    );
    sim.consume_energy(idx, 4);
    sim.set_cd(idx, Action::Burst, 900);
    let mut fr = init_abil_slice(51);
    fr[ATTACK] = 50;
    fr[DASH] = 50;
    fr[JUMP] = 50;
    fr[SWAP] = 49;
    Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => normal(sim, idx),
        Action::Charge => charge(sim, idx),
        Action::Skill => skill(sim, idx, params),
        Action::Burst => burst(sim, idx),
        other => make_ability(other),
    }
}
