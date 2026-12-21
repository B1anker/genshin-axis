use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::reaction::LUNAR_BLOOM_ENABLE_KEY;
use axis_core::sim::*;
use axis_data::talents::lauma as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct LaumaKit;

const ATTACK_HITMARKS: [i32; 3] = [14, 11, 16];
const ATTACK_BOX_W: [f64; 3] = [2.0, 2.0, 2.8];

const CHARGE_HITMARK: i32 = 73;
const CHARGE_RELEASE_FRAME: i32 = 67;
const DEER_TRANSFORM_FRAME: i32 = 49;
const DEER_STATUS_KEY: &str = "lauma-spirit-envoy";
const DEER_DUR: i32 = 600;

const SKILL_TICKS: i32 = 8;
const SKILL_FIRST_TICK_DELAY: i32 = 62;
const SKILL_PRESS_HITMARK: i32 = 16;
const FROSTGROVE_INTERVAL: i32 = 117;
const SKILL_HOLD_HITMARK: i32 = 45;
const SKILL_CONSUME_DEW: i32 = 29;
const FROSTGROVE_KEY: &str = "lauma-frostgrove-sanctuary";
const PARTICLE_ICD_KEY: &str = "lauma-frostgrove-sanctuary-particle-icd";
const MOON_SONG_ICD_KEY: &str = "moonsong-icd";

const PALE_HYMN_DUR: i32 = 900;
const PALE_HYMN_C6_KEY: &str = "lauma-pale-hymn-c6";
const PALE_HYMN_MOONSONG_KEY: &str = "lauma-pale-hymn-moonsong";
const PALE_HYMN_BURST_KEY: &str = "lauma-pale-hymn-burst";
const BURST_KEY: &str = "lauma-burst";
const BURST_DEER_FRAME: i32 = 115;
const PALE_HYMN_GAIN_FRAME: i32 = 96;

const LUNARBLOOM_BONUS_KEY: &str = "lauma-lunarbloom-bonus";
const A1_KEY: &str = "light-for-the-frosty-night";
const C1_KEY: &str = "lauma-c1";
const C1_ICD_KEY: &str = "lauma-c1-icd";
const C1_HITMARK: i32 = 5;
const C4_ICD_KEY: &str = "lauma-c4-icd";
const C6_SKILL_HIT_NAME: &str = "Frostgrove Sanctuary C6";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut a = [[0; FRAMES_LEN]; 3];
    a[0] = init_normal_cancel_slice(14, 29);
    a[0][Action::Charge as usize] = 17;
    a[0][Action::Walk as usize] = 26;
    a[1] = init_normal_cancel_slice(11, 33);
    a[1][Action::Charge as usize] = 19;
    a[1][Action::Walk as usize] = 28;
    a[2] = init_normal_cancel_slice(16, 38);
    a[2][Action::Charge as usize] = 33;
    a
};

static DEER_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(64);
    a[Action::Attack as usize] = 61;
    a[Action::Charge as usize] = 63;
    a[Action::Burst as usize] = 63;
    a[Action::Skill as usize] = 63;
    a[Action::Swap as usize] = DEER_TRANSFORM_FRAME;
    a[Action::Jump as usize] = DEER_TRANSFORM_FRAME;
    a
};

static CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(68);
    a[Action::Attack as usize] = CHARGE_RELEASE_FRAME;
    a[Action::Skill as usize] = CHARGE_RELEASE_FRAME;
    a[Action::Burst as usize] = CHARGE_RELEASE_FRAME;
    a[Action::Dash as usize] = CHARGE_RELEASE_FRAME;
    a[Action::Jump as usize] = CHARGE_RELEASE_FRAME;
    a[Action::Swap as usize] = CHARGE_RELEASE_FRAME;
    a
};

static SKILL_PRESS_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(42);
    a[Action::Attack as usize] = 38;
    a[Action::Charge as usize] = 38;
    a[Action::Burst as usize] = 38;
    a[Action::Dash as usize] = 37;
    a[Action::Jump as usize] = 38;
    a[Action::Walk as usize] = 38;
    a[Action::Swap as usize] = 36;
    a
};

static SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(64);
    a[Action::Attack as usize] = 57;
    a[Action::Charge as usize] = 57;
    a[Action::Burst as usize] = 58;
    a[Action::Jump as usize] = 57;
    a[Action::Walk as usize] = 58;
    a[Action::Swap as usize] = 56;
    a
};

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(115);
    a[Action::Attack as usize] = 111;
    a[Action::Charge as usize] = 110;
    a[Action::Skill as usize] = 110;
    a[Action::Dash as usize] = 111;
    a[Action::Walk as usize] = 111;
    a[Action::Swap as usize] = 109;
    a
};

fn pale_hymn_count(sim: &Sim, idx: usize) -> i32 {
    sim.ivar(idx, "ph_0") + sim.ivar(idx, "ph_1") + sim.ivar(idx, "ph_2")
}

fn consume_pale_hymn(sim: &mut Sim, idx: usize) {
    for k in ["ph_0", "ph_1", "ph_2"] {
        let v = sim.ivar(idx, k);
        if v > 0 {
            sim.set_var(idx, k, (v - 1) as f64);
            return;
        }
    }
}

fn set_pale_hymn(sim: &mut Sim, idx: usize, slot: usize, amount: i32, add: bool) {
    let (vk, sk, status_k) = match slot {
        0 => ("ph_0", "phs_0", PALE_HYMN_C6_KEY),
        1 => ("ph_1", "phs_1", PALE_HYMN_MOONSONG_KEY),
        _ => ("ph_2", "phs_2", PALE_HYMN_BURST_KEY),
    };
    let next = if add { sim.ivar(idx, vk) + amount } else { amount };
    sim.set_var(idx, vk, next as f64);
    let src = sim.f;
    sim.set_var(idx, sk, src as f64);
    sim.add_status(idx, status_k, PALE_HYMN_DUR, true);
    sim.queue_char_task(
        idx,
        Box::new(move |sim: &mut Sim| {
            if sim.ivar(idx, sk) == src {
                sim.set_var(idx, vk, 0.0);
            }
        }),
        PALE_HYMN_DUR,
    );
}

fn end_deer_state(sim: &mut Sim, idx: usize) {
    sim.delete_mod(idx, DEER_STATUS_KEY);
    let cdr = if sim.chars[idx].ascension >= 4 {
        1.0 - (sim.stat(idx, EM) * 0.0002).min(0.2)
    } else {
        1.0
    };
    let cd = (240.0 * cdr) as i32;
    if sim.debug {
        let exp = sim.f + cd;
        let eidx = sim.log_new("cooldown", idx as i32, "spirit envoy cooldown triggered");
        sim.log_w(eidx, "type", "charge");
        sim.log_w(eidx, "expiry", exp);
        sim.log_w(eidx, "original_cd", exp);
    }
    sim.add_task(
        Box::new(move |sim: &mut Sim| {
            sim.set_var(idx, "deer_ready", 1.0);
            if sim.debug {
                let eidx = sim.log_new("cooldown", idx as i32, "spirit envoy cooldown ready");
                sim.log_w(eidx, "type", "charge");
            }
        }),
        cd,
    );
}

fn deer_stamina_bleed(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "deer_src") != src {
        return;
    }
    let stam_mod = if sim.chars[idx].cons >= 1 { 0.6 } else { 1.0 };
    let cost = 25.0 / 60.0 * stam_mod;
    if sim.stam < cost {
        end_deer_state(sim, idx);
    }
    sim.stam = (sim.stam - cost).max(0.0);
    sim.last_stam_use = sim.f;
    sim.add_task(Box::new(move |sim| deer_stamina_bleed(sim, idx, src)), 1);
}

fn apply_skill_shred_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        let talent = char_talent(sim, idx, 1);
        let shred = T::SKILLRESSHRED[talent];
        sim.add_enemy_resist_mod(e, "lauma-skill-shred-dendro", Element::Dendro, -shred, 600, true);
        sim.add_enemy_resist_mod(e, "lauma-skill-shred-hydro", Element::Hydro, -shred, 600, true);
    }))
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 198, true);
        let count = if sim.rng.float64() < 0.3 { 2.0 } else { 1.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("lauma", count, Element::Dendro, delay);
    }))
}

