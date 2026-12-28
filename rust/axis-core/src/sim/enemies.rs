//! Enemies, their modifiers and finding them.

use super::*;

pub enum EnemyModKind {
    Status,
    Resist { ele: Element, value: f64 },
    Def { value: f64 },
}

pub struct EnemyMod {
    pub key: String,
    pub hitlag: bool,
    pub expiry: i32,
    pub extension: i32,
    pub event_idx: usize,
    pub kind: EnemyModKind,
}

impl EnemyMod {
    pub fn exp(&self) -> i32 {
        if self.expiry == -1 {
            -1
        } else {
            self.expiry + self.extension
        }
    }
}

pub struct Enemy {
    pub key: i32,
    pub level: i32,
    pub resists: [f64; 10],
    pub pos: Point,
    pub radius: f64,
    pub alive: bool,
    pub hp: f64,
    pub max_hp: f64,
    pub damage_taken: f64,
    pub last_particle_drop: i32,
    pub particle_drop_index: i32,
    pub mods: Vec<EnemyMod>,
    pub frozen_frames: i32,
    pub tags: HashMap<String, i32>,
    pub icd_tag_until: HashMap<(usize, u32, usize), i32>,
    pub icd_tag_counter: HashMap<(usize, u32, usize), i32>,
    pub icd_dmg_on_timer: HashMap<(usize, u32, usize), bool>,
    pub icd_dmg_counter: HashMap<(usize, u32, usize), i32>,
    // reactable
    pub dura: [[f64; 4]; mod_key::END],
    pub decay_rate: [f64; mod_key::END],
    pub live: u16,
    pub ec_atk: Option<AttackInfo>,
    pub ec_snapshot: Option<Snapshot>,
    pub ec_tick_src: i32,
    pub lc_atk_owner: usize,
    pub overload_gcd: i32,
    pub superconduct_gcd: i32,
    pub shatter_gcd: i32,
    pub swirl_electro_gcd: i32,
    pub swirl_hydro_gcd: i32,
    pub swirl_cryo_gcd: i32,
    pub swirl_pyro_gcd: i32,
    pub crystallize_gcd: i32,
    pub burning_atk: Option<AttackInfo>,
    pub burning_snapshot: Option<Snapshot>,
    pub burning_tick_src: i32,
    pub freeze_resist: f64,
    pub particle_drop_threshold: f64,
    pub particle_drop_count: f64,
    pub particle_element: Element,
    pub particle_drops: Option<&'static [axis_data::MonsterHpDrop]>,
    /// Stand-in for the auras of a gadget or the player: never alive, so never a target.
    pub proxy: bool,
}

impl Enemy {
    pub fn aura_dura(&self, key: usize) -> f64 {
        let d = &self.dura[key];
        d[0].max(d[1]).max(d[2]).max(d[3])
    }
    /// Go `AuraContains`: any reaction mod key carrying this element with durability
    /// above zero (so Pyro also matches a burning aura, Frozen matches the frozen aura).
    pub fn has_aura(&self, ele: Element) -> bool {
        if ele == Element::NoElement {
            return false;
        }
        (0..mod_key::END).any(|k| mod_key::element_of(k) == ele && self.aura_dura(k) > ZERO_DUR)
            || (ele == Element::Cryo && self.aura_dura(mod_key::FROZEN) > ZERO_DUR)
    }
}

