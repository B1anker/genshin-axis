use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::reaction::LUNAR_CRYSTALLIZE_ENABLE_KEY;
use axis_core::sim::*;
use axis_data::talents::linnea as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct LinneaKit;

const ATTACK_HITMARKS: [i32; 3] = [17, 12, 27];
const AIMED_HITMARKS: [i32; 2] = [15, 86];

const SKILL_RECAST_KEY: &str = "linnea-skill-recast";
const SKILL_RECAST_DUR: i32 = 36;
const SKILL_DUR: i32 = 1500;
// 28 observed light pairs averaged 0.350 s. The next cycle still starts from hit one.
const SKILL_SECOND_HIT_DELAY: i32 = 21;
const SKILL_SUPER_POWER: &str = "linnea-super-power";
// From the end of the recast window to the first impact.
const SKILL_LIGHT_START: i32 = 90;
const SKILL_HEAVY_START: i32 = 120;
const SKILL_STANDARD_POWER: &str = "linnea-standard-power";
const SKILL_MILLION_TON_HITMARK: i32 = 50;
const SKILL_STANDARD_START: i32 = 48;
const SKILL_STANDARD_INTERVAL: i32 = 340;
const SKILL_MILLION_ABIL: &str = "Lumi Million Ton Crush";
const SKILL_SUPER_INTERVAL: [i32; 3] = [111, 63, 146];
const SKILL_CD: i32 = 1080;
const SKILL_CD_START: i32 = 1;
const PARTICLE_ICD_KEY: &str = "linnea-particle-icd";
const PARTICLE_ICD: i32 = 540;

const BURST_INITIAL_HEAL: i32 = 97;
const BURST_HITMARK: i32 = 92;
const BURST_SUMMON_START: i32 = 78;
// Observed ~242 frames from the burst cut-in to the returning heavy hammer.
const BURST_RETURN_START: i32 = 150;

const A1_KEY: &str = "linnea-a1";
const A4_KEY: &str = "linnea-a4";
const LUNAR_BONUS_KEY: &str = "linnea-lcr-bonus";
const C1_KEY: &str = "linnea-c1";
const C2_KEY: &str = "linnea-c2";
const C4_KEY: &str = "linnea-c4";
const C4_KEY_SELF: &str = "linnea-c4-self";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut a = [[0; FRAMES_LEN]; 3];
    a[0] = init_normal_cancel_slice(17, 21);
    a[1] = init_normal_cancel_slice(12, 26);
    a[2] = init_normal_cancel_slice(27, 43);
    a
};

static AIMED_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut a = [[0; FRAMES_LEN]; 2];
    a[0] = init_abil_slice(23);
    a[0][Action::Dash as usize] = 15;
    a[0][Action::Jump as usize] = 15;
    a[1] = init_abil_slice(94);
    a[1][Action::Dash as usize] = 86;
    a[1][Action::Jump as usize] = 86;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(33);
    a[Action::Attack as usize] = 20;
    a[Action::Aim as usize] = 20;
    a[Action::Skill as usize] = 20;
    a[Action::Burst as usize] = 20;
    a[Action::Jump as usize] = 20;
    a[Action::Walk as usize] = 33;
    a[Action::Swap as usize] = 20;
    a
};

static SKILL_RECAST_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(10);

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(110);
    a[Action::Skill as usize] = 109;
    a[Action::Swap as usize] = 108;
    a
};

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, PARTICLE_ICD, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("linnea", 3.0, Element::Geo, delay);
    }))
}

fn lumi_active(sim: &Sim, idx: usize, src: i32) -> bool {
    sim.ivar(idx, "skill_src") == src
        && (sim.mod_active(idx, SKILL_STANDARD_POWER) || sim.mod_active(idx, SKILL_SUPER_POWER))
}

fn a1_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.chars[idx].ascension < 1 || !lumi_active(sim, idx, src) {
        return;
    }
    let res = if sim.get_moonsign_level() >= 2 { -0.30 } else { -0.15 };
    let ap = sim.pat_circle_on_player(None, 5.0);
    for e in sim.enemies_within_area(&ap) {
        sim.add_enemy_resist_mod(e, A1_KEY, Element::Geo, res, 120, true);
    }
    sim.add_task(Box::new(move |sim| a1_ticker(sim, idx, src)), 60);
}

