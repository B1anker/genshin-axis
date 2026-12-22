use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::lynette as t;
use axis_gcsl::attr::*;
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

pub struct LynetteKit;
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut f = [[0; FRAMES_LEN]; 4];
    f[0] = init_normal_cancel_slice(17, 30);
    f[0][ATTACK] = 24;
    f[0][CHARGE] = 25;
    f[1] = init_normal_cancel_slice(13, 27);
    f[1][ATTACK] = 16;
    f[1][CHARGE] = 25;
    f[2] = init_normal_cancel_slice(31, 47);
    f[2][ATTACK] = 35;
    f[3] = init_normal_cancel_slice(29, 68);
    f[3][ATTACK] = 60;
    f
};

fn drain(sim: &mut Sim, idx: usize, count: i32) {
    if count >= 3 {
        return;
    }
    let amount = sim.current_hp(idx) * 0.06;
    sim.drain_hp(idx, "Enigmatic Feint", amount);
    sim.queue_char_task(idx, Box::new(move |s| drain(s, idx, count + 1)), 60);
}
fn skill_hit(sim: &mut Sim, idx: usize, hold: bool) {
    let mut ai = AttackInfo::new(idx, "Enigmatic Feint", tag::ELEMENTAL_ART, Element::Anemo);
    ai.strike_type = StrikeType::Spear;
    ai.durability = 25.0;
    ai.mult = t::SKILL[char_talent(sim, idx, 1)];
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;
    let once = Rc::new(Cell::new(false));
    let cb: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if !s.mod_active(idx, "lynette-particle-icd") {
            s.add_status(idx, "lynette-particle-icd", 36, true);
            s.queue_particle("lynette", 4.0, Element::Anemo, s.chars[idx].particle_delay);
        }
        if !once.replace(true) {
            let heal = s.char_max_hp(idx) * 0.25;
            s.heal(idx, idx, "Enigmatic Feint", heal, s.stat(idx, HEAL));
            s.queue_char_task(idx, Box::new(move |s| drain(s, idx, 0)), 60);
        }
    }));
    let pat = sim.pat_box_on_player(
        Some(Point::new(0.0, -0.5)),
        1.8,
        if hold { 5.0 } else { 4.5 },
    );
    sim.queue_attack(ai, pat, 0, 0, vec![cb]);
    if !sim.mod_active(idx, "lynette-aligned-icd") {
        sim.add_status(idx, "lynette-aligned-icd", 600, true);
        let mut ai = AttackInfo::new(
            idx,
            "Surging Blade (lynette)",
            tag::ELEMENTAL_ART,
            Element::Anemo,
        );
        ai.strike_type = StrikeType::Spear;
        ai.mult = t::SKILLALIGNED[char_talent(sim, idx, 1)];
        ai.hitlag_factor = 0.01;
        ai.can_be_defense_halted = true;
        let pat = sim.pat_box_on_player(Some(Point::new(0.0, -0.3)), 1.2, 4.5);
        let d = if hold { 28 } else { 30 };
        sim.queue_attack(ai, pat, d, d, Vec::new());
    }
}
fn c6(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    sim.add_char_infusion(
        idx,
        "lynette-c6-infusion",
        Element::Anemo,
        vec![tag::NORMAL, tag::EXTRA, tag::PLUNGE],
        384,
        true,
    );
    let amount: StatFn = Box::new(|_, _| {
        let mut v = new_stats();
        v[ANEMO_P] = 0.2;
        Some(v)
    });
    sim.add_stat_mod(
        idx,
        "lynette-c6-buff",
        384,
        true,
        ANEMO_P,
        false,
        amount,
        None,
    );
}
fn absorb(sim: &mut Sim, g: usize, ele: Element, travel: i32) {
    if !sim.gadgets[g].alive {
        return;
    }
    let idx = sim.gadgets[g].owner;
    let pos = sim.gadgets[g].pos;
    let remaining = sim.gadgets[g].duration;
    sim.gadgets[g].alive = false;
    if sim.chars[idx].ascension >= 4 {
        let amount: AttackFn = Box::new(|_, _, ai, _, _| {
            if ai.attack_tag != tag::ELEMENTAL_BURST {
                return None;
            }
            let mut v = new_stats();
            v[DMG_P] = 0.15;
            Some(v)
        });
        sim.add_attack_mod(idx, "lynette-a4", remaining, false, amount);
    }
    for d in (134..=remaining).step_by(134) {
        sim.add_task(
            Box::new(move |s| {
                let pat = AttackPattern::new_circle(pos, 15.0, default_direction(), 360.0);
                let enemies: Vec<usize> = s
                    .enemies
                    .iter()
                    .enumerate()
                    .filter(|(_, e)| e.alive && pat.shape.point_in_shape(e.pos))
                    .map(|(i, _)| i)
                    .collect();
                if enemies.is_empty() {
                    return;
                }
                let e = enemies[s.rng.intn(enemies.len() as i32) as usize];
                let center = s.enemies[e].pos;
                for _ in 0..if s.chars[idx].cons >= 2 { 2 } else { 1 } {
                    let mut ai = AttackInfo::new(idx, "Vivid Shot", tag::ELEMENTAL_BURST, ele);
                    ai.icd_tag = icd_tag::ELEMENTAL_BURST_ANEMO;
                    ai.strike_type = StrikeType::Pierce;
                    ai.durability = 25.0;
                    ai.mult = t::VIVID[char_talent(s, idx, 2)];
                    s.queue_attack(
                        ai,
                        AttackPattern::new_circle(center, 1.0, default_direction(), 360.0),
                        0,
                        travel,
                        Vec::new(),
                    );
                }
            }),
            d,
        );
    }
}
fn spawn_box(sim: &mut Sim, idx: usize, travel: i32) {
    let pos = calc_offset_point(sim.player_pos, Point::new(0.0, 1.8), sim.player_dir);
    sim.add_status(idx, "lynette-q", 754, false);
    let mut initial = AttackInfo::new(
        idx,
        "Magic Trick: Astonishing Shift",
        tag::ELEMENTAL_BURST,
        Element::Anemo,
    );
    initial.icd_tag = icd_tag::ELEMENTAL_BURST;
    initial.durability = 25.0;
    initial.mult = t::BURST[char_talent(sim, idx, 2)];
    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 1.5)), 4.5);
    sim.queue_attack(initial, pat, 4, 4, Vec::new());
    for d in (122..=754).step_by(59) {
        let mut ai = AttackInfo::new(idx, "Bogglecat Box", tag::ELEMENTAL_BURST, Element::Anemo);
        ai.icd_tag = icd_tag::ELEMENTAL_BURST;
        ai.durability = 25.0;
        ai.mult = t::BOGGLECAT[char_talent(sim, idx, 2)];
        sim.queue_attack(
            ai,
            AttackPattern::new_circle(pos, 6.0, default_direction(), 360.0),
            d,
            d,
            Vec::new(),
        );
    }
    let icds = Rc::new(RefCell::new(
        HashMap::<(usize, u32, usize), (i32, i32)>::new(),
    ));
    let on_hit = Rc::new(RefCell::new(
        move |s: &mut Sim, g: usize, a: &mut AttackEvent| {
            if a.info.durability <= 0.0 {
                return;
            }
            let tag = a.info.icd_tag;
            let grp = a.info.icd_group;
            if tag != icd_tag::NONE {
                let key = (a.info.actor_index, tag, grp);
                let mut map = icds.borrow_mut();
                let entry = map.entry(key).or_insert((0, 0));
                if s.f >= entry.0 {
                    *entry = (s.f + icd_reset_timer(grp), 0);
                }
                let value = ele_application_seq(grp, entry.1);
                entry.1 += 1;
                if value <= 0.0 {
                    return;
                }
            }
            if matches!(
                a.info.element,
                Element::Cryo | Element::Pyro | Element::Hydro | Element::Electro
            ) {
                absorb(s, g, a.info.element, travel);
            }
        },
    ));
    let on_tick = Rc::new(RefCell::new(move |s: &mut Sim, g: usize| {
        if (s.gadgets[g].timer + 1) % 18 != 0 {
            return;
        }
        let pat = AttackPattern::new_circle(s.gadgets[g].pos, 0.48, default_direction(), 360.0);
        for ele in [
            Element::Cryo,
            Element::Pyro,
            Element::Hydro,
            Element::Electro,
        ] {
            if s.enemies.iter().enumerate().any(|(e, en)| {
                s.attack_will_land_enemy(e, &pat)
                    && (en.has_aura(ele)
                        || (ele == Element::Cryo && en.aura_dura(mod_key::FROZEN) > ZERO_DUR)
                        || (ele == Element::Pyro && en.aura_dura(mod_key::BURNING) > ZERO_DUR))
            }) {
                absorb(s, g, ele, travel);
                return;
            }
            if ele == Element::Pyro
                && s.gadgets.iter().enumerate().any(|(other, gadget)| {
                    gadget.kind == 0
                        && gadget.timer >= 103
                        && gadget.timer <= 413
                        && (3..=13).contains(&(gadget.timer % 100))
                        && s.attack_will_land_gadget(other, &pat)
                })
            {
                absorb(s, g, ele, travel);
                return;
            }
            if let Some(key) = mod_key::from_element(ele) {
                if pat.hits_circle(s.player_pos, s.player_radius) && s.player_aura[key] > ZERO_DUR {
                    absorb(s, g, ele, travel);
                    return;
                }
            }
        }
    }));
    let g = Gadget {
        key: 0,
        owner: idx,
        pos,
        radius: 1.0,
        direction: default_direction(),
        alive: true,
        duration: 754,
        timer: 0,
        src: sim.f,
        info: AttackInfo::new(idx, "Bogglecat Box", tag::NONE, Element::NoElement),
        snapshot: Snapshot::empty(),
        guoba_flame_range: 0.0,
        callbacks: Vec::new(),
        kind: 3,
        core_actor: idx,
        core_src: sim.f,
        char_src: sim.f,
        ele: Element::NoElement,
        earliest_pickup: 0,
        shield_hp: 0.0,
        shield_em_bonus: 0.0,
        on_hit: Some(on_hit),
        on_tick: Some(on_tick),
        typ: 0,
        think_interval: 0,
        since_last_think: 0,
        on_think: None,
        on_kill: None,
        on_expiry: None,
        stellar: None,
        bountiful: false,
    };
    sim.add_gadget(g);
}
impl CharacterKit for LynetteKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 4 {
            sim.set_num_charges(idx, Action::Skill, 2);
        }
        Ok(())
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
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
                let hits: &[i32] = match n {
                    0 => &[17],
                    1 => &[13],
                    2 => &[23, 31],
                    _ => &[29],
                };
                for (i, &hit) in hits.iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = t::ATTACK[n][i][char_talent(sim, idx, 0)];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = match (n, i) {
                        (0, _) | (1, _) => 1.8,
                        (2, 0) => 3.6,
                        _ => 0.0,
                    };
                    ai.can_be_defense_halted = n < 2 || (n == 2 && i == 0);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            let pat = match n {
                                0 => s.pat_circle_on_player(Some(Point::new(0.0, 0.3)), 2.0),
                                1 => s.pat_box_on_player(Some(Point::new(0.0, -0.3)), 1.8, 2.8),
                                2 => s.pat_box_on_player(Some(Point::new(0.0, 0.0)), 1.5, 2.5),
                                _ => s.pat_box_on_player(Some(Point::new(0.0, 0.0)), 2.2, 2.5),
                            };
                            s.queue_attack(ai, pat, 0, 0, Vec::new());
                        }),
                        hit,
                    );
                }
                let info = normal_attack_info(sim, idx, &FRAMES, n, *hits.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                for i in 0..2 {
                    let mut ai =
                        AttackInfo::new(idx, &format!("Charge {i}"), tag::EXTRA, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = t::CHARGE[i][char_talent(sim, idx, 0)];
                    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 0.8)), 2.2);
                    sim.queue_attack(ai, pat, 12 + i as i32, 12 + i as i32, Vec::new());
                }
                let mut f = init_abil_slice(51);
                f[ATTACK] = 42;
                f[SKILL] = 31;
                f[BURST] = 32;
                f[DASH] = 13;
                f[JUMP] = 13;
                f[SWAP] = 13;
                Ok(ActionInfo::abil(f, 13, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let hold = *params.get("hold").unwrap_or(&0);
                let is_hold = hold > 0;
                let duration = if is_hold { hold.min(150) + 34 } else { 0 };
                let hit = if is_hold { duration + 16 } else { 28 };
                let c6_at = if is_hold { duration + 5 } else { 17 };
                let cd_at = if is_hold { duration + 14 } else { 26 };
                sim.queue_char_task(idx, Box::new(move |s| skill_hit(s, idx, is_hold)), hit);
                sim.queue_char_task(idx, Box::new(move |s| c6(s, idx)), c6_at);
                sim.set_cd_with_delay(idx, Action::Skill, 720, cd_at);
                let mut f = init_abil_slice(if is_hold { duration + 41 } else { 58 });
                if is_hold {
                    f[ATTACK] = duration + 29;
                    f[SKILL] = duration + 29;
                    f[BURST] = duration + 29;
                    f[DASH] = duration + 28;
                    f[JUMP] = duration + 31;
                    f[SWAP] = duration + 27;
                } else {
                    f[ATTACK] = 43;
                    f[SKILL] = 44;
                    f[BURST] = 45;
                    f[DASH] = 44;
                    f[JUMP] = 43;
                    f[SWAP] = 42;
                }
                Ok(ActionInfo::abil(f, f[SWAP], AnimState::Skill))
            }
            Action::Burst => {
                if sim.chars[idx].ascension >= 1 {
                    let types: HashSet<_> = sim.chars.iter().map(|c| c.element as i32).collect();
                    let buff = 0.08 + (types.len().saturating_sub(1) as f64) * 0.04;
                    for target in 0..sim.chars.len() {
                        let a: StatFn = Box::new(move |_, _| {
                            let mut v = new_stats();
                            v[ATKP] = buff;
                            Some(v)
                        });
                        sim.add_stat_mod(target, "lynette-a1", 600, true, ATKP, false, a, None);
                    }
                }
                let travel = *params.get("vivid_travel").unwrap_or(&15);
                sim.add_task(Box::new(move |s| spawn_box(s, idx, travel)), 14);
                sim.set_cd(idx, Action::Burst, 1080);
                sim.consume_energy(idx, 6);
                let mut f = init_abil_slice(56);
                f[ATTACK] = 55;
                f[DASH] = 46;
                f[JUMP] = 44;
                f[WALK] = 50;
                f[SWAP] = 43;
                Ok(ActionInfo::abil(f, 43, AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge => {
                if sim.airborne != AirborneSource::Xianyun {
                    return Err(format!("{} can only be used while airborne", action.name()));
                }
                let high = action == Action::HighPlunge;
                let talent = char_talent(sim, idx, 0);
                let off = Some(Point::new(0.0, 1.0));
                if *params.get("collision").unwrap_or(&0) > 0 {
                    let mut ai =
                        AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
                    ai.strike_type = StrikeType::Slash;
                    ai.mult = t::COLLISION[talent];
                    let pat = sim.pat_circle_on_player(off, 1.0);
                    sim.queue_attack(ai, pat, 39, 39, Vec::new());
                }
                let hit = if high { 47 } else { 45 };
                let mut ai = AttackInfo::new(
                    idx,
                    if high { "High Plunge" } else { "Low Plunge" },
                    tag::PLUNGE,
                    Element::Physical,
                );
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = if high { 150.0 } else { 100.0 };
                ai.durability = 25.0;
                ai.mult = if high {
                    t::HIGHPLUNGE[talent]
                } else {
                    t::LOWPLUNGE[talent]
                };
                let pat = sim.pat_circle_on_player(off, if high { 5.0 } else { 3.0 });
                sim.queue_attack(ai, pat, hit, hit, Vec::new());
                let mut f = init_abil_slice(if high { 75 } else { 73 });
                f[ATTACK] = if high { 59 } else { 58 };
                f[SKILL] = 58;
                f[BURST] = if high { 59 } else { 58 };
                f[DASH] = hit;
                f[WALK] = if high { 74 } else { 72 };
                f[SWAP] = if high { 61 } else { 59 };
                Ok(ActionInfo::abil(f, hit, AnimState::PlungeAttack))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
