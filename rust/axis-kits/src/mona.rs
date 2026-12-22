use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::mona as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct MonaKit;

const BUBBLE_KEY: &str = "mona-bubble";
const OMEN_KEY: &str = "omen-debuff";
const PARTICLE_ICD_KEY: &str = "mona-particle-icd";
const C6_KEY: &str = "mona-c6";
const C2_ICD_KEY: &str = "mona-c2-icd";
const C2_HEXEREI_POST_BURST_CA_KEY: &str = "mona-c2-hexerei-post-burst-ca";
const C4_KEY: &str = "mona-c4";
const ASTRAL_GLOW_KEY: &str = "mona-astral-glow";
const ASTRAL_GLOW_ICD_KEY: &str = "mona-astral-glow-icd";
const OMEN_REFRESH_ICD_KEY: &str = "mona-omen-refresh-icd";
const OMEN_REFRESH_CAP: i32 = 4;

/// Go `Player.GetHexereiCount`: party members whose Hexerei mode is on.
fn hexerei_count(sim: &Sim) -> usize {
    (0..sim.chars.len())
        .filter(|&i| crate::hexerei_enabled(&sim.chars[i].key, &sim.chars[i].params))
        .count()
}

fn is_hexerei(sim: &Sim, idx: usize) -> bool {
    crate::hexerei_enabled(&sim.chars[idx].key, &sim.chars[idx].params)
}

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(11, 29);
    t[0][ATTACK] = 18;
    t[1] = init_normal_cancel_slice(14, 30);
    t[1][ATTACK] = 23;
    t[2] = init_normal_cancel_slice(25, 54);
    t[2][ATTACK] = 39;
    t[3] = init_normal_cancel_slice(27, 67);
    t
};
const ATTACK_HITMARKS: [i32; 4] = [11, 14, 25, 27];
const ATTACK_RADIUS: [f64; 4] = [1.0, 1.0, 1.0, 2.0];

const CHARGE_HITMARK: i32 = 66;
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(113);
    t[CHARGE] = 105;
    t[SKILL] = 92;
    t[BURST] = 68;
    t[DASH] = 72;
    t[JUMP] = 64;
    t[SWAP] = 54;
    t
};

const SKILL_HITMARKS: [i32; 2] = [86, 101];
const SKILL_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(50);
    t[0][CHARGE] = 46;
    t[0][BURST] = 28;
    t[0][DASH] = 36;
    t[0][JUMP] = 28;
    t[0][SWAP] = 43;
    t[1] = init_abil_slice(80);
    t[1][CHARGE] = 76;
    t[1][BURST] = 58;
    t[1][DASH] = 66;
    t[1][JUMP] = 59;
    t[1][SWAP] = 73;
    t
};

const DASH_HITMARK: i32 = 20;
const DASH_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(500);
    t[ATTACK] = 42;
    t[CHARGE] = 36;
    t[SKILL] = 35;
    t[BURST] = 21;
    t[DASH] = 30;
    t[SWAP] = 34;
    t
};

const BURST_HITMARK: i32 = 107;
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(127);
    t[ATTACK] = 121;
    t[CHARGE] = 118;
    t[SKILL] = 115;
    t[DASH] = 115;
    t[JUMP] = 104;
    t
};

// A1: after 2s of Illusory Torrent, create a Phantom near opponents and explode it after 2s.
fn a1_check(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    // do nothing if not Mona
    if sim.active != idx {
        return;
    }
    // do nothing if we aren't dashing anymore
    if sim.anim_state != AnimState::Dash {
        return;
    }
    let pat = sim.pat_circle_on_player(None, 15.0);
    let enemies = sim.enemies_within_area(&pat);
    if !enemies.is_empty() {
        // the phantom explodes around the player's position when it fires
        sim.add_task(
            Box::new(move |sim| {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    "Mirror Reflection of Doom (A1 Explode)",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = 0.5 * T::SKILL[talent];
                let ap = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, ap, 0, 0, Vec::new());
            }),
            120,
        );
    }
    // check again in 2s while still dashing
    sim.add_task(Box::new(move |sim| a1_check(sim, idx)), 120);
}

