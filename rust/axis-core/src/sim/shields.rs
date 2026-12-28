//! Shields on the player.

use super::*;

/// What just happened to a shield, for `Sim::on_shield`.
#[derive(Clone, Copy, Debug)]
pub enum ShieldHook {
    Expire,
    Overwrite,
    Damage { dmg: f64, broke: bool },
}

/// Go `shield.Type` (iota order).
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

pub struct ShieldBonusMod {
    pub key: String,
    pub expiry: i32,
    pub amount: Box<dyn Fn() -> (f64, bool)>,
}

/// Mirrors Go's `shield.Tmpl`: a shield with a type, an element and a HP pool.
#[derive(Clone, Debug)]
pub struct Shield {
    pub key: String,
    /// -1 protects only the active character; otherwise a character index.
    pub target: i32,
    pub owner: usize,
    pub typ: i32,
    pub hp: f64,
    pub expiry: i32,
    pub ele: Element,
    /// Crystallize shields snapshot an EM strength bonus.
    pub em_bonus: f64,
}

impl Sim {
    /// `add_typed_shield` with the common fields spelled out; `dur` counts from this frame.
    pub fn add_shield(&mut self, owner: usize, typ: i32, key: &str, target: i32, hp: f64, dur: i32, ele: Element) {
        self.add_typed_shield(Shield { key: key.to_string(), target, owner, typ, hp, expiry: self.f + dur, ele, em_bonus: 0.0 });
    }
    /// Go `Shields.Add`: a typed shield replaces the previous shield of the same type
    /// and target, then every OnShielded listener runs.
    pub fn add_typed_shield(&mut self, shd: Shield) {
        let typ = shd.typ;
        let target = shd.target;
        let owner = shd.owner;
        let old = self.shields.iter().position(|s| s.typ == typ && s.target == target);
        if self.debug {
            let i = self.log_new("shield", -1, if old.is_some() { "shield overridden" } else { "shield added" });
            self.log_w(i, "overwrite", old.is_some());
            self.log_w(i, "name", shd.key.clone());
            self.log_w(i, "hp", shd.hp);
            self.log_w(i, "ele", shd.ele as i32);
            self.log_w(i, "expiry", shd.expiry);
        }
        match old {
            Some(i) => {
                self.shield_hook(typ, ShieldHook::Overwrite);
                self.shields[i] = shd;
            }
            None => self.shields.push(shd),
        }
        self.emit(Event::Shielded { typ, target, owner });
    }
    /// React to what happens to shields of `typ` (Go: a kit's own `Shield` implementation).
    pub fn on_shield(&mut self, typ: i32, f: impl Fn(&mut Sim, ShieldHook) + 'static) {
        self.shield_hooks.insert(typ, std::rc::Rc::new(f));
    }
    fn shield_hook(&mut self, typ: i32, what: ShieldHook) {
        if let Some(f) = self.shield_hooks.get(&typ).cloned() {
            f(self, what);
        }
    }
    pub fn shield_of_type(&self, typ: i32) -> Option<&Shield> {
        self.shields.iter().find(|s| s.typ == typ)
    }
    pub fn character_is_shielded(&self, char: usize, active: usize) -> bool {
        self.shields.iter().any(|s| (s.target == -1 && char == active) || s.target == char as i32)
    }
    pub fn player_is_shielded(&self) -> bool {
        self.character_is_shielded(self.active, self.active)
    }
    /// Go `Shields.OnDamage`: every shield covering `char` takes the hit; the best one decides
    /// how much gets through.
    pub fn shields_on_damage(&mut self, char: usize, dmg: f64, ele: Element) -> f64 {
        let bonus = self.shield_bonus();
        let mut min_taken = dmg;
        let mut broken = Vec::new();
        for i in 0..self.shields.len() {
            let s = &mut self.shields[i];
            if (s.target == -1 && char != self.active) || (s.target != -1 && char as i32 != s.target) {
                continue;
            }
            let mut same = 1.0;
            if ele == s.ele { same = 2.5; }
            if ele == Element::Geo { same = 1.5; }
            let previous = s.hp;
            let block = s.hp * same * (1.0 + (bonus + s.em_bonus));
            s.hp -= s.hp * (dmg / block);
            if s.hp < 0.0 { s.hp = 0.0; }
            let taken = (dmg - block).max(0.0);
            min_taken = min_taken.min(taken);
            let broke = s.hp == 0.0;
            let (typ, target) = (s.typ, s.target);
            self.shield_hook(typ, ShieldHook::Damage { dmg, broke });
            if self.debug {
                let s = &self.shields[i];
                let (name, ele, hp, expiry) = (s.key.clone(), s.ele as i32, s.hp, s.expiry);
                let l = self.log_new("shield", -1, "shield taking damage");
                self.log_w(l, "name", name.clone());
                self.log_w(l, "ele", ele);
                self.log_w(l, "dmg", dmg);
                self.log_w(l, "previous_hp", previous);
                self.log_w(l, "dmg_after_shield", taken);
                self.log_w(l, "current_hp", hp);
                self.log_w(l, "expiry", expiry);
                if broke {
                    let l = self.log_new("shield", -1, "shield broken");
                    self.log_w(l, "name", name);
                    self.log_w(l, "ele", ele);
                    self.log_w(l, "expiry", expiry);
                }
            }
            if broke { broken.push((typ, target)); }
        }
        self.drop_shields(broken);
        min_taken
    }
    fn drop_shields(&mut self, gone: Vec<(i32, i32)>) {
        self.shields.retain(|s| !gone.contains(&(s.typ, s.target)));
        for (typ, _) in gone {
            self.emit(Event::ShieldBreak { typ });
        }
    }
    pub fn tick_shields(&mut self) {
        let mut gone = Vec::new();
        for i in 0..self.shields.len() {
            if self.shields[i].expiry != self.f {
                continue;
            }
            let (typ, target) = (self.shields[i].typ, self.shields[i].target);
            self.shield_hook(typ, ShieldHook::Expire);
            if self.debug {
                let (name, hp) = (self.shields[i].key.clone(), self.shields[i].hp);
                let l = self.log_new("shield", -1, "shield expired");
                self.log_w(l, "name", name);
                self.log_w(l, "hp", hp);
            }
            gone.push((typ, target));
        }
        if !gone.is_empty() {
            self.drop_shields(gone);
        }
    }
    /// Go `ShieldBonus`: active shield strength mods; a mod that reports done is dropped.
    pub fn shield_bonus(&mut self) -> f64 {
        let f = self.f;
        let mut amt = 0.0;
        self.shield_bonus_mods.retain_mut(|m| {
            if m.expiry > f || m.expiry == -1 {
                let (a, done) = (m.amount)();
                amt += a;
                return !done;
            }
            true
        });
        amt
    }
    pub fn add_shield_bonus_mod(&mut self, key: &str, dur: i32, f: Box<dyn Fn() -> (f64, bool)>) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        let m = ShieldBonusMod { key: key.to_string(), expiry, amount: f };
        match self.shield_bonus_mods.iter().position(|x| x.key == key) {
            Some(i) => self.shield_bonus_mods[i] = m,
            None => self.shield_bonus_mods.push(m),
        }
    }
    pub fn shield_active(&self, key: &str) -> bool {
        self.shields.iter().any(|s| s.key == key && s.hp > 0.0 && (s.expiry == -1 || s.expiry > self.f))
    }
    pub fn player_shielded(&self) -> bool {
        self.player_is_shielded()
    }
    pub fn delete_shield(&mut self, key: &str) {
        self.shields.retain(|s| s.key != key);
    }
}
