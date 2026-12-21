//! Player mechanics ported from Go's shield, infusion, stamina and construct
//! handlers, the default dash/jump/walk actions, and the combat target
//! selection helpers. Indices mirror the Go enums so kits can use the same keys.

use std::collections::HashMap;

use axis_gcsl::attr::*;

use crate::action::*;
use crate::combat::{mod_key, ZERO_DUR};
use crate::events::*;
use crate::geometry::*;
use crate::sim::*;

pub mod shield_type {
    pub const CRYSTALLIZE: i32 = 0;
    pub const NOELLE_SKILL: i32 = 1;
    pub const NOELLE_A1: i32 = 2;
    pub const ZHONGLI_JADE_SHIELD: i32 = 3;
    pub const DIONA_SKILL: i32 = 4;
    pub const BEIDOU_THUNDER_SHIELD: i32 = 5;
    pub const BEIDOU_C1: i32 = 6;
    pub const XINYAN_SKILL: i32 = 7;
    pub const XINYAN_C2: i32 = 8;
    pub const KAEYA_C4: i32 = 9;
    pub const YANFEI_C4: i32 = 10;
    pub const BELL: i32 = 11;
    pub const YUNJIN_SKILL: i32 = 12;
    pub const THOMA_SKILL: i32 = 13;
    pub const CANDACE_SKILL: i32 = 14;
    pub const LAYLA_SKILL: i32 = 15;
    pub const BAIZHU_BURST: i32 = 16;
    pub const KIRARA_SKILL: i32 = 17;
    pub const TRAVELER_HYDRO_C4: i32 = 18;
    pub const SIGEWINNE_C2: i32 = 19;
    pub const LANYAN_SHIELD: i32 = 20;
    pub const CITLALI_SKILL: i32 = 21;
    pub const DAHLIA_BURST: i32 = 22;
    pub const INEFFA_SKILL: i32 = 23;
    pub const COLUMBINA_C1: i32 = 24;
    pub const NICOLE_SKILL: i32 = 25;
    pub const VALERIY_SKILL: i32 = 26;
    pub const DANICA_SKILL: i32 = 27;
}

pub mod gadget_typ {
    pub const UNKNOWN: i32 = 0;
    pub const START_ENEMY_SIDE: i32 = 1;
    pub const DENDRO_CORE: i32 = 2;
    pub const LEA_LOTUS: i32 = 3;
    pub const BOGGLECAT_BOX: i32 = 4;
    pub const END_ENEMY_SIDE: i32 = 5;
    pub const GUOBA: i32 = 6;
    pub const YUEGUI_THROWING: i32 = 7;
    pub const YUEGUI_JUMPING: i32 = 8;
    pub const BARON_BUNNY: i32 = 9;
    pub const GRIN_MALKIN_HAT: i32 = 10;
    pub const CRYSTALLIZE_SHARD: i32 = 15;
    pub const TEST: i32 = 19;

    /// Go only keeps `gadgetLimits` for these; other types are unbounded.
    pub fn limit(typ: i32) -> usize {
        match typ {
            DENDRO_CORE => 5,
            TEST => 2,
            LEA_LOTUS => 1,
            YUEGUI_THROWING => 2,
            YUEGUI_JUMPING => 3,
            CRYSTALLIZE_SHARD => 3,
            _ => 0,
        }
    }
}

pub mod construct_type {
    pub const INVALID: i32 = 0;
    pub const NING_SKILL: i32 = 1;
    pub const ZHONGLI_SKILL: i32 = 2;
    pub const TRAVELLER_SKILL: i32 = 3;
    pub const TRAVELLER_BURST: i32 = 4;
    pub const ALBEDO_SKILL: i32 = 5;
    pub const ITTO_SKILL: i32 = 6;
    pub const LUNAR_CRYSTALLIZE: i32 = 7;
}

pub mod airborne {
    pub const GROUNDED: i32 = 0;
    pub const XIAO: i32 = 1;
    pub const VENTI: i32 = 2;
    pub const KAZUHA: i32 = 3;
    pub const XIANYUN: i32 = 4;
    pub const STELLAR_SWIRL: i32 = 5;
}

