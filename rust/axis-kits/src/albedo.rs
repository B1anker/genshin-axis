use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::mechanics::{construct_type, gadget_typ, shield_type, Construct};
use axis_core::sim::*;
use axis_data::talents::albedo as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct AlbedoKit;

const SKILL_HITMARK: i32 = 25;
const SKILL_ICD_KEY: &str = "albedo-skill-icd";
const PARTICLE_ICD_KEY: &str = "albedo-particle-icd";
const C2_KEY: &str = "albedo-c2";
const SKILL_ABIL_INITIAL: &str = "Abiogenesis: Solar Isotoma (Initial)";

// Hexerei (Go asc.go)
const HEXEREI_SKILL_KEY: &str = "albedo-hexerei-skill";
const HEXEREI_ISOTOMA_KEY: &str = "albedo-hexerei-isotoma";
const HEXEREI_AURELITH_KEY: &str = "albedo-hexerei-aurelith";
const C6_TRANSIENT_KEY: &str = "albedo-c6-dmg";

const BURST_HITMARK: i32 = 75;
const FATAL_BLOSSOM_HITMARK: i32 = 145 - BURST_HITMARK;

// Hidden player-side gadget carrying the skill-cast bloom snapshot across actions
// (the construct itself has no data payload); mirrors storing it on the char in Go.
const BLOOM_CARRIER_KIND: i32 = 12;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(12, 23);
    t[0][ATTACK] = 14;
    t[1] = init_normal_cancel_slice(11, 22);
    t[1][CHARGE] = 21;
    t[2] = init_normal_cancel_slice(17, 41);
    t[2][ATTACK] = 32;
    t[3] = init_normal_cancel_slice(17, 36);
    t[3][ATTACK] = 34;
    t[4] = init_normal_cancel_slice(27, 62);
    t
};
const ATTACK_HITMARKS: [i32; 5] = [12, 11, 17, 17, 27];
const ATTACK_HITLAG: [f64; 5] = [0.03, 0.03, 0.06, 0.09, 0.12];
const ATTACK_OFFSETS: [f64; 5] = [0.8, 0.1, -0.2, 0.1, 0.8];
const ATTACK_FAN_ANGLES: [f64; 5] = [360.0, 180.0, 360.0, 360.0, 360.0];

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(56);
    t[SKILL] = 34;
    t[BURST] = 34;
    t[DASH] = 20;
    t[JUMP] = 20;
    t[SWAP] = 33;
    t
};
const CHARGE_HITMARK: i32 = 20;

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(33);
    t[ATTACK] = 32;
    t[DASH] = 29;
    t[JUMP] = 28;
    t[SWAP] = 31;
    t
};

// Q -> N1/E; Q -> D 95; Q -> J 94; Q -> Swap 93
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(96);
    t[DASH] = 95;
    t[JUMP] = 94;
    t[SWAP] = 93;
    t
};

fn total_def(sim: &Sim, idx: usize) -> f64 {
    stats_total_def(&sim.snapshot_stats(idx))
}

/// Go `Player.GetHexereiCount`: team members with their Hexerei mode on.
fn hex_count(sim: &Sim) -> i32 {
    sim.chars
        .iter()
        .filter(|c| crate::hexerei_enabled(&c.key, &c.params))
        .count() as i32
}

/// Go aurelith expiry slots (asc.go getAureliths / createAurelith).
fn get_aureliths(sim: &Sim, idx: usize) -> i32 {
    (0..2)
        .filter(|i| sim.ivar(idx, &format!("albedo_aurelith_{i}")) >= sim.f)
        .count() as i32
}

fn create_aurelith(sim: &mut Sim, idx: usize) {
    let slot = sim.ivar(idx, "albedo_aurelith_oldest");
    sim.set_var(idx, &format!("albedo_aurelith_{slot}"), (sim.f + 10 * 60) as f64);
    sim.set_var(idx, "albedo_aurelith_oldest", ((slot + 1) % 2) as f64);
    hexerei_on_aurelith(sim, idx);
}