fn c2_trigger_moondrift(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 || sim.get_moonsign_level() < 2 {
        return;
    }
    let target = sim.primary_target();
    let mut members = [false; 4];
    for i in 0..sim.chars.len().min(4) {
        members[i] = matches!(sim.chars[i].element, Element::Hydro | Element::Geo);
    }
    sim.emit(Event::MoondriftHarmony { enemy: target, actor: idx });
    sim.queue_lunar_crystallize(
        SpecialReaction { target, trigger: idx, credit: idx, contributors: members },
        &[1, 4, 7],
        0,
    );
}

fn pound_pound_hammer(sim: &mut Sim, idx: usize, src: i32) {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Lumi Pound-Pound Pummeler 1", tag::ELEMENTAL_ART, Element::Geo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.strike_type = StrikeType::Blunt;
    ai.durability = 25.0;
    ai.mult = T::SKILLPOUND[talent];
    ai.use_def = true;
    let ap = pat_circle_on_primary(sim, None, 3.0);
    sim.queue_attack(ai.clone(), ap.clone(), 0, 0, vec![particle_cb(idx)]);
    sim.add_task(
        Box::new(move |sim: &mut Sim| {
            if !lumi_active(sim, idx, src) {
                return;
            }
            ai.abil = "Lumi Pound-Pound Pummeler 2".to_string();
            sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
        }),
        SKILL_SECOND_HIT_DELAY,
    );
}

fn heavy_overdrive_hammer(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Lumi Heavy Overdrive Hammer", tag::DIRECT_LUNAR_CRYSTALLIZE, Element::Geo);
    ai.strike_type = StrikeType::Blunt;
    ai.mult = T::SKILLHEAVY[talent];
    ai.use_def = true;
    ai.ignore_def_percent = 1.0;
    let snap = snap_for(sim, idx, &mut ai);
    let ap = pat_circle_on_primary(sim, None, 4.0);
    sim.queue_attack_with_snap(ai, snap, ap, 0, vec![particle_cb(idx)]);
    c2_trigger_moondrift(sim, idx);
}

fn million_ton_hammer(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, SKILL_MILLION_ABIL, tag::DIRECT_LUNAR_CRYSTALLIZE, Element::Geo);
    ai.strike_type = StrikeType::Blunt;
    ai.mult = T::SKILLMILLION[talent];
    ai.use_def = true;
    ai.ignore_def_percent = 1.0;
    let mut snap = snap_for(sim, idx, &mut ai);
    if sim.chars[idx].cons >= 2 {
        snap.stats[CD] += 1.5;
    }
    let ap = pat_circle_on_primary(sim, None, 5.0);
    sim.queue_attack_with_snap(ai, snap, ap, 0, vec![particle_cb(idx)]);
    c2_trigger_moondrift(sim, idx);
}

fn lumi_attack(sim: &mut Sim, idx: usize, src: i32) {
    if !lumi_active(sim, idx, src) {
        return;
    }
    let hit_num = sim.ivar(idx, "skill_hit_num") as usize;
    let is_heavy = sim.mod_active(idx, SKILL_SUPER_POWER) && hit_num == 1;
    if is_heavy {
        heavy_overdrive_hammer(sim, idx);
    } else {
        pound_pound_hammer(sim, idx, src);
    }
    let delay = if sim.mod_active(idx, SKILL_STANDARD_POWER) {
        SKILL_STANDARD_INTERVAL
    } else {
        let d = SKILL_SUPER_INTERVAL[hit_num];
        if sim.count_by_type(CONSTRUCT_LUNAR_CRYSTALLIZE) <= 0 {
            sim.set_var(idx, "skill_hit_num", 0.0);
        } else {
            sim.set_var(idx, "skill_hit_num", ((hit_num + 1) % 3) as f64);
        }
        d
    };
    sim.add_task(Box::new(move |sim| lumi_attack(sim, idx, src)), delay);
}

fn deploy_super(sim: &mut Sim, idx: usize, src: i32, returning: bool) {
    let heavy = sim.count_by_type(CONSTRUCT_LUNAR_CRYSTALLIZE) > 0;
    sim.set_var(idx, "skill_hit_num", if heavy { 1.0 } else { 0.0 });
    sim.add_status(idx, SKILL_SUPER_POWER, SKILL_DUR, false);
    sim.set_var(idx, "skill_src", src as f64);
    a1_ticker(sim, idx, src);
    let delay = if returning {
        BURST_RETURN_START
    } else if heavy {
        SKILL_HEAVY_START
    } else {
        SKILL_LIGHT_START
    };
    sim.add_task(Box::new(move |sim| lumi_attack(sim, idx, src)), delay);
}