// A4: Hydro DMG Bonus increased by 20% of ER, refreshed every second.
fn a4_tick(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    if !sim.mod_active(idx, "mona-a4") {
        let amount: StatFn = Box::new(move |sim, ci| {
            let mut st = new_stats();
            st[HYDRO_P] = 0.2 * sim.non_extra_stat(ci, ER);
            Some(st)
        });
        sim.add_stat_mod(idx, "mona-a4", -1, false, HYDRO_P, true, amount, None);
    }
    sim.queue_char_task(idx, Box::new(move |sim| a4_tick(sim, idx)), 60);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 1 * 60, false);
        let mut count = 3.0;
        if sim.rng.float64() < 0.33 {
            count = 4.0;
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("mona", count, Element::Hydro, delay);
    }))
}

// C6: resets the stack buff when a charged attack hits.
fn c6_ca_reset_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.chars[idx].cons < 6 {
            return;
        }
        if !sim.mod_active(idx, C6_KEY) {
            return;
        }
        sim.delete_mod(idx, C6_KEY);
        sim.set_var(idx, "mona-c6-stacks", 0.0);
    }))
}

fn target_in_omen_or_bubble(sim: &Sim, target_key: i32) -> bool {
    let e = (target_key - 1).max(0) as usize;
    sim.enemy_status_is_active(e, BUBBLE_KEY) || sim.enemy_status_is_active(e, OMEN_KEY)
}

// bubble bursts when hit by an attack (or when the break attack fires)
fn trigger_bubble_burst(sim: &mut Sim, idx: usize, e: usize) {
    // remove bubble status and add omen debuff
    sim.enemy_delete_status(e, BUBBLE_KEY);
    let talent = char_talent(sim, idx, 2);
    let dur = (T::OMENDURATION[talent] * 60.0) as i32;
    sim.enemy_add_status(e, OMEN_KEY, dur, true);
    if is_hexerei(sim, idx) {
        sim.enemies[e].tags.insert(OMEN_KEY.to_string(), OMEN_REFRESH_CAP);
    }
    let mut ai = AttackInfo::new(idx, "Illusory Bubble (Explosion)", tag::ELEMENTAL_BURST, Element::Hydro);
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 50.0;
    ai.mult = T::EXPLOSION[talent];
    let key = sim.enemies[e].key;
    sim.queue_attack(ai, AttackPattern::single_target(key), 1, 1, Vec::new());
}

// Go `triggerOmenRefresh`: Mona's own Normal/Charged hits extend the Omen
// debuff by 2s, up to `omenRefreshCap` times (0.5s ICD per target).
fn trigger_omen_refresh(sim: &mut Sim, idx: usize, e: usize) {
    if !is_hexerei(sim, idx) {
        return;
    }
    if hexerei_count(sim) < 2 {
        return;
    }
    if !sim.enemy_status_is_active(e, OMEN_KEY) {
        return;
    }
    let count = sim.enemies[e].tags.get(OMEN_KEY).copied().unwrap_or(0);
    if count <= 0 {
        return;
    }
    if sim.enemy_status_is_active(e, OMEN_REFRESH_ICD_KEY) {
        return;
    }
    sim.enemies[e].tags.insert(OMEN_KEY.to_string(), count - 1);
    sim.enemy_add_status(e, OMEN_REFRESH_ICD_KEY, 30, true); // 0.5s ICD
    let omen_exp = sim.enemy_status_expiry(e, OMEN_KEY);
    let new_dur = omen_exp - sim.f + 2 * 60;
    sim.enemy_add_status(e, OMEN_KEY, new_dur, true);
}

fn burst_hook(sim: &mut Sim, idx: usize) {
    sim.subscribe(EV_ENEMY_DAMAGE, "mona-bubble-check", move |sim, ev| {
        let Event::EnemyDamage { enemy, actor, attack_tag, no_impulse, .. } = ev else {
            return;
        };
        let e = *enemy;
        if *actor == idx && (*attack_tag == tag::NORMAL || *attack_tag == tag::EXTRA) {
            trigger_omen_refresh(sim, idx, e);
        }
        if !sim.enemy_status_is_active(e, BUBBLE_KEY) {
            return;
        }
        // always break if it's due to time up
        if *attack_tag == tag::MONA_BUBBLE_BREAK {
            trigger_bubble_burst(sim, idx, e);
            return;
        }
        // dont break if no impulse
        if *no_impulse {
            return;
        }
        // otherwise break on damage
        trigger_bubble_burst(sim, idx, e);
    });
}

