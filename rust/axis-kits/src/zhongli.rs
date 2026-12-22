use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::zhongli as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ZhongliKit;

const STELE_KIND: i32 = 4;
const PARTICLE_ICD_KEY: &str = "zhongli-particle-icd";
const SHIELD_KEY: &str = "zhongli-jade-shield";

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 6] = {
    let mut t = [[0; FRAMES_LEN]; 6];
    t[0] = init_normal_cancel_slice(11, 30);
    t[0][ATTACK] = 18;
    t[1] = init_normal_cancel_slice(9, 30);
    t[1][ATTACK] = 13;
    t[2] = init_normal_cancel_slice(8, 28);
    t[2][ATTACK] = 19;
    t[3] = init_normal_cancel_slice(16, 34);
    t[3][CHARGE] = 33;
    t[4] = init_normal_cancel_slice(4, 31);
    t[4][ATTACK] = 27;
    t[4][SKILL] = 5;
    t[4][BURST] = 5;
    t[4][DASH] = 5;
    t[4][JUMP] = 5;
    t[5] = init_normal_cancel_slice(29, 54);
    t
};
const ATTACK_HITS: [usize; 6] = [1, 1, 1, 1, 4, 1];
const ATTACK_EARLIEST_CANCEL: [i32; 6] = [11, 9, 8, 16, 4, 29];
const ATTACK_HITMARKS: [&[i32]; 6] = [&[11], &[9], &[8], &[16], &[11, 18, 23, 29], &[29]];
const ATTACK_HALT: [&[f64]; 6] = [&[0.02], &[0.02], &[0.02], &[0.02], &[0.0, 0.0, 0.0, 0.0], &[0.02]];
const ATTACK_DEF_HALT: [&[bool]; 6] = [&[true], &[true], &[true], &[true], &[false, false, false, false], &[true]];
const ATTACK_OFFSETS: [f64; 6] = [0.0, 0.8, 0.5, 1.8, -1.0, 0.2];
const ATTACK_FAN_ANGLES: [f64; 6] = [360.0, 180.0, 360.0, 360.0, 360.0, 360.0];

const SKILL_PRESS_HITMARK: i32 = 24;
const SKILL_HOLD_HITMARK: i32 = 48;
const BURST_HITMARK: i32 = 101;

const ALL_ELEMENTS: [Element; 8] = [
    Element::Pyro,
    Element::Hydro,
    Element::Cryo,
    Element::Electro,
    Element::Geo,
    Element::Anemo,
    Element::Physical,
    Element::Dendro,
];

thread_local! {
    static STELE_SNAP: RefCell<HashMap<usize, (AttackInfo, Snapshot)>> = RefCell::new(HashMap::new());
}

fn a4_attacks(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension >= 4 {
        0.0139 * sim.char_max_hp(idx)
    } else {
        0.0
    }
}

fn a4_skill(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension >= 4 {
        0.019 * sim.char_max_hp(idx)
    } else {
        0.0
    }
}

fn a4_burst(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension >= 4 {
        0.33 * sim.char_max_hp(idx)
    } else {
        0.0
    }
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 90, true);
        if sim.rng.float64() < 0.5 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("zhongli", 1.0, Element::Geo, delay);
        }
    }))
}

fn add_jade_shield(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 1);
    let hp = T::SHIELDBASE[talent] + T::SHIELDPER[talent] * sim.char_max_hp(idx);
    sim.add_shield(idx, shield_type::ZHONGLI_JADE_SHIELD, SHIELD_KEY, -1, hp, 1200, Element::Geo);
    sim.chars[idx].tags.insert("shielded".to_string(), 1);
    let mut i = 0;
    while i <= 1200 {
        sim.add_task(
            Box::new(move |sim| {
                if !sim.shield_active(SHIELD_KEY) {
                    sim.chars[idx].tags.insert("shielded".to_string(), 0);
                    return;
                }
                let pat = sim.pat_circle_on_player(None, 7.5);
                for e in 0..sim.enemies.len() {
                    if sim.enemies[e].alive && pat.target_in_shape(sim.enemies[e].pos, sim.enemies[e].radius) {
                        for ele in ALL_ELEMENTS {
                            sim.add_enemy_resist_mod(e, &format!("zhongli-{}", ele.name()), ele, -0.2, 60, true);
                        }
                    }
                }
            }),
            i,
        );
        i += 18;
    }
}

