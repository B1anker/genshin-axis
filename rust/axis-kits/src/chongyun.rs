use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::chongyun as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ChongyunKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = [
    init_normal_cancel_slice(26, 30),
    init_normal_cancel_slice(24, 36),
    init_normal_cancel_slice(41, 57),
    init_normal_cancel_slice(53, 101),
];
const ATTACK_HITMARKS: [i32; 4] = [26, 24, 41, 53];
const ATTACK_POISE_DMG: [f64; 4] = [105.0, 95.0, 121.0, 152.0];
const ATTACK_HITLAG_HALT: [f64; 4] = [0.1, 0.09, 0.12, 0.12];
const ATTACK_OFFSETS: [f64; 4] = [1.0, 1.0, 1.0, -0.5];
const ATTACK_FAN_ANGLES: [f64; 4] = [360.0, 270.0, 360.0, 360.0];

const SKILL_HITMARK: i32 = 36;
const SKILL_FIELD_KEY: &str = "chongyunfield";
const PARTICLE_ICD_KEY: &str = "chongyun-particle-icd";
const C4_ICD_KEY: &str = "chongyun-c4-icd";
const BURST_HITMARKS: [i32; 3] = [50, 59, 67];
const BURST_HITMARK_C6: i32 = 77;

#[derive(Clone)]
struct FieldState {
    src: i32,
    area: AttackPattern,
    a4_snap: Option<Snapshot>,
}

thread_local! {
    static FIELD_STATE: RefCell<HashMap<usize, FieldState>> = RefCell::new(HashMap::new());
}

fn c4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.chars[idx].cons < 4 || sim.active != idx {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        if e >= sim.enemies.len() || !sim.enemies[e].has_aura(Element::Cryo) {
            return;
        }
        if sim.mod_active(idx, C4_ICD_KEY) {
            return;
        }
        sim.add_status(idx, C4_ICD_KEY, 120, true);
        sim.add_energy(idx, "chongyun-c4", 2.0);
    }))
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, (0.2 * 60.0) as i32, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("chongyun", 4.0, Element::Cryo, delay);
    }))
}

fn infuse(sim: &mut Sim, idx: usize, active: usize) {
    let talent = char_talent(sim, idx, 1);
    let dur = (T::INFUSEDUR[talent] * 60.0) as i32;
    if sim.chars[idx].cons >= 2 {
        let cd_mod: CdFn = Box::new(|a| match a {
            Action::Skill | Action::Burst | Action::SpecialSkill => -0.15,
            _ => 0.0,
        });
        sim.chars[active].mods.retain(|m| m.key != "chongyun-c2");
        sim.chars[active].mods.push(Mod {
            key: "chongyun-c2".to_string(),
            dur,
            hitlag: true,
            expiry: sim.f + dur,
            extension: 0,
            event_idx: axis_core::log::NO_LOG,
            trace_owner: None,
            kind: ModKind::Cooldown(cd_mod),
            hooks: ModHooks::default(),
        });
    }
    match sim.chars[active].weapon_class {
        WeaponClass::Claymore | WeaponClass::Spear | WeaponClass::Sword => {
            sim.set_weapon_infusion(
                active,
                "chongyun-ice-weapon",
                Element::Cryo,
                vec![tag::NORMAL, tag::EXTRA, tag::PLUNGE],
                dur,
                false,
            );
            if sim.chars[idx].ascension >= 1 {
                let spd: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ATK_SPD] = 0.08;
                    Some(st)
                });
                sim.add_stat_mod(active, "chongyun-field", dur, true, NO_STAT, false, spd, None);
            }
        }
        _ => {}
    }
}

fn a4(sim: &mut Sim, idx: usize, delay: i32, src: i32, use_old_snap: bool) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Spirit Blade: Chonghua's Layered Frost (A4)", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 100.0;
    ai.durability = 25.0;
    ai.mult = T::SKILL[talent];
    let (snap, area) = if use_old_snap {
        FIELD_STATE.with(|m| {
            let fs = m.borrow().get(&idx).cloned().unwrap();
            (fs.a4_snap.unwrap_or_else(Snapshot::empty), fs.area)
        })
    } else {
        let s = snap_for(sim, idx, &mut ai);
        let area = FIELD_STATE.with(|m| {
            let mut map = m.borrow_mut();
            let fs = map.get_mut(&idx).unwrap();
            fs.a4_snap = Some(s.clone());
            fs.area.clone()
        });
        (s, area)
    };
    let a4_cb: AttackCallback = Rc::new(RefCell::new(|sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        if e < sim.enemies.len() {
            sim.add_enemy_resist_mod(e, "chongyun-a4", Element::Cryo, -0.10, 480, true);
        }
    }));
    sim.add_task(
        Box::new(move |sim| {
            let cur_src = FIELD_STATE.with(|m| m.borrow().get(&idx).map(|f| f.src).unwrap_or(-601));
            if cur_src != src {
                return;
            }
            let pos = match &area.shape {
                Shape::Circle(c) => c.center,
                Shape::Rectangle(r) => r.center,
                Shape::SingleTarget(_) => sim.player_pos,
            };
            let target_pos = sim
                .closest_enemy_to(pos)
                .map(|ei| sim.enemies[ei].pos)
                .unwrap_or(pos);
            let ap = AttackPattern::new_circle(target_pos, 3.5, default_direction(), 360.0);
            let mut cbs = vec![a4_cb];
            if sim.chars[idx].cons >= 4 {
                cbs.push(c4_cb(idx));
            }
            sim.queue_attack_with_snap(ai, snap, ap, 0, cbs);
        }),
        delay,
    );
}

