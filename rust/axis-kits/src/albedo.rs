use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::albedo as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct AlbedoKit {
    bloom_snap: RefCell<Option<Snapshot>>,
    skill_snap: RefCell<Option<Snapshot>>,
}

impl AlbedoKit {
    pub fn new() -> Self {
        Self {
            bloom_snap: RefCell::new(None),
            skill_snap: RefCell::new(None),
        }
    }
}

const CONSTRUCT_ALBEDO_SKILL: i32 = 5; // Go construct.GeoConstructAlbedoSkill
const AIRBORNE_XIANYUN: AirborneSource = AirborneSource::Xianyun;
const PLAYER_RADIUS: f64 = 0.3;

const NORMAL_HIT_NUM: usize = 5;
const ATTACK_HITMARKS: [i32; NORMAL_HIT_NUM] = [12, 11, 17, 17, 27];
const ATTACK_HITLAG_HALT_FRAME: [f64; NORMAL_HIT_NUM] = [0.03, 0.03, 0.06, 0.09, 0.12];
const ATTACK_OFFSETS: [f64; NORMAL_HIT_NUM] = [0.8, 0.1, -0.2, 0.1, 0.8];
const ATTACK_FAN_ANGLES: [f64; NORMAL_HIT_NUM] = [360.0, 180.0, 360.0, 360.0, 360.0];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; NORMAL_HIT_NUM] = {
    let mut t = [[0; FRAMES_LEN]; NORMAL_HIT_NUM];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 23);
    t[0][ATTACK] = 14;
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 22);
    t[1][CHARGE] = 21;
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 41);
    t[2][ATTACK] = 32;
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 36);
    t[3][ATTACK] = 34;
    t[4] = init_normal_cancel_slice(ATTACK_HITMARKS[4], 62);
    t
};

const CHARGE_HITMARKS: [i32; 2] = [20, 20];
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(56);
    t[SKILL] = 34;
    t[BURST] = 34;
    t[DASH] = CHARGE_HITMARKS[1];
    t[JUMP] = CHARGE_HITMARKS[1];
    t[SWAP] = 33;
    t
};

const LOW_PLUNGE_HITMARK: i32 = 37;
const HIGH_PLUNGE_HITMARK: i32 = 39;
const COLLISION_HITMARK: i32 = LOW_PLUNGE_HITMARK - 6;
const LOW_PLUNGE_POISE_DMG: f64 = 100.0;
const LOW_PLUNGE_RADIUS: f64 = 3.0;
const HIGH_PLUNGE_POISE_DMG: f64 = 150.0;
const HIGH_PLUNGE_RADIUS: f64 = 5.0;

const LOW_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(63);
    t[ATTACK] = 41;
    t[SKILL] = 42;
    t[BURST] = 41;
    t[DASH] = LOW_PLUNGE_HITMARK;
    t[JUMP] = 59;
    t[SWAP] = 46;
    t
};

const HIGH_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(66);
    t[ATTACK] = 44;
    t[SKILL] = 43;
    t[BURST] = 42;
    t[DASH] = HIGH_PLUNGE_HITMARK;
    t[JUMP] = 61;
    t[SWAP] = 47;
    t
};

const SKILL_HITMARK: i32 = 25;
const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(33);
    t[ATTACK] = 32;
    t[DASH] = 29;
    t[JUMP] = 28;
    t[SWAP] = 31;
    t
};

const BURST_HITMARK: i32 = 75;
const FATAL_BLOSSOM_HITMARK: i32 = 145 - BURST_HITMARK;
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(96);
    t[DASH] = 95;
    t[JUMP] = 94;
    t[SWAP] = 93;
    t
};

const SKILL_ICD_KEY: &str = "albedo-skill-icd";
const PARTICLE_ICD_KEY: &str = "albedo-particle-icd";
const SKILL_ABIL_INITIAL: &str = "Abiogenesis: Solar Isotoma (Initial)";
const SKILL_ABIL_TICK: &str = "Abiogenesis: Solar Isotoma (Tick)";

const HEXEREI_SKILL_KEY: &str = "albedo-hexerei-skill";
const HEXEREI_ISOTOMA_KEY: &str = "albedo-hexerei-isotoma";
const HEXEREI_AURELITH_KEY: &str = "albedo-hexerei-aurelith";

