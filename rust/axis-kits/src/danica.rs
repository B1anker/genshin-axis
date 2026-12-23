use std::cell::Cell;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_core::stellar::{POLESTAR_FIELD_KEY, STELLAR_CONDUCT_ENABLE_KEY};
use axis_data::talents::danica as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct DanicaKit;

const ATTACK_HITMARKS: [i32; 4] = [27, 24, 19, 41];
const ATTACK_POISE: [f64; 4] = [105.8, 98.1, 115.34, 151.68];
const ATTACK_HITLAG: [f64; 4] = [0.10, 0.10, 0.09, 0.15];
const ATTACK_OFFSETS: [f64; 4] = [1.0, 1.0, 1.0, -1.0];
const ATTACK_BOX_W: [f64; 4] = [2.0, 2.0, 2.0, 2.0];
const ATTACK_BOX_H: [f64; 4] = [0.0, 0.0, 0.0, 3.0];
/// Storm Anchor contact frames and NA-to-NA cancels.
const ANCHOR_FIRST: [i32; 4] = [17, 19, 15, 40];
const ANCHOR_NEXT_NORMAL: [i32; 4] = [32, 37, 42, 106];
const N3_GAP: i32 = 13;

const SKILL_HITMARK: i32 = 22;
const SKILL_ENTRY_HITMARK: i32 = 42;
const WILL_MAX: f64 = 100.0;

const BURST_HITMARKS: [i32; 5] = [102, 102 + 11, 102 + 11 + 14, 102 + 11 + 14 + 15, 102 + 11 + 14 + 15 + 26];
const BURST_DEFEND_MARKS: [i32; 5] = [102, 109, 117, 132, 168];
const BURST_DURA: [f64; 5] = [25.0, 0.0, 25.0, 0.0, 25.0];
const BURST_HIT_HALT: [f64; 5] = [0.03, 0.02, 0.02, 0.03, 0.06];
const BUFF_DELAY: i32 = 106;

const MAID_NONE: i32 = 0;
const MAID_DEFEND: i32 = 1;
const MAID_COMBAT: i32 = 2;

const SKILL_KEY: &str = "danica-skill";
const SKILL_ICD_KEY: &str = "danica-skill-icd";
const SKILL_EXCITE_ICD_KEY: &str = "danica-skill-excite-icd";
const PARTICLE_ICD_KEY: &str = "danica-particle-icd";
const MAID_DEFEND_KEY: &str = "danica-maid-defend";
const MAID_COMBAT_KEY: &str = "danica-maid-combat";
const ENTRY_SKILL_CD_KEY: &str = "danica-entry-skill-cd";
const PURGE_NAME: &str = "Will to Purge (Stellar-Conduct)";
const C2_ORDER_KEY: &str = "danica-c2-order";
const C4_COOLDOWN_KEY: &str = "danica-c4-cd";
const A1_KEY: &str = "danica-a1";
const A4_KEY: &str = "danica-a4";
const BURST_KEY: &str = "danica-burst";
const BURST_BUFF_KEY: &str = "danica-burst-buff";
const C1_ICD_KEY: &str = "danica-c1-icd";
const STELLAR_BONUS_KEY: &str = "danica-stellar-bonus";
const STELLAR_CONDUCT_TEXT: &str = " (Stellar-Conduct)";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut a = [[0; FRAMES_LEN]; 4];
    a[0] = init_normal_cancel_slice(27, 54);
    a[0][Action::Attack as usize] = 38;
    a[0][Action::Charge as usize] = 41;
    a[1] = init_normal_cancel_slice(24, 66);
    a[1][Action::Attack as usize] = 46;
    a[1][Action::Charge as usize] = 48;
    a[2] = init_normal_cancel_slice(19, 72);
    a[2][Action::Attack as usize] = 31;
    a[2][Action::Charge as usize] = 40;
    a[3] = init_normal_cancel_slice(41, 112);
    a[3][Action::Attack as usize] = 106;
    a[3][Action::Charge as usize] = 109;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(44);
    a[Action::Burst as usize] = 34;
    a[Action::Dash as usize] = 34;
    a[Action::Jump as usize] = 34;
    a
};