/// Mirrors Go's `shield.Tmpl`: a shield with a type, an element and a HP pool.
pub struct Shield {
    pub owner: usize,
    /// -1 protects only the active character; otherwise a character index.
    pub target: i32,
    pub name: String,
    pub src: i32,
    pub typ: i32,
    pub ele: Element,
    pub hp: f64,
    pub expires: i32,
    /// Go `Shield.OnOverwrite`: runs when a shield of the same type and target
    /// replaces this one (Noelle C4 explodes the old Breastplate).
    pub on_overwrite: Option<Box<dyn FnOnce(&mut Sim)>>,
}

impl Shield {
    pub fn strength(&self, ele: Element, bonus: f64) -> f64 {
        let mut same = 1.0;
        if ele == self.ele {
            same = 2.5;
        }
        if self.ele == Element::Geo {
            same = 1.5;
        }
        self.hp * same * (1.0 + bonus)
    }

    /// Returns (damage taken after the shield, shield survives).
    pub fn on_damage(&mut self, dmg: f64, ele: Element, bonus: f64) -> (f64, bool) {
        let mut same = 1.0;
        if ele == self.ele {
            same = 2.5;
        }
        if ele == Element::Geo {
            same = 1.5;
        }
        let block = self.hp * same * (1.0 + bonus);
        self.hp -= self.hp * (dmg / block);
        if self.hp < 0.0 {
            self.hp = 0.0;
        }
        let mut taken = dmg - block;
        if taken < 0.0 {
            taken = 0.0;
        }
        (taken, self.hp != 0.0)
    }
}

pub struct TimedMod<T> {
    pub key: String,
    pub expiry: i32,
    pub amount: T,
}

pub type StamPercentFn = Box<dyn Fn(Action) -> (f64, bool)>;
/// Go `ShieldBonusModFunc`; the mod gets read-only sim access to check shield state.
pub type BonusFn = Box<dyn Fn(&Sim) -> (f64, bool)>;

pub struct Construct {
    pub key: i32,
    pub typ: i32,
    pub expires: i32,
    pub pos: Point,
    pub direction: Point,
    /// Frame the construct was created (Go `SrcFrame`).
    pub src: i32,
    pub on_destruct: Option<Box<dyn FnOnce(&mut Sim)>>,
}

impl Sim {
    // ---- stamina ----
    pub fn use_stam(&mut self, amount: f64, action: Action) {
        self.stam -= amount;
        if self.stam < 0.0 {
            self.stam = 0.0;
        }
        self.last_stam_use = self.f;
        self.emit(Event::StamUse { action });
    }

    pub fn restore_stam(&mut self, v: f64) {
        self.stam += v;
        if self.stam > 240.0 {
            self.stam = 240.0;
        }
    }

    /// Sum of active stamina percent mods (negative values reduce cost); mods whose
    /// function returns `true` are dropped after this call, like Go's `StamPercentMod`.
    pub fn stam_percent_mod(&mut self, a: Action) -> f64 {
        let f = self.f;
        let mut amt = 0.0;
        self.stam_percent_mods.retain_mut(|m| {
            if m.expiry > f || m.expiry == -1 {
                let (x, done) = (m.amount)(a);
                amt += x;
                return !done;
            }
            true
        });
        amt
    }

    /// Same sum without dropping finished mods, for read-only readiness checks.
    pub fn stam_percent_mod_sum(&self, a: Action) -> f64 {
        let f = self.f;
        self.stam_percent_mods
            .iter()
            .filter(|m| m.expiry > f || m.expiry == -1)
            .map(|m| (m.amount)(a).0)
            .sum()
    }

    pub fn stam_percent_mod_is_active(&self, key: &str) -> bool {
        match self.stam_percent_mods.iter().rfind(|m| m.key == key) {
            None => false,
            Some(m) => m.expiry >= self.f || m.expiry == -1,
        }
    }

    pub fn add_stam_percent_mod(&mut self, key: &str, dur: i32, f: StamPercentFn) {
        let expiry = self.f + dur;
        let m = TimedMod { key: key.to_string(), expiry, amount: f };
        match self.stam_percent_mods.iter().position(|x| x.key == key) {
            Some(i) => self.stam_percent_mods[i] = m,
            None => self.stam_percent_mods.push(m),
        }
    }