const C2_KEY: &str = "albedo-c2";
const C6_TRANSIENT_BLOSSOM_DMG: &str = "albedo-c6-dmg";

const VAR_LAST_CONSTRUCT: &str = "albedo_last_construct";
const VAR_SKILL_POS_X: &str = "albedo_skill_pos_x";
const VAR_SKILL_POS_Y: &str = "albedo_skill_pos_y";
const VAR_AURELITH_0: &str = "albedo_aurelith_0";
const VAR_AURELITH_1: &str = "albedo_aurelith_1";
const VAR_OLDEST_AURELITH: &str = "albedo_oldest_aurelith";
const VAR_C2_STACKS: &str = "albedo_c2_stacks";

fn save_snapshot(sim: &mut Sim, idx: usize, prefix: &str, snap: &Snapshot) {
    for (i, &v) in snap.stats.iter().enumerate() {
        sim.set_var(idx, &format!("{prefix}_s_{i}"), v);
    }
    sim.set_var(idx, &format!("{prefix}_lvl"), snap.char_lvl as f64);
    sim.set_var(idx, &format!("{prefix}_frame"), snap.source_frame as f64);
}

fn load_snapshot(sim: &Sim, idx: usize, prefix: &str) -> Snapshot {
    if let Some(kit) = sim.chars[idx]
        .kit
        .as_ref()
        .and_then(|k| k.as_any().downcast_ref::<AlbedoKit>())
    {
        let cell = if prefix == "albedo_bloom_snap" {
            &kit.bloom_snap
        } else {
            &kit.skill_snap
        };
        if let Some(snap) = cell.borrow().as_ref() {
            return snap.clone();
        }
    }
    let mut stats = new_stats();
    for (i, slot) in stats.iter_mut().enumerate() {
        *slot = sim.var(idx, &format!("{prefix}_s_{i}"));
    }
    Snapshot {
        stats,
        char_lvl: sim.ivar(idx, &format!("{prefix}_lvl")),
        source_frame: sim.ivar(idx, &format!("{prefix}_frame")),
        tracing: sim.tracing,
        trace_bonuses: Vec::new(),
        logs: Vec::new(),
    }
}

fn is_skill_active(sim: &Sim) -> bool {
    let f = sim.f;
    sim.constructs
        .iter()
        .any(|c| c.kind == CONSTRUCT_ALBEDO_SKILL && c.expiry > f)
}

fn skill_pos(sim: &Sim, idx: usize) -> Point {
    Point::new(sim.var(idx, VAR_SKILL_POS_X), sim.var(idx, VAR_SKILL_POS_Y))
}

fn skill_area(sim: &Sim, idx: usize) -> AttackPattern {
    pat_circle_on_pos(skill_pos(sim, idx), 10.0)
}

fn hexerei_active(sim: &Sim, idx: usize) -> bool {
    sim.chars[idx].is_hexerei && sim.get_hexerei_count() >= 2
}

fn get_aureliths(sim: &Sim, idx: usize) -> i32 {
    let mut count = 0;
    let a0 = sim.ivar(idx, VAR_AURELITH_0);
    let a1 = sim.ivar(idx, VAR_AURELITH_1);
    if a0 > 0 && a0 >= sim.f {
        count += 1;
    }
    if a1 > 0 && a1 >= sim.f {
        count += 1;
    }
    count
}

fn create_aurelith(sim: &mut Sim, idx: usize) {
    let oldest = sim.ivar(idx, VAR_OLDEST_AURELITH);
    let key = if oldest == 0 {
        VAR_AURELITH_0
    } else {
        VAR_AURELITH_1
    };
    sim.set_var(idx, key, (sim.f + 10 * 60) as f64);
    sim.set_var(idx, VAR_OLDEST_AURELITH, ((oldest + 1) % 2) as f64);
    hexerei_on_aurelith(sim, idx);
}

fn random_enemies_within_area(sim: &mut Sim, area: &AttackPattern, max_count: usize) -> Vec<usize> {
    let enemies = sim.enemies_within_area(area);
    let n = enemies.len();
    if n == 0 {
        return Vec::new();
    }
    // Matches Go's math/rand.Perm(n)
    let mut perm = vec![0usize; n];
    for i in 0..n {
        let j = sim.rng.intn((i + 1) as i32) as usize;
        perm[i] = perm[j];
        perm[j] = i;
    }
    let count = n.min(max_count);
    (0..count).map(|i| enemies[perm[i]]).collect()
}