/// Go `hexInit`: while Astral Glow stacks are held, other party members get a
/// +5%/stack react bonus on Vaporize (which consumes all stacks).
fn mona_hex_init(sim: &mut Sim, idx: usize) {
    if !is_hexerei(sim, idx) {
        return;
    }
    if hexerei_count(sim) < 2 {
        return;
    }
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let amount: ReactFn = Box::new(move |sim, _c, info| {
            if !info.trace_preview && info.amped && info.amp_type == reaction_type::VAPORIZE {
                return 0.05 * sim.ivar(idx, "mona-astral-glow-stacks") as f64;
            }
            0.0
        });
        sim.add_react_bonus_mod(ci, "mona-hexerei-astral-glow-vaporize", -1, false, amount);
    }
}

/// Go `astralGlowGainCB`: Mona's Charged Attack hits gain an Astral Glow stack
/// (0.1s ICD, max 3); stacks expire 8s after the last gain.
fn astral_glow_gain_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if !is_hexerei(sim, idx) {
            return;
        }
        if hexerei_count(sim) < 2 {
            return;
        }
        if sim.mod_active(idx, ASTRAL_GLOW_ICD_KEY) {
            return;
        }
        sim.add_status(idx, ASTRAL_GLOW_ICD_KEY, 6, false); // 0.1s ICD
        let stacks = sim.ivar(idx, "mona-astral-glow-stacks");
        if stacks < 3 {
            sim.set_var(idx, "mona-astral-glow-stacks", (stacks + 1) as f64);
        }
        let src = sim.f;
        sim.set_var(idx, "mona-astral-glow-src", src as f64);
        sim.queue_char_task(idx, Box::new(move |sim| remove_astral_glow_stack(sim, idx, src)), 60 * 8);
        sim.add_status(idx, ASTRAL_GLOW_KEY, 8 * 60, true);
    }))
}

fn remove_astral_glow_stack(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "mona-astral-glow-src") != src {
        return;
    }
    if sim.ivar(idx, "mona-astral-glow-stacks") == 0 {
        return;
    }
    sim.set_var(idx, "mona-astral-glow-stacks", 0.0);
}

/// Go `c2HexereiCB`: Charged Attack hits give the whole party +80 EM for 12s.
fn c2_hexerei_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 {
            return;
        }
        if !is_hexerei(sim, idx) {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        for ci in 0..sim.chars.len() {
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[EM] = 80.0;
                Some(st)
            });
            sim.add_stat_mod(ci, "mona-hexerei-c2-em", 12 * 60, true, EM, false, amount, None);
        }
    }))
}

// everyone gains a dmg bonus against targets with bubble or omen
fn burst_damage_bonus(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 2);
    let bonus = T::DMGBONUS[talent];
    for ci in 0..sim.chars.len() {
        let amount: AttackFn = Box::new(move |sim, _ci, _info, target_key, is_enemy| {
            if !is_enemy || !target_in_omen_or_bubble(sim, target_key) {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = bonus;
            Some(st)
        });
        sim.add_attack_mod(ci, "mona-omen", -1, false, amount);
    }
}

fn c1_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    sim.subscribe(EV_ENEMY_DAMAGE, "mona-c1-check", move |sim, ev| {
        let Event::EnemyDamage { enemy, actor, .. } = ev else {
            return;
        };
        let e = *enemy;
        if !sim.enemy_status_is_active(e, OMEN_KEY) {
            return;
        }
        let actor = *actor;
        // delay by 1 so the triggering attack itself is not boosted
        sim.add_task(
            Box::new(move |sim| {
                let amount: ReactFn = Box::new(move |sim, ci, info| {
                    let mut m = 0.15;
                    // After Hex: off-field triggers boost the bonus to 160%.
                    if is_hexerei(sim, idx) && sim.active != ci {
                        m *= 1.6;
                    }
                    match info.attack_tag {
                        // Hydro Swirl / Electro-Charged / Lunar-Charged / Lunar-Crystallize
                        tag::SWIRL_HYDRO
                        | tag::EC_DAMAGE
                        | tag::REACTION_LUNAR_CHARGE
                        | tag::DIRECT_LUNAR_CHARGED
                        | tag::REACTION_LUNAR_CRYSTALLIZE
                        | tag::DIRECT_LUNAR_CRYSTALLIZE => m,
                        // Vaporize
                        _ if info.amped && info.amp_type == reaction_type::VAPORIZE => m,
                        _ => 0.0,
                    }
                });
                sim.add_react_bonus_mod(actor, "mona-c1", 8 * 60, true, amount);
            }),
            1,
        );
    });
}