// Hexerei: while the skill is out, albedo's Elemental Art hits deal bonus flat DEF damage
// while aureliths last; every Elemental Art damage instance creates an aurelith.
fn hexerei_init(sim: &mut Sim, idx: usize) {
    if !crate::hexerei_enabled("albedo", &sim.chars[idx].params) {
        return;
    }
    if hex_count(sim) < 2 {
        return;
    }
    sim.subscribe(EV_ENEMY_DAMAGE, "albedo-hexerei-aurelith", move |sim, ev| {
        let Event::EnemyDamage { actor, attack_tag, .. } = ev else {
            return;
        };
        if *actor != idx || *attack_tag != tag::ELEMENTAL_ART {
            return;
        }
        if !sim.mod_active(idx, HEXEREI_SKILL_KEY) {
            return;
        }
        create_aurelith(sim, idx);
    });
}

fn hexerei_on_skill_cast(sim: &mut Sim, idx: usize) {
    if !crate::hexerei_enabled("albedo", &sim.chars[idx].params) {
        return;
    }
    if hex_count(sim) < 2 {
        return;
    }
    sim.add_status(idx, HEXEREI_SKILL_KEY, 20 * 60, true);
}

fn hexerei_on_isotoma(sim: &mut Sim, idx: usize) {
    if !crate::hexerei_enabled("albedo", &sim.chars[idx].params) {
        return;
    }
    if hex_count(sim) < 2 {
        return;
    }
    for ci in 0..sim.chars.len() {
        let amount: AttackFn = Box::new(move |sim, _ci, _info, _target, _is_enemy| {
            let mut st = new_stats();
            st[DMG_P] = (total_def_non_extra(sim, idx) / 1000.0 * 0.04).min(0.12);
            Some(st)
        });
        sim.add_attack_mod(ci, HEXEREI_ISOTOMA_KEY, 20 * 60, false, amount);
    }
}

fn hexerei_on_aurelith(sim: &mut Sim, idx: usize) {
    for ci in 0..sim.chars.len() {
        let amount: AttackFn = Box::new(move |sim, _ci, info: &AttackInfo, _target, _is_enemy| {
            if !crate::hexerei_enabled(&sim.chars[info.actor_index].key, &sim.chars[info.actor_index].params) {
                return None;
            }
            match info.attack_tag {
                tag::NORMAL | tag::EXTRA | tag::PLUNGE | tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD
                | tag::ELEMENTAL_BURST => {}
                _ => return None,
            }
            let mut st = new_stats();
            st[DMG_P] = (total_def_non_extra(sim, idx) / 1000.0 * 0.1).min(0.30);
            Some(st)
        });
        sim.add_attack_mod(ci, HEXEREI_AURELITH_KEY, 20 * 60, false, amount);
    }
}

// Go c6OnBurst: consumes all aureliths and arms the transient-blossom flat damage.
fn c6_on_burst(sim: &mut Sim, idx: usize) -> bool {
    if sim.chars[idx].cons < 6 {
        return false;
    }
    if !crate::hexerei_enabled("albedo", &sim.chars[idx].params) {
        return false;
    }
    if get_aureliths(sim, idx) == 0 {
        return false;
    }
    sim.set_var(idx, "albedo_aurelith_0", 0.0);
    sim.set_var(idx, "albedo_aurelith_1", 0.0);
    sim.set_var(idx, "albedo_aurelith_oldest", 0.0);
    sim.add_status(idx, C6_TRANSIENT_KEY, 20 * 60, true);
    true
}

// Go `Target.IsWithinArea` checks the shape against the target centre point, not the hurtbox.
fn point_in_shape(pat: &AttackPattern, p: Point) -> bool {
    match &pat.shape {
        Shape::Circle(c) => c.point_in_shape(p),
        Shape::Rectangle(r) => r.point_in_shape(p),
        Shape::SingleTarget(_) => true,
    }
}


// info.CalcRandomPointFromCenter: rejection sampling in the unit circle.
fn calc_random_point_from_center(sim: &mut Sim, center: Point, min_radius: f64, max_radius: f64) -> Point {
    loop {
        let p = Point::new(-1.0 + sim.rng.float64() * 2.0, -1.0 + sim.rng.float64() * 2.0);
        if p.mag_sq() <= 1.0 {
            let r = (min_radius * min_radius + sim.rng.float64() * (max_radius * max_radius - min_radius * min_radius))
                .sqrt();
            let p = if p.x == 0.0 && p.y == 0.0 { Point::new(0.0, 1.0) } else { p };
            let factor = r / p.magnitude();
            return p.mul(Point::new(factor, factor)).add(center);
        }
    }
}

