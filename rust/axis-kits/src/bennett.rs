use std::collections::HashMap;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::bennett as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct BennettKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(13, 33);
    t[0][ATTACK] = 20;
    t[1] = init_normal_cancel_slice(9, 27);
    t[1][ATTACK] = 17;
    t[2] = init_normal_cancel_slice(13, 46);
    t[2][ATTACK] = 37;
    t[3] = init_normal_cancel_slice(25, 48);
    t[3][ATTACK] = 44;
    t[4] = init_normal_cancel_slice(24, 60);
    t
};
const ATTACK_HITMARKS: [i32; 5] = [13, 9, 13, 25, 24];
const ATTACK_HITLAG: [f64; 5] = [0.03, 0.03, 0.06, 0.09, 0.12];
const ATTACK_HITBOXES: [&[f64]; 5] = [&[1.2], &[1.2], &[2.0], &[1.0, 3.5], &[2.0]];
const ATTACK_OFFSETS: [f64; 5] = [0.8, 0.8, 0.6, 0.3, 0.8];
const ATTACK_FAN: [f64; 5] = [360.0, 360.0, 30.0, 360.0, 360.0];

fn a1(sim: &Sim, idx: usize, cd: i32) -> i32 {
    if sim.chars[idx].ascension < 1 {
        return cd;
    }
    (cd as f64 * 0.8) as i32
}
fn a4_cd(sim: &Sim, idx: usize, cd: i32) -> i32 {
    if sim.chars[idx].ascension < 4 || !sim.mod_active(idx, "bennett-field") {
        return cd;
    }
    (cd as f64 * 0.5) as i32
}

fn press_particle_cb(idx: usize) -> AttackCallback {
    use std::cell::RefCell;
    use std::rc::Rc;
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, "bennett-press-particle-icd") {
            return;
        }
        sim.add_status(idx, "bennett-press-particle-icd", 18, true);
        let mut count = 2.0;
        if sim.rng.float64() < 0.25 {
            count = 3.0;
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("bennett", count, Element::Pyro, delay);
    }))
}
fn hold_particle_cb(idx: usize) -> AttackCallback {
    use std::cell::RefCell;
    use std::rc::Rc;
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, "bennett-hold-particle-icd") {
            return;
        }
        sim.add_status(idx, "bennett-hold-particle-icd", 90, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("bennett", 3.0, Element::Pyro, delay);
    }))
}

const SKILL_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_abil_slice(42);
    t[0][DASH] = 22;
    t[0][JUMP] = 23;
    t[0][SWAP] = 41;
    t[1] = init_abil_slice(98);
    t[1][BURST] = 97;
    t[1][DASH] = 65;
    t[1][JUMP] = 66;
    t[1][SWAP] = 96;
    t[2] = init_abil_slice(107);
    t[2][DASH] = 95;
    t[2][JUMP] = 95;
    t[2][SWAP] = 106;
    t[3] = init_abil_slice(343);
    t[3][SKILL] = 339;
    t[3][BURST] = 339;
    t[3][DASH] = 231;
    t[3][JUMP] = 340;
    t[3][SWAP] = 337;
    t[4] = init_abil_slice(175);
    t[4][DASH] = 171;
    t[4][JUMP] = 174;
    t[4][SWAP] = 175;
    t
};