fn c2_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    sim.subscribe(EV_ENEMY_DAMAGE, "mona-c2-followup", move |sim, ev| {
        let Event::EnemyDamage { enemy, actor, attack_tag, .. } = ev else {
            return;
        };
        if *actor != idx {
            return;
        }
        if *attack_tag != tag::NORMAL {
            return;
        }
        // After Hex: for 5s after the burst the followup CA is guaranteed.
        if !sim.mod_active(idx, C2_HEXEREI_POST_BURST_CA_KEY) && sim.rng.float64() > 0.2 {
            return;
        }
        if sim.mod_active(idx, C2_ICD_KEY) {
            return;
        }
        sim.delete_mod(idx, C2_HEXEREI_POST_BURST_CA_KEY);
        sim.add_status(idx, C2_ICD_KEY, 5 * 60, true);
        let trg = *enemy;
        do_ca(sim, idx, trg, 53);
    });
}

fn c4_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    for ci in 0..sim.chars.len() {
        let hex = is_hexerei(sim, idx) && crate::hexerei_enabled(&sim.chars[ci].key, &sim.chars[ci].params);
        let amount: AttackFn = Box::new(move |sim, _ci, _info, target_key, is_enemy| {
            if !is_enemy || !target_in_omen_or_bubble(sim, target_key) {
                return None;
            }
            let mut st = new_stats();
            st[CR] = 0.15;
            // After Hex: Hexerei party members also get +15% CD.
            if hex {
                st[CD] = 0.15;
            }
            Some(st)
        });
        sim.add_attack_mod(ci, C4_KEY, -1, false, amount);
    }
    // workaround for giving lunarcharge and lunarcrystallize the 15% CR (and
    // 15% CD for Hexerei attackers) on the shared contribution
    sim.subscribe_special_contrib("mona-c4-lunar-reaction", move |sim, enemy, ae| {
        if !sim.enemy_status_is_active(enemy, BUBBLE_KEY) && !sim.enemy_status_is_active(enemy, OMEN_KEY) {
            return;
        }
        ae.snapshot.stats[CR] += 0.15;
        let actor = ae.info.actor_index;
        if is_hexerei(sim, idx) && crate::hexerei_enabled(&sim.chars[actor].key, &sim.chars[actor].params) {
            ae.snapshot.stats[CD] += 0.15;
        }
    });
}

fn c6_ticker(sim: &mut Sim, idx: usize, src: i32) {
    // cancel the task if the src was changed
    if sim.ivar(idx, "mona-c6-src") != src {
        return;
    }
    // ticker keeps ticking when mona is off field, but it just doesn't add stacks
    let is_dashing = sim.active == idx && sim.anim_state == AnimState::Dash;
    let nearby_omen = sim.var(idx, "mona-c6-nearby-omen") != 0.0;
    if !is_dashing && !nearby_omen {
        sim.set_var(idx, "mona-c6-src", -1.0);
        return;
    }
    if !sim.mod_active(idx, C6_KEY) {
        sim.set_var(idx, "mona-c6-stacks", 0.0);
    }
    // queue up another check in 1s
    sim.queue_char_task(idx, Box::new(move |sim| c6_ticker(sim, idx, src)), 60);
    if sim.active != idx {
        return;
    }
    let stacks = (sim.ivar(idx, "mona-c6-stacks") + 1).min(3);
    sim.set_var(idx, "mona-c6-stacks", stacks as f64);
    let amount: AttackFn = Box::new(move |sim, ci, info, _tk, _is| {
        if info.attack_tag != tag::EXTRA {
            return None;
        }
        let stacks = sim.ivar(ci, "mona-c6-stacks");
        if stacks == 0 {
            return None;
        }
        let mut st = new_stats();
        st[DMG_P] = 0.60 * stacks as f64;
        Some(st)
    });
    sim.add_attack_mod(idx, C6_KEY, 8 * 60, true, amount);
}

fn c6_start_ticker(sim: &mut Sim, idx: usize) {
    if sim.ivar(idx, "mona-c6-src") >= 0 {
        return;
    }
    let src = sim.f;
    sim.set_var(idx, "mona-c6-src", src as f64);
    sim.queue_char_task(idx, Box::new(move |sim| c6_ticker(sim, idx, src)), 59);
}