fn a1_init(sim: &mut Sim, idx: usize) {
    if !sim.flags.damage_mode {
        return;
    }
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.add_attack_mod(
        idx,
        "albedo-a1",
        -1,
        false,
        Box::new(|sim, _ci, info, target_key, is_enemy| {
            if info.attack_tag != tag::ELEMENTAL_ART {
                return None;
            }
            if info.abil == SKILL_ABIL_INITIAL {
                return None;
            }
            if !is_enemy {
                return None;
            }
            let en = sim.enemies.iter().find(|e| e.key == target_key)?;
            if en.max_hp <= 0.0 || en.hp / en.max_hp >= 0.5 {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = 0.25;
            Some(st)
        }),
    );

    if !sim.chars[idx].is_hexerei {
        return;
    }
    // Check get_hexerei_count() >= 2 at trigger time so party init ordering does not matter.
    sim.subscribe_enemy_hit("albedo-a1-hook", move |sim, _enemy_idx, atk| {
        if !hexerei_active(sim, idx) {
            return;
        }
        if atk.info.actor_index != idx {
            return;
        }
        if atk.info.attack_tag != tag::ELEMENTAL_ART {
            return;
        }
        if atk.info.abil == SKILL_ABIL_INITIAL {
            return;
        }
        if get_aureliths(sim, idx) < 1 {
            return;
        }
        atk.info.flat_dmg += 2.4 * total_def(sim, idx);
    });
}

fn a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    for ci in 0..sim.chars.len() {
        sim.add_stat_mod(
            ci,
            "albedo-a4",
            600,
            true,
            EM,
            false,
            Box::new(|_, _| {
                let mut st = new_stats();
                st[EM] = 125.0;
                Some(st)
            }),
            None,
        );
    }
}

fn hexerei_init(sim: &mut Sim, idx: usize) {
    if !sim.chars[idx].is_hexerei {
        return;
    }
    sim.subscribe(EV_ENEMY_DAMAGE, "albedo-hexerei-aurelith", move |sim, ev| {
        if !hexerei_active(sim, idx) {
            return;
        }
        let Event::EnemyDamage {
            actor, attack_tag, ..
        } = ev
        else {
            return;
        };
        if *actor != idx {
            return;
        }
        if *attack_tag != tag::ELEMENTAL_ART {
            return;
        }
        if !sim.mod_active(idx, HEXEREI_SKILL_KEY) {
            return;
        }
        create_aurelith(sim, idx);
    });
}

fn hexerei_on_skill_cast(sim: &mut Sim, idx: usize) {
    if !hexerei_active(sim, idx) {
        return;
    }
    sim.add_status(idx, HEXEREI_SKILL_KEY, 20 * 60, true);
}

fn is_hexerei_buff_tag(t: i32) -> bool {
    matches!(
        t,
        tag::NORMAL
            | tag::EXTRA
            | tag::PLUNGE
            | tag::ELEMENTAL_ART
            | tag::ELEMENTAL_ART_HOLD
            | tag::ELEMENTAL_BURST
    )
}

