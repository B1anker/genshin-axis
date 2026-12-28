//! Timed modifiers and statuses on characters, weapon infusions and team-wide statuses.

use super::*;

pub type StatFn = Box<dyn Fn(&Sim, usize) -> Option<Stats>>;
pub type AttackFn = Box<dyn Fn(&Sim, usize, &AttackInfo, i32, bool) -> Option<Stats>>;
pub type ReactFn = Box<dyn Fn(&Sim, usize, &AttackInfo) -> f64>;
pub type HealFn = Box<dyn Fn(&Sim, usize) -> f64>;

pub enum ModKind {
    Status,
    Stat { affected: usize, extra: bool, amount: StatFn, preview: Option<StatFn> },
    Attack(AttackFn),
    ReactBonus(ReactFn),
    Cooldown(CdFn),
    HealBonus(HealFn),
}

/// What a modifier does beyond the stats it returns; see `Sim::set_mod_hooks`.
#[derive(Default)]
pub struct ModHooks {
    /// Stat modifier: runs whenever the holder's stats are snapshotted for an attack.
    pub on_snapshot: Option<Rc<dyn Fn(&mut Sim)>>,
    /// Attack modifier: changes the attack itself, just before the modifier's stats are added.
    pub on_attack: Option<Rc<dyn Fn(&Sim, &mut AttackInfo)>>,
    /// Attack modifier: fills in how a traced bonus was calculated.
    pub trace: Option<Rc<dyn Fn(&Sim, &mut TraceSource)>>,
}

pub struct Mod {
    pub key: String,
    pub dur: i32,
    pub hitlag: bool,
    pub expiry: i32,
    pub extension: i32,
    pub event_idx: usize,
    pub trace_owner: Option<usize>,
    pub kind: ModKind,
    /// Behind one pointer because almost no modifier has any.
    pub hooks: Option<Rc<ModHooks>>,
}

impl Mod {
    pub fn exp(&self) -> i32 {
        if self.expiry == -1 {
            -1
        } else {
            self.expiry + self.extension
        }
    }
    pub fn active(&self, f: i32) -> bool {
        let e = self.exp();
        e > f || e == -1
    }
}

pub struct StatusEntry {
    pub expiry: i32,
    event_idx: usize,
}

#[derive(Clone)]
pub struct Infusion {
    pub key: String,
    pub ele: Element,
    pub tags: Vec<i32>,
    pub expiry: f64,
    pub can_be_overridden: bool,
    pub ignore_override: bool,
}