static SKILL_ENTRY_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(60);

static BURST_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(100);

fn get_maid(sim: &Sim, idx: usize) -> i32 {
    if sim.mod_active(idx, MAID_DEFEND_KEY) {
        return MAID_DEFEND;
    }
    if sim.mod_active(idx, MAID_COMBAT_KEY) {
        return MAID_COMBAT;
    }
    MAID_NONE
}

/// Go `getRadiance`: inside a Polestar Field.
fn in_radiance(sim: &Sim, idx: usize) -> bool {
    sim.mod_active(idx, POLESTAR_FIELD_KEY)
}

fn will(sim: &Sim, idx: usize) -> f64 {
    sim.var(idx, "will")
}

fn purges(sim: &Sim, idx: usize) -> i32 {
    sim.ivar(idx, "purges")
}

fn c2_opening(sim: &Sim, idx: usize) -> bool {
    sim.chars[idx].cons >= 2 && sim.ivar(idx, "c2_entered") == 0
}

fn can_purge(sim: &Sim, idx: usize) -> bool {
    sim.active == idx
        && sim.mod_active(idx, SKILL_KEY)
        && get_maid(sim, idx) != MAID_DEFEND
        && will(sim, idx) >= WILL_MAX
}

fn burst_active(sim: &Sim, idx: usize) -> bool {
    sim.f >= sim.ivar(idx, "burst_start")
        && sim.mod_active(idx, BURST_KEY)
        && in_radiance(sim, idx)
}

fn add_excite(sim: &mut Sim, idx: usize, amt: f64) {
    let w = (will(sim, idx) + amt).min(WILL_MAX);
    sim.set_var(idx, "will", w);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 14 * 60, false);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("danica", 5.0, Element::Electro, delay);
    }))
}

fn refresh_hymns(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    for i in 0..4 {
        sim.set_var(idx, &format!("hymn_{i}"), 10.0);
    }
}

fn new_shield(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 1);
    let hp = total_atk(sim, idx) * T::SKILLSHIELDATK[talent] + T::SKILLSHIELDFLAT[talent];
    let dur = (25 * 60).min(sim.mod_duration(idx, SKILL_KEY));
    sim.add_typed_shield(Shield {
        key: "Danica Skill".into(),
        target: -1,
        owner: idx,
        typ: shield_type::DANICA_SKILL,
        hp,
        expiry: sim.f + dur,
        ele: Element::Electro,
        em_bonus: 0.0,
    });
}

/// Go `endShield`: expire on the next frame (Shield.Tick checks equality).
fn end_shield(sim: &mut Sim) {
    if let Some(s) = sim.shields.iter_mut().find(|s| s.typ == shield_type::DANICA_SKILL) {
        s.expiry = sim.f + 1;
    }
}

fn summon_anchor(sim: &mut Sim, idx: usize, reset: bool) {
    if !reset && sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    sim.set_var(idx, "skill_src", sim.f as f64);
    sim.set_var(idx, "will", 0.0);
    sim.set_var(idx, "purges", 0.0);
    sim.add_status(idx, SKILL_KEY, 25 * 60, true);
    a1_on_skill(sim, idx);
    refresh_hymns(sim, idx);
}

fn a1_on_skill(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    a1_ticker(sim, idx, sim.ivar(idx, "skill_src"));
}

fn a1_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "skill_src") != src {
        return;
    }
    if !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    refresh_shred(sim, idx);
    sim.queue_char_task(idx, Box::new(move |sim| a1_ticker(sim, idx, src)), 60);
}