    // ---- shields ----
    pub fn shield_bonus(&mut self) -> f64 {
        let f = self.f;
        let mut amt = 0.0;
        // Go drops expired mods and those that report done
        let mut i = 0;
        while i < self.shield_bonus_mods.len() {
            let m = &self.shield_bonus_mods[i];
            if m.expiry > f || m.expiry == -1 {
                let (a, done) = (m.amount)(self);
                amt += a;
                if done {
                    self.shield_bonus_mods.remove(i);
                    continue;
                }
            } else {
                self.shield_bonus_mods.remove(i);
                continue;
            }
            i += 1;
        }
        amt
    }

    pub fn add_shield_bonus_mod(&mut self, key: &str, dur: i32, f: BonusFn) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        let m = TimedMod { key: key.to_string(), expiry, amount: f };
        match self.shield_bonus_mods.iter().position(|x| x.key == key) {
            Some(i) => self.shield_bonus_mods[i] = m,
            None => self.shield_bonus_mods.push(m),
        }
    }

    pub fn add_shield(&mut self, shd: Shield) {
        // we always assume over write of the same type and target
        let typ = shd.typ;
        let target = shd.target;
        let existing = self.shields.iter().position(|s| s.typ == typ && s.target == target);
        if self.debug {
            let eidx = self.log_new("shield", -1, if existing.is_some() { "shield overridden" } else { "shield added" });
            self.log_w(eidx, "overwrite", existing.is_some());
            self.log_w(eidx, "name", shd.name.clone());
            self.log_w(eidx, "hp", shd.hp);
            self.log_w(eidx, "ele", shd.ele.name());
            self.log_w(eidx, "expiry", shd.expires);
        }
        if let Some(i) = existing {
            let old = std::mem::replace(&mut self.shields[i], shd);
            if let Some(cb) = old.on_overwrite {
                cb(self);
            }
        } else {
            self.shields.push(shd);
        }
        self.emit(Event::Shielded { typ, target });
    }

    pub fn character_is_shielded(&self, char: usize, active: usize) -> bool {
        self.shields.iter().any(|s| {
            let target = s.target;
            (target == -1 && char == active) || target == char as i32
        })
    }

    pub fn shield_of_type(&self, typ: i32) -> Option<&Shield> {
        self.shields.iter().find(|s| s.typ == typ)
    }

    pub fn shields_tick(&mut self) {
        let f = self.f;
        self.shields.retain(|s| s.expires != f);
    }

    /// Absorbs `dmg` with every shield protecting `char`; returns the minimum damage taken.
    pub fn shields_on_damage(&mut self, char: usize, active: usize, dmg: f64, ele: Element) -> f64 {
        let bonus = self.shield_bonus();
        let mut mintaken = dmg;
        self.shields.retain_mut(|s| {
            let target = s.target;
            if (target == -1 && char != active) || (target != -1 && char as i32 != target) {
                return true;
            }
            let (taken, ok) = s.on_damage(dmg, ele, bonus);
            if taken < mintaken {
                mintaken = taken;
            }
            ok
        });
        mintaken
    }

    // ---- weapon infusion ----
    pub fn add_weapon_infuse(&mut self, char: usize, key: &str, ele: Element, dur: i32, can_be_overridden: bool, tags: &[i32]) {
        if let Some(cur) = &self.infusions[char] {
            if !cur.can_be_overridden && cur.expiry > self.f as f64 {
                return;
            }
        }
        let expiry = if dur == -1 { -1.0 } else { (self.f + dur) as f64 };
        self.infusions[char] = Some(Infusion {
            key: key.to_string(),
            ele,
            tags: tags.to_vec(),
            expiry,
            can_be_overridden,
        });
    }

    pub fn weapon_infuse_is_active(&self, char: usize, key: &str) -> bool {
        match &self.infusions[char] {
            Some(inf) if inf.key == key => inf.expiry >= self.f as f64 || inf.expiry == -1.0,
            _ => false,
        }
    }

    pub fn extend_infusion(&mut self, char: usize, factor: f64, dur: f64) {
        let f = self.f as f64;
        if let Some(inf) = self.infusions[char].as_mut() {
            if inf.expiry < f || inf.expiry == -1.0 {
                return;
            }
            inf.expiry += dur * (1.0 - factor);
        }
    }

    // ---- constructs (pkg/core/construct/handler.go) ----
    /// `New`: optionally refresh the same type, keep the newest 3.
    pub fn new_construct(&mut self, c: Construct, refresh: bool) {
        self.add_construct(c, refresh, true);
    }
    /// `NewNoLimitCons`: like `New`, but the construct does not count towards the limit.
    pub fn new_no_limit_cons(&mut self, c: Construct, refresh: bool) {
        self.add_construct(c, refresh, false);
    }
    fn add_construct(&mut self, c: Construct, refresh: bool, has_limit: bool) {
        let typ = c.typ;
        let find = |list: &Vec<Construct>| list.iter().position(|x| x.typ == typ);
        if refresh {
            let i = if has_limit { find(&self.constructs) } else { find(&self.cons_no_limit) };
            if let Some(i) = i {
                let old = if has_limit { self.constructs.remove(i) } else { self.cons_no_limit.remove(i) };
                if let Some(cb) = old.on_destruct {
                    cb(self);
                }
            }
        }
        if has_limit {
            self.constructs.push(c);
        } else {
            self.cons_no_limit.push(c);
        }
        // if length > 3, then destruct the beginning ones
        if has_limit {
            while self.constructs.len() > 3 {
                let old = self.constructs.remove(0);
                if let Some(cb) = old.on_destruct {
                    cb(self);
                }
            }
        }
        self.emit(Event::ConstructSpawned { typ });
    }

    /// Every construct of `typ`, limited list first (Go `ConstructsByType` matches).
    pub fn constructs_by_type(&self, typ: i32) -> impl Iterator<Item = &Construct> {
        self.all_constructs().filter(move |c| c.typ == typ)
    }
    pub fn all_constructs(&self) -> impl Iterator<Item = &Construct> {
        self.constructs.iter().chain(self.cons_no_limit.iter())
    }
    pub fn all_constructs_mut(&mut self) -> impl Iterator<Item = &mut Construct> {
        self.constructs.iter_mut().chain(self.cons_no_limit.iter_mut())
    }
    /// The most recently added construct.
    pub fn last_construct(&self) -> Option<&Construct> {
        self.all_constructs().last()
    }
    pub fn count_by_type(&self, typ: i32) -> i32 {
        self.construct_count_by_type(typ) as i32
    }

    fn expire_constructs(list: &mut Vec<Construct>, f: i32, sim: &mut Sim) {
        let expired: Vec<usize> = list.iter().enumerate().filter(|(_, c)| c.expires == f).map(|(i, _)| i).collect();
        for i in expired.into_iter().rev() {
            let c = list.remove(i);
            if let Some(cb) = c.on_destruct {
                cb(sim);
            }
        }
    }

    pub fn constructs_tick(&mut self) {
        let f = self.f;
        let mut limited = std::mem::take(&mut self.constructs);
        Self::expire_constructs(&mut limited, f, self);
        self.constructs = limited;
        let mut unlimited = std::mem::take(&mut self.cons_no_limit);
        Self::expire_constructs(&mut unlimited, f, self);
        self.cons_no_limit = unlimited;
    }

    /// Remaining duration of the longest-lived construct of this type; 0 if none.
    pub fn construct_expiry(&self, typ: i32) -> i32 {
        let mut expiry = -1;
        for c in self.constructs_by_type(typ) {
            if expiry == -1 || expiry > c.expires {
                expiry = c.expires;
            }
        }
        (expiry - self.f).max(0)
    }

    pub fn construct_count_by_type(&self, typ: i32) -> usize {
        self.constructs_by_type(typ).count()
    }

    pub fn construct_has(&self, key: i32) -> bool {
        self.all_constructs().any(|c| c.key == key)
    }

    pub fn destroy_construct(&mut self, key: i32) -> bool {
        let mut ok = false;
        let mut limited = std::mem::take(&mut self.constructs);
        ok |= Self::remove_constructs(&mut limited, key, self);
        self.constructs = limited;
        let mut unlimited = std::mem::take(&mut self.cons_no_limit);
        ok |= Self::remove_constructs(&mut unlimited, key, self);
        self.cons_no_limit = unlimited;
        ok
    }

    fn remove_constructs(list: &mut Vec<Construct>, key: i32, sim: &mut Sim) -> bool {
        let mut ok = false;
        let due: Vec<usize> = list.iter().enumerate().filter(|(_, c)| c.key == key).map(|(i, _)| i).collect();
        for i in due.into_iter().rev() {
            let c = list.remove(i);
            ok = true;
            if let Some(cb) = c.on_destruct {
                cb(sim);
            }
        }
        ok
    }

    /// Whether the active character is protected by any shield.
    pub fn player_is_shielded(&self) -> bool {
        self.character_is_shielded(self.active, self.active)
    }

    /// Go `Reactable.AuraContains`: any mod key of that element is live; Frozen counts as Cryo.
    pub fn aura_contains(&self, e: usize, ele: Element) -> bool {
        if ele == Element::NoElement {
            return false;
        }
        for k in 0..mod_key::END {
            if mod_key::element_of(k) == ele && self.enemies[e].aura_dura(k) > ZERO_DUR {
                return true;
            }
        }
        ele == Element::Cryo && self.enemies[e].aura_dura(mod_key::FROZEN) > ZERO_DUR
    }

    /// Go `Combat.AbsorbCheck`: first element of `prio` carried by an enemy inside the pattern.
    /// Gadgets and the player carry no aura in this engine.
    pub fn absorb_check(&mut self, idx: usize, pat: &AttackPattern, prio: &[Element]) -> Element {
        for &ele in prio {
            for e in 0..self.enemies.len() {
                if self.attack_will_land_enemy(e, pat) && self.aura_contains(e, ele) {
                    if self.debug {
                        let eidx = self.log_new("element", idx as i32, format!("infusion check (e) picked up {}", ele.name()));
                        self.log_w(eidx, "source", "enemy");
                        self.log_w(eidx, "key", self.enemies[e].key);
                    }
                    return ele;
                }
            }
        }
        Element::NoElement
    }

    // ---- gadgets ----
    /// Go `Gadget.Kill`: mark dead, run `OnKill`, and leave the slot empty. Dead
    /// gadgets keep their index for the rest of the run, like Go's nil slots.
    pub fn kill_gadget(&mut self, g: usize) {
        if !self.gadgets[g].alive {
            return;
        }
        self.gadgets[g].alive = false;
        let key = self.gadgets[g].key;
        if let Some(cb) = self.gadgets[g].on_kill.take() {
            cb(self, key);
        }
    }

    /// Go `Combat.AddGadget`: enforce the per-type limit, then assign the next key.
    pub fn add_gadget_typed(&mut self, g: Gadget) -> usize {
        let limit = gadget_typ::limit(g.typ);
        if limit > 0 {
            let same: Vec<usize> = (0..self.gadgets.len())
                .filter(|&i| self.gadgets[i].alive && self.gadgets[i].typ == g.typ)
                .collect();
            if same.len() == limit {
                let oldest = same
                    .into_iter()
                    .min_by_key(|&i| self.gadgets[i].src)
                    .unwrap_or(0);
                self.kill_gadget(oldest);
            }
        }
        let idx = self.gadgets.len();
        self.add_gadget(g);
        idx
    }

    // ---- enemy status / defense mods ----
    pub fn enemy_add_status(&mut self, e: usize, key: &str, dur: i32, hitlag: bool) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        let target = self.enemies[e].key;
        let existed = self.enemies[e].mods.iter().any(|m| m.key == key && (m.exp() > self.f || m.exp() == -1));
        if let Some(m) = self.enemies[e].mods.iter_mut().find(|m| m.key == key) {
            m.expiry = expiry;
            m.extension = 0;
            m.hitlag = hitlag;
            m.kind = EnemyModKind::Status;
        } else {
            self.enemies[e].mods.push(EnemyMod {
                key: key.to_string(),
                hitlag,
                expiry,
                extension: 0,
                event_idx: crate::log::NO_LOG,
                kind: EnemyModKind::Status,
            });
        }
        let _ = (existed, target);
    }

    pub fn enemy_status_is_active(&self, e: usize, key: &str) -> bool {
        self.enemies[e].mods.iter().any(|m| m.key == key && m.exp() > self.f)
    }

    pub fn enemy_status_expiry(&self, e: usize, key: &str) -> i32 {
        match self.enemies[e].mods.iter().find(|m| m.key == key) {
            Some(m) if m.exp() > self.f => m.exp() - self.f,
            _ => 0,
        }
    }

    pub fn enemy_delete_status(&mut self, e: usize, key: &str) {
        self.enemies[e].mods.retain(|m| m.key != key);
    }

    pub fn add_enemy_def_mod(&mut self, e: usize, key: &str, value: f64, dur: i32, hitlag: bool) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        if let Some(m) = self.enemies[e].mods.iter_mut().find(|m| m.key == key) {
            m.expiry = expiry;
            m.extension = 0;
            m.hitlag = hitlag;
            m.kind = EnemyModKind::Def { value };
        } else {
            self.enemies[e].mods.push(EnemyMod {
                key: key.to_string(),
                hitlag,
                expiry,
                extension: 0,
                event_idx: crate::log::NO_LOG,
                kind: EnemyModKind::Def { value },
            });
        }
    }

    // ---- hp drain ----
    pub fn drain_hp(&mut self, actor: usize, abil: &str, amount: f64) -> f64 {
        let max_hp = self.char_max_hp(actor).max(1.0);
        self.chars[actor].hp_ratio = (self.chars[actor].hp_ratio - amount / max_hp).max(0.0);
        self.emit(Event::PlayerHpDrain { actor, abil: abil.to_string(), amount });
        amount
    }

    /// Heals every character (Go `HealInfo.Target == -1`).
    pub fn heal_all(&mut self, caller: usize, message: &str, src: f64, bonus: f64) {
        for t in 0..self.chars.len() {
            self.heal(caller, t, message, src, bonus);
        }
    }

    // ---- target selection (pkg/core/combat/select.go) ----
    // Go `Target.IsWithinArea` is `Shape.PointInShape(t.Pos())`: the target's center must be
    // inside the pattern; its hurtbox radius is not considered (unlike attack landing checks).
    pub fn enemies_within_area(&self, pat: &AttackPattern) -> Vec<usize> {
        (0..self.enemies.len())
            .filter(|&i| self.enemies[i].alive && pat.shape.point_in_shape(self.enemies[i].pos))
            .collect()
    }

    pub fn random_enemy_within_area(&mut self, pat: &AttackPattern) -> Option<usize> {
        let list = self.enemies_within_area(pat);
        if list.is_empty() {
            return None;
        }
        Some(list[self.rng.intn(list.len() as i32) as usize])
    }

    /// Up to `max_count` enemies in the area in a random order (consumes `Rand.Perm`).
    pub fn random_enemies_within_area(&mut self, pat: &AttackPattern, max_count: usize) -> Vec<usize> {
        let list = self.enemies_within_area(pat);
        let indexes = self.rng.perm(list.len());
        indexes.iter().take(max_count.min(list.len())).map(|&i| list[i]).collect()
    }

    /// Enemy-side gadgets (dendro cores) alive inside the pattern.
    pub fn gadgets_within_area(&self, pat: &AttackPattern) -> Vec<usize> {
        (0..self.gadgets.len())
            .filter(|&i| {
                let g = &self.gadgets[i];
                g.alive && gadget_is_enemy_side(g) && pat.shape.point_in_shape(g.pos)
            })
            .collect()
    }

    pub fn random_gadget_within_area(&mut self, pat: &AttackPattern) -> Option<usize> {
        let list = self.gadgets_within_area(pat);
        if list.is_empty() {
            return None;
        }
        Some(list[self.rng.intn(list.len() as i32) as usize])
    }

    pub fn random_gadgets_within_area(&mut self, pat: &AttackPattern, max_count: usize) -> Vec<usize> {
        let list = self.gadgets_within_area(pat);
        let indexes = self.rng.perm(list.len());
        indexes.iter().take(max_count.min(list.len())).map(|&i| list[i]).collect()
    }

    /// Closest living enemy to `pos` (Go `ClosestEnemy`).
    pub fn closest_enemy(&self, pos: Point) -> Option<usize> {
        let mut best: Option<(usize, f64)> = None;
        for (i, en) in self.enemies.iter().enumerate() {
            if !en.alive {
                continue;
            }
            let d = pos.sub(en.pos).mag_sq();
            if best.map(|(_, bd)| d < bd).unwrap_or(true) {
                best = Some((i, d));
            }
        }
        best.map(|(i, _)| i)
    }
}