fn stele_resonance(sim: &mut Sim, idx: usize, src: i32) {
    let alive = sim
        .gadgets
        .iter()
        .any(|g| g.kind == STELE_KIND && g.owner == idx && g.src == src && g.alive);
    if !alive {
        return;
    }
    let Some((ai, snap)) = STELE_SNAP.with(|m| m.borrow().get(&idx).cloned()) else {
        return;
    };
    let stele_info = sim
        .gadgets
        .iter()
        .find(|g| g.kind == STELE_KIND && g.owner == idx && g.src == src && g.alive)
        .map(|g| (g.pos, g.direction));
    if let Some((pos, dir)) = stele_info {
        let atk_pos = calc_offset_point(pos, Point::new(0.0, -4.0), dir);
        let ap = AttackPattern::new_box(atk_pos, 8.0, 8.0, dir);
        sim.queue_attack_with_snap(ai, snap, ap, 0, vec![particle_cb(idx)]);
    }
    sim.add_task(Box::new(move |sim| stele_resonance(sim, idx, src)), 120);
}

fn new_stele(sim: &mut Sim, idx: usize, dur: i32) {
    let flat = a4_skill(sim, idx);
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Stone Stele (Initial)", tag::ELEMENTAL_ART, Element::Geo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 200.0;
    ai.durability = 50.0;
    ai.mult = T::SKILL[talent];
    ai.flat_dmg = flat;
    let dir = sim.player_dir;
    let pos = calc_offset_point(sim.player_pos, Point::new(0.0, 3.0), dir);
    let ap = AttackPattern::new_circle(pos, 2.0, default_direction(), 360.0);
    sim.queue_attack(ai.clone(), ap, 0, 0, vec![particle_cb(idx)]);

    let max_stele = if sim.chars[idx].cons >= 1 { 2 } else { 1 };
    let mut existing: Vec<usize> = sim
        .gadgets
        .iter()
        .enumerate()
        .filter(|(_, g)| g.kind == STELE_KIND && g.owner == idx && g.alive)
        .map(|(i, _)| i)
        .collect();
    if existing.len() >= max_stele {
        let oldest = existing.remove(0);
        sim.gadgets[oldest].alive = false;
    }
    let src = sim.f;
    let g = Gadget {
        key: 0,
        owner: idx,
        pos,
        radius: 1.0,
        direction: dir,
        alive: true,
        duration: dur,
        timer: 0,
        src,
        info: ai,
        snapshot: Snapshot::empty(),
        guoba_flame_range: 0.0,
        callbacks: Vec::new(),
        kind: STELE_KIND,
        core_actor: idx,
        core_src: src,
        char_src: src,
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
            for g in sim.gadgets.iter_mut() {
                if g.kind == STELE_KIND && g.owner == idx && g.src == src {
                    g.alive = false;
                }
            }
        }),
        dur,
    );
    if dur < 120 {
        return;
    }
    let mut tick_ai = AttackInfo::new(idx, "Stone Stele (Tick)", tag::ELEMENTAL_ART, Element::Geo);
    tick_ai.icd_tag = icd_tag::ELEMENTAL_ART;
    tick_ai.icd_group = icd_group::DEFAULT;
    tick_ai.strike_type = StrikeType::Blunt;
    tick_ai.durability = 25.0;
    tick_ai.mult = T::SKILLTICK[talent];
    tick_ai.flat_dmg = flat;
    let snap = snap_for(sim, idx, &mut tick_ai);
    STELE_SNAP.with(|m| {
        m.borrow_mut().insert(idx, (tick_ai, snap));
    });
    sim.add_task(Box::new(move |sim| stele_resonance(sim, idx, src)), 120);
}