/// Go `c6NearbyOmenTicker` (Hexerei C6): every 0.3s check for enemies with
/// Omen/Bubble nearby; while any are present the C6 stack ticker keeps running
/// even if Mona is not dashing.
fn c6_nearby_omen_ticker(sim: &mut Sim, idx: usize) {
    sim.queue_char_task(idx, Box::new(move |sim| c6_nearby_omen_ticker(sim, idx)), 18);
    let pat = sim.pat_circle_on_player(None, 15.0);
    let mut nearby = false;
    for e in sim.enemies_within_area(&pat) {
        if sim.enemy_status_is_active(e, OMEN_KEY) || sim.enemy_status_is_active(e, BUBBLE_KEY) {
            nearby = true;
            break;
        }
    }
    if nearby {
        sim.set_var(idx, "mona-c6-nearby-omen", 1.0);
        c6_start_ticker(sim, idx);
        return;
    }
    sim.set_var(idx, "mona-c6-nearby-omen", 0.0);
    if sim.active != idx || sim.anim_state != AnimState::Dash {
        // cancel c6 ticker when both conditions are false
        sim.set_var(idx, "mona-c6-src", -1.0);
    }
}

/// Go `c6HexInit`: while Hexerei C6 is on, Mona's Charged Attacks on Omen/Bubble
/// targets deal double damage.
fn c6_hex_ca_hook(sim: &Sim, idx: usize, atk: &mut AttackInfo, e: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    if !is_hexerei(sim, idx) {
        return;
    }
    if atk.attack_tag != tag::EXTRA {
        return;
    }
    if !sim.enemy_status_is_active(e, OMEN_KEY) && !sim.enemy_status_is_active(e, BUBBLE_KEY) {
        return;
    }
    atk.mult *= 2.0;
}

fn do_ca(sim: &mut Sim, idx: usize, target: usize, delay: i32) {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Hydro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::CHARGE[talent];
    let e = &sim.enemies[target];
    let dir = calc_direction(sim.player_pos, e.pos);
    let ap = AttackPattern::new_circle(e.pos, 3.0, dir, 360.0);
    sim.queue_attack(
        ai,
        ap,
        delay,
        delay,
        vec![c6_ca_reset_cb(idx), astral_glow_gain_cb(idx), c2_hexerei_cb(idx)],
    );
}

fn dash_length(body: &str) -> i32 {
    match body {
        "BODY_BOY" | "BODY_LOLI" => 21,
        "BODY_MALE" => 19,
        "BODY_LADY" => 22,
        _ => 20,
    }
}