fn c4_refund_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if sim.chars[idx].cons < 4 || sim.mod_active(idx, C4_ICD_KEY) {
            return;
        }
        sim.add_energy(idx, "lauma-c4", 5.0);
        sim.add_status(idx, C4_ICD_KEY, 300, true);
    }))
}

fn frostgrove_tick(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "skill_src") != src {
        return;
    }
    let talent = char_talent(sim, idx, 1);
    let em = sim.stat(idx, EM);
    let mut ai = AttackInfo::new(idx, "Frostgrove Sanctuary", tag::ELEMENTAL_ART_HOLD, Element::Dendro);
    ai.durability = 25.0;
    ai.mult = T::FROSTGROVESANCTUARYATK[talent];
    ai.flat_dmg = em * T::FROSTGROVESANCTUARYEM[talent];
    let pat = sim.pat_circle_on_player(None, 6.0);
    sim.queue_attack(
        ai,
        pat,
        0,
        0,
        vec![particle_cb(idx), apply_skill_shred_cb(idx), c4_refund_cb(idx)],
    );
    // C6
    if sim.chars[idx].cons >= 6 && sim.ivar(idx, "c6_count") < 8 {
        sim.add_var(idx, "c6_count", 1.0);
        let mut c6ai = AttackInfo::new(idx, C6_SKILL_HIT_NAME, tag::DIRECT_LUNAR_BLOOM, Element::Dendro);
        c6ai.use_em = true;
        c6ai.mult = 1.85;
        c6ai.ignore_def_percent = 1.0;
        let p = sim.pat_circle_on_player(None, 6.0);
        let cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
            set_pale_hymn(sim, idx, 0, 2, true);
        }));
        sim.queue_attack(c6ai, p, 16, 16, vec![cb]);
    }
}

fn add_moonsong(sim: &mut Sim, idx: usize, moonsong: i32) {
    if moonsong <= 0 {
        return;
    }
    if sim.mod_active(idx, BURST_KEY) && !sim.mod_active(idx, MOON_SONG_ICD_KEY) {
        set_pale_hymn(sim, idx, 1, moonsong * 6, false);
        let dur = sim.mod_duration(idx, BURST_KEY);
        sim.add_status(idx, MOON_SONG_ICD_KEY, dur, true);
        sim.set_var(idx, "moonsong", 0.0);
        sim.set_var(idx, "moonsong_src", -1.0);
        return;
    }
    sim.set_var(idx, "moonsong", moonsong as f64);
    let src = sim.f;
    sim.set_var(idx, "moonsong_src", src as f64);
    sim.queue_char_task(
        idx,
        Box::new(move |sim: &mut Sim| {
            if sim.ivar(idx, "moonsong_src") == src {
                sim.set_var(idx, "moonsong", 0.0);
            }
        }),
        900,
    );
}