impl CharacterKit for ZhongliKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.chars[idx].tags.insert("shielded".to_string(), 0);
        STELE_SNAP.with(|m| {
            m.borrow_mut().remove(&idx);
        });
        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("shielded") => Some(Ok(*sim.chars[idx].tags.get("shielded").unwrap_or(&0) as f64)),
            _ => None,
        }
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
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                for i in 0..ATTACK_HITS[nc] {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = if nc == 1 || nc == 4 { StrikeType::Slash } else { StrikeType::Spear };
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][talent];
                    ai.flat_dmg = a4_attacks(sim, idx);
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let ap = match nc {
                        0 => sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 1.5, 3.8),
                        2 => sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 1.0, 1.5),
                        4 | 5 => sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 1.0, 4.0),
                        1 => sim.pat_circle_fan_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 2.0, ATTACK_FAN_ANGLES[nc]),
                        _ => sim.pat_circle_fan_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 1.7, ATTACK_FAN_ANGLES[nc]),
                    };
                    let hm = ATTACK_HITMARKS[nc][i];
                    sim.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, ATTACK_EARLIEST_CANCEL[nc]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let h = *params.get("hold").unwrap_or(&0);
                let nostele = *params.get("hold_nostele").unwrap_or(&0) > 0;
                let mut dur = *params.get("duration").unwrap_or(&1860);
                if nostele {
                    dur = 1;
                }
                dur = dur.clamp(1, 1860);
                if h > 0 || nostele {
                    let talent = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(idx, "Stone Stele (Hold)", tag::ELEMENTAL_ART, Element::Geo);
                    ai.icd_tag = icd_tag::ELEMENTAL_ART;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 142.9;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLHOLD[talent];
                    ai.flat_dmg = a4_skill(sim, idx);
                    let ap = sim.pat_circle_on_player(None, 10.0);
                    sim.queue_attack(ai, ap, 0, SKILL_HOLD_HITMARK, Vec::new());
                    let max_stele = if sim.chars[idx].cons >= 1 { 2 } else { 1 };
                    let cur = sim.gadgets.iter().filter(|g| g.kind == STELE_KIND && g.owner == idx && g.alive).count();
                    if cur < max_stele {
                        sim.add_task(Box::new(move |sim| new_stele(sim, idx, dur)), SKILL_HOLD_HITMARK);
                    }
                    sim.add_task(Box::new(move |sim| add_jade_shield(sim, idx)), SKILL_HOLD_HITMARK);
                    sim.set_cd_with_delay(idx, Action::Skill, 720, 47);
                    let mut fr = init_abil_slice(96);
                    fr[DASH] = 55;
                    fr[JUMP] = 55;
                    Ok(ActionInfo::abil(fr, 55, AnimState::Skill))
                } else {
                    sim.add_task(Box::new(move |sim| new_stele(sim, idx, dur)), SKILL_PRESS_HITMARK);
                    sim.set_cd_with_delay(idx, Action::Skill, 240, 22);
                    let mut fr = init_abil_slice(38);
                    fr[ATTACK] = 37;
                    fr[BURST] = 38;
                    fr[DASH] = 23;
                    fr[JUMP] = 23;
                    fr[SWAP] = 37;
                    Ok(ActionInfo::abil(fr, 23, AnimState::Skill))
                }
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Planet Befall", tag::ELEMENTAL_BURST, Element::Geo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 500.0;
                ai.durability = 100.0;
                ai.mult = T::BURST[talent];
                ai.flat_dmg = a4_burst(sim, idx);
                let r = if sim.chars[idx].cons >= 4 { 9.0 } else { 7.5 };
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 5.0)), r);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());
                if sim.chars[idx].cons >= 2 {
                    add_jade_shield(sim, idx);
                }
                sim.set_cd(idx, Action::Burst, 720);
                sim.consume_energy(idx, 7);
                let mut fr = init_abil_slice(139);
                fr[DASH] = 123;
                fr[JUMP] = 123;
                fr[SWAP] = 138;
                Ok(ActionInfo::abil(fr, 123, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
