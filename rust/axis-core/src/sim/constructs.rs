//! Geo constructs and the limit of three.

use super::*;

/// Go `construct.GeoConstructType`.
pub const CONSTRUCT_NING_SKILL: i32 = 1;

pub const CONSTRUCT_ZHONGLI_SKILL: i32 = 2;
pub const CONSTRUCT_TRAVELLER_SKILL: i32 = 3;
pub const CONSTRUCT_TRAVELLER_BURST: i32 = 4;
pub const CONSTRUCT_ALBEDO_SKILL: i32 = 5;
pub const CONSTRUCT_ITTO_SKILL: i32 = 6;
pub const CONSTRUCT_LUNAR_CRYSTALLIZE: i32 = 7;

const CONSTRUCT_NAMES: [&str; 8] =
    ["Invalid", "NingSkill", "ZhongliSkill", "TravellerSkill", "TravellerBurst", "AlbedoSkill", "IttoSkill", "LunarCrystallize"];

#[derive(Clone)]
pub struct Construct {
    pub kind: i32,
    pub pos: Point,
    pub dir: Point,
    pub expiry: i32,
    pub src: i32,
    /// Counts towards the limit of three constructs.
    pub limited: bool,
    pub on_destruct: Option<std::rc::Rc<dyn Fn(&mut Sim)>>,
}

impl Sim {
    /// Go `Constructs.New` and `NewNoLimitCons` (by `c.limited`). `refresh` replaces the newest
    /// construct of the same kind.
    pub fn new_construct(&mut self, c: Construct, refresh: bool) {
        let (kind, limited, key) = (c.kind, c.limited, c.src);
        let old = if refresh { self.constructs.iter().rposition(|x| x.kind == kind && x.limited == limited) } else { None };
        match old {
            Some(i) => {
                self.log_construct("construct replaced - new: ", kind, self.constructs[i].src);
                let gone = self.constructs[i].clone();
                self.destruct(&gone);
                self.constructs.retain(|x| !(x.src == gone.src && x.kind == gone.kind && x.limited == limited));
                self.constructs.push(c);
            }
            None => {
                self.constructs.push(c);
                self.log_construct("construct created: ", kind, key);
            }
        }
        if limited {
            while self.constructs.iter().filter(|x| x.limited).count() > 3 {
                let i = self.constructs.iter().position(|x| x.limited).unwrap();
                let gone = self.constructs[i].clone();
                self.destruct(&gone);
                self.log_construct("construct destroyed: ", gone.kind, gone.src);
                self.constructs.remove(i);
            }
        }
        self.emit(Event::ConstructSpawned { kind });
    }
    fn destruct(&mut self, c: &Construct) {
        if let Some(f) = c.on_destruct.clone() {
            f(self);
        }
    }
    fn log_construct(&mut self, msg: &str, kind: i32, key: i32) {
        if self.debug {
            let l = self.log_new("construct", -1, format!("{msg}{}", CONSTRUCT_NAMES[kind as usize]));
            self.log_w(l, "key", key);
            self.log_w(l, "type", kind);
        }
    }
    /// Constructs in Go's order: the limited ones first.
    pub fn all_constructs(&self) -> Vec<Construct> {
        let (mut a, b): (Vec<_>, Vec<_>) = self.constructs.iter().cloned().partition(|c| c.limited);
        a.extend(b);
        a
    }
    pub fn constructs_by_type(&self, kind: i32) -> Vec<Construct> {
        self.constructs.iter().filter(|c| c.kind == kind).cloned().collect()
    }
    pub fn count_by_type(&self, kind: i32) -> i32 {
        self.constructs.iter().filter(|c| c.kind == kind).count() as i32
    }
    pub fn has_construct(&self, src: i32) -> bool {
        self.constructs.iter().any(|c| c.src == src)
    }
    pub fn destroy_construct(&mut self, src: i32) -> bool {
        self.remove_constructs(|c| c.src == src)
    }
    fn remove_constructs(&mut self, which: impl Fn(&Construct) -> bool) -> bool {
        if !self.constructs.iter().any(&which) {
            return false;
        }
        for c in self.all_constructs().iter().filter(|c| which(c)) {
            self.destruct(c);
            self.log_construct("construct destroyed: ", c.kind, c.src);
        }
        self.constructs.retain(|c| !which(c));
        true
    }
    pub fn tick_constructs(&mut self) {
        let f = self.f;
        self.remove_constructs(|c| c.expiry == f);
    }
}