fn refresh_shred(sim: &mut Sim, idx: usize) {
    let ap = sim.pat_circle_on_player(None, 9.0);
    for e in sim.enemies_within_area(&ap) {
        let mut val = 0.15;
        if in_radiance(sim, idx) {
            val = 0.3;
            sim.add_enemy_resist_mod(e, &format!("{A1_KEY}-cryo"), Element::Cryo, -val, 90, true);
        }
        sim.add_enemy_resist_mod(e, &format!("{A1_KEY}-electro"), Element::Electro, -val, 90, true);
    }
}

fn a4_on_skill_entry(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    sim.add_stat_mod(
        idx,
        A4_KEY,
        25 * 60,
        true,
        ATKP,
        false,
        Box::new(move |_sim, _ci| {
            let mut m = new_stats();
            m[ATKP] = 0.2;
            Some(m)
        }),
        None,
    );
}

fn c1_on_skill_entry(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 1 || sim.mod_active(idx, C1_ICD_KEY) {
        return;
    }
    sim.add_status(idx, C1_ICD_KEY, 14 * 60, true);
    sim.add_energy(idx, "danica-c1", 20.0);
}

fn refill_will(sim: &mut Sim, idx: usize) {
    if sim.ivar(idx, "burst_will") == 1 && get_maid(sim, idx) == MAID_COMBAT && burst_active(sim, idx) {
        sim.set_var(idx, "will", WILL_MAX);
        sim.set_var(idx, "burst_will", 0.0);
    }
}

fn entry_skill(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    sim.set_var(idx, "will", 0.0);
    sim.add_status(idx, MAID_DEFEND_KEY, 25 * 60, true);
    summon_anchor(sim, idx, true);
    if c2_opening(sim, idx) {
        sim.set_var(idx, "c2_entered", 1.0);
        sim.add_status(idx, C2_ORDER_KEY, 6 * 60, true);
    }
    a4_on_skill_entry(sim, idx);
    new_shield(sim, idx);
    sim.set_var(idx, "do_entry", 0.0);
    sim.add_status(idx, ENTRY_SKILL_CD_KEY, 16 * 60, false);
    c1_on_skill_entry(sim, idx);
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let talent = char_talent(sim, idx, 1);
            let mut ai = AttackInfo::new(idx, "Skill Entry", tag::DIRECT_STELLAR_CONDUCT, Element::Electro);
            ai.strike_type = StrikeType::Blunt;
            ai.mult = T::SKILLPROTECT[talent];
            ai.ignore_def_percent = 1.0;
            let pat = sim.pat_circle_on_player(None, 2.0);
            sim.queue_attack(ai, pat, 0, 0, vec![particle_cb(idx)]);
        }),
        SKILL_ENTRY_HITMARK,
    );
    Ok(ActionInfo::abil(SKILL_ENTRY_FRAMES, SKILL_ENTRY_FRAMES[Action::Dash as usize], AnimState::Skill))
}

fn purge(sim: &mut Sim, idx: usize, order: bool) -> Result<ActionInfo, String> {
    sim.set_var(idx, "will", 0.0);
    if order {
        sim.delete_mod(idx, C2_ORDER_KEY);
        sim.delete_mod(idx, MAID_DEFEND_KEY);
        sim.delete_mod(idx, BURST_KEY);
        sim.delete_mod(idx, A4_KEY);
        end_shield(sim);
        refresh_hymns(sim, idx);
    }
    if get_maid(sim, idx) != MAID_COMBAT {
        let dur = sim.mod_duration(idx, SKILL_KEY);
        sim.add_status(idx, MAID_COMBAT_KEY, dur, true);
        if sim.chars[idx].cons >= 4 {
            new_shield(sim, idx);
        }
    }
    let p = purges(sim, idx) + 1;
    sim.set_var(idx, "purges", p as f64);
    refill_will(sim, idx);
    c1_on_skill_entry(sim, idx);
    let last = p == 5;
    let talent = char_talent(sim, idx, 1);
    let mut scale = T::SKILLPURGE[talent];
    if order {
        scale *= 1.5;
    }
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let mut ai = AttackInfo::new(idx, PURGE_NAME, tag::DIRECT_STELLAR_CONDUCT, Element::Electro);
            ai.mult = scale;
            ai.ignore_def_percent = 1.0;
            if burst_active(sim, idx) && get_maid(sim, idx) == MAID_COMBAT {
                let mut bonus = T::BURSTPURGE[char_talent(sim, idx, 2)];
                if sim.chars[idx].cons >= 1 {
                    bonus *= 2.2;
                }
                ai.mult *= 1.0 + bonus;
            }
            let pat = sim.pat_circle_on_player(None, 2.0);
            sim.queue_attack(ai, pat, 0, 0, Vec::new());
            if last {
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.delete_mod(idx, SKILL_KEY);
                        sim.delete_mod(idx, MAID_COMBAT_KEY);
                        sim.delete_mod(idx, BURST_KEY);
                        end_shield(sim);
                    }),
                    1,
                );
            }
        }),
        SKILL_ENTRY_HITMARK,
    );
    Ok(ActionInfo::abil(SKILL_ENTRY_FRAMES, SKILL_ENTRY_FRAMES[Action::Dash as usize], AnimState::Skill))
}