fn hexerei_on_isotoma(sim: &mut Sim, idx: usize) {
    if !hexerei_active(sim, idx) {
        return;
    }
    for ci in 0..sim.chars.len() {
        sim.add_attack_mod(
            ci,
            HEXEREI_ISOTOMA_KEY,
            20 * 60,
            false,
            Box::new(move |sim, _ci, info, _target_key, _is_enemy| {
                if !is_hexerei_buff_tag(info.attack_tag) {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = (total_def_non_extra(sim, idx) / 1000.0 * 0.04).min(0.12);
                Some(st)
            }),
        );
    }
}

fn hexerei_on_aurelith(sim: &mut Sim, idx: usize) {
    for ci in 0..sim.chars.len() {
        sim.add_attack_mod(
            ci,
            HEXEREI_AURELITH_KEY,
            20 * 60,
            false,
            Box::new(move |sim, _ci, info, _target_key, _is_enemy| {
                if !sim.chars[info.actor_index].is_hexerei {
                    return None;
                }
                if !is_hexerei_buff_tag(info.attack_tag) {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = (total_def_non_extra(sim, idx) / 1000.0 * 0.1).min(0.30);
                Some(st)
            }),
        );
    }
}

fn c1_on_skill_cast(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    sim.add_stat_mod(
        idx,
        "albedo-c1",
        20 * 60,
        false,
        DEFP,
        false,
        Box::new(|_, _| {
            let mut st = new_stats();
            st[DEFP] = 0.5;
            Some(st)
        }),
        None,
    );
}

fn c1_on_skill_tick(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    sim.add_energy(idx, "albedo-c1", 1.2);
}

fn c2_on_skill_tick(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    if !sim.mod_active(idx, C2_KEY) {
        sim.set_var(idx, VAR_C2_STACKS, 0.0);
    }
    sim.add_status(idx, C2_KEY, 1800, true);
    let mut stacks = sim.ivar(idx, VAR_C2_STACKS) + 1;
    if stacks > 4 {
        stacks = 4;
    }
    sim.set_var(idx, VAR_C2_STACKS, stacks as f64);

    if stacks < 4 || sim.active == idx {
        return;
    }

    let mut ai = AttackInfo::new(
        idx,
        "Fatal Blossom (C2)",
        tag::ELEMENTAL_BURST,
        Element::Geo,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 100.0;
    ai.durability = 25.0;
    ai.mult = 3.0;
    ai.use_def = true;

    let area = skill_area(sim, idx);
    let center_pos = skill_pos(sim, idx);
    let snap = load_snapshot(sim, idx, "albedo_bloom_snap");
    let max_blossoms = 3usize;
    let enemies = random_enemies_within_area(sim, &area, max_blossoms);
    let tracking = enemies.len();
    for i in 0..max_blossoms {
        let center = if i < tracking {
            sim.enemies[enemies[i]].pos
        } else {
            sim.calc_random_point_from_center(center_pos, 0.5, 9.5)
        };
        sim.queue_attack_with_snap(
            ai.clone(),
            snap.clone(),
            pat_circle_on_pos(center, 3.0),
            (i as i32) * 5,
            Vec::new(),
        );
    }
    sim.set_var(idx, VAR_C2_STACKS, 0.0);
    a4(sim, idx);
}

fn schedule_c4(sim: &mut Sim, idx: usize, last_construct: i32, delay: i32) {
    sim.add_task(
        Box::new(move |sim| {
            if sim.ivar(idx, VAR_LAST_CONSTRUCT) != last_construct {
                return;
            }
            if !is_skill_active(sim) {
                return;
            }
            let area = skill_area(sim, idx);
            if area.hits_circle(sim.player_pos, PLAYER_RADIUS) {
                let active = sim.active;
                sim.add_attack_mod(
                    active,
                    "albedo-c4",
                    60,
                    true,
                    Box::new(|_, _, info, _, _| {
                        if info.attack_tag != tag::PLUNGE {
                            return None;
                        }
                        let mut st = new_stats();
                        st[DMG_P] = 0.3;
                        Some(st)
                    }),
                );
            }
            schedule_c4(sim, idx, last_construct, 18);
        }),
        delay,
    );
}

fn schedule_c6(sim: &mut Sim, idx: usize, last_construct: i32, delay: i32) {
    sim.add_task(
        Box::new(move |sim| {
            if sim.ivar(idx, VAR_LAST_CONSTRUCT) != last_construct {
                return;
            }
            if !is_skill_active(sim) {
                return;
            }
            let crystallize_shield = sim.shield_of_type(shield_type::CRYSTALLIZE).is_some();
            let lunar_crystallize = sim.count_by_type(CONSTRUCT_LUNAR_CRYSTALLIZE) > 0;
            let area = skill_area(sim, idx);
            let in_skill_area = area.hits_circle(sim.player_pos, PLAYER_RADIUS);
            if (crystallize_shield || lunar_crystallize) && in_skill_area {
                let active = sim.active;
                sim.add_stat_mod(
                    active,
                    "albedo-c6",
                    60,
                    false,
                    DMG_P,
                    false,
                    Box::new(|_, _| {
                        let mut st = new_stats();
                        st[DMG_P] = 0.17;
                        Some(st)
                    }),
                    None,
                );
            }
            schedule_c6(sim, idx, last_construct, 18);
        }),
        delay,
    );
}

fn c6_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    if !sim.chars[idx].is_hexerei {
        return;
    }
    sim.subscribe_enemy_hit("albedo-c6-hook", move |sim, _enemy_idx, atk| {
        if atk.info.actor_index != idx {
            return;
        }
        if atk.info.attack_tag != tag::ELEMENTAL_ART {
            return;
        }
        if atk.info.abil == SKILL_ABIL_INITIAL {
            return;
        }
        if !sim.mod_active(idx, C6_TRANSIENT_BLOSSOM_DMG) {
            return;
        }
        atk.info.flat_dmg += 2.5 * total_def(sim, idx);
    });
}

fn c6_on_burst(sim: &mut Sim, idx: usize) -> bool {
    if sim.chars[idx].cons < 6 || !sim.chars[idx].is_hexerei {
        return false;
    }
    if get_aureliths(sim, idx) == 0 {
        return false;
    }
    sim.set_var(idx, VAR_AURELITH_0, -1.0);
    sim.set_var(idx, VAR_AURELITH_1, -1.0);
    sim.set_var(idx, VAR_OLDEST_AURELITH, 0.0);
    sim.add_status(idx, C6_TRANSIENT_BLOSSOM_DMG, 20 * 60, true);
    true
}

fn make_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 60, false);
        if sim.rng.float64() < 0.67 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("albedo", 1.0, Element::Geo, delay);
        }
    }))
}