/// True when the gadget is a target the sim treats as an enemy-side gadget (dendro cores).
pub fn gadget_is_enemy_side(g: &Gadget) -> bool {
    g.typ > gadget_typ::START_ENEMY_SIDE && g.typ < gadget_typ::END_ENEMY_SIDE
}

// ---- default dash / jump / walk (internal/template/character/stam.go) ----

fn body_kind(body: &str) -> u8 {
    match body {
        "BODY_BOY" => 1,
        "BODY_GIRL" => 2,
        "BODY_LOLI" => 3,
        "BODY_MALE" => 4,
        "BODY_LADY" => 5,
        _ => 0,
    }
}

fn dash_length(body: &str) -> i32 {
    match body_kind(body) {
        1 | 3 => 21,
        4 => 19,
        5 => 22,
        _ => 20,
    }
}

fn dash_to_jump_length(body: &str) -> i32 {
    match body_kind(body) {
        2 | 3 => 4,
        1 => 2,
        _ => 3,
    }
}

fn jump_length(sim: &Sim, idx: usize) -> i32 {
    let body = &sim.chars[idx].body;
    if sim.last_action.kind == Action::Dash {
        return match body_kind(body) {
            1 | 2 => 34,
            _ => 37,
        };
    }
    match body_kind(body) {
        1 | 2 => 31,
        4 => 28,
        5 => 32,
        3 => 29,
        _ => 30,
    }
}