impl CharacterKit for MonaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        burst_hook(sim, idx);
        burst_damage_bonus(sim, idx);
        sim.queue_char_task(idx, Box::new(move |sim| a4_tick(sim, idx)), 0);
        c1_init(sim, idx);
        c2_init(sim, idx);
        c4_init(sim, idx);
        if sim.chars[idx].cons >= 6 {
            sim.set_var(idx, "mona-c6-src", -1.0);
        }
        Ok(())
    }

    fn next_queue_item_valid(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Option<Result<(), String>> {
        // you can't do the CA after the N4 resets into idle
        if action == Action::Charge
            && sim.last_action.kind == Action::Attack
            && sim.chars[idx].normal_counter == 0
        {
            return Some(Err("invalid charge action".to_string()));
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("astral-glow") => Some(Ok(0.0)),
            Some("c6-stacks") => {
                if !sim.mod_active(idx, C6_KEY) {
                    Some(Ok(0.0))
                } else {
                    Some(Ok(sim.ivar(idx, "mona-c6-stacks") as f64))
                }
            }
            _ => None,
        }
    }

    // Mona's dash is the alternate sprint: no dash cooldown, applies a 0-damage Hydro hit.
    fn dash(&mut self, sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
        let f = params.get("f").copied().unwrap_or(0);
        // no dmg attack at end of dash
        let mut ai = AttackInfo::new(idx, "Dash", tag::NONE, Element::Hydro);
        ai.icd_tag = icd_tag::DASH;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.1)), 2.0);
        sim.queue_attack(ai, ap, DASH_HITMARK + f, DASH_HITMARK + f, Vec::new());

        // A1
        sim.add_task(Box::new(move |sim| a1_check(sim, idx)), 120);

        // C6
        if sim.chars[idx].cons >= 6 {
            c6_start_ticker(sim, idx);
        }

        // handle stamina usage, avoid the default dash implementation since we don't want the CD
        let p = params.clone();
        let length = dash_length(&sim.chars[idx].body);
        sim.add_task(
            Box::new(move |sim| {
                let req = sim.abil_stam_cost(idx, Action::Dash, &p);
                sim.use_stam(req, Action::Dash);
            }),
            length - 1,
        );

        let mut fr = DASH_FRAMES;
        for v in fr.iter_mut() {
            *v += f;
        }
        Ok(ActionInfo::abil(fr, DASH_HITMARK + f, AnimState::Dash))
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
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Hydro);
                ai.icd_tag = icd_tag::MONA_WATER_DAMAGE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];
                let ap = sim.pat_circle_player_to_primary(ATTACK_RADIUS[n]);
                let hm = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, ap, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                // add windup if we're in idle or swap only
                let windup = match sim.anim_state {
                    AnimState::Idle | AnimState::Swap => 0,
                    _ => 14,
                };
                let primary = sim.primary_enemy_idx();
                do_ca(sim, idx, primary, CHARGE_HITMARK - windup);
                let mut fr = CHARGE_FRAMES;
                for v in fr.iter_mut() {
                    *v -= windup;
                }
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::ChargeAttack))
            }
            Action::Skill => {
                let hold = if params.get("hold").copied().unwrap_or(0) != 0 { 1 } else { 0 };
                let talent = char_talent(sim, idx, 1);
                // DoT ticks 4 times
                let mut ai = AttackInfo::new(idx, "Mirror Reflection of Doom (Tick)", tag::ELEMENTAL_ART, Element::Hydro);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILLDOT[talent];
                let snap = snap_for(sim, idx, &mut ai);
                let ap = sim.pat_circle_on_player(None, 5.0);
                // tick every 1s
                let mut i = SKILL_HITMARKS[hold];
                while i < 300 {
                    sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), i, Vec::new());
                    i += 59;
                }

                // Explosion
                let mut ai_explode = AttackInfo::new(
                    idx,
                    "Mirror Reflection of Doom (Explode)",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                );
                ai_explode.icd_tag = icd_tag::NONE;
                ai_explode.icd_group = icd_group::DEFAULT;
                ai_explode.strike_type = StrikeType::Default;
                ai_explode.durability = 25.0;
                ai_explode.mult = T::SKILL[talent];
                sim.queue_attack(ai_explode, ap, 0, SKILL_HITMARKS[hold] + 243, vec![particle_cb(idx)]);

                sim.set_cd_with_delay(idx, Action::Skill, 12 * 60, 24);
                let fr = SKILL_FRAMES[hold];
                Ok(ActionInfo::abil(fr, fr[BURST], AnimState::Skill))
            }
            Action::Burst => {
                // bubble deals 0 dmg hydro app; when the bubble status disappears trigger omen dmg
                let mut ai = AttackInfo::new(idx, "Illusory Bubble (Initial)", tag::NONE, Element::Hydro);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = 0.0;
                let bubble_cb = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy {
                        return;
                    }
                    // bubble is applied to each target on a per target basis; lasts 8s if not popped
                    let e = (cb.target_key - 1).max(0) as usize;
                    sim.enemy_add_status(e, BUBBLE_KEY, 481, true);
                }));
                let ap = sim.pat_circle_on_player(None, 10.0);
                sim.queue_attack(ai, ap.clone(), -1, BURST_HITMARK, vec![bubble_cb]);

                // queue a 0 damage attack to break the bubble after 8s if not broken yet
                let mut ai_break = AttackInfo::new(
                    idx,
                    "Illusory Bubble (Break)",
                    tag::MONA_BUBBLE_BREAK,
                    Element::Physical,
                );
                ai_break.icd_tag = icd_tag::NONE;
                ai_break.icd_group = icd_group::DEFAULT;
                ai_break.strike_type = StrikeType::Default;
                ai_break.durability = 0.0;
                ai_break.mult = 0.0;
                sim.queue_attack(ai_break, ap, -1, BURST_HITMARK + 480, Vec::new());

                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 5);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[JUMP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