fn bennett_field_tick(sim: &mut Sim, idx: usize, stats: Stats, first_tick: bool, area_circle: (Point, f64)) {
    let (center, radius) = area_circle;
    let area = AttackPattern::new_circle(center, radius, sim.player_dir, 360.0);
    if !sim.player_in_shape(&area) {
        return;
    }
    let active = sim.active;
    let talent = char_talent(sim, idx, 2);
    let cons = sim.chars[idx].cons;
    let hpplus = stats[HEAL];
    let heal = T::BURSTHP[talent] + T::BURSTHPP[talent] * sim.char_max_hp(idx);
    let mut pc = T::BURSTATK[talent];
    if cons >= 1 {
        pc += 0.2;
    }
    let mut m = new_stats();
    m[ATK] = pc * sim.stat(idx, BASE_ATK);
    if cons >= 6 {
        m[PYRO_P] = 0.15;
    }
    if !first_tick && sim.chars[active].hp_ratio < 0.7 {
        sim.heal(idx, active, "Inspiration Field", heal, hpplus);
    }
    let threshold = if cons >= 1 { 0.0 } else { 0.7 };
    if sim.chars[active].hp_ratio > threshold {
        if cons >= 6 {
            let wc = sim.chars[active].weapon_class;
            if matches!(wc, WeaponClass::Claymore | WeaponClass::Spear | WeaponClass::Sword) {
                sim.infusions[active] = Some(Infusion {
                    key: "bennett-fire-weapon".into(),
                    ele: Element::Pyro,
                    tags: vec![tag::NORMAL, tag::EXTRA, tag::PLUNGE],
                    expiry: (sim.f + 126) as f64,
                    ignore_override: false,
                });
            }
        }
        let amount: StatFn = Box::new(move |_, _| Some(m));
        sim.add_stat_mod(active, "bennett-field", 126, true, NO_STAT, true, amount, None);
    }
}

fn bennett_burst_tick(sim: &mut Sim, idx: usize, stats: Stats, first_tick: bool, center: Point, radius: f64) {
    bennett_field_tick(sim, idx, stats, first_tick, (center, radius));
}