impl CharacterKit for LaumaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "deer_ready", 1.0);
        sim.set_var(idx, "moonsong_src", -1.0);

        // Lunar-Bloom enable & base dmg
        sim.custom_flags.insert(LUNAR_BLOOM_ENABLE_KEY.to_string(), 1.0);
        sim.subscribe_enemy_hit(LUNARBLOOM_BONUS_KEY, move |sim, _e, atk| {
            if atk.info.attack_tag != tag::DIRECT_LUNAR_BLOOM {
                return;
            }
            let em = sim.stat(idx, EM);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "em", em, 1.0, 0.000175, 0.14);
        });

        let gleam = sim.get_moonsign_level() >= 2;
        if sim.chars[idx].ascension >= 1 {
            if gleam {
                let mut m = new_stats();
                m[CR] = 0.1;
                m[CD] = 0.2;
                for i in 0..sim.chars.len() {
                    let b = m;
                    sim.add_attack_mod(
                        i,
                        "lauma-a1-ascendant",
                        -1,
                        false,
                        Box::new(move |_, _, ai, _, _| {
                            if ai.attack_tag == tag::DIRECT_LUNAR_BLOOM { Some(b) } else { None }
                        }),
                    );
                }
            } else {
                sim.subscribe_enemy_hit("lauma-a1-reaction-dmg-buff", move |sim, _e, atk| {
                    if !sim.mod_active(idx, A1_KEY) {
                        return;
                    }
                    if matches!(atk.info.attack_tag, tag::BLOOM | tag::HYPERBLOOM | tag::BURGEON) {
                        atk.snapshot.stats[CR] += 0.15;
                        atk.snapshot.stats[CD] = 1.0;
                    }
                });
            }
        }

        if sim.chars[idx].ascension >= 4 {
            let mut m = new_stats();
            m[DMG_P] = (0.004 * sim.stat(idx, EM)).min(0.32);
            sim.add_attack_mod(
                idx,
                "lauma-a4",
                -1,
                false,
                Box::new(move |_, _, ai, _, _| {
                    if matches!(ai.attack_tag, tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD) {
                        Some(m)
                    } else {
                        None
                    }
                }),
            );
        }

        let cons = sim.chars[idx].cons;
        if cons >= 1 {
            sim.subscribe(EV_LUNAR_BLOOM, "lauma-c1", move |sim, _ev| {
                if !sim.mod_active(idx, C1_KEY) || sim.mod_active(idx, C1_ICD_KEY) {
                    return;
                }
                sim.add_status(idx, C1_ICD_KEY, 114, true);
                let heal_amt = 5.0 * sim.stat(idx, EM);
                sim.add_task(
                    Box::new(move |sim: &mut Sim| {
                        let active = sim.active;
                        let hb = sim.stat(idx, HEAL);
                        sim.heal(idx, active, "Lauma C1 (Heal)", heal_amt, hb);
                    }),
                    C1_HITMARK,
                );
            });
        }
        if cons >= 2 && gleam {
            for i in 0..sim.chars.len() {
                sim.add_react_bonus_mod(
                    i,
                    "lauma-c2-lunarbloom-buff",
                    -1,
                    false,
                    Box::new(|_, _, ai| if ai.attack_tag == tag::DIRECT_LUNAR_BLOOM { 0.4 } else { 0.0 }),
                );
            }
        }
        if cons >= 6 && gleam {
            sim.subscribe_enemy_hit("lauma-lunarbloom-bonus-c6", move |_sim, _e, atk| {
                if atk.info.attack_tag == tag::DIRECT_LUNAR_BLOOM {
                    atk.info.elevation += 0.25;
                }
            });
        }

        // Burst Pale Hymn buff
        sim.subscribe_enemy_hit("lauma-pale-hymn-buff", move |sim, _e, atk| {
            if pale_hymn_count(sim, idx) <= 0 {
                return;
            }
            let em = sim.stat(idx, EM);
            let talent = char_talent(sim, idx, 2);
            let c2 = sim.chars[idx].cons >= 2;
            match atk.info.attack_tag {
                tag::BOUNTIFUL_CORE | tag::BLOOM | tag::HYPERBLOOM | tag::BURGEON => {
                    atk.info.flat_dmg += em * T::BLOOMDMGINCREASE[talent];
                    if c2 {
                        atk.info.flat_dmg += em * 5.0;
                    }
                }
                tag::DIRECT_LUNAR_BLOOM => {
                    atk.info.flat_dmg += em * T::LUNARBLOOMDMGINCREASE[talent];
                    if c2 {
                        atk.info.flat_dmg += em * 4.0;
                    }
                }
                _ => return,
            }
            if atk.info.abil == C6_SKILL_HIT_NAME {
                return;
            }
            consume_pale_hymn(sim, idx);
        });

        // Deer state exit hooks
        sim.subscribe(EV_ACTION_EXEC, "lauma-exit-deer-state", move |sim, ev| {
            if !sim.mod_active(idx, DEER_STATUS_KEY) || sim.active != idx {
                return;
            }
            let act = match ev {
                Event::ActionExec { action, .. } => *action,
                _ => return,
            };
            if matches!(act, Action::Jump | Action::Walk) {
                return;
            }
            end_deer_state(sim, idx);
        });
        sim.subscribe(EV_CHARACTER_SWAP, "lauma-exit-deer-state-swap", move |sim, ev| {
            if !sim.mod_active(idx, DEER_STATUS_KEY) {
                return;
            }
            let prev = match ev {
                Event::CharacterSwap { prev, .. } => *prev,
                _ => return,
            };
            if prev == idx {
                end_deer_state(sim, idx);
            }
        });
        Ok(())
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge && sim.ivar(idx, "deer_ready") == 1 {
            return Some(0.0);
        }
        None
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
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Dendro);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                if sim.chars[idx].cons >= 6 && pale_hymn_count(sim, idx) > 0 {
                    ai.abil = "Normal C6 Pale Hymn".to_string();
                    ai.attack_tag = tag::DIRECT_LUNAR_BLOOM;
                    ai.durability = 0.0;
                    ai.mult = 1.5;
                    ai.ignore_def_percent = 1.0;
                    ai.use_em = true;
                    ai.icd_tag = icd_tag::NONE;
                    consume_pale_hymn(sim, idx);
                }
                let pat = pat_box_player_to_primary(sim, None, ATTACK_BOX_W[nc], 8.0);
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, pat, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                if sim.ivar(idx, "deer_ready") == 1 && !sim.mod_active(idx, DEER_STATUS_KEY) {
                    sim.set_var(idx, "deer_ready", 0.0);
                    let dur = DEER_DUR + if sim.chars[idx].cons >= 1 { 300 } else { 0 };
                    let src = sim.f;
                    sim.set_var(idx, "deer_src", src as f64);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim: &mut Sim| {
                            deer_stamina_bleed(sim, idx, src);
                            sim.add_status(idx, DEER_STATUS_KEY, dur, true);
                        }),
                        DEER_TRANSFORM_FRAME,
                    );
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim: &mut Sim| {
                            if sim.ivar(idx, "deer_src") == src {
                                end_deer_state(sim, idx);
                            }
                        }),
                        DEER_TRANSFORM_FRAME + dur,
                    );
                    return Ok(ActionInfo::abil(DEER_FRAMES, DEER_FRAMES[Action::Swap as usize], AnimState::ChargeAttack));
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Dendro);
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                let pat = pat_box_player_to_primary(sim, None, 2.8, 8.0);
                sim.queue_attack(ai, pat, CHARGE_FRAMES[INVALID], CHARGE_HITMARK, Vec::new());
                let frames = Frames::Dynamic(Rc::new(move |sim: &Sim, next: Action| {
                    if sim.ivar(idx, "deer_ready") == 1 && next == Action::Charge {
                        return CHARGE_RELEASE_FRAME;
                    }
                    CHARGE_FRAMES[next.index()]
                }));
                Ok(ActionInfo {
                    frames,
                    animation_length: CHARGE_FRAMES[INVALID],
                    can_queue_after: CHARGE_FRAMES[Action::Attack as usize],
                    state: AnimState::ChargeAttack,
                    queued: Vec::new(),
                    paused_char: None,
                    on_removed: None,
                })
            }
            Action::Dash => {
                if sim.mod_active(idx, DEER_STATUS_KEY) {
                    return Err("cannot use dash in lauma spirit envoy state".into());
                }
                Ok(ActionInfo::abil(init_abil_slice(24), 24, AnimState::Dash))
            }
            Action::Jump => {
                if sim.mod_active(idx, DEER_STATUS_KEY) {
                    return Err("jump in lauma spirit envoy state isn't implemented".into());
                }
                Ok(ActionInfo::abil(init_abil_slice(31), 31, AnimState::Jump))
            }
            Action::Skill => {
                sim.add_status(idx, C1_KEY, 1200, true);
                sim.add_status(idx, A1_KEY, 1200, true);
                if sim.chars[idx].cons >= 6 {
                    sim.delete_mod(idx, PALE_HYMN_C6_KEY);
                    sim.set_var(idx, "ph_0", 0.0);
                    sim.set_var(idx, "phs_0", 0.0);
                    sim.set_var(idx, "c6_count", 0.0);
                }
                sim.add_status(idx, FROSTGROVE_KEY, 900, true);
                let src = sim.f;
                sim.set_var(idx, "skill_src", src as f64);
                for i in 0..SKILL_TICKS {
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| frostgrove_tick(sim, idx, src)),
                        SKILL_FIRST_TICK_DELAY + FROSTGROVE_INTERVAL * i,
                    );
                }
                let hold = *params.get("hold").unwrap_or(&0);
                let talent = char_talent(sim, idx, 1);
                if hold == 0 {
                    let mut ai = AttackInfo::new(idx, "Hymn of Hunting (Press)", tag::ELEMENTAL_ART, Element::Dendro);
                    ai.durability = 25.0;
                    ai.mult = T::SKILLPRESS[talent];
                    let pat = sim.pat_circle_on_player(None, 6.0);
                    sim.queue_attack(ai, pat, SKILL_PRESS_HITMARK, SKILL_PRESS_HITMARK, vec![apply_skill_shred_cb(idx)]);
                    sim.set_cd_with_delay(idx, Action::Skill, 720, 13);
                    return Ok(ActionInfo::abil(
                        SKILL_PRESS_FRAMES,
                        SKILL_PRESS_FRAMES[Action::Swap as usize],
                        AnimState::Skill,
                    ));
                }
                if sim.dew() <= 0 {
                    return Err("lauma: Cannot use Skill Hold without Dew".into());
                }
                let mut ai = AttackInfo::new(idx, "Hymn of Eternal Rest (Hold)", tag::ELEMENTAL_ART_HOLD, Element::Dendro);
                ai.durability = 25.0;
                ai.mult = T::SKILLHOLD1[talent];
                let pat = sim.pat_circle_on_player(None, 6.0);
                sim.queue_attack(ai, pat, SKILL_HOLD_HITMARK, SKILL_HOLD_HITMARK, vec![apply_skill_shred_cb(idx)]);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim: &mut Sim| {
                        let dew_cnt = sim.dew().min(3);
                        sim.consume_dew(dew_cnt);
                        let mut lb = AttackInfo::new(
                            idx,
                            "Hymn of Eternal Rest (Hold) (Lunar-Bloom)",
                            tag::DIRECT_LUNAR_BLOOM,
                            Element::Dendro,
                        );
                        lb.use_em = true;
                        lb.ignore_def_percent = 1.0;
                        lb.mult = T::SKILLHOLD2[talent] * dew_cnt as f64;
                        add_moonsong(sim, idx, dew_cnt);
                        let p = sim.pat_circle_on_player(None, 6.0);
                        let d = SKILL_HOLD_HITMARK - SKILL_CONSUME_DEW;
                        sim.queue_attack(lb, p, d, d, vec![apply_skill_shred_cb(idx)]);
                    }),
                    SKILL_CONSUME_DEW,
                );
                sim.set_cd_with_delay(idx, Action::Skill, 720, 13);
                Ok(ActionInfo::abil(
                    SKILL_HOLD_FRAMES,
                    SKILL_HOLD_FRAMES[Action::Swap as usize],
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                sim.delete_mod(idx, BURST_KEY);
                sim.delete_mod(idx, MOON_SONG_ICD_KEY);
                sim.add_task(
                    Box::new(move |sim: &mut Sim| {
                        set_pale_hymn(sim, idx, 2, 18, false);
                        sim.add_status(idx, BURST_KEY, PALE_HYMN_DUR, true);
                        let ms = sim.ivar(idx, "moonsong");
                        if ms > 0 && !sim.mod_active(idx, MOON_SONG_ICD_KEY) {
                            set_pale_hymn(sim, idx, 1, ms * 6, false);
                            let dur = sim.mod_duration(idx, BURST_KEY);
                            sim.add_status(idx, MOON_SONG_ICD_KEY, dur, true);
                            sim.set_var(idx, "moonsong", 0.0);
                            sim.set_var(idx, "moonsong_src", -1.0);
                        }
                        if sim.chars[idx].cons >= 1 {
                            sim.add_status(idx, C1_KEY, 1200, true);
                        }
                    }),
                    PALE_HYMN_GAIN_FRAME,
                );
                sim.consume_energy(idx, 8);
                sim.set_cd(idx, Action::Burst, PALE_HYMN_DUR);
                let frames = Frames::Dynamic(Rc::new(move |sim: &Sim, next: Action| {
                    if sim.ivar(idx, "deer_ready") == 1 && next == Action::Charge {
                        return BURST_DEER_FRAME;
                    }
                    BURST_FRAMES[next.index()]
                }));
                Ok(ActionInfo {
                    frames,
                    animation_length: BURST_FRAMES[INVALID],
                    can_queue_after: BURST_FRAMES[Action::Swap as usize],
                    state: AnimState::Burst,
                    queued: Vec::new(),
                    paused_char: None,
                    on_removed: None,
                })
            }
            _ => make_ability(action),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
}