pub fn apply_dash_cd(sim: &mut Sim, idx: usize) {
    let (lockout, expiry, msg) = if sim.dash_cd_exp > sim.f {
        (true, 90, "dash cooldown triggered")
    } else {
        (false, 48, "dash lockout evaluation started")
    };
    sim.dash_lockout = lockout;
    sim.dash_cd_exp = sim.f + expiry;
    if sim.debug {
        let eidx = sim.log_new("cooldown", idx as i32, msg);
        sim.log_w(eidx, "lockout", lockout);
        sim.log_w(eidx, "expiry", expiry);
        sim.log_w(eidx, "expiry_frame", sim.dash_cd_exp);
    }
}

pub fn default_dash(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    apply_dash_cd(sim, idx);
    let length = dash_length(&sim.chars[idx].body);
    let dj = dash_to_jump_length(&sim.chars[idx].body);
    // stamina is consumed at the end of the dash animation
    let p = params.clone();
    sim.add_task(
        Box::new(move |sim: &mut Sim| {
            let req = sim.abil_stam_cost(idx, Action::Dash, &p);
            sim.use_stam(req, Action::Dash);
        }),
        length - 1,
    );
    let mut fr = init_abil_slice(length);
    fr[JUMP] = dj;
    Ok(ActionInfo::abil(fr, dj, AnimState::Dash))
}

pub fn default_jump(sim: &Sim, idx: usize) -> Result<ActionInfo, String> {
    let low_plunge = if matches!(sim.chars[idx].weapon_class, WeaponClass::Sword | WeaponClass::Spear) { 5 } else { 4 };
    let f = jump_length(sim, idx);
    let mut fr = init_abil_slice(f);
    fr[INVALID] = 60;
    Ok(ActionInfo::abil(fr, low_plunge, AnimState::Jump))
}

pub fn default_walk(params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let f = *params.get("f").unwrap_or(&1);
    Ok(ActionInfo::abil(init_abil_slice(f), f, AnimState::Walk))
}