impl CharacterKit for BennettKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 2 {
            let amount: StatFn = Box::new(|sim, ci| {
                if sim.chars[ci].hp_ratio < 0.7 {
                    let mut st = new_stats();
                    st[ER] = 0.3;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_stat_mod(idx, "bennett-c2", -1, false, ER, false, amount, None);
        }
        Ok(())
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
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.mult = T::ATTACK[n][talent];
                let off = Some(Point::new(0.0, ATTACK_OFFSETS[n]));
                let ap = if n == 3 {
                    sim.pat_box_on_player(off, ATTACK_HITBOXES[n][0], ATTACK_HITBOXES[n][1])
                } else {
                    sim.pat_circle_fan_on_player(off, ATTACK_HITBOXES[n][0], ATTACK_FAN[n])
                };
                sim.queue_attack(ai, ap, ATTACK_HITMARKS[n], ATTACK_HITMARKS[n], Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, ATTACK_HITMARKS[n]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                for i in 0..2 {
                    let mut ai = AttackInfo::new(idx, &format!("Charge {i}"), tag::EXTRA, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::CHARGE[i][talent];
                    let ap = sim.pat_circle_on_player(None, 2.2);
                    let hm = [10, 21][i];
                    sim.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let mut fr = init_abil_slice(55);
                fr[SKILL] = 41;
                fr[BURST] = 41;
                fr[DASH] = 21;
                fr[JUMP] = 21;
                fr[SWAP] = 44;
                Ok(ActionInfo::abil(fr, 21, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let mut level = *params.get("hold").unwrap_or(&0);
                if level < 0 || level > 2 {
                    level = 0;
                }
                let mut c4_active = false;
                if params.get("hold_c4") == Some(&1) && sim.chars[idx].cons >= 4 {
                    level = 1;
                    c4_active = true;
                }
                if level != 0 {
                    return bennett_skill_hold(sim, idx, level, c4_active);
                }
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Passion Overload (Press)", tag::ELEMENTAL_ART, Element::Pyro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 50.0;
                ai.hitlag_halt_frames = 0.09 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.mult = T::SKILL[talent];
                let ap = sim.pat_circle_fan_on_player(Some(Point::new(0.0, 0.8)), 2.5, 270.0);
                sim.queue_attack(ai, ap, 16, 16, vec![press_particle_cb(idx)]);
                let cd = a4_cd(sim, idx, a1(sim, idx, 5 * 60));
                sim.set_cd_with_delay(idx, Action::Skill, cd, 14);
                let fr = SKILL_FRAMES[0];
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                sim.add_core_status("bennettburst", 720 + 34);
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Fantastic Voyage", tag::ELEMENTAL_BURST, Element::Pyro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::BURST[talent];
                let center = calc_offset_point(sim.player_pos, Point::new(0.0, 0.5), sim.player_dir);
                let area = AttackPattern::new_circle(center, 6.0, sim.player_dir, 360.0);
                sim.queue_attack(ai, area, 37, 37, Vec::new());
                let stats = sim.snapshot_stats(idx);
                let center_c = center;
                sim.add_task(
                    Box::new(move |sim| {
                        bennett_burst_tick(sim, idx, stats, true, center_c, 6.0);
                    }),
                    34,
                );
                let mut i = 60;
                while i <= 12 * 60 {
                    sim.add_task(
                        Box::new(move |sim| {
                            bennett_burst_tick(sim, idx, stats, false, center_c, 6.0);
                        }),
                        i + 34,
                    );
                    i += 60;
                }
                sim.consume_energy(idx, 36);
                sim.set_cd_with_delay(idx, Action::Burst, 900, 34);
                let mut fr = init_abil_slice(53);
                fr[DASH] = 49;
                fr[JUMP] = 50;
                fr[SWAP] = 51;
                Ok(ActionInfo::abil(fr, 49, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}

fn bennett_skill_hold(sim: &mut Sim, idx: usize, level: i32, c4_active: bool) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(
        idx,
        &format!("Passion Overload (Level {level})"),
        tag::ELEMENTAL_ART,
        Element::Pyro,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.hitlag_factor = 0.01;
    ai.can_be_defense_halted = true;
    ai.durability = 25.0;
    let hitmarks: [&[i32]; 2] = [&[45, 57], &[112, 121]];
    let hitboxes: [&[f64]; 2] = [&[2.5], &[3.0, 3.0]];
    let offsets = [0.5, 0.0];
    let li = (level - 1) as usize;
    for i in 0..T::SKILLHOLD[li].len() {
        let mut ax = ai.clone();
        ax.mult = T::SKILLHOLD[li][i][talent];
        ax.hitlag_halt_frames = 0.09 * 60.0;
        let off = Some(Point::new(0.0, offsets[i]));
        let ap = if i == 1 {
            sim.pat_box_on_player(off, hitboxes[li - 1][0], hitboxes[li - 1][1])
        } else {
            sim.pat_circle_on_player(off, hitboxes[li - 1][0])
        };
        let hm = hitmarks[li - 1][i];
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                sim.queue_attack(ax, ap, 0, 0, vec![hold_particle_cb(idx)]);
            }),
            hm,
        );
    }
    if level == 2 {
        let mut ax = ai.clone();
        ax.strike_type = StrikeType::Default;
        ax.mult = T::EXPLOSION[talent];
        ax.hitlag_halt_frames = 0.0;
        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 3.5);
        sim.queue_attack(ax, ap, 166, 166, vec![hold_particle_cb(idx)]);
    }
    if level == 1 && c4_active {
        let mut ax = ai.clone();
        ax.mult = T::SKILLHOLD[0][1][talent] * 1.35;
        ax.abil = "Passion Overload (C4)".to_string();
        ax.hitlag_halt_frames = 0.12 * 60.0;
        let ap = sim.pat_box_on_player(Some(Point::new(0.0, -1.0)), 3.0, 4.0);
        sim.queue_attack(ax, ap, 94, 94, vec![hold_particle_cb(idx)]);
    }
    let (fi, cd, cd_delay): (usize, i32, i32) = match level {
        1 => {
            let mut fi = 1;
            let cd = 7.5 * 60.0;
            if c4_active {
                fi = 2;
            }
            (fi, cd as i32, 43)
        }
        _ => {
            let a4_active = sim.chars[idx].ascension >= 4 && sim.mod_active(idx, "bennett-field");
            (if a4_active { 4 } else { 3 }, 10 * 60, 110)
        }
    };
    let cd = a4_cd(sim, idx, a1(sim, idx, cd));
    sim.set_cd_with_delay(idx, Action::Skill, cd, cd_delay);
    let fr = SKILL_FRAMES[fi];
    Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
}