pub(super) fn enemy_from_config(t: &TargetConfig, key: i32) -> Result<Enemy, String> {
    let mut res = t.resist.map(Option::unwrap_or_default);
    let mut hp = t.hp;
    let mut freeze_resist = t.freeze_resist;
    let mut particle_drops: Option<&'static [axis_data::MonsterHpDrop]> = None;

    if let Some(name) = &t.target_type {
        if t.level < 1 || t.level > 100 {
            return Err("invalid target level: must be between 1 and 100".into());
        }
        if name == "dummy" {
            hp = t.hp_override.unwrap_or(562949953421311.0);
            for e in [Element::Electro, Element::Cryo, Element::Hydro, Element::Physical, Element::Pyro, Element::Geo, Element::Dendro, Element::Anemo] {
                res[e as usize] += 0.1;
            }
            particle_drops = None;
        } else {
            let m = axis_data::monster(name).ok_or_else(|| format!("invalid target name `{name}`"))?;
            let mult = if t.hp_mult != 0.0 { t.hp_mult } else { 2.5 };
            let base_hp = m.base_hp * m.hp_curve[(t.level - 1) as usize] * mult;
            hp = t.hp_override.unwrap_or(base_hp);
            let eles = [
                (Element::Pyro, 0),
                (Element::Hydro, 1),
                (Element::Dendro, 2),
                (Element::Electro, 3),
                (Element::Cryo, 4),
                (Element::Anemo, 5),
                (Element::Geo, 6),
                (Element::Physical, 7),
            ];
            for (e, idx) in eles {
                res[e as usize] += m.resist[idx];
            }
            freeze_resist = t.freeze_resist_override.unwrap_or(m.freeze_resist);
            particle_drops = if t.particle_drop_threshold > 0.0 {
                None
            } else if t.type_particles {
                Some(m.hp_drops)
            } else {
                Some(&[])
            };
        }
    }

    Ok(Enemy {
        key,
        level: t.level,
        resists: res,
        pos: Point::new(t.x, t.y),
        radius: t.radius,
        alive: true,
        hp,
        max_hp: hp,
        damage_taken: 0.0,
        last_particle_drop: 0,
        particle_drop_index: 0,
        mods: Vec::new(),
        frozen_frames: 0,
        tags: HashMap::new(),
        icd_tag_until: HashMap::new(),
        icd_tag_counter: HashMap::new(),
        icd_dmg_on_timer: HashMap::new(),
        icd_dmg_counter: HashMap::new(),
        dura: [[0.0; 4]; mod_key::END],
        decay_rate: {
            let mut d = [0.0; mod_key::END];
            d[mod_key::FROZEN] = 10.0 / 60.0;
            d
        },
        live: 0,
        ec_atk: None,
        ec_snapshot: None,
        ec_tick_src: -1,
        lc_atk_owner: 0,
        overload_gcd: -1,
        superconduct_gcd: -1,
        shatter_gcd: -1,
        swirl_electro_gcd: -1,
        swirl_hydro_gcd: -1,
        swirl_cryo_gcd: -1,
        swirl_pyro_gcd: -1,
        crystallize_gcd: -1,
        burning_atk: None,
        burning_snapshot: None,
        burning_tick_src: -1,
        freeze_resist,
        particle_drop_threshold: t.particle_drop_threshold,
        particle_drop_count: t.particle_drop_count,
        particle_element: t.particle_element,
        particle_drops,
        proxy: false,
    })
}