/// Go `scaled(n)`: the probe is always nil, so the frame scale is 100 and this is `n`.
fn attack(
    sim: &mut Sim,
    idx: usize,
    params: &HashMap<String, i32>,
) -> ActionInfo {
    let anchor = sim.mod_active(idx, SKILL_KEY);
    if get_maid(sim, idx) == MAID_COMBAT {
        let min = purges(sim, idx).min(3);
        if min > sim.chars[idx].normal_counter {
            sim.chars[idx].normal_counter = min;
        }
    }
    let counter = sim.chars[idx].normal_counter as usize;
    let talent_a = char_talent(sim, idx, 0);
    let talent_s = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, &format!("Normal {counter}"), tag::NORMAL, Element::Physical);
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.durability = 25.0;
    ai.strike_type = StrikeType::Blunt;
    ai.mult = T::ATTACK[counter][talent_a];
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = ATTACK_HITLAG[counter] * 60.0;
    ai.can_be_defense_halted = true;
    if anchor {
        ai.abil = format!("Storm Anchor Normal {}", counter + 1);
        ai.element = Element::Electro;
        ai.ignore_infusion = true;
        ai.mult = T::SKILLATTACK[counter][talent_s];
    }
    let speed = sim.stat(idx, ATK_SPD);
    let mut impact = atk_spd_adjust(ATTACK_HITMARKS[counter], speed);
    let mut length = ATTACK_FRAMES[counter][INVALID];
    let cut = anchor && counter == 2 && params.get("cut").copied().unwrap_or(0) == 1;
    let gap = if counter == 2 && !cut { N3_GAP } else { 0 };
    let mut last_hit = impact;
    if anchor {
        impact = atk_spd_adjust(ANCHOR_FIRST[counter], speed);
        last_hit = atk_spd_adjust(ANCHOR_FIRST[counter] + gap, speed);
        length = atk_spd_adjust(length, speed);
    }
    // Both N3 contacts share one Will grant, even against multiple targets.
    let gained = Rc::new(Cell::new(false));
    let grant: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if gained.get()
            || !cb.target_is_enemy
            || sim.active != idx
            || !sim.mod_active(idx, SKILL_KEY)
            || get_maid(sim, idx) == MAID_DEFEND
        {
            return;
        }
        gained.set(true);
        let mut amount = 25.0;
        if sim.chars[idx].ascension >= 4 {
            amount += 25.0 * purges(sim, idx).min(3) as f64;
        }
        add_excite(sim, idx, amount);
    }));
    let queue_hit =
        move |sim: &mut Sim, grant: AttackCallback, ai: &AttackInfo| {
            let mut ai = ai.clone();
            ai.poise_dmg = ATTACK_POISE[counter];
            let off = Point::new(0.0, ATTACK_OFFSETS[counter]);
            let ap = if counter == 3 {
                sim.pat_box_on_player(Some(off), ATTACK_BOX_W[counter], ATTACK_BOX_H[counter])
            } else {
                sim.pat_circle_on_player(Some(off), ATTACK_BOX_W[counter])
            };
            let cbs = if anchor { vec![grant] } else { Vec::new() };
            sim.queue_attack(ai, ap, 0, 0, cbs);
        };

    // First contact; both N3 contacts at once when there is no gap.
    {
        let grant = grant.clone();
        let ai = ai.clone();
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                queue_hit(sim, grant.clone(), &ai);
                if counter == 2 && !cut && last_hit == impact {
                    queue_hit(sim, grant, &ai);
                }
            }),
            impact,
        );
    }
    if counter == 2 && last_hit > impact {
        let grant = grant.clone();
        let ai = ai.clone();
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                queue_hit(sim, grant, &ai);
            }),
            last_hit,
        );
    }

    let mut queue = last_hit;
    let defend_entry = anchor && counter == 1 && get_maid(sim, idx) == MAID_DEFEND;
    if defend_entry {
        queue = (last_hit - 1).max(1);
    }
    let info = ActionInfo {
        frames: Frames::Dynamic(Rc::new(move |_sim, next: Action| {
            let row = ATTACK_FRAMES[counter][next.index()];
            if defend_entry && next == Action::Burst {
                return queue;
            }
            if !anchor {
                return atk_spd_adjust(row, speed);
            }
            if next == Action::Attack {
                return atk_spd_adjust(ANCHOR_NEXT_NORMAL[counter], speed);
            }
            if row == ATTACK_HITMARKS[counter] {
                return last_hit;
            }
            atk_spd_adjust(row, speed).max(last_hit)
        })),
        animation_length: length,
        can_queue_after: queue,
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        paused_char: None,
    };
    advance_normal(sim, idx);
    info
}