impl Sim {
    pub fn status_add(&mut self, key: &str, dur: i32) {
        self.add_core_status(key, dur);
    }
    pub fn status_duration(&self, key: &str) -> i32 {
        match self.statuses.get(key) {
            Some(s) if s.expiry == -1 => -1,
            Some(s) if s.expiry > self.f => s.expiry - self.f,
            _ => 0,
        }
    }
    pub fn status_delete(&mut self, key: &str) {
        self.delete_core_status(key);
    }
    pub fn add_char_infusion(&mut self, idx: usize, key: &str, ele: Element, tags: Vec<i32>, dur: i32, can_be_overridden: bool) {
        if let Some(current) = &self.infusions[idx] {
            if !current.can_be_overridden && current.expiry > self.f as f64 { return; }
        }
        let expiry = if dur < 0 { -1.0 } else { (self.f + dur) as f64 };
        self.infusions[idx] = Some(Infusion { key: key.to_string(), ele, tags, expiry, can_be_overridden, ignore_override: !can_be_overridden });
    }
    pub fn delete_char_infusion(&mut self, idx: usize, key: &str) {
        if let Some(inf) = &self.infusions[idx] {
            if inf.key == key {
                self.infusions[idx] = None;
            }
        }
    }
    pub fn add_cooldown_mod(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool, amount: CdFn) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::Cooldown(amount), "cd");
    }
    pub fn add_status(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::Status, "status");
    }
    pub fn add_stat_mod(
        &mut self,
        idx: usize,
        key: &str,
        dur: i32,
        hitlag: bool,
        affected: usize,
        extra: bool,
        amount: StatFn,
        preview: Option<StatFn>,
    ) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::Stat { affected, extra, amount, preview }, "stat");
    }
    pub fn add_stat_mod_owned(
        &mut self,
        idx: usize,
        owner: usize,
        key: &str,
        dur: i32,
        hitlag: bool,
        affected: usize,
        extra: bool,
        amount: StatFn,
        preview: Option<StatFn>,
    ) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod_owned(idx, Some(owner), key, dur, hitlag, expiry, ModKind::Stat { affected, extra, amount, preview }, "stat");
    }
    pub fn add_attack_mod(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool, amount: AttackFn) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::Attack(amount), "attack");
    }
    pub fn add_heal_bonus_mod_for(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool, amount: HealFn) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::HealBonus(amount), "heal-bonus");
    }
    pub fn add_heal_bonus_mod(&mut self, idx: usize, key: &str, amount: HealFn) {
        self.upsert_mod(idx, key, -1, false, -1, ModKind::HealBonus(amount), "heal-bonus");
    }
    pub fn add_attack_mod_owned(&mut self, idx: usize, owner: usize, key: &str, dur: i32, hitlag: bool, amount: AttackFn) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod_owned(idx, Some(owner), key, dur, hitlag, expiry, ModKind::Attack(amount), "attack");
    }
    pub fn add_react_bonus_mod(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool, amount: ReactFn) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::ReactBonus(amount), "react bonus");
    }
    fn upsert_mod(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool, expiry: i32, kind: ModKind, prefix: &str) {
        self.upsert_mod_owned(idx, None, key, dur, hitlag, expiry, kind, prefix);
    }
    fn upsert_mod_owned(&mut self, idx: usize, trace_owner: Option<usize>, key: &str, dur: i32, hitlag: bool, expiry: i32, kind: ModKind, prefix: &str) {
        let existing = self.chars[idx].mods.iter().position(|x| x.key == key);
        let event_idx;
        match existing {
            Some(pos) => {
                let old_active = {
                    let old = &self.chars[idx].mods[pos];
                    old.active(self.f)
                };
                if old_active {
                    let old_event = self.chars[idx].mods[pos].event_idx;
                    let eidx = self.log_new("status", idx as i32, format!("{prefix} mod refreshed"));
                    self.log_w(eidx, "overwrite", true);
                    self.log_w(eidx, "key", key);
                    self.log_w(eidx, "expiry", expiry);
                    self.log_set_ended(old_event, expiry);
                    event_idx = old_event;
                    let m = Mod { key: key.to_string(), dur, hitlag, expiry, extension: 0, event_idx, trace_owner, kind, hooks: None };
                    self.chars[idx].mods[pos] = m;
                } else {
                    let eidx = self.log_new("status", idx as i32, format!("{prefix} mod added"));
                    self.log_w(eidx, "overwrite", false);
                    self.log_w(eidx, "key", key);
                    self.log_w(eidx, "expiry", expiry);
                    self.log_set_ended(eidx, expiry);
                    event_idx = eidx;
                    let m = Mod { key: key.to_string(), dur, hitlag, expiry, extension: 0, event_idx, trace_owner, kind, hooks: None };
                    self.chars[idx].mods[pos] = m;
                }
            }
            None => {
                let eidx = self.log_new("status", idx as i32, format!("{prefix} mod added"));
                self.log_w(eidx, "overwrite", false);
                self.log_w(eidx, "key", key);
                self.log_w(eidx, "expiry", expiry);
                self.log_set_ended(eidx, expiry);
                event_idx = eidx;
                let m = Mod { key: key.to_string(), dur, hitlag, expiry, extension: 0, event_idx, trace_owner, kind, hooks: None };
                self.chars[idx].mods.push(m);
            }
        }
    }
    /// Attach hooks to the modifier just added under `key`. Adding it again clears them.
    pub fn set_mod_hooks(&mut self, idx: usize, key: &str, hooks: ModHooks) {
        if let Some(m) = self.chars[idx].mods.iter_mut().find(|m| m.key == key) {
            m.hooks = Some(Rc::new(hooks));
        }
    }
    pub fn delete_mod(&mut self, idx: usize, key: &str) {
        let f = self.f;
        let mut ended = Vec::new();
        for m in &self.chars[idx].mods {
            if m.key == key && (m.exp() > f || m.exp() == -1) {
                ended.push(m.event_idx);
            }
        }
        for e in ended {
            self.log_set_ended(e, f);
        }
        self.chars[idx].mods.retain(|m| m.key != key);
    }
    pub fn mod_active(&self, idx: usize, key: &str) -> bool {
        let c = &self.chars[idx];
        c.mods.iter().any(|m| m.key == key && m.active(self.f))
    }
    pub fn mod_duration(&self, idx: usize, key: &str) -> i32 {
        self.chars[idx].status_duration(key, self.f)
    }
    pub fn extend_mod(&mut self, idx: usize, key: &str, dur: i32) -> bool {
        let f = self.f;
        let Some(pos) = self.chars[idx].mods.iter().position(|m| m.key == key && m.active(f)) else {
            return false;
        };
        let (old_event, new_exp) = {
            let m = &mut self.chars[idx].mods[pos];
            if m.expiry == -1 {
                return true;
            }
            m.expiry += dur;
            (m.event_idx, m.exp())
        };
        self.log_set_ended(old_event, new_exp);
        true
    }
    pub fn extend_status(&mut self, idx: usize, key: &str, ext: i32) -> bool {
        let f = self.f;
        for m in self.chars[idx].mods.iter_mut() {
            if m.key == key && m.active(f) {
                if m.expiry != -1 {
                    m.extension += ext;
                    let (event, expiry, total) = (m.event_idx, m.exp(), m.extension);
                    self.log_mod_extension(idx as i32, event, key, ext, expiry, total);
                }
                return true;
            }
        }
        false
    }
    pub fn add_core_status(&mut self, key: &str, dur: i32) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        // A refresh updates the original interval. Its own event is instantaneous.
        let previous = self.statuses.get(key)
            .filter(|s| s.expiry == -1 || s.expiry > self.f)
            .map(|s| s.event_idx);
        let msg = if previous.is_some() { "status refreshed" } else { "status added" };
        let event = self.log_new("status", -1, msg);
        self.log_w(event, "key", key);
        self.log_w(event, "expiry", expiry);
        let event_idx = previous.unwrap_or(event);
        self.log_set_ended(event_idx, expiry);
        self.statuses.insert(key.to_string(), StatusEntry { expiry, event_idx });
    }
    pub fn extend_core_status(&mut self, key: &str, frames: i32) {
        let f = self.f;
        if let Some(s) = self.statuses.get_mut(key).filter(|s| s.expiry > f) {
            s.expiry += frames;
            let (event_idx, expiry) = (s.event_idx, s.expiry);
            self.log_set_ended(event_idx, expiry);
            let event = self.log_new("status", -1, "status extended");
            self.log_w(event, "key", key);
            self.log_w(event, "amt", frames);
            self.log_w(event, "expiry", expiry);
        }
    }
    pub fn core_status_active(&self, key: &str) -> bool {
        self.statuses.get(key).map(|s| s.expiry == -1 || s.expiry > self.f).unwrap_or(false)
    }
    pub fn delete_core_status(&mut self, key: &str) {
        if let Some(s) = self.statuses.remove(key) {
            if s.expiry == -1 || s.expiry > self.f {
                self.log_set_ended(s.event_idx, self.f);
            }
        }
    }
    pub fn set_weapon_infusion(
        &mut self,
        idx: usize,
        key: &str,
        ele: Element,
        tags: Vec<i32>,
        dur: i32,
        ignore_override: bool,
    ) {
        let expiry = if dur < 0 { -1.0 } else { (self.f + dur) as f64 };
        if let Some(cur) = &self.infusions[idx] {
            let active = cur.expiry == -1.0 || cur.expiry > self.f as f64;
            if active && cur.ignore_override && !ignore_override {
                return;
            }
        }
        self.infusions[idx] = Some(Infusion { key: key.to_string(), ele, tags, expiry, ignore_override, can_be_overridden: !ignore_override });
    }
    pub fn delete_weapon_infusion(&mut self, idx: usize, key: &str) {
        if let Some(cur) = &self.infusions[idx] {
            if cur.key == key {
                self.infusions[idx] = None;
            }
        }
    }
    pub fn core_status_duration(&self, key: &str) -> i32 {
        match self.statuses.get(key) {
            Some(s) if s.expiry > self.f => s.expiry - self.f,
            _ => 0,
        }
    }
}