fn skill_hook(sim: &mut Sim, idx: usize) {
    sim.subscribe(EV_ENEMY_DAMAGE, "albedo-skill", move |sim, ev| {
        let Event::EnemyDamage {
            enemy, abil, dmg, ..
        } = ev
        else {
            return;
        };
        if !is_skill_active(sim) {
            return;
        }
        if sim.mod_active(idx, SKILL_ICD_KEY) {
            return;
        }
        if abil == SKILL_ABIL_INITIAL {
            return;
        }
        if *dmg == 0.0 {
            return;
        }
        let area = skill_area(sim, idx);
        if !sim.attack_will_land_enemy(*enemy, &area) {
            return;
        }
        sim.add_status(idx, SKILL_ICD_KEY, 120, false);

        let te = char_talent(sim, idx, 1);
        let mut ai = AttackInfo::new(idx, SKILL_ABIL_TICK, tag::ELEMENTAL_ART, Element::Geo);
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = 50.0;
        ai.durability = 25.0;
        ai.mult = T::SKILLTICK[te];
        ai.use_def = true;

        let snap = load_snapshot(sim, idx, "albedo_skill_snap");
        let ap = sim.pat_circle_on_enemy(*enemy, 3.4);
        sim.queue_attack_with_snap(ai, snap, ap, 1, vec![make_particle_cb(idx)]);

        c1_on_skill_tick(sim, idx);
        c2_on_skill_tick(sim, idx);
    });
}

fn plunge_collision(sim: &mut Sim, idx: usize, delay: i32) {
    let ta = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 0.0;
    ai.mult = T::COLLISION[ta];
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 1.0);
    sim.queue_attack(ai, ap, delay, delay, Vec::new());
}