fn skill(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    if sim.ivar(idx, "do_entry") == 1 || c2_opening(sim, idx) {
        return entry_skill(sim, idx);
    }
    if can_purge(sim, idx) {
        return purge(sim, idx, false);
    }
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            summon_anchor(sim, idx, false);
            let talent = char_talent(sim, idx, 1);
            let mut ai = AttackInfo::new(idx, "Skill", tag::ELEMENTAL_ART, Element::Electro);
            ai.icd_tag = icd_tag::ELEMENTAL_ART;
            ai.durability = 25.0;
            ai.poise_dmg = 100.0;
            ai.hitlag_factor = 0.01;
            ai.hitlag_halt_frames = 0.04 * 60.0;
            ai.can_be_defense_halted = true;
            ai.mult = T::SKILL[talent];
            let pat = sim.pat_circle_on_player(None, 2.0);
            sim.queue_attack(ai, pat, 0, 0, vec![particle_cb(idx)]);
        }),
        SKILL_HITMARK,
    );
    sim.set_cd_with_delay(idx, Action::Skill, 18 * 60, 20);
    Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[Action::Dash as usize], AnimState::Skill))
}

fn burst(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let marks = if get_maid(sim, idx) == MAID_DEFEND { BURST_DEFEND_MARKS } else { BURST_HITMARKS };
    for (i, &delay) in marks.iter().enumerate() {
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Burst", tag::ELEMENTAL_BURST, Element::Electro);
                ai.durability = BURST_DURA[i];
                ai.mult = T::BURST[i][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = BURST_HIT_HALT[i] * 60.0;
                ai.is_deployable = true;
                if i == 0 {
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 60.0;
                } else if i == 4 {
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 90.0;
                }
                let ap = sim.pat_circle_on_player(None, 2.0);
                if (i == 0 || i == 4) && in_radiance(sim, idx) {
                    ai.crit_group = Some(CritGroup::new());
                    let mut extra = ai.clone();
                    let mult = if i == 0 { T::BURST1SSC[talent] } else { T::BURST5SSC[talent] };
                    if in_radiance(sim, idx) {
                        extra.abil.push_str(STELLAR_CONDUCT_TEXT);
                        extra.attack_tag = tag::DIRECT_STELLAR_CONDUCT;
                        extra.durability = 0.0;
                        extra.mult = mult;
                        extra.ignore_def_percent = 1.0;
                    }
                    sim.queue_attack(extra, ap.clone(), 0, 0, Vec::new());
                }
                sim.queue_attack(ai, ap, 0, 0, Vec::new());
            }),
            delay,
        );
    }
    let mut burst_start = sim.f + BUFF_DELAY;
    if get_maid(sim, idx) == MAID_DEFEND {
        burst_start = sim.f;
    }
    sim.set_var(idx, "burst_start", burst_start as f64);
    sim.set_var(idx, "burst_will", 1.0);
    sim.set_var(idx, "burst_atk", total_atk_non_extra(sim, idx));
    sim.add_status(idx, BURST_KEY, 20 * 60, false);
    sim.set_cd(idx, Action::Burst, 18 * 60);
    sim.consume_energy(idx, 8);
    Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[Action::Dash as usize], AnimState::Burst))
}