fn open_recast_window(sim: &mut Sim, idx: usize, src: i32) {
    sim.add_status(idx, SKILL_RECAST_KEY, SKILL_RECAST_DUR, true);
    sim.set_var(idx, "skill_recast_src", src as f64);
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            if sim.ivar(idx, "skill_recast_src") == src {
                deploy_super(sim, idx, src, false);
            }
        }),
        SKILL_RECAST_DUR,
    );
}

fn skill_recast(sim: &mut Sim, idx: usize) -> ActionInfo {
    let rc = sim.ivar(idx, "recast_count") + 1;
    sim.set_var(idx, "recast_count", rc as f64);
    let src = sim.f;
    if rc == 3 {
        sim.set_var(idx, "skill_recast_src", src as f64);
        sim.delete_mod(idx, SKILL_RECAST_KEY);
        sim.set_var(idx, "skill_hit_num", 0.0);
        sim.set_var(idx, "skill_src", src as f64);
        sim.add_status(idx, SKILL_STANDARD_POWER, SKILL_DUR, false);
        a1_ticker(sim, idx, src);
        sim.add_task(Box::new(move |sim| million_ton_hammer(sim, idx)), SKILL_MILLION_TON_HITMARK);
        sim.add_task(
            Box::new(move |sim| lumi_attack(sim, idx, src)),
            SKILL_MILLION_TON_HITMARK + SKILL_STANDARD_START,
        );
    } else {
        open_recast_window(sim, idx, src);
    }
    ActionInfo::abil(SKILL_RECAST_FRAMES, SKILL_RECAST_FRAMES[Action::Jump as usize], AnimState::Skill)
}