impl CharacterKit for AlbedoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hexerei = sim.chars[idx].params.get("hexerei").copied().unwrap_or(1);
        sim.chars[idx].is_hexerei = hexerei > 0;
        sim.set_var(idx, VAR_AURELITH_0, -1.0);
        sim.set_var(idx, VAR_AURELITH_1, -1.0);

        skill_hook(sim, idx);
        a1_init(sim, idx);
        hexerei_init(sim, idx);
        c6_init(sim, idx);
        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("elevator") => Some(Ok(if is_skill_active(sim) { 1.0 } else { 0.0 })),
            Some("c2stacks") => Some(Ok(sim.ivar(idx, VAR_C2_STACKS) as f64)),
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
                let n = sim.chars[idx].normal_counter as usize;
                let ta = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Physical,
                );
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][ta];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG_HALT_FRAME[n] * 60.0;
                ai.can_be_defense_halted = true;

                let off = Some(Point::new(0.0, ATTACK_OFFSETS[n]));
                let ap = match n {
                    2 => sim.pat_box_on_player(off, 3.0, 2.6),
                    3 => sim.pat_box_on_player(off, 1.5, 3.7),
                    _ => {
                        let r = match n {
                            0 => 1.6,
                            _ => 2.0,
                        };
                        sim.pat_circle_fan_on_player(off, r, ATTACK_FAN_ANGLES[n])
                    }
                };
                let hm = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, ap, hm, hm, Vec::new());

                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let ta = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge 0", tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;

                for (i, mult_row) in T::CHARGE.iter().enumerate() {
                    ai.mult = mult_row[ta];
                    ai.abil = format!("Charge {i}");
                    let ap = sim.pat_circle_fan_on_player(Some(Point::new(0.0, 0.3)), 2.2, 270.0);
                    let hm = CHARGE_HITMARKS[i];
                    sim.queue_attack(ai.clone(), ap, hm, hm, Vec::new());
                }

                Ok(ActionInfo::abil(
                    CHARGE_FRAMES,
                    CHARGE_HITMARKS[CHARGE_HITMARKS.len() - 1],
                    AnimState::ChargeAttack,
                ))
            }
            Action::LowPlunge => {
                let airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if airborne != AIRBORNE_XIANYUN {
                    return Err("low_plunge can only be used while airborne".to_string());
                }
                let collision = params.get("collision").copied().unwrap_or(0);
                if collision > 0 {
                    plunge_collision(sim, idx, COLLISION_HITMARK);
                }
                let ta = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Low Plunge", tag::PLUNGE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = LOW_PLUNGE_POISE_DMG;
                ai.durability = 25.0;
                ai.mult = T::LOWPLUNGE[ta];
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), LOW_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, LOW_PLUNGE_HITMARK, LOW_PLUNGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(
                    LOW_PLUNGE_FRAMES,
                    LOW_PLUNGE_FRAMES[DASH],
                    AnimState::PlungeAttack,
                ))
            }
            Action::HighPlunge => {
                let airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if airborne != AIRBORNE_XIANYUN {
                    return Err("high_plunge can only be used while airborne".to_string());
                }
                let collision = params.get("collision").copied().unwrap_or(0);
                if collision > 0 {
                    plunge_collision(sim, idx, COLLISION_HITMARK);
                }
                let ta = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "High Plunge", tag::PLUNGE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = HIGH_PLUNGE_POISE_DMG;
                ai.durability = 25.0;
                ai.mult = T::HIGHPLUNGE[ta];
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), HIGH_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, HIGH_PLUNGE_HITMARK, HIGH_PLUNGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(
                    HIGH_PLUNGE_FRAMES,
                    HIGH_PLUNGE_FRAMES[DASH],
                    AnimState::PlungeAttack,
                ))
            }
            Action::Skill => {
                let te = char_talent(sim, idx, 1);
                let mut ai =
                    AttackInfo::new(idx, SKILL_ABIL_INITIAL, tag::ELEMENTAL_ART, Element::Geo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 50.0;
                ai.durability = 25.0;
                ai.mult = T::SKILL[te];

                let bloom_snap = sim.make_snapshot(idx, &mut ai);
                *self.bloom_snap.borrow_mut() = Some(bloom_snap.clone());
                save_snapshot(sim, idx, "albedo_bloom_snap", &bloom_snap);

                let skill_dir = sim.player_dir;
                let pos = calc_offset_point(sim.player_pos, Point::new(0.0, 3.0), skill_dir);
                sim.set_var(idx, VAR_SKILL_POS_X, pos.x);
                sim.set_var(idx, VAR_SKILL_POS_Y, pos.y);

                sim.queue_attack_with_snap(
                    ai.clone(),
                    bloom_snap,
                    pat_circle_on_pos(pos, 5.0),
                    SKILL_HITMARK,
                    Vec::new(),
                );

                // C1 DEF bonus activates before tick snapshot
                c1_on_skill_cast(sim, idx);

                // Snapshot for ticks
                let mut tick_ai = ai;
                tick_ai.abil = SKILL_ABIL_TICK.to_string();
                tick_ai.icd_tag = icd_tag::ELEMENTAL_ART;
                tick_ai.mult = T::SKILLTICK[te];
                tick_ai.use_def = true;
                let tick_snap = sim.make_snapshot(idx, &mut tick_ai);
                *self.skill_snap.borrow_mut() = Some(tick_snap.clone());
                save_snapshot(sim, idx, "albedo_skill_snap", &tick_snap);

                sim.add_task(
                    Box::new(move |sim| {
                        sim.constructs.retain(|c| c.kind != CONSTRUCT_ALBEDO_SKILL);
                        let src = sim.f;
                        sim.new_no_limit_cons(Construct {
                            kind: CONSTRUCT_ALBEDO_SKILL,
                            pos,
                            dir: skill_dir,
                            expiry: src + 1800,
                            src,
                        });
                        sim.set_var(idx, VAR_LAST_CONSTRUCT, src as f64);
                        sim.delete_mod(idx, SKILL_ICD_KEY);
                        if sim.chars[idx].cons >= 4 {
                            schedule_c4(sim, idx, src, 18);
                        }
                        if sim.chars[idx].cons >= 6 {
                            schedule_c6(sim, idx, src, 18);
                        }
                        hexerei_on_skill_cast(sim, idx);
                        hexerei_on_isotoma(sim, idx);
                    }),
                    SKILL_HITMARK,
                );

                sim.set_cd_with_delay(idx, Action::Skill, 240, 23);

                Ok(ActionInfo::abil(
                    SKILL_FRAMES,
                    SKILL_HITMARK,
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                let tq = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "Rite of Progeniture: Tectonic Tide",
                    tag::ELEMENTAL_BURST,
                    Element::Geo,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0;
                ai.durability = 25.0;
                ai.mult = T::BURST[tq];

                let mut c2_count = 0;
                let mut has_c2 = false;
                if c6_on_burst(sim, idx) {
                    has_c2 = true;
                    c2_count = 4;
                    sim.set_var(idx, VAR_C2_STACKS, 0.0);
                    ai.flat_dmg = total_def(sim, idx) * (c2_count as f64) * 0.3;
                } else if sim.chars[idx].cons >= 2 && sim.mod_active(idx, C2_KEY) {
                    has_c2 = true;
                    c2_count = sim.ivar(idx, VAR_C2_STACKS);
                    sim.set_var(idx, VAR_C2_STACKS, 0.0);
                    ai.flat_dmg = total_def(sim, idx) * (c2_count as f64) * 0.3;
                }

                let ap = sim.pat_circle_fan_on_player(None, 8.0, 120.0);
                sim.queue_attack(ai.clone(), ap, BURST_HITMARK, BURST_HITMARK, Vec::new());

                sim.add_task(
                    Box::new(move |sim| {
                        a4(sim, idx);
                        if !is_skill_active(sim) {
                            return;
                        }
                        let mut blossom_ai = ai;
                        blossom_ai.abil = "Rite of Progeniture: Tectonic Tide (Blossom)".to_string();
                        blossom_ai.poise_dmg = 30.0;
                        blossom_ai.mult = T::BURSTPERBLOOM[tq];
                        if has_c2 {
                            blossom_ai.flat_dmg = total_def(sim, idx) * (c2_count as f64) * 0.3;
                        }

                        let area = skill_area(sim, idx);
                        let center_pos = skill_pos(sim, idx);
                        let snap = load_snapshot(sim, idx, "albedo_bloom_snap");
                        let max_blossoms = 7usize;
                        let enemies = random_enemies_within_area(sim, &area, max_blossoms);
                        let tracking = enemies.len();
                        for i in 0..max_blossoms {
                            let center = if i < tracking {
                                sim.enemies[enemies[i]].pos
                            } else {
                                sim.calc_random_point_from_center(center_pos, 0.5, 9.5)
                            };
                            sim.queue_attack_with_snap(
                                blossom_ai.clone(),
                                snap.clone(),
                                pat_circle_on_pos(center, 3.0),
                                FATAL_BLOSSOM_HITMARK + (i as i32) * 5,
                                Vec::new(),
                            );
                        }
                    }),
                    BURST_HITMARK,
                );

                sim.set_cd_with_delay(idx, Action::Burst, 720, 74);
                sim.consume_energy(idx, 77);

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[SWAP],
                    AnimState::Burst,
                ))
            }
            other => make_ability(other),
        }
    }
}