impl CharacterKit for DanicaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // stellarInit
        sim.subscribe(EV_STELLAR_CONDUCT, "danica-radiance-entry", move |sim, _ev| {
            if sim.chars[idx].ascension < 1 || !sim.mod_active(idx, SKILL_KEY) || in_radiance(sim, idx) {
                return;
            }
            // The field is created after this event; recheck on the next frame.
            sim.add_task(
                Box::new(move |sim| {
                    if sim.mod_active(idx, SKILL_KEY) && in_radiance(sim, idx) {
                        refresh_shred(sim, idx);
                    }
                }),
                1,
            );
        });
        sim.set_custom(STELLAR_CONDUCT_ENABLE_KEY, 1.0);
        sim.subscribe_enemy_hit(STELLAR_BONUS_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
            if ae.info.attack_tag != tag::DIRECT_STELLAR_CONDUCT {
                return;
            }
            let atk = total_atk(sim, idx);
            let v = ae.info.trace_base_stat(sim.tracing, idx, "atk", atk, 100.0, 0.007, 0.14);
            let bonus = (v / 100.0 * 0.007).min(0.14);
            ae.info.base_dmg_bonus += bonus;
            if sim.tracing {
                ae.info.trace_base_mods[idx] += bonus;
            }
        });

        // skillInit: the anchor's coordinated attack on the driver's Electro/Cryo hits.
        sim.subscribe(EV_ENEMY_DAMAGE, "danica-skill", move |sim, ev| {
            let Event::EnemyDamage { enemy, actor, attack_tag, element, strike_type, .. } = ev else {
                return;
            };
            if sim.active == idx {
                return;
            }
            if tag::is_reaction(*attack_tag) && !tag::is_direct(*attack_tag) {
                return;
            }
            if sim.active != *actor {
                return;
            }
            match element {
                Element::Electro | Element::Cryo => {}
                _ => return,
            }
            if !sim.mod_active(idx, SKILL_KEY) {
                return;
            }
            if get_maid(sim, idx) != MAID_COMBAT && !sim.mod_active(idx, SKILL_EXCITE_ICD_KEY) {
                add_excite(sim, idx, 50.0);
                sim.add_status(idx, SKILL_EXCITE_ICD_KEY, 6, true);
            }
            if sim.mod_active(idx, SKILL_ICD_KEY) {
                return;
            }
            // The extra 15f is an estimate of re-arming time. Keep it
            // separate from the delay between a successful trigger and damage.
            sim.add_status(idx, SKILL_ICD_KEY, 15 + 90, true);
            // Measured on Lisa normals, Adagio and Skill (Hold). Piercing
            // Honor attacks and direct stellar hits still take about 10f.
            let contact = if *strike_type == StrikeType::Default && matches!(*attack_tag, tag::NORMAL | tag::ELEMENTAL_ART) {
                7
            } else {
                10
            };
            let talent = char_talent(sim, idx, 1);
            let mut ai = AttackInfo::new(idx, "Skill (Coordinated)", tag::ELEMENTAL_ART, Element::Electro);
            ai.durability = 25.0;
            ai.mult = T::SKILLCOORD[talent];
            let pat = sim.pat_circle_on_enemy(*enemy, 2.0);
            sim.queue_attack(ai, pat, contact, contact, Vec::new());
        });

        // skillInit: swap-in entry skill when Will is full.
        sim.subscribe(EV_CHARACTER_SWAP, "danica-skill", move |sim, ev| {
            let Event::CharacterSwap { next, .. } = ev else { return };
            if *next != idx {
                return;
            }
            if !c2_opening(sim, idx) && (will(sim, idx) < WILL_MAX || !sim.mod_active(idx, SKILL_KEY)) {
                return;
            }
            if sim.mod_active(idx, ENTRY_SKILL_CD_KEY) {
                return;
            }
            if get_maid(sim, idx) == MAID_COMBAT {
                return;
            }
            sim.set_var(idx, "do_entry", 1.0);
            let key = sim.chars[idx].key.clone();
            let params = HashMap::new();
            let _ = sim.exec_action(Action::Skill, &key, &params);
        });

        // burstInit: the maid defend ATK share.
        let talent_b = char_talent(sim, idx, 2);
        let scaling = T::BURSTATKBONUS[talent_b];
        let max_buff = T::BURSTMAXATKBONUS[talent_b];
        for ci in 0..sim.chars.len() {
            sim.add_stat_mod(
                ci,
                BURST_BUFF_KEY,
                -1,
                false,
                ATK,
                true,
                Box::new(move |sim, _c| {
                    if !burst_active(sim, idx) || get_maid(sim, idx) != MAID_DEFEND {
                        return None;
                    }
                    let base = sim.var(idx, "burst_atk");
                    let c1 = if sim.chars[idx].cons >= 1 { 1.0 } else { 0.0 };
                    let mut m = new_stats();
                    m[ATK] = (base * scaling).min(max_buff) * (1.0 + c1);
                    Some(m)
                }),
                None,
            );
        }

        // willInit
        sim.subscribe(EV_CHARACTER_SWAP, "danica-leave", move |sim, ev| {
            let Event::CharacterSwap { prev, .. } = ev else { return };
            if *prev != idx {
                return;
            }
            sim.delete_mod(idx, C2_ORDER_KEY);
            if get_maid(sim, idx) == MAID_COMBAT {
                end_shield(sim);
            }
        });
        if sim.chars[idx].ascension >= 4 {
            sim.add_stat_mod(
                idx,
                "danica-a4-speed",
                -1,
                false,
                ATK_SPD,
                false,
                Box::new(move |sim, _ci| {
                    if get_maid(sim, idx) != MAID_COMBAT {
                        return None;
                    }
                    let mut m = new_stats();
                    m[ATK_SPD] = 0.2 * purges(sim, idx).min(3) as f64;
                    Some(m)
                }),
                None,
            );
        }
        sim.subscribe(EV_TICK, "danica-refill", move |sim, _ev| {
            refill_will(sim, idx);
        });

        // C2: hymn stacks add flat damage to direct Stellar-Conduct hits.
        if sim.chars[idx].cons >= 2 {
            sim.subscribe_enemy_hit("danica-c2-hymn", move |sim, _enemy, ae: &mut AttackEvent| {
                let i = ae.info.actor_index;
                if ae.info.attack_tag != tag::DIRECT_STELLAR_CONDUCT
                    || i >= 4
                    || sim.ivar(idx, &format!("hymn_{i}")) <= 0
                {
                    return;
                }
                let atk = total_atk(sim, idx);
                let left = sim.ivar(idx, &format!("hymn_{i}"));
                if i == idx && get_maid(sim, idx) == MAID_COMBAT {
                    sim.set_var(idx, &format!("hymn_{i}"), (left - left.min(2)) as f64);
                    ae.info.flat_dmg += 5.0 * atk;
                } else {
                    sim.set_var(idx, &format!("hymn_{i}"), (left - 1) as f64);
                    ae.info.flat_dmg += 0.8 * atk;
                }
            });
        }

        // C4: direct Stellar-Conduct hits while shielded feed energy to the party.
        if sim.chars[idx].cons >= 4 {
            sim.subscribe(EV_ENEMY_DAMAGE, "danica-c4", move |sim, ev| {
                let Event::EnemyDamage { actor, attack_tag, .. } = ev else { return };
                if *attack_tag != tag::DIRECT_STELLAR_CONDUCT
                    || *actor != sim.active
                    || sim.shield_of_type(shield_type::DANICA_SKILL).is_none()
                    || sim.mod_active(idx, C4_COOLDOWN_KEY)
                {
                    return;
                }
                sim.add_status(idx, C4_COOLDOWN_KEY, 210, false);
                for ci in 0..sim.chars.len() {
                    if ci != idx {
                        sim.add_energy(ci, "danica-c4", 3.0);
                    }
                }
            });
        }

        // C6: elevation on stellar hits while the anchor is out plus the guardian
        // react bonus and the purge crit scaling.
        if sim.chars[idx].cons >= 6 {
            sim.subscribe_apply_attack("danica-c6-elevation", move |sim, _e, ae| {
                if ae.info.attack_tag == tag::DIRECT_STELLAR_CONDUCT && sim.mod_active(idx, SKILL_KEY) {
                    ae.info.elevation += 0.15;
                }
            });
            for ci in 0..sim.chars.len() {
                sim.add_react_bonus_mod(
                    ci,
                    "danica-c6-guardian",
                    -1,
                    false,
                    Box::new(move |sim, c, ai| {
                        if ai.attack_tag == tag::DIRECT_STELLAR_CONDUCT
                            && get_maid(sim, idx) == MAID_DEFEND
                            && sim.active == c
                        {
                            (total_atk(sim, idx) * 0.0001).min(0.4)
                        } else {
                            0.0
                        }
                    }),
                );
            }
            sim.add_attack_mod(
                idx,
                "danica-c6-purge",
                -1,
                false,
                Box::new(move |sim, _ci, ai: &AttackInfo, _target: i32, _is_enemy: bool| {
                    if ai.abil != PURGE_NAME || get_maid(sim, idx) != MAID_COMBAT {
                        return None;
                    }
                    let scale = (total_atk(sim, idx) / 2000.0).min(1.0);
                    let mut m = new_stats();
                    m[CR] = 0.1 * scale;
                    m[CD] = scale;
                    Some(m)
                }),
            );
        }
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        match action {
            Action::Skill => {
                if can_purge(sim, idx) || c2_opening(sim, idx) {
                    return Some((true, Failure::NoFailure));
                }
                None
            }
            // Only the C2 order has a validated animation and damage model.
            Action::Charge => {
                if !sim.mod_active(idx, C2_ORDER_KEY) {
                    return Some((false, Failure::Unsupported));
                }
                Some((true, Failure::NoFailure))
            }
            _ => None,
        }
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("will") => Some(Ok(if sim.mod_active(idx, SKILL_KEY) { will(sim, idx) } else { 0.0 })),
            Some("purges") => Some(Ok(if get_maid(sim, idx) == MAID_COMBAT { purges(sim, idx) as f64 } else { 0.0 })),
            _ => None,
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
            Action::Attack => Ok(attack(sim, idx, params)),
            Action::Skill => skill(sim, idx),
            Action::Burst => burst(sim, idx),
            Action::Charge => {
                if sim.mod_active(idx, C2_ORDER_KEY) {
                    purge(sim, idx, true)
                } else {
                    Err("danica: unsupported action charge".to_string())
                }
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
}