impl Sim {
    pub fn primary_target(&self) -> usize {
        self.enemies.iter().position(|e| e.key == self.default_target_key).unwrap_or(0)
    }
    /// Go `Enemy.Kill`: the default target moves on to the enemy closest to the player.
    pub fn kill_enemy(&mut self, e: usize) {
        self.enemies[e].alive = false;
        if self.enemies[e].key != self.default_target_key {
            return;
        }
        if let Some(n) = self.closest_enemy_to(self.player_pos) {
            self.default_target_key = self.enemies[n].key;
            self.log_new("warnings", -1, "default target changed on enemy death");
            let pos = self.enemies[n].pos;
            self.player_dir = calc_direction(self.player_pos, pos);
        }
    }
    /// Matches Go `enemy.IsWithinArea(a)` (does not check `alive`).
    pub fn enemy_within_area(&self, e: usize, p: &AttackPattern) -> bool {
        self.point_in_area(self.enemies[e].pos, p)
    }
    pub fn enemies_within_area(&self, p: &AttackPattern) -> Vec<usize> {
        let mut out = Vec::new();
        for e in 0..self.enemies.len() {
            let en = &self.enemies[e];
            if en.alive && !p.ignored_keys.contains(&en.key) && self.point_in_area(en.pos, p) {
                out.push(e);
            }
        }
        out
    }
    pub fn random_enemy_within_area(&mut self, p: &AttackPattern) -> Option<usize> {
        let list = self.enemies_within_area(p);
        if list.is_empty() {
            return None;
        }
        let idx = self.rng.intn(list.len() as i32) as usize;
        Some(list[idx])
    }
    pub fn add_enemy_status(&mut self, e: usize, key: &str, dur: i32, hitlag: bool) {
        self.upsert_enemy_mod(e, key, dur, hitlag, EnemyModKind::Status);
    }
    pub fn enemy_status_active(&self, e: usize, key: &str) -> bool {
        let f = self.f;
        self.enemies[e].mods.iter().any(|m| m.key == key && (m.exp() > f || m.exp() == -1))
    }
    pub fn delete_enemy_status(&mut self, e: usize, key: &str) {
        self.delete_enemy_mod(e, key);
    }
    pub fn add_enemy_def_mod(&mut self, e: usize, key: &str, value: f64, dur: i32, hitlag: bool) {
        self.upsert_enemy_mod(e, key, dur, hitlag, EnemyModKind::Def { value });
    }
    pub fn add_enemy_resist_mod(&mut self, e: usize, key: &str, ele: Element, value: f64, dur: i32, hitlag: bool) {
        self.upsert_enemy_mod(e, key, dur, hitlag, EnemyModKind::Resist { ele, value });
    }
    fn upsert_enemy_mod(&mut self, e: usize, key: &str, dur: i32, hitlag: bool, kind: EnemyModKind) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        let pos = self.enemies[e].mods.iter().position(|m| m.key == key);
        let mut event_idx = crate::log::NO_LOG;
        if self.debug {
            let previous = pos.map(|i| &self.enemies[e].mods[i])
                .filter(|m| m.exp() == -1 || m.exp() > self.f)
                .map(|m| m.event_idx);
            let msg = match (&kind, previous.is_some()) {
                (EnemyModKind::Status, false) => "status mod added",
                (EnemyModKind::Status, true) => "status mod refreshed",
                (_, false) => "enemy mod added",
                (_, true) => "enemy mod refreshed",
            };
            let event = self.log_new("status", -1, msg);
            self.log_w(event, "overwrite", previous.is_some());
            self.log_w(event, "key", key);
            self.log_w(event, "expiry", expiry);
            if self.tracing {
                self.log_w(event, "target", self.enemies[e].key);
                match &kind {
                    EnemyModKind::Resist { ele, value } => {
                        self.log_w(event, "ele", ele.name());
                        self.log_w(event, "value", *value);
                    }
                    EnemyModKind::Def { value } => self.log_w(event, "value", *value),
                    EnemyModKind::Status => {}
                }
            }
            event_idx = previous.unwrap_or(event);
            self.log_set_ended(event_idx, expiry);
        }
        if let Some(i) = pos {
            let m = &mut self.enemies[e].mods[i];
            m.expiry = expiry;
            m.extension = 0;
            m.hitlag = hitlag;
            m.kind = kind;
            m.event_idx = event_idx;
        } else {
            self.enemies[e].mods.push(EnemyMod {
                key: key.to_string(),
                hitlag,
                expiry,
                extension: 0,
                event_idx,
                kind,
            });
        }
    }
    pub fn delete_enemy_mod(&mut self, e: usize, key: &str) {
        let f = self.f;
        let mut ended = Vec::new();
        for m in &self.enemies[e].mods {
            if m.key == key && (m.exp() > f || m.exp() == -1) {
                ended.push(m.event_idx);
            }
        }
        for ev in ended {
            self.log_set_ended(ev, f);
        }
        self.enemies[e].mods.retain(|m| m.key != key);
    }
    pub fn enemy_has_mod(&self, e: usize, key: &str) -> bool {
        self.enemies[e].mods.iter().any(|m| m.key == key && (m.exp() > self.f || m.exp() == -1))
    }
    /// Go `Target.IsWithinArea` for an enemy: only its position counts.
    pub fn enemy_in_area(&self, e: usize, p: &AttackPattern) -> bool {
        match &p.shape {
            Shape::Circle(c) => c.point_in_shape(self.enemies[e].pos),
            Shape::Rectangle(r) => r.point_in_shape(self.enemies[e].pos),
            Shape::SingleTarget(key) => self.enemies[e].key == *key,
        }
    }
    pub fn primary_enemy_idx(&self) -> usize {
        self.enemies
            .iter()
            .position(|e| e.key == self.default_target_key)
            .unwrap_or(0)
    }
    pub fn closest_enemy_to(&self, pos: Point) -> Option<usize> {
        let mut best: Option<(usize, f64)> = None;
        for (i, e) in self.enemies.iter().enumerate() {
            if !e.alive {
                continue;
            }
            let d = pos.sub(e.pos).mag_sq();
            if best.map(|(_, bd)| d < bd).unwrap_or(true) {
                best = Some((i, d));
            }
        }
        best.map(|(i, _)| i)
    }
    pub fn primary_target_key(&self) -> i32 {
        self.default_target_key
    }
}