fn area_pos(sim: &Sim, idx: usize) -> Point {
    Point::new(sim.var(idx, "albedo_area_x"), sim.var(idx, "albedo_area_y"))
}

fn skill_area(sim: &Sim, idx: usize) -> AttackPattern {
    AttackPattern::new_circle(area_pos(sim, idx), 10.0, default_direction(), 360.0)
}

fn store_bloom_snapshot(sim: &mut Sim, idx: usize, snap: Snapshot) {
    for g in sim.gadgets.iter_mut() {
        if g.kind == BLOOM_CARRIER_KIND && g.owner == idx {
            g.alive = false;
        }
    }
    let mut g = Gadget::new(sim.player_pos, 0.0, gadget_typ::UNKNOWN);
    g.kind = BLOOM_CARRIER_KIND;
    g.owner = idx;
    g.src = sim.f;
    g.duration = -1;
    g.snapshot = snap;
    sim.add_gadget(g);
}

fn bloom_snapshot(sim: &Sim, idx: usize) -> Snapshot {
    sim.gadgets
        .iter()
        .rev()
        .find(|g| g.kind == BLOOM_CARRIER_KIND && g.owner == idx && g.alive)
        .map(|g| g.snapshot.clone())
        .unwrap_or_else(Snapshot::empty)
}

fn particle_cb(idx: usize) -> AttackCallback {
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

// A1: Transient Blossoms deal 25% more DMG to opponents below 50% HP (damage mode only).
fn a1(sim: &mut Sim, idx: usize) {
    if !sim.flags.damage_mode {
        return;
    }
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let amount: AttackFn = Box::new(move |sim, _ci, info: &AttackInfo, target_key, is_enemy| {
        if info.attack_tag != tag::ELEMENTAL_ART || info.abil == SKILL_ABIL_INITIAL || !is_enemy {
            return None;
        }
        let below = sim
            .enemies
            .iter()
            .position(|en| en.key == target_key)
            .map(|e| sim.enemies[e].hp / sim.enemies[e].max_hp < 0.5)
            .unwrap_or(false);
        if !below {
            return None;
        }
        let mut st = new_stats();
        st[DMG_P] = 0.25;
        Some(st)
    });
    sim.add_attack_mod(idx, "albedo-a1", -1, false, amount);
}

// A4: burst grants nearby party members 125 EM for 10s.
fn a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    for ci in 0..sim.chars.len() {
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[EM] = 125.0;
            Some(st)
        });
        sim.add_stat_mod(ci, "albedo-a4", 600, true, EM, false, amount, None);
    }
}

// C1: +1.2 energy per Transient Blossom proc.
fn c1_on_skill_tick(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    sim.add_energy(idx, "albedo-c1", 1.2);
}

// C2: each Transient Blossom grants a Fatal Reckoning stack (max 4, 30s); at 4 stacks and
// while off-field, spawn 3 extra blossoms and reset.
fn c2_on_skill_tick(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    if !sim.mod_active(idx, C2_KEY) {
        sim.set_var(idx, "albedo_c2_stacks", 0.0);
    }
    sim.add_status(idx, C2_KEY, 1800, true);
    let stacks = (sim.ivar(idx, "albedo_c2_stacks") + 1).min(4);
    sim.set_var(idx, "albedo_c2_stacks", stacks as f64);
    if stacks < 4 {
        return;
    }
    if sim.active == idx {
        return;
    }

    let mut ai = AttackInfo::new(idx, "Fatal Blossom (C2)", tag::ELEMENTAL_BURST, Element::Geo);
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 100.0;
    ai.durability = 25.0;
    ai.mult = 3.0;
    ai.use_def = true;
    let snap = bloom_snapshot(sim, idx);
    let area = skill_area(sim, idx);
    let center = area_pos(sim, idx);
    let enemies = sim.random_enemies_within_area(&area, 3);
    let tracking = enemies.len();
    for i in 0..3 {
        let c = if i < tracking {
            sim.enemies[enemies[i]].pos
        } else {
            calc_random_point_from_center(sim, center, 0.5, 9.5)
        };
        let pat = AttackPattern::new_circle(c, 3.0, default_direction(), 360.0);
        sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat, i as i32 * 5, Vec::new());
    }
    sim.set_var(idx, "albedo_c2_stacks", 0.0);
    a4(sim, idx);
}