impl CharacterKit for ChongyunKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        FIELD_STATE.with(|m| {
            m.borrow_mut().insert(
                idx,
                FieldState {
                    src: -601,
                    area: AttackPattern::new_circle(Point::default(), 8.0, default_direction(), 360.0),
                    a4_snap: None,
                },
            );
        });
        if sim.chars[idx].cons >= 6 && sim.flags.damage_mode {
            let f: AttackFn = Box::new(move |sim, _, ai, key, is_enemy| {
                if !is_enemy || ai.attack_tag != tag::ELEMENTAL_BURST {
                    return None;
                }
                let en = sim.enemies.iter().find(|e| e.key == key)?;
                if en.max_hp > 0.0 && en.hp / en.max_hp < sim.chars[idx].hp_ratio {
                    let mut st = new_stats();
                    st[DMG_P] = 0.15;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "chongyun-c6", -1, false, f);
        }
        sim.subscribe(EV_CHARACTER_SWAP, &format!("chongyun-field-{idx}"), move |sim, _| {
            if !sim.core_status_active(SKILL_FIELD_KEY) {
                return;
            }
            let active = sim.active;
            infuse(sim, idx, active);
        });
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
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE_DMG[nc];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG_HALT[nc] * 60.0;
                ai.can_be_defense_halted = true;
                let ap = if nc == 3 {
                    sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 2.0, 3.0)
                } else {
                    sim.pat_circle_fan_on_player(
                        Some(Point::new(0.0, ATTACK_OFFSETS[nc])),
                        2.0,
                        ATTACK_FAN_ANGLES[nc],
                    )
                };
                let hm = ATTACK_HITMARKS[nc];
                let cbs = if sim.chars[idx].cons >= 4 { vec![c4_cb(idx)] } else { Vec::new() };
                sim.queue_attack(ai, ap, hm, hm, cbs.clone());
                if sim.chars[idx].cons >= 1 && nc == 3 {
                    let mut c1_ai = AttackInfo::new(idx, "Chongyun C1", tag::NONE, Element::Cryo);
                    c1_ai.icd_tag = icd_tag::NONE;
                    c1_ai.icd_group = icd_group::DEFAULT;
                    c1_ai.strike_type = StrikeType::Default;
                    c1_ai.durability = 25.0;
                    c1_ai.mult = 0.5;
                    let c1_ap = sim.pat_circle_player_to_primary(1.0);
                    for i in 0..3 {
                        sim.queue_attack(c1_ai.clone(), c1_ap.clone(), hm + i * 5, hm + i * 5, cbs.clone());
                    }
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Spirit Blade: Chonghua's Layered Frost", tag::ELEMENTAL_ART, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 150.0;
                ai.durability = 50.0;
                ai.mult = T::SKILL[talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = 0.09 * 60.0;
                let src = sim.f;
                if sim.core_status_active(SKILL_FIELD_KEY) {
                    a4(sim, idx, SKILL_HITMARK + 45, src, true);
                }
                let area = sim.pat_circle_on_player(Some(Point::new(0.0, 1.5)), 8.0);
                let center = match &area.shape {
                    Shape::Circle(c) => c.center,
                    _ => sim.player_pos,
                };
                FIELD_STATE.with(|m| {
                    let mut map = m.borrow_mut();
                    let fs = map.entry(idx).or_insert_with(|| FieldState {
                        src,
                        area: area.clone(),
                        a4_snap: None,
                    });
                    fs.src = src;
                    fs.area = area.clone();
                });
                let hit_ap = AttackPattern::new_circle(center, 2.5, default_direction(), 360.0);
                let mut cbs = vec![particle_cb(idx)];
                if sim.chars[idx].cons >= 4 {
                    cbs.push(c4_cb(idx));
                }
                sim.queue_attack(ai, hit_ap, 0, SKILL_HITMARK, cbs);
                sim.queue_char_task(idx, Box::new(|sim| sim.add_core_status(SKILL_FIELD_KEY, 600)), SKILL_HITMARK);
                let mut i = 0;
                while i <= 600 {
                    let area_c = area.clone();
                    sim.add_task(
                        Box::new(move |sim| {
                            let cur_src = FIELD_STATE.with(|m| m.borrow().get(&idx).map(|f| f.src).unwrap_or(-601));
                            if cur_src != src {
                                return;
                            }
                            if !sim.player_in_shape(&area_c) {
                                return;
                            }
                            let active = sim.active;
                            infuse(sim, idx, active);
                        }),
                        i + SKILL_HITMARK,
                    );
                    i += 60;
                }
                a4(sim, idx, 655, src, false);
                sim.set_cd_with_delay(idx, Action::Skill, 900, 34);
                let mut fr = init_abil_slice(52);
                fr[BURST] = 51;
                fr[DASH] = 35;
                fr[JUMP] = 35;
                fr[SWAP] = 49;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Spirit Blade: Cloud-Parting Star", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let cbs = if sim.chars[idx].cons >= 4 { vec![c4_cb(idx)] } else { Vec::new() };
                let primary = sim.primary_enemy_idx();
                let ap = sim.pat_circle_on_enemy(primary, 3.5);
                for &hm in &BURST_HITMARKS {
                    sim.queue_attack(ai.clone(), ap.clone(), hm, hm, cbs.clone());
                }
                if sim.chars[idx].cons >= 6 {
                    sim.queue_attack(ai, ap, BURST_HITMARK_C6, BURST_HITMARK_C6, cbs);
                }
                sim.set_cd(idx, Action::Burst, 720);
                sim.consume_energy(idx, 6);
                let mut fr = init_abil_slice(79);
                fr[ATTACK] = 64;
                fr[SKILL] = 64;
                fr[DASH] = 64;
                fr[JUMP] = 66;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