impl CharacterKit for LinneaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // A4
        if sim.chars[idx].ascension >= 4 {
            for i in 0..sim.chars.len() {
                if sim.chars[i].moonsign == 0 || i == idx {
                    continue;
                }
                sim.add_stat_mod(
                    i,
                    A4_KEY,
                    -1,
                    true,
                    EM,
                    false,
                    Box::new(move |sim, ci| {
                        if sim.active != ci {
                            return None;
                        }
                        let mut m = new_stats();
                        m[EM] = total_def_non_extra(sim, idx) * 0.05;
                        Some(m)
                    }),
                    None,
                );
            }
            sim.add_stat_mod(
                idx,
                A4_KEY,
                -1,
                true,
                EM,
                false,
                Box::new(move |sim, ci| {
                    if sim.chars[sim.active].moonsign > 0 && sim.active != ci {
                        return None;
                    }
                    let mut m = new_stats();
                    m[EM] = total_def_non_extra(sim, ci) * 0.05;
                    Some(m)
                }),
                None,
            );
        }

        // Moonsign Lunar-Crystallize enable & base dmg
        sim.custom_flags.insert(LUNAR_CRYSTALLIZE_ENABLE_KEY.to_string(), 1.0);
        sim.subscribe_enemy_hit(LUNAR_BONUS_KEY, move |sim, _e, atk| {
            if atk.info.attack_tag != tag::DIRECT_LUNAR_CRYSTALLIZE {
                return;
            }
            let val = total_def(sim, idx);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "def", val, 100.0, 0.007, 0.14);
        });
        sim.subscribe_special_contrib("linnea-lcr-bonus-reaction", move |sim, _e, atk| {
            if atk.info.attack_tag != tag::REACTION_LUNAR_CRYSTALLIZE {
                return;
            }
            let val = total_def(sim, idx);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "def", val, 100.0, 0.007, 0.14);
        });

        let cons = sim.chars[idx].cons;
        if cons >= 1 {
            let add_stacks = if cons >= 6 { 18 } else { 6 };
            let (c6_stacks, c6_scale) = if cons >= 6 { (2, 1.5) } else { (1, 1.0) };
            sim.subscribe(EV_MOONDRIFT_HARMONY, "linnea-c1", move |sim, _ev| {
                if !sim.mod_active(idx, C1_KEY) {
                    sim.set_var(idx, "c1_stacks", 0.0);
                }
                sim.add_status(idx, C1_KEY, 600, true);
                let next = (sim.ivar(idx, "c1_stacks") + add_stacks).min(18);
                sim.set_var(idx, "c1_stacks", next as f64);
            });
            sim.subscribe_special_contrib("linnea-c1-lcr-reaction", move |sim, _e, atk| {
                if atk.info.attack_tag != tag::REACTION_LUNAR_CRYSTALLIZE || !sim.mod_active(idx, C1_KEY) {
                    return;
                }
                let cur = sim.ivar(idx, "c1_stacks");
                if cur == 0 {
                    return;
                }
                let stacks = cur.min(c6_stacks);
                let amt = total_def(sim, idx) * (0.75 * c6_scale) * stacks as f64;
                atk.info.flat_dmg += amt;
            });
            sim.subscribe_enemy_hit("linnea-c1-dmg", move |sim, _e, atk| {
                let cur = sim.ivar(idx, "c1_stacks");
                if cur == 0 || !sim.mod_active(idx, C1_KEY) {
                    return;
                }
                let (mut max_s, mut scale) = if atk.info.actor_index == idx && atk.info.abil == SKILL_MILLION_ABIL {
                    (5, 1.5)
                } else {
                    (1, 0.75)
                };
                max_s *= c6_stacks;
                scale *= c6_scale;
                let stacks = cur.min(max_s);
                let left = cur - stacks;
                match atk.info.attack_tag {
                    tag::REACTION_LUNAR_CRYSTALLIZE => {
                        sim.set_var(idx, "c1_stacks", left as f64);
                        let l = sim.log_new("pre_damage_mods", idx as i32, "Linnea C1 Field Catalog");
                        sim.log_w(l, "Field Catalog stacks left", left);
                    }
                    tag::DIRECT_LUNAR_CRYSTALLIZE => {
                        sim.set_var(idx, "c1_stacks", left as f64);
                        atk.info.flat_dmg += total_def(sim, idx) * scale * stacks as f64;
                        let l = sim.log_new("pre_damage_mods", idx as i32, "Linnea C1 Field Catalog");
                        sim.log_w(l, "Field Catalog stacks left", left);
                    }
                    _ => {}
                }
            });
        }
        if cons >= 2 {
            let mut m = new_stats();
            m[CD] = 0.4;
            sim.subscribe(EV_MOONDRIFT_HARMONY, "linnea-c2", move |sim, _ev| {
                for i in 0..sim.chars.len() {
                    if matches!(sim.chars[i].element, Element::Geo | Element::Hydro) {
                        let b = m;
                        sim.add_stat_mod(i, C2_KEY, 480, true, CD, false, Box::new(move |_, _| Some(b)), None);
                    }
                }
            });
        }
        if cons >= 4 {
            let mut m = new_stats();
            m[DEFP] = 0.25;
            sim.subscribe(EV_MOONDRIFT_HARMONY, "linnea-c4", move |sim, _ev| {
                for i in 0..sim.chars.len() {
                    let b = m;
                    sim.add_stat_mod(
                        i,
                        C4_KEY,
                        300,
                        true,
                        DEFP,
                        false,
                        Box::new(move |sim, ci| if sim.active == ci { Some(b) } else { None }),
                        None,
                    );
                }
                let b = m;
                sim.add_stat_mod(idx, C4_KEY_SELF, 300, true, DEFP, false, Box::new(move |_, _| Some(b)), None);
            });
        }
        if cons >= 6 && sim.get_moonsign_level() >= 2 {
            sim.subscribe_apply_attack("linnea-c6-direct", move |_sim, _e, atk| {
                if atk.info.attack_tag == tag::DIRECT_LUNAR_CRYSTALLIZE {
                    atk.info.elevation += 0.25;
                }
            });
            sim.subscribe_special_contrib("linnea-c6-reaction", move |_sim, _e, atk| {
                if atk.info.attack_tag == tag::REACTION_LUNAR_CRYSTALLIZE {
                    atk.info.elevation += 0.25;
                }
            });
        }
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, SKILL_RECAST_KEY) {
            return Some((true, Failure::NoFailure));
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
                if sim.mod_active(idx, SKILL_RECAST_KEY) {
                    return Ok(skill_recast(sim, idx));
                }
                let travel = *params.get("travel").unwrap_or(&10);
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                let pat = pat_box_player_to_primary(sim, Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = *params.get("hold").unwrap_or(&1);
                if hold != 0 && hold != 1 {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                let travel = *params.get("travel").unwrap_or(&10);
                let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    if hold == 1 { "Fully-Charged Aimed Shot" } else { "Aimed Shot" },
                    tag::EXTRA,
                    if hold == 1 { Element::Geo } else { Element::Physical },
                );
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = if hold == 1 { T::FULLAIM[talent] } else { T::AIM[talent] };
                ai.hit_weak_point = weakspot;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;
                let pat = pat_box_player_to_primary(sim, Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                let hm = AIMED_HITMARKS[hold as usize];
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());
                Ok(ActionInfo::abil(AIMED_FRAMES[hold as usize], hm, AnimState::Aim))
            }
            Action::Skill => {
                if sim.mod_active(idx, SKILL_RECAST_KEY) {
                    return Ok(skill_recast(sim, idx));
                }
                sim.set_var(idx, "recast_count", 0.0);
                sim.delete_mod(idx, SKILL_STANDARD_POWER);
                sim.delete_mod(idx, SKILL_SUPER_POWER);
                open_recast_window(sim, idx, sim.f);
                if sim.chars[idx].cons >= 1 {
                    if !sim.mod_active(idx, C1_KEY) {
                        sim.set_var(idx, "c1_stacks", 0.0);
                    }
                    sim.add_status(idx, C1_KEY, 600, true);
                    let add_s = if sim.chars[idx].cons >= 6 { 18 } else { 6 };
                    let next = (sim.ivar(idx, "c1_stacks") + add_s).min(18);
                    sim.set_var(idx, "c1_stacks", next as f64);
                }
                sim.set_cd_with_delay(idx, Action::Skill, SKILL_CD, SKILL_CD_START);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[Action::Swap as usize], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let returning = sim.mod_active(idx, SKILL_SUPER_POWER);
                // Burst preserves the form present at cast. Keep Standard Lumi's
                // attack cycle alive until the duration refresh at the hitmark.
                sim.extend_status(idx, SKILL_STANDARD_POWER, BURST_HITMARK);
                if returning {
                    // Lumi joins the cut-in. Invalidate both the next swing and any pending second hit.
                    sim.set_var(idx, "skill_src", -1.0);
                }
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim: &mut Sim| {
                        if sim.mod_active(idx, SKILL_STANDARD_POWER) {
                            sim.add_status(idx, SKILL_STANDARD_POWER, SKILL_DUR, false);
                        } else if returning {
                            deploy_super(sim, idx, sim.f, true);
                        } else if sim.mod_active(idx, SKILL_SUPER_POWER) {
                            // A pending skill deployment may have finished during the cut-in.
                            sim.add_status(idx, SKILL_SUPER_POWER, SKILL_DUR, false);
                        } else {
                            let src = sim.f;
                            sim.add_status(idx, SKILL_SUPER_POWER, SKILL_DUR, false);
                            sim.set_var(idx, "skill_src", src as f64);
                            a1_ticker(sim, idx, src);
                            sim.add_task(Box::new(move |sim| lumi_attack(sim, idx, src)), BURST_SUMMON_START);
                        }
                    }),
                    BURST_HITMARK,
                );
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim: &mut Sim| {
                        let heal = T::BURSTINITIALFLAT[talent] + T::BURSTINITIALDEF[talent] * total_def(sim, idx);
                        let hb = sim.stat(idx, HEAL);
                        sim.heal_all(idx, "Memo: Survival Guide in Extreme Conditions (Initial)", heal, hb);
                    }),
                    BURST_INITIAL_HEAL,
                );
                for i in 0..5 {
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim: &mut Sim| {
                            let heal = T::BURSTTICKFLAT[talent] + T::BURSTTICKDEF[talent] * total_def(sim, idx);
                            let hb = sim.stat(idx, HEAL);
                            let active = sim.active;
                            sim.heal(idx, active, "Memo: Survival Guide in Extreme Conditions (Tick)", heal, hb);
                        }),
                        BURST_INITIAL_HEAL + i * 120 + 120,
                    );
                }
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 5);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[Action::Swap as usize], AnimState::Burst))
            }
            _ => make_ability(action),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
}