// C4: active party members within the field get +30% plunge DMG (checked every 0.3s).
fn c4_check(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "albedo_last_construct") != src || sim.ivar(idx, "albedo_skill_active") == 0 {
        return;
    }
    if sim.player_in_shape(&skill_area(sim, idx)) {
        let amount: AttackFn = Box::new(move |_, _, info: &AttackInfo, _, _| {
            if info.attack_tag != tag::PLUNGE {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = 0.3;
            Some(st)
        });
        let active = sim.active;
        sim.add_attack_mod(active, "albedo-c4", 60, true, amount);
    }
    sim.add_task(Box::new(move |sim| c4_check(sim, idx, src)), 18);
}

// C6: active party members protected by a Crystallize shield or a Lunar-Crystallize
// construct inside the field get +17% DMG.
fn c6_check(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "albedo_last_construct") != src || sim.ivar(idx, "albedo_skill_active") == 0 {
        return;
    }
    let crystallize_shield = sim.shield_of_type(shield_type::CRYSTALLIZE).is_some();
    let lunar_crystallize = sim.count_by_type(CONSTRUCT_LUNAR_CRYSTALLIZE) > 0;
    if (crystallize_shield || lunar_crystallize) && sim.player_in_shape(&skill_area(sim, idx)) {
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[DMG_P] = 0.17;
            Some(st)
        });
        let active = sim.active;
        sim.add_stat_mod(active, "albedo-c6", 60, false, DMG_P, false, amount, None);
    }
    sim.add_task(Box::new(move |sim| c6_check(sim, idx, src)), 18);
}

