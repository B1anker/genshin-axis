use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::travelerhydro as t;
use axis_gcsl::attr::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;
pub struct TravelerHydroKit;
const NORMAL: [[[i32; FRAMES_LEN]; 5]; 2] = {
    let mut f = [[[0; FRAMES_LEN]; 5]; 2];
    f[0][0] = init_normal_cancel_slice(13, 28);
    f[0][0][ATTACK] = 17;
    f[0][1] = init_normal_cancel_slice(13, 28);
    f[0][1][ATTACK] = 26;
    f[0][2] = init_normal_cancel_slice(16, 36);
    f[0][2][ATTACK] = 32;
    f[0][3] = init_normal_cancel_slice(30, 45);
    f[0][3][ATTACK] = 39;
    f[0][4] = init_normal_cancel_slice(25, 69);
    f[1][0] = init_normal_cancel_slice(16, 32);
    f[1][0][ATTACK] = 24;
    f[1][1] = init_normal_cancel_slice(10, 23);
    f[1][1][ATTACK] = 21;
    f[1][2] = init_normal_cancel_slice(19, 39);
    f[1][2][ATTACK] = 27;
    f[1][3] = init_normal_cancel_slice(23, 45);
    f[1][3][ATTACK] = 38;
    f[1][4] = init_normal_cancel_slice(14, 64);
    f
};
fn gender(s: &Sim, idx: usize) -> usize {
    if s.chars[idx].key == "luminehydro" {
        1
    } else {
        0
    }
}
fn shield(s: &mut Sim, idx: usize) {
    s.add_shield(idx, shield_type::TRAVELER_HYDRO_C4, "travelerhydro-c4",
        idx as i32,
        0.1 * s.char_max_hp(idx),
        900,
        Element::Hydro,
    );
}
fn drops(idx: usize) -> AttackCallback {
    let count = Rc::new(Cell::new(0));
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if s.chars[idx].ascension >= 1
            && count.get() < 4
            && !s.mod_active(idx, "sourcewater-droplet-icd")
        {
            count.set(count.get() + 1);
            let center = calc_offset_point(s.player_pos, Point::new(0.0, 3.5), s.player_dir);
            let pos = s.calc_random_point_from_center(center, 0.3, 3.0);
            crate::neuvillette::add_drop_kind(s, idx, pos, 7);
            let first = s.gadgets.len() - 1;
            crate::neuvillette::add_drop_kind(s, idx, pos, 7);
            let second = s.gadgets.len() - 1;
            s.gadgets[first].key = s.gadgets[second].key;
            s.add_status(idx, "sourcewater-droplet-icd", 60, true);
        }
        if s.chars[idx].cons >= 4 && !s.mod_active(idx, "travelerhydro-c4-icd") {
            shield(s, idx);
            s.add_status(idx, "travelerhydro-c4-icd", 120, true);
        }
    }))
}
fn particle(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || s.mod_active(idx, "travelerhydro-particle-icd") {
            return;
        }
        s.add_status(idx, "travelerhydro-particle-icd", 18, true);
        let n = if s.rng.float64() < 0.33 { 4.0 } else { 3.0 };
        let key = s.chars[idx].key.clone();
        s.queue_particle(&key, n, Element::Hydro, s.chars[idx].particle_delay);
    }))
}
fn torrent(s: &mut Sim, idx: usize, hit: i32, thorn: i32) {
    let mut ai = AttackInfo::new(idx, "Torrent Surge", tag::ELEMENTAL_ART, Element::Hydro);
    ai.durability = 25.0;
    ai.mult = t::SKILLPRESS[char_talent(s, idx, 1)];
    if s.chars[idx].ascension >= 4 {
        ai.flat_dmg = s.var(idx, "travelerhydro-a4");
        s.set_var(idx, "travelerhydro-a4", 0.0);
    }
    let pat = s.pat_box_on_player(None, 1.2, 15.0);
    s.queue_attack(ai, pat.clone(), hit, hit, vec![particle(idx)]);
    if !s.mod_active(idx, "travelerhydro-spiritbreath-icd") {
        let mut ai = AttackInfo::new(
            idx,
            "Spiritbreath Thorn",
            tag::ELEMENTAL_ART,
            Element::Hydro,
        );
        ai.strike_type = StrikeType::Pierce;
        ai.mult = t::SPIRITBREATHTHORN[char_talent(s, idx, 1)];
        ai.can_be_defense_halted = true;
        s.queue_attack(ai, pat, thorn, thorn, Vec::new());
        s.add_status(idx, "travelerhydro-spiritbreath-icd", 540, true);
    }
}
fn pickup(s: &mut Sim, idx: usize, count: usize) {
    let gs: Vec<usize> = s
        .gadgets
        .iter()
        .enumerate()
        .filter(|(_, g)| g.alive && matches!(g.kind, 5 | 6 | 7))
        .map(|(i, _)| i)
        .collect();
    let mut remaining = count;
    for g in gs {
        if remaining == 0 {
            break;
        }
        if !s.gadgets[g].alive {
            continue;
        }
        remaining -= 1;
        let key = s.gadgets[g].key;
        for drop in &mut s.gadgets {
            if drop.key == key {
                drop.alive = false;
            }
        }
        s.heal(
            idx,
            idx,
            "Spotless Waters",
            0.07 * s.char_max_hp(idx),
            s.stat(idx, HEAL),
        );
        if s.chars[idx].cons >= 1 {
            s.add_energy(idx, "travelerhydro-c1", 2.0);
        }
        if s.chars[idx].cons >= 6 {
            let target = (0..s.chars.len()).fold(idx, |lowest, i| {
                if s.chars[i].hp_ratio < s.chars[lowest].hp_ratio {
                    i
                } else {
                    lowest
                }
            });
            s.heal(
                idx,
                target,
                "Tides of Justice",
                0.06 * s.char_max_hp(target),
                s.stat(idx, HEAL),
            );
        }
    }
}
pub fn register_story(s: &mut Sim, idx: usize) {
    let params = s.chars[idx].params.clone();
    let m: StatFn = Box::new(move |_, _| {
        let mut v = new_stats();
        if *params.get("base_atk_buff").unwrap_or(&1) == 1 {
            v[BASE_ATK] += 3.0;
        }
        if *params.get("skirk_story_buff").unwrap_or(&1) == 1 {
            v[BASE_ATK] += 7.0;
            v[EM] += 15.0;
            v[BASE_HP] += 50.0;
        }
        if *params.get("true_moon_story_buff").unwrap_or(&1) == 1 {
            v[CR] += 0.1;
            v[DEFP] += 0.2;
            v[ER] += 0.2;
            v[EM] += 60.0;
            v[HPP] += 0.2;
            v[ATKP] += 0.2;
            v[CD] += 0.2;
        }
        Some(v)
    });
    s.add_stat_mod(
        idx,
        "traveler-story-quest-buffs",
        -1,
        false,
        NO_STAT,
        false,
        m,
        None,
    );
}
impl CharacterKit for TravelerHydroKit {
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        s.subscribe(EV_STATE_CHANGE, "travelerhydro-c4-remove", move |s, e| {
            if let Event::StateChange { prev, .. } = e {
                if *prev == AnimState::Skill
                    && s.anim_state_char == idx as i32
                    && s.chars[idx].cons >= 4
                {
                    for sh in &mut s.shields {
                        if sh.key == "travelerhydro-c4" {
                            sh.expiry = s.f + 1;
                        }
                    }
                }
            }
        });
        Ok(())
    }
    fn action(
        &mut self,
        s: &mut Sim,
        idx: usize,
        a: Action,
        p: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        let g = gender(s, idx);
        match a {
            Action::Attack => {
                let n = s.chars[idx].normal_counter as usize;
                let hit = [[13, 13, 16, 30, 25], [16, 10, 19, 23, 14]][g][n];
                let mut ai =
                    AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = t::ATTACK[n][char_talent(s, idx, 0)];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames =
                    [[1.8, 1.8, 3.6, 5.4, 7.2], [1.8, 1.8, 3.6, 3.6, 6.0]][g][n];
                ai.can_be_defense_halted = true;
                let off = Some(Point::new(
                    0.0,
                    [[0.0, 0.6, 0.4, 0.6, 0.6], [1.0, 0.0, 0.7, 0.7, 1.0]][g][n],
                ));
                let r = [[1.4, 1.7, 1.5, 1.7, 1.75], [1.6, 1.4, 1.5, 1.5, 1.6]][g][n];
                let pat = if g == 0 && (n == 0 || n == 2) || g == 1 && n == 1 {
                    s.pat_box_on_player(off, r, 2.2)
                } else {
                    s.pat_circle_fan_on_player(
                        off,
                        r,
                        if g == 0 && n == 1 {
                            180.0
                        } else if g == 0 && n == 4 {
                            240.0
                        } else {
                            360.0
                        },
                    )
                };
                s.queue_attack(ai, pat, hit, hit, Vec::new());
                let info = normal_attack_info(s, idx, &NORMAL[g], n, hit);
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Charge => {
                let hit = if g == 0 { [9, 20] } else { [14, 25] };
                for (i, h) in hit.into_iter().enumerate() {
                    let mut ai =
                        AttackInfo::new(idx, &format!("Charge {i}"), tag::EXTRA, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = t::CHARGE[g][i][char_talent(s, idx, 0)];
                    let pat = s.pat_circle_on_player(None, 2.2);
                    s.queue_attack(ai, pat, h, h, Vec::new());
                }
                let mut f = init_abil_slice(if g == 0 { 55 } else { 58 });
                f[SKILL] = if g == 0 { 37 } else { 34 };
                f[BURST] = if g == 0 { 36 } else { 35 };
                f[DASH] = hit[1];
                f[JUMP] = hit[1];
                f[SWAP] = if g == 0 { 44 } else { 25 };
                Ok(ActionInfo::abil(f, hit[1], AnimState::ChargeAttack))
            }
            Action::Skill => {
                let hold = *p.get("hold").unwrap_or(&0) == 1;
                let ticks = if hold {
                    22
                } else {
                    (*p.get("hold_ticks").unwrap_or(&0)).clamp(0, 22)
                };
                let travel = *p.get("travel").unwrap_or(&6);
                if s.chars[idx].cons >= 4 {
                    shield(s, idx);
                }
                if ticks == 0 {
                    torrent(s, idx, if g == 0 { 25 } else { 26 }, 70);
                    s.set_cd_with_delay(idx, Action::Skill, 600, 24);
                    let mut f = init_abil_slice(if g == 0 { 45 } else { 44 });
                    f[ATTACK] = if g == 0 { 44 } else { 43 };
                    f[BURST] = 44;
                    f[DASH] = if g == 0 { 40 } else { 41 };
                    f[JUMP] = if g == 0 { 41 } else { 40 };
                    f[WALK] = 44;
                    f[SWAP] = 43;
                    return Ok(ActionInfo::abil(f, 40, AnimState::Skill));
                }
                let extend = 15 * (ticks - 1);
                let cb = drops(idx);
                for i in 0..ticks {
                    let cb = cb.clone();
                    s.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            let mut ai = AttackInfo::new(
                                idx,
                                "Dewdrop (Hold)",
                                tag::ELEMENTAL_ART_HOLD,
                                Element::Hydro,
                            );
                            ai.icd_tag = icd_tag::TRAVELER_DEWDROP;
                            ai.icd_group = icd_group::TRAVELER_DEWDROP;
                            ai.strike_type = StrikeType::Slash;
                            ai.durability = 25.0;
                            ai.mult = t::SKILLDEWDROP[char_talent(s, idx, 1)];
                            if !s.mod_active(idx, "travelerhydro-losing-hp-icd")
                                && s.chars[idx].hp_ratio > 0.5
                            {
                                ai.flat_dmg =
                                    t::DEWDROPBONUS[char_talent(s, idx, 1)] * s.char_max_hp(idx);
                                let amount = 0.04 * s.current_hp(idx);
                                s.drain_hp(idx, "Suffusion", amount);
                                if s.chars[idx].ascension >= 4 {
                                    s.set_var(
                                        idx,
                                        "travelerhydro-a4",
                                        (s.var(idx, "travelerhydro-a4") + amount * 0.45)
                                            .min(5000.0),
                                    );
                                }
                                s.add_status(idx, "travelerhydro-losing-hp-icd", 54, true);
                            }
                            let pat =
                                pat_box_player_to_primary(s, Some(Point::new(0.0, -0.4)), 0.3, 1.3);
                            s.queue_attack(ai, pat, 0, 1, vec![cb]);
                        }),
                        54 + 15 * i + travel,
                    );
                }
                torrent(s, idx, 57 + extend, 103 + extend);
                s.set_cd_with_delay(idx, Action::Skill, 600, 56 + extend);
                let mut f = init_abil_slice(if g == 0 { 90 + extend } else { 89 + extend });
                f[ATTACK] = 81 + extend;
                f[SKILL] = 81 + extend;
                f[BURST] = 81 + extend;
                f[DASH] = 74 + extend;
                f[JUMP] = if g == 0 { 74 + extend } else { 73 + extend };
                f[WALK] = if g == 0 { 81 + extend } else { 80 + extend };
                Ok(ActionInfo::abil(
                    f,
                    if g == 0 { 74 + extend } else { 73 + extend },
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                let mut ai =
                    AttackInfo::new(idx, "Rising Waters", tag::ELEMENTAL_BURST, Element::Hydro);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::TRAVELER_BURST;
                ai.durability = 25.0;
                ai.mult = t::BURSTDOT[char_talent(s, idx, 2)];
                let snap = snap_for(s, idx, &mut ai);
                let ticks = if s.chars[idx].cons >= 2 { 14 } else { 8 };
                let speed = if s.chars[idx].cons >= 2 { 1.05 } else { 1.5 };
                let initial = s.player_pos.add(Point::new(0.5, 0.5));
                for i in 0..ticks {
                    let pos =
                        calc_offset_point(initial, Point::new(0.0, speed * i as f64), s.player_dir);
                    let pat = AttackPattern::new_circle(pos, 0.15, default_direction(), 360.0);
                    s.queue_attack_with_snap(
                        ai.clone(),
                        snap.clone(),
                        pat,
                        if g == 0 { 34 + 30 * i } else { 36 + 30 * i },
                        Vec::new(),
                    );
                }
                s.set_cd(idx, Action::Burst, 1200);
                s.consume_energy(idx, if g == 0 { 4 } else { 6 });
                let mut f = init_abil_slice(78);
                f[ATTACK] = if g == 0 { 76 } else { 77 };
                if g == 1 {
                    f[SKILL] = 77;
                    f[DASH] = 77;
                }
                f[JUMP] = 77;
                f[SWAP] = 76;
                Ok(ActionInfo::abil(f, 76, AnimState::Burst))
            }
            Action::Dash => {
                if s.chars[idx].ascension >= 1 {
                    pickup(
                        s,
                        idx,
                        (*p.get("pickup_droplets").unwrap_or(&0)).max(0) as usize,
                    );
                }
                Ok(s.default_dash(idx, p))
            }
            Action::Jump => Ok(s.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