impl CharacterKit for AlbedoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "albedo_skill_active", 0.0);
        sim.set_var(idx, "albedo_last_construct", -1.0);
        sim.set_var(idx, "albedo_c2_stacks", 0.0);
        sim.set_var(idx, "albedo_area_x", 0.0);
        sim.set_var(idx, "albedo_area_y", 0.0);
        sim.set_var(idx, "albedo_aurelith_0", 0.0);
        sim.set_var(idx, "albedo_aurelith_1", 0.0);
        sim.set_var(idx, "albedo_aurelith_oldest", 0.0);
        // Go a1(): the transient-blossom OnEnemyHit hook exists in Hexerei mode with
        // 2+ Hexerei members (armed at init, like Go's subscription at Init time).
        let a1_hex_armed = crate::hexerei_enabled("albedo", &sim.chars[idx].params) && hex_count(sim) >= 2;
        sim.set_var(idx, "albedo_a1_hex_armed", a1_hex_armed as i32 as f64);
        a1(sim, idx);
        hexerei_init(sim, idx);
        Ok(())
    }

    // Go a1() / c6Init(): OnEnemyHit flat damage on albedo's own Elemental Art hits.
    fn on_enemy_hit(&mut self, sim: &Sim, idx: usize, atk: &mut AttackInfo, _enemy: usize) {
        if atk.attack_tag == tag::ELEMENTAL_ART && atk.abil != SKILL_ABIL_INITIAL {
            // A1 hexerei: 2.4 * DEF while an aurelith is up
            if sim.ivar(idx, "albedo_a1_hex_armed") != 0 && get_aureliths(sim, idx) >= 1 {
                atk.flat_dmg += 2.4 * total_def(sim, idx);
            }
        }
        // C6 hexerei: 2.5 * DEF while the transient-blossom status is up
        if sim.chars[idx].cons >= 6
            && crate::hexerei_enabled("albedo", &sim.chars[idx].params)
            && atk.attack_tag == tag::ELEMENTAL_ART
            && atk.abil != SKILL_ABIL_INITIAL
            && sim.mod_active(idx, C6_TRANSIENT_KEY)
        {
            atk.flat_dmg += 2.5 * total_def(sim, idx);
        }
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("elevator") => Some(Ok((sim.ivar(idx, "albedo_skill_active") != 0) as i32 as f64)),
            Some("c2stacks") => Some(Ok(sim.ivar(idx, "albedo_c2_stacks") as f64)),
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
        _params: &HashMap<String, i32>,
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
                ai.mult = T::ATTACK[n][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
                ai.can_be_defense_halted = true;
                let off = Point::new(0.0, ATTACK_OFFSETS[n]);
                let radius = if n == 0 { 1.6 } else { 2.0 };
                let ap = if n == 2 || n == 3 {
                    let (w, h) = if n == 2 { (3.0, 2.6) } else { (1.5, 3.7) };
                    sim.pat_box_on_player(Some(off), w, h)
                } else {
                    sim.pat_circle_fan_on_player(Some(off), radius, ATTACK_FAN_ANGLES[n])
                };
                let hm = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, ap, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                for (i, mults) in T::CHARGE.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Charge {i}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = mults[talent];
                    let ap = sim.pat_circle_fan_on_player(Some(Point::new(0.0, 0.3)), 2.2, 270.0);
                    sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                }
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, SKILL_ABIL_INITIAL, tag::ELEMENTAL_ART, Element::Geo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 50.0;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                let bloom_snap = sim.make_snapshot(idx, &mut ai);

                let skill_pos = calc_offset_point(sim.player_pos, Point::new(0.0, 3.0), sim.player_dir);
                let area = AttackPattern::new_circle(skill_pos, 10.0, default_direction(), 360.0);
                sim.set_var(idx, "albedo_area_x", skill_pos.x);
                sim.set_var(idx, "albedo_area_y", skill_pos.y);
                store_bloom_snapshot(sim, idx, bloom_snap.clone());

                let hit_ap = AttackPattern::new_circle(skill_pos, 5.0, default_direction(), 360.0);
                sim.queue_attack_with_snap(ai, bloom_snap, hit_ap, SKILL_HITMARK, Vec::new());

                // C1 def bonus activates before the tick snapshot
                if sim.chars[idx].cons >= 1 {
                    let amount: StatFn = Box::new(|_, _| {
                        let mut st = new_stats();
                        st[DEFP] = 0.5;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "albedo-c1", 1200, false, DEFP, false, amount, None);
                }

                // snapshot for ticks
                let mut tick = AttackInfo::new(idx, "Abiogenesis: Solar Isotoma (Tick)", tag::ELEMENTAL_ART, Element::Geo);
                tick.icd_tag = icd_tag::ELEMENTAL_ART;
                tick.icd_group = icd_group::DEFAULT;
                tick.strike_type = StrikeType::Blunt;
                tick.poise_dmg = 50.0;
                tick.durability = 25.0;
                tick.mult = T::SKILLTICK[talent];
                tick.use_def = true;
                let tick_snap = sim.make_snapshot(idx, &mut tick);

                // the skill hook is re-registered per cast with the fresh snapshots; before the
                // first cast Go's hook always exits on the skillActive check, so this matches
                let hook = {
                    let tick = tick.clone();
                    let tick_snap = tick_snap.clone();
                    let area = area.clone();
                    move |sim: &mut Sim, ev: &Event| {
                        let Event::EnemyDamage { enemy, abil, dmg, .. } = ev else {
                            return;
                        };
                        let enemy = *enemy;
                        if sim.ivar(idx, "albedo_skill_active") == 0 {
                            return;
                        }
                        if sim.mod_active(idx, SKILL_ICD_KEY) {
                            return;
                        }
                        // can't be triggered by itself when refreshing
                        if abil == SKILL_ABIL_INITIAL {
                            return;
                        }
                        if *dmg == 0.0 {
                            return;
                        }
                        // don't proc if the target hit is outside of the skill area
                        if !point_in_shape(&area, sim.enemies[enemy].pos) {
                            return;
                        }
                        // tied to the construct, so not hitlag extendable
                        sim.add_status(idx, SKILL_ICD_KEY, 120, false);
                        let pat = sim.pat_circle_on_enemy(enemy, 3.4);
                        sim.queue_attack_with_snap(tick.clone(), tick_snap.clone(), pat, 1, vec![particle_cb(idx)]);
                        c1_on_skill_tick(sim, idx);
                        c2_on_skill_tick(sim, idx);
                    }
                };
                sim.subscribe(EV_ENEMY_DAMAGE, &format!("albedo-skill-{idx}"), hook);

                // construct is not fully formed until after the hit lands
                let dir = sim.player_dir;
                let cons = sim.chars[idx].cons;
                sim.add_task(
                    Box::new(move |sim| {
                        let src = sim.f;
                        let c = Construct {
                            key: src,
                            typ: construct_type::ALBEDO_SKILL,
                            expires: src + 1800,
                            pos: skill_pos,
                            direction: dir,
                            src,
                            on_destruct: Some(Box::new(move |sim| {
                                sim.set_var(idx, "albedo_skill_active", 0.0);
                            })),
                        };
                        sim.new_construct(c, true);
                        sim.set_var(idx, "albedo_last_construct", src as f64);
                        sim.set_var(idx, "albedo_skill_active", 1.0);
                        // reset ICD after construct is created
                        sim.delete_mod(idx, SKILL_ICD_KEY);
                        hexerei_on_skill_cast(sim, idx);
                        hexerei_on_isotoma(sim, idx);
                        if cons >= 4 {
                            sim.add_task(Box::new(move |sim| c4_check(sim, idx, src)), 18);
                        }
                        if cons >= 6 {
                            sim.add_task(Box::new(move |sim| c6_check(sim, idx, src)), 18);
                        }
                    }),
                    SKILL_HITMARK,
                );

                sim.set_cd_with_delay(idx, Action::Skill, 240, 23);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_HITMARK, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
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
                ai.mult = T::BURST[talent];

                // Go c6OnBurst (Hexerei only) takes precedence over the C2 stacks
                let mut has_c2 = false;
                let mut c2_count = 0;
                if c6_on_burst(sim, idx) {
                    has_c2 = true;
                    c2_count = 4;
                    sim.set_var(idx, "albedo_c2_stacks", 0.0);
                    ai.flat_dmg = total_def(sim, idx) * c2_count as f64 * 0.3;
                } else if sim.chars[idx].cons >= 2 && sim.mod_active(idx, C2_KEY) {
                    has_c2 = true;
                    c2_count = sim.ivar(idx, "albedo_c2_stacks");
                    sim.set_var(idx, "albedo_c2_stacks", 0.0);
                    ai.flat_dmg = total_def(sim, idx) * c2_count as f64 * 0.3;
                }

                // initial damage
                let ap = sim.pat_circle_fan_on_player(None, 8.0, 120.0);
                sim.queue_attack(ai.clone(), ap, BURST_HITMARK, BURST_HITMARK, Vec::new());

                // A4 and Fatal Blossom
                let bloom_snap = bloom_snapshot(sim, idx);
                sim.add_task(
                    Box::new(move |sim| {
                        a4(sim, idx);
                        if sim.ivar(idx, "albedo_skill_active") == 0 {
                            return;
                        }
                        let mut ai = ai;
                        ai.abil = "Rite of Progeniture: Tectonic Tide (Blossom)".to_string();
                        ai.poise_dmg = 30.0;
                        ai.mult = T::BURSTPERBLOOM[talent];
                        // C2 damage is recalculated once on burstHitmark
                        if has_c2 {
                            ai.flat_dmg = total_def(sim, idx) * c2_count as f64 * 0.3;
                        }
                        // generate 7 blossoms
                        let area = skill_area(sim, idx);
                        let center = area_pos(sim, idx);
                        let enemies = sim.random_enemies_within_area(&area, 7);
                        let tracking = enemies.len();
                        for i in 0..7 {
                            let c = if i < tracking {
                                sim.enemies[enemies[i]].pos
                            } else {
                                calc_random_point_from_center(sim, center, 0.5, 9.5)
                            };
                            let pat = AttackPattern::new_circle(c, 3.0, default_direction(), 360.0);
                            sim.queue_attack_with_snap(
                                ai.clone(),
                                bloom_snap.clone(),
                                pat,
                                FATAL_BLOSSOM_HITMARK + i as i32 * 5,
                                Vec::new(),
                            );
                        }
                    }),
                    BURST_HITMARK,
                );

                sim.set_cd_with_delay(idx, Action::Burst, 720, 74);
                sim.consume_energy(idx, 77);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            // only reachable under Xianyun airborne, which is not ported
            Action::LowPlunge => Err("low_plunge can only be used while airborne".into()),
            Action::HighPlunge => Err("high_plunge can only be used while airborne".into()),
            other => make_ability(other),
        }
    }
}
