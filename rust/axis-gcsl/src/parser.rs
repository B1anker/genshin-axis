use std::collections::HashMap;

use crate::ast::{BinOp, Expr, Stmt, UnOp};
use crate::attr::{
    canonical_char, is_action_key, stat_from_key, Action, Element, ACTION_KEYS, KNOWN_CHARS,
    KNOWN_SETS, KNOWN_WEAPONS, STAT_COUNT,
};
use crate::lexer::{lex, Tok};

#[derive(Clone, Debug)]
pub struct WeaponConfig {
    pub key: String,
    pub refine: i32,
    pub level: i32,
    pub max_level: i32,
    pub params: HashMap<String, i32>,
}

#[derive(Clone, Debug)]
pub struct RandomSubstats {
    pub rarity: i32,
    pub sand: usize,
    pub goblet: usize,
    pub circlet: usize,
}

impl RandomSubstats {
    pub fn validate(&self) -> Result<(), String> {
        use crate::attr::*;
        if self.rarity != 5 {
            return Err(format!("unsupported rarity: {}", self.rarity));
        }
        if self.sand == NO_STAT {
            return Err("sand main stat not specified".into());
        }
        if self.goblet == NO_STAT {
            return Err("goblet main stat not specified".into());
        }
        if self.circlet == NO_STAT {
            return Err("circlet main stat not specified".into());
        }
        if !matches!(self.sand, HPP | ATKP | DEFP | EM | ER) {
            return Err(format!("{} is not a valid main stat for sand", STAT_NAMES[self.sand]));
        }
        if !matches!(self.goblet, HPP | ATKP | DEFP | EM | PYRO_P | HYDRO_P | CRYO_P | ELECTRO_P | ANEMO_P | GEO_P | DENDRO_P | PHY_P) {
            return Err(format!("{} is not a valid main stat for goblet", STAT_NAMES[self.goblet]));
        }
        if !matches!(self.circlet, HPP | ATKP | DEFP | EM | CR | CD | HEAL) {
            return Err(format!("{} is not a valid main stat for circlet", STAT_NAMES[self.circlet]));
        }
        Ok(())
    }
}

#[derive(Clone, Debug)]
pub struct CharConfig {
    pub key: String,
    pub element: Element,
    pub level: i32,
    pub max_level: i32,
    pub cons: i32,
    pub talents: [i32; 3],
    pub weapon: WeaponConfig,
    pub sets: Vec<(String, i32)>,
    /// `+params` of each set, by set name.
    pub set_params: HashMap<String, HashMap<String, i32>>,
    pub stats: [f64; STAT_COUNT],
    pub random_substats: Option<RandomSubstats>,
    pub params: HashMap<String, i32>,
}

#[derive(Clone, Debug)]
pub struct Delays {
    pub skill: i32,
    pub burst: i32,
    pub attack: i32,
    pub charge: i32,
    pub aim: i32,
    pub dash: i32,
    pub jump: i32,
    pub swap: i32,
}

impl Default for Delays {
    fn default() -> Self {
        Delays { skill: 0, burst: 0, attack: 0, charge: 0, aim: 0, dash: 0, jump: 0, swap: 1 }
    }
}

#[derive(Clone, Debug)]
pub struct Settings {
    pub iterations: i32,
    pub duration: f64,
    pub workers: i32,
    pub enable_hitlag: bool,
    pub def_halt: bool,
    pub ignore_burst_energy: bool,
    pub damage_mode: bool,
    pub damage_mode_duration: f64,
    pub delays: Delays,
    pub polestar_ms: i32,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            iterations: 1000,
            duration: 0.0,
            workers: 20,
            enable_hitlag: true,
            def_halt: true,
            ignore_burst_energy: false,
            damage_mode: false,
            damage_mode_duration: 0.0,
            delays: Delays::default(),
            polestar_ms: 0,
        }
    }
}

/// `energy once|every interval=.. amount=..`: elemental particles dropped by enemies.
#[derive(Clone, Copy, Debug, Default)]
pub struct EnergySettings {
    pub active: bool,
    pub once: bool,
    pub start: i32,
    pub end: i32,
    pub amount: i32,
    pub last: i32,
}

/// `hurt once|every interval=.. amount=min,max element=..`: damage taken by the active character.
#[derive(Clone, Copy, Debug)]
pub struct HurtSettings {
    pub active: bool,
    pub once: bool,
    pub start: i32,
    pub end: i32,
    pub min: f64,
    pub max: f64,
    pub element: Element,
    pub last: i32,
}

impl Default for HurtSettings {
    fn default() -> Self {
        HurtSettings { active: false, once: false, start: 0, end: 0, min: 0.0, max: 0.0, element: Element::NoElement, last: 0 }
    }
}

// "resist" and monster presets set the eight damage types, excluding "none".
const DAMAGE_ELEMENTS: std::ops::RangeInclusive<usize> = Element::Pyro as usize..=Element::Physical as usize;

#[derive(Clone, Debug)]
pub struct TargetConfig {
    pub level: i32,
    pub hp: f64,
    /// Go preserves explicit zeroes in the target's resistance map.
    pub resist: [Option<f64>; 10],
    pub x: f64,
    pub y: f64,
    pub radius: f64,
    pub freeze_resist: f64,
    pub particle_drop_threshold: f64,
    pub particle_drop_count: f64,
    pub particle_element: Element,
    pub modified: bool,
    pub target_type: Option<String>,
    pub hp_mult: f64,
    pub type_particles: bool,
    pub freeze_resist_override: Option<f64>,
    pub hp_override: Option<f64>,
}

impl Default for TargetConfig {
    fn default() -> Self {
        TargetConfig {
            level: 0,
            hp: 0.0,
            resist: [None; 10],
            x: 0.0,
            y: 0.0,
            radius: 0.0,
            freeze_resist: 0.0,
            particle_drop_threshold: 0.0,
            particle_drop_count: 0.0,
            particle_element: Element::NoElement,
            modified: false,
            target_type: None,
            hp_mult: 0.0,
            type_particles: true,
            freeze_resist_override: None,
            hp_override: None,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Config {
    pub settings: Settings,
    pub energy: EnergySettings,
    pub hurt: HurtSettings,
    pub targets: Vec<TargetConfig>,
    pub characters: Vec<CharConfig>,
    pub initial_char: Option<String>,
    pub player_x: f64,
    pub player_y: f64,
    pub player_radius: f64,
    pub program: Stmt,
}

fn default_char(key: &str) -> CharConfig {
    CharConfig {
        key: key.to_string(),
        element: Element::NoElement,
        level: 1,
        max_level: 1,
        cons: 0,
        talents: [1, 1, 1],
        weapon: WeaponConfig {
            key: String::new(),
            refine: 1,
            level: 1,
            max_level: 1,
            params: HashMap::new(),
        },
        sets: Vec::new(),
        set_params: HashMap::new(),
        stats: [0.0; STAT_COUNT],
        random_substats: None,
        params: HashMap::new(),
    }
}

struct Parser {
    toks: Vec<Tok>,
    pos: usize,
    cfg: Config,
    program: Vec<Stmt>,
    current: Option<usize>,
}

type PResult<T> = Result<T, String>;

impl Parser {
    fn peek(&self) -> &Tok {
        &self.toks[self.pos]
    }
    fn peek_at(&self, n: usize) -> &Tok {
        self.toks.get(self.pos + n).unwrap_or(&Tok::Eof)
    }
    fn next(&mut self) -> Tok {
        let t = self.toks[self.pos].clone();
        if self.pos + 1 < self.toks.len() {
            self.pos += 1;
        }
        t
    }
    fn expect(&mut self, t: &Tok) -> PResult<()> {
        let n = self.next();
        if &n == t {
            Ok(())
        } else {
            Err(format!("expected {t:?}, got {}", n.describe()))
        }
    }
    fn expect_ident(&mut self, s: &str) -> PResult<()> {
        match self.next() {
            Tok::Ident(ref x) if x == s => Ok(()),
            n => Err(format!("expected {s}, got {}", n.describe())),
        }
    }
    fn is_ident(&self, s: &str) -> bool {
        matches!(self.peek(), Tok::Ident(x) if x == s)
    }
    fn take_ident(&mut self) -> PResult<String> {
        match self.next() {
            Tok::Ident(s) => Ok(s),
            n => Err(format!("expected identifier, got {}", n.describe())),
        }
    }
    fn take_number(&mut self) -> PResult<f64> {
        let sign = match self.peek() {
            Tok::Minus => {
                self.next();
                -1.0
            }
            Tok::Plus => {
                self.next();
                1.0
            }
            _ => 1.0,
        };
        match self.next() {
            Tok::Number(n) => Ok(sign * n),
            n => Err(format!("expected number, got {}", n.describe())),
        }
    }
    fn take_int(&mut self) -> PResult<i32> {
        Ok(self.take_number()? as i32)
    }
    fn take_string(&mut self) -> PResult<String> {
        match self.next() {
            Tok::Str(s) => Ok(s),
            n => Err(format!("expected string, got {}", n.describe())),
        }
    }
    // ---- config rows ----

    fn parse_options(&mut self) -> PResult<()> {
        loop {
            match self.next() {
                Tok::Semi => return Ok(()),
                Tok::Ident(key) => {
                    self.expect(&Tok::Assign)?;
                    match key.as_str() {
                        "debug" => { self.next(); }
                        "defhalt" => {
                            self.cfg.settings.def_halt = self.take_bool()?;
                        }
                        "hitlag" => {
                            self.cfg.settings.enable_hitlag = self.take_bool()?;
                        }
                        "iteration" => self.cfg.settings.iterations = self.take_int()?,
                        "duration" => self.cfg.settings.duration = self.take_number()?,
                        "damage_mode_duration" => {
                            self.cfg.settings.damage_mode_duration = self.take_number()?
                        }
                        "polestar_ms" => self.cfg.settings.polestar_ms = self.take_int()?,
                        "workers" => self.cfg.settings.workers = self.take_int()?,
                        "mode" => { self.next(); }
                        "swap_delay" => self.cfg.settings.delays.swap = self.take_int()?,
                        "attack_delay" => self.cfg.settings.delays.attack = self.take_int()?,
                        "charge_delay" => self.cfg.settings.delays.charge = self.take_int()?,
                        "skill_delay" => self.cfg.settings.delays.skill = self.take_int()?,
                        "burst_delay" => self.cfg.settings.delays.burst = self.take_int()?,
                        "jump_delay" => self.cfg.settings.delays.jump = self.take_int()?,
                        "dash_delay" => self.cfg.settings.delays.dash = self.take_int()?,
                        "aim_delay" => self.cfg.settings.delays.aim = self.take_int()?,
                        "ignore_burst_energy" => {
                            self.cfg.settings.ignore_burst_energy = self.take_bool()?
                        }
                        "frame_defaults" => {
                            let v = self.take_ident()?;
                            if v == "human" {
                                self.cfg.settings.delays = Delays {
                                    skill: 5, burst: 5, attack: 5, charge: 5, aim: 5, dash: 5,
                                    jump: 5, swap: 8,
                                };
                            } else {
                                return Err(format!("unrecognized frame_defaults {v}"));
                            }
                        }
                        other => return Err(format!("unrecognized option {other}")),
                    }
                }
                n => return Err(format!("unexpected token in options: {}", n.describe())),
            }
        }
    }
    fn take_bool(&mut self) -> PResult<bool> {
        match self.next() {
            Tok::Ident(s) if s == "true" => Ok(true),
            Tok::Ident(s) if s == "false" => Ok(false),
            n => Err(format!("expected bool, got {}", n.describe())),
        }
    }
    fn parse_target(&mut self) -> PResult<()> {
        let mut t = TargetConfig::default();
        loop {
            match self.next() {
                Tok::Semi => {
                    if t.radius == 0.0 {
                        t.radius = 1.0;
                    }
                    self.cfg.targets.push(t);
                    return Ok(());
                }
                Tok::Ident(key) => {
                    if key == "lvl" {
                        self.expect(&Tok::Assign)?;
                        t.level = self.take_int()?;
                        continue;
                    }
                    if key == "hp" {
                        self.expect(&Tok::Assign)?;
                        t.hp = self.take_number()?;
                        if t.target_type.is_some() {
                            t.hp_override = Some(t.hp);
                        }
                        t.modified = true;
                        self.cfg.settings.damage_mode = true;
                        continue;
                    }
                    if key == "resist" {
                        self.expect(&Tok::Assign)?;
                        let amt = self.take_number()?;
                        for e in DAMAGE_ELEMENTS {
                            *t.resist[e].get_or_insert(0.0) += amt;
                        }
                        t.modified = true;
                        continue;
                    }
                    self.expect(&Tok::Assign)?;
                    match key.as_str() {
                        "pos" => {
                            t.x = self.take_number()?;
                            self.expect(&Tok::Comma)?;
                            t.y = self.take_number()?;
                        }
                        "radius" => t.radius = self.take_number()?,
                        "freeze_resist" => {
                            t.freeze_resist = self.take_number()?;
                            if t.target_type.is_some() {
                                t.freeze_resist_override = Some(t.freeze_resist);
                            }
                            t.modified = true;
                        }
                        "particle_threshold" => {
                            t.particle_drop_threshold = self.take_number()?;
                            t.particle_element = Element::NoElement;
                            t.type_particles = false;
                            t.modified = true;
                        }
                        "particle_drop_count" => {
                            t.particle_drop_count = self.take_number()?;
                            t.modified = true;
                        }
                        "particle_element" => {
                            let e = self.take_ident()?;
                            t.particle_element = match e.as_str() {
                                "pyro" => Element::Pyro,
                                "hydro" => Element::Hydro,
                                "cryo" => Element::Cryo,
                                "electro" => Element::Electro,
                                "anemo" => Element::Anemo,
                                "geo" => Element::Geo,
                                "dendro" => Element::Dendro,
                                "physical" => Element::Physical,
                                _ => Element::NoElement,
                            };
                            t.modified = true;
                        }
                        "type" => {
                            let name = self.take_ident()?;
                            let mut hp_mult = 0.0;
                            let mut particles = true;
                            if matches!(self.peek(), Tok::LBracket) {
                                self.next();
                                loop {
                                    let pk = self.take_ident()?;
                                    self.expect(&Tok::Assign)?;
                                    match pk.as_str() {
                                        "hp_mult" => hp_mult = self.take_number()?,
                                        "particles" => particles = self.take_int()? != 0,
                                        _ => {
                                            let _ = self.take_number()?;
                                        }
                                    }
                                    match self.next() {
                                        Tok::Comma => continue,
                                        Tok::RBracket => break,
                                        n => return Err(format!("expected , or ], got {}", n.describe())),
                                    }
                                }
                            }
                            // Named monsters replace the profile. Dummy only replaces the
                            // eight standard resistances, preserving any explicit "none".
                            if name != "dummy" {
                                t.resist[Element::NoElement as usize] = None;
                                t.freeze_resist = 0.0;
                            }
                            t.resist[DAMAGE_ELEMENTS].fill(Some(0.0));
                            t.freeze_resist_override = None;
                            t.hp = 0.0;
                            t.hp_override = None;
                            if particles {
                                t.particle_drop_threshold = 0.0;
                                t.particle_drop_count = 0.0;
                                t.particle_element = Element::NoElement;
                            }
                            t.modified = name == "dummy";
                            t.target_type = Some(name);
                            t.hp_mult = hp_mult;
                            t.type_particles = particles;
                            self.cfg.settings.damage_mode = true;
                        }
                        other => {
                            let ele = match other {
                                "none" => Some(Element::NoElement),
                                "pyro" => Some(Element::Pyro),
                                "hydro" => Some(Element::Hydro),
                                "cryo" => Some(Element::Cryo),
                                "electro" => Some(Element::Electro),
                                "anemo" => Some(Element::Anemo),
                                "geo" => Some(Element::Geo),
                                "dendro" => Some(Element::Dendro),
                                "physical" => Some(Element::Physical),
                                _ => None,
                            };
                            if let Some(e) = ele {
                                *t.resist[e as usize].get_or_insert(0.0) += self.take_number()?;
                                t.modified = true;
                            } else {
                                return Err(format!("unknown target key {other}"));
                            }
                        }
                    }
                }
                n => return Err(format!("bad target token {}", n.describe())),
            }
        }
    }

    /// `energy` and `hurt` rows; `once` takes one interval frame, `every` a range.
    fn parse_drops(&mut self, hurt: bool) -> PResult<()> {
        if self.peek_at(0) == &Tok::Semi {
            self.next();
            return Ok(());
        }
        let once = match self.take_ident()?.as_str() {
            "once" => true,
            "every" => false,
            other => return Err(format!("unrecognized option specified: {other}")),
        };
        if hurt {
            self.cfg.hurt = HurtSettings { active: true, once, element: Element::NoElement, ..self.cfg.hurt };
        } else {
            self.cfg.energy = EnergySettings { active: true, once, ..self.cfg.energy };
        }
        loop {
            let key = match self.next() {
                Tok::Semi => return Ok(()),
                Tok::Ident(k) => k,
                n => return Err(format!("unrecognized token parsing drop event: {}", n.describe())),
            };
            self.expect(&Tok::Assign)?;
            match (key.as_str(), hurt) {
                ("interval", _) => {
                    let start = self.take_int()?;
                    let end = if once {
                        None
                    } else {
                        self.expect(&Tok::Comma)?;
                        Some(self.take_int()?)
                    };
                    let (s, e) = if hurt {
                        (&mut self.cfg.hurt.start, &mut self.cfg.hurt.end)
                    } else {
                        (&mut self.cfg.energy.start, &mut self.cfg.energy.end)
                    };
                    *s = start;
                    *e = end.unwrap_or(*e);
                }
                ("amount", false) => self.cfg.energy.amount = self.take_int()?,
                ("amount", true) => {
                    self.cfg.hurt.min = self.take_number()?;
                    self.expect(&Tok::Comma)?;
                    self.cfg.hurt.max = self.take_number()?;
                }
                ("element", true) => {
                    let e = self.take_ident()?;
                    self.cfg.hurt.element = Element::parse(&e).ok_or_else(|| format!("bad element: {e}"))?;
                }
                _ => return Err(format!("unrecognized drop option specified: {key}")),
            }
        }
    }

    fn parse_active(&mut self) -> PResult<()> {
        let name = self.take_ident()?;
        let key = canonical_char(&name).ok_or_else(|| format!("unknown character {name}"))?;
        self.cfg.initial_char = Some(key.to_string());
        self.expect(&Tok::Semi)
    }

    fn ensure_char(&mut self, key: &str) -> usize {
        if let Some(i) = self.cfg.characters.iter().position(|c| c.key == key) {
            return i;
        }
        let mut c = default_char(key);
        if let Some(meta) = crate::attr::KNOWN_CHARS.iter().find(|c| c.key == key) {
            let _ = meta;
        }
        c.element = match key {
            "raidenshogun" | "flins" | "ineffa" | "yaemiko" => Element::Electro,
            "xingqiu" | "aino" | "columbina" => Element::Hydro,
            "bennett" | "xiangling" => Element::Pyro,
            "kaeya" | "sandrone" | "odette" | "anastasya" => Element::Cryo,
            "sucrose" | "jahoda" | "vesna" | "yumemizukimizuki" => Element::Anemo,
            "mitya" | "danica" | "alyosha" | "valeriy" => Element::Electro,
            "vodyanitsa" => Element::Hydro,
            "ningguang" | "illuga" | "linnea" | "zibai" => Element::Geo,
            "collei" | "lauma" => Element::Dendro,
            _ => Element::NoElement,
        };
        self.cfg.characters.push(c);
        self.cfg.characters.len() - 1
    }

    fn parse_char_row(&mut self) -> PResult<()> {
        let name = self.take_ident()?;
        let key = canonical_char(&name).ok_or_else(|| format!("unknown character {name}"))?;
        let idx = self.ensure_char(key);
        self.current = Some(idx);
        let what = self.take_ident()?;
        match what.as_str() {
            "char" => self.parse_char_details(idx),
            "add" => {
                let sub = self.take_ident()?;
                match sub.as_str() {
                    "weapon" => self.parse_char_weapon(idx),
                    "set" => self.parse_char_set(idx),
                    "stats" => self.parse_char_stats(idx),
                    other => Err(format!("unknown add kind {other}")),
                }
            }
            other => Err(format!("unexpected token after character: {other}")),
        }
    }

    fn take_level(&mut self) -> PResult<(i32, i32)> {
        self.expect(&Tok::Assign)?;
        let base = self.take_int()?;
        self.expect(&Tok::Slash)?;
        let max = self.take_int()?;
        Ok((base, max))
    }

    fn parse_char_details(&mut self, idx: usize) -> PResult<()> {
        let talents = loop {
            match self.next() {
                Tok::Semi => break,
                Tok::Ident(k) => match k.as_str() {
                    "lvl" => {
                        let (a, b) = self.take_level()?;
                        self.cfg.characters[idx].level = a;
                        self.cfg.characters[idx].max_level = b;
                    }
                    "cons" => {
                        self.expect(&Tok::Assign)?;
                        self.cfg.characters[idx].cons = self.take_int()?;
                    }
                    "talent" => {
                        self.expect(&Tok::Assign)?;
                        let a = self.take_int()?;
                        self.expect(&Tok::Comma)?;
                        let b = self.take_int()?;
                        self.expect(&Tok::Comma)?;
                        let c = self.take_int()?;
                        self.cfg.characters[idx].talents = [a, b, c];
                    }
                    _ => return Err(format!("unexpected token in char details: {k}")),
                },
                Tok::Plus => {
                    self.expect_ident("params")?;
                    self.expect(&Tok::Assign)?;
                    let m = self.parse_int_map()?;
                    self.cfg.characters[idx].params = m;
                }
                n => return Err(format!("unexpected token in char details: {}", n.describe())),
            }
        };
        let _ = talents;
        Ok(())
    }

    fn parse_int_map(&mut self) -> PResult<HashMap<String, i32>> {
        self.expect(&Tok::LBracket)?;
        let mut m = HashMap::new();
        if matches!(self.peek(), Tok::RBracket) {
            self.next();
            return Ok(m);
        }
        loop {
            let k = self.take_ident()?;
            self.expect(&Tok::Assign)?;
            let v = self.take_int()?;
            m.insert(k, v);
            match self.next() {
                Tok::Comma => continue,
                Tok::RBracket => return Ok(m),
                n => return Err(format!("expected , or ], got {}", n.describe())),
            }
        }
    }

    fn parse_char_weapon(&mut self, idx: usize) -> PResult<()> {
        self.expect(&Tok::Assign)?;
        let name = self.take_string()?;
        if !KNOWN_WEAPONS.contains(&name.as_str()) {
            return Err(format!("invalid weapon {name}"));
        }
        let mut w = WeaponConfig {
            key: name,
            refine: 1,
            level: 1,
            max_level: 1,
            params: HashMap::new(),
        };
        let mut lvl_ok = false;
        let mut refine_ok = false;
        loop {
            match self.next() {
                Tok::Semi => {
                    if !lvl_ok {
                        return Err(format!("weapon {} missing lvl", w.key));
                    }
                    if !refine_ok {
                        return Err(format!("weapon {} missing refine", w.key));
                    }
                    self.cfg.characters[idx].weapon = w;
                    return Ok(());
                }
                Tok::Ident(k) => match k.as_str() {
                    "refine" => {
                        self.expect(&Tok::Assign)?;
                        w.refine = self.take_int()?;
                        refine_ok = true;
                    }
                    "lvl" => {
                        let (a, b) = self.take_level()?;
                        w.level = a;
                        w.max_level = b;
                        lvl_ok = true;
                    }
                    other => return Err(format!("unexpected token in weapon: {other}")),
                },
                Tok::Plus => {
                    self.expect_ident("params")?;
                    self.expect(&Tok::Assign)?;
                    w.params = self.parse_int_map()?;
                }
                n => return Err(format!("unexpected token in weapon: {}", n.describe())),
            }
        }
    }

    fn parse_char_set(&mut self, idx: usize) -> PResult<()> {
        self.expect(&Tok::Assign)?;
        let name = self.take_string()?;
        if !KNOWN_SETS.contains(&name.as_str()) {
            return Err(format!("invalid set {name}"));
        }
        let mut count = 0;
        loop {
            match self.next() {
                Tok::Semi => {
                    self.cfg.characters[idx].sets.push((name, count));
                    return Ok(());
                }
                Tok::Ident(k) if k == "count" => {
                    self.expect(&Tok::Assign)?;
                    count = self.take_int()?;
                }
                Tok::Plus => {
                    self.expect_ident("params")?;
                    self.expect(&Tok::Assign)?;
                    let params = self.parse_int_map()?;
                    self.cfg.characters[idx].set_params.insert(name.clone(), params);
                }
                n => return Err(format!("unexpected token in set: {}", n.describe())),
            }
        }
    }

    fn parse_char_stats(&mut self, idx: usize) -> PResult<()> {
        loop {
            match self.next() {
                Tok::Semi => return Ok(()),
                Tok::Ident(k) => {
                    if k == "random" {
                        return self.parse_char_random_stats(idx);
                    }
                    self.expect(&Tok::Assign)?;
                    let v = self.take_number()?;
                    let stat = stat_from_key(&k)
                        .ok_or_else(|| format!("unrecognized stat key {k}"))?;
                    self.cfg.characters[idx].stats[stat] += v;
                }
                Tok::Plus => {
                    // +label="main" is accepted and ignored by the prototype
                    self.next();
                    self.expect(&Tok::Assign)?;
                    self.next();
                }
                n => return Err(format!("unexpected token in stats: {}", n.describe())),
            }
        }
    }

    fn parse_char_random_stats(&mut self, idx: usize) -> PResult<()> {
        let mut rs = RandomSubstats {
            rarity: 5,
            sand: crate::attr::NO_STAT,
            goblet: crate::attr::NO_STAT,
            circlet: crate::attr::NO_STAT,
        };
        loop {
            match self.next() {
                Tok::Semi => {
                    rs.validate()?;
                    self.cfg.characters[idx].random_substats = Some(rs);
                    return Ok(());
                }
                Tok::Ident(k) => {
                    self.expect(&Tok::Assign)?;
                    match k.as_str() {
                        "rarity" => rs.rarity = self.take_int()?,
                        "sand" => {
                            let s = self.take_ident()?;
                            rs.sand = stat_from_key(&s).ok_or_else(|| format!("unrecognized stat key {s}"))?;
                        }
                        "goblet" => {
                            let s = self.take_ident()?;
                            rs.goblet = stat_from_key(&s).ok_or_else(|| format!("unrecognized stat key {s}"))?;
                        }
                        "circlet" => {
                            let s = self.take_ident()?;
                            rs.circlet = stat_from_key(&s).ok_or_else(|| format!("unrecognized stat key {s}"))?;
                        }
                        other => return Err(format!("unrecognized token parsing add stats random: {other}")),
                    }
                }
                n => return Err(format!("unrecognized token parsing add stats random: {}", n.describe())),
            }
        }
    }

    // ---- program statements ----

    fn parse_block(&mut self) -> PResult<Stmt> {
        self.expect(&Tok::LBrace)?;
        let mut list = Vec::new();
        loop {
            match self.peek() {
                Tok::RBrace => {
                    self.next();
                    return Ok(Stmt::Block(list));
                }
                Tok::Eof => return Err("reached end of file without closing }".into()),
                _ => list.push(self.parse_stmt()?),
            }
        }
    }

    fn parse_stmt(&mut self) -> PResult<Stmt> {
        if let Tok::Ident(name) = self.peek().clone() {
            if canonical_char(&name).is_some() && self.peek_at(1).is_action() {
                let stmt = self.parse_action_stmt()?;
                return Ok(stmt);
            }
            match name.as_str() {
                "let" => {
                    let s = self.parse_let(true)?;
                    return Ok(s);
                }
                "fn" => {
                    return self.parse_fn_stmt();
                }
                "if" => return self.parse_if(),
                "while" => {
                    self.next();
                    let cond = self.parse_expr(0)?;
                    let body = self.parse_block()?;
                    return Ok(Stmt::While(cond, Box::new(body)));
                }
                "for" => return self.parse_for(),
                "break" => {
                    self.next();
                    self.expect(&Tok::Semi)?;
                    return Ok(Stmt::Break);
                }
                "continue" => {
                    self.next();
                    self.expect(&Tok::Semi)?;
                    return Ok(Stmt::Continue);
                }
                "fallthrough" => {
                    self.next();
                    self.expect(&Tok::Semi)?;
                    return Ok(Stmt::Fallthrough);
                }
                "return" => {
                    self.next();
                    if matches!(self.peek(), Tok::Semi) {
                        self.next();
                        return Ok(Stmt::Return(None));
                    }
                    let e = self.parse_expr(0)?;
                    self.expect(&Tok::Semi)?;
                    return Ok(Stmt::Return(Some(e)));
                }
                _ => {}
            }
            if self.peek_at(1) == &Tok::Assign {
                let s = self.parse_assign(true)?;
                return Ok(s);
            }
        }
        let e = self.parse_expr(0)?;
        self.expect(&Tok::Semi)?;
        Ok(Stmt::Expr(e))
    }

    fn parse_fn_params(&mut self) -> PResult<Vec<String>> {
        self.expect(&Tok::LParen)?;
        let mut params = Vec::new();
        if matches!(self.peek(), Tok::RParen) {
            self.next();
            return Ok(params);
        }
        loop {
            params.push(self.take_ident()?);
            match self.next() {
                Tok::Comma => continue,
                Tok::RParen => return Ok(params),
                n => return Err(format!("expected , or ), got {}", n.describe())),
            }
        }
    }

    fn parse_fn_stmt(&mut self) -> PResult<Stmt> {
        self.expect_ident("fn")?;
        if matches!(self.peek(), Tok::LParen) {
            let params = self.parse_fn_params()?;
            let body = self.parse_block()?;
            return Ok(Stmt::Expr(Expr::Fn(params, Box::new(body))));
        }
        let name = self.take_ident()?;
        let params = self.parse_fn_params()?;
        let body = self.parse_block()?;
        Ok(Stmt::Fn(name, params, Box::new(body)))
    }

    fn parse_let(&mut self, semi: bool) -> PResult<Stmt> {
        self.expect_ident("let")?;
        let name = self.take_ident()?;
        if matches!(self.peek(), Tok::Colon) {
            // optional type annotation: skip tokens until '='
            while !matches!(self.peek(), Tok::Assign | Tok::Eof) {
                self.next();
            }
        }
        self.expect(&Tok::Assign)?;
        let e = self.parse_expr(0)?;
        if semi {
            self.expect(&Tok::Semi)?;
        }
        Ok(Stmt::Let(name, e))
    }

    fn parse_assign(&mut self, semi: bool) -> PResult<Stmt> {
        let name = self.take_ident()?;
        self.expect(&Tok::Assign)?;
        let e = self.parse_expr(0)?;
        if semi {
            self.expect(&Tok::Semi)?;
        }
        Ok(Stmt::Assign(name, e))
    }

    fn parse_if(&mut self) -> PResult<Stmt> {
        self.expect_ident("if")?;
        let cond = self.parse_expr(0)?;
        let body = self.parse_block()?;
        let els = if self.is_ident("else") {
            self.next();
            let s = if self.is_ident("if") {
                self.parse_if()?
            } else {
                self.parse_block()?
            };
            Some(Box::new(s))
        } else {
            None
        };
        Ok(Stmt::If(cond, Box::new(body), els))
    }

    fn parse_for(&mut self) -> PResult<Stmt> {
        self.expect_ident("for")?;
        if matches!(self.peek(), Tok::LBrace) {
            let body = self.parse_block()?;
            return Ok(Stmt::For(None, None, None, Box::new(body)));
        }
        let init = if self.is_ident("let") {
            Some(Box::new(self.parse_let(false)?))
        } else if self.peek_at(1) == &Tok::Assign {
            Some(Box::new(self.parse_assign(false)?))
        } else {
            None
        };
        if init.is_some() {
            self.expect(&Tok::Semi)?;
        }
        let cond = self.parse_expr(0)?;
        let post = if matches!(self.peek(), Tok::Semi) {
            self.next();
            if matches!(self.peek(), Tok::LBrace) {
                None
            } else {
                Some(Box::new(self.parse_assign(false)?))
            }
        } else {
            None
        };
        let body = self.parse_block()?;
        Ok(Stmt::For(init, Some(cond), post, Box::new(body)))
    }

    fn parse_action_stmt(&mut self) -> PResult<Stmt> {
        let name = self.take_ident()?;
        let char_key = canonical_char(&name)
            .ok_or_else(|| format!("unknown character {name}"))?
            .to_string();
        let mut actions = Vec::new();
        loop {
            let act_name = match self.next() {
                Tok::Ident(s) => s,
                n => {
                    return Err(format!(
                        "expecting actions for character {char_key}, got {}",
                        n.describe()
                    ))
                }
            };
            if !is_action_key(&act_name) {
                return Err(format!(
                    "expecting actions for character {char_key}, got {act_name}"
                ));
            }
            let action = Action::from_name(&act_name).unwrap();
            let params = if matches!(self.peek(), Tok::LBracket) {
                self.parse_map_expr()?
            } else {
                Vec::new()
            };
            let mut count = 1;
            if matches!(self.peek(), Tok::Colon) {
                self.next();
                count = self.take_int()?;
            }
            for _ in 0..count {
                actions.push(Stmt::Action {
                    char_key: char_key.clone(),
                    action,
                    params: params.clone(),
                });
            }
            if matches!(self.peek(), Tok::Comma) {
                self.next();
                continue;
            }
            break;
        }
        self.expect(&Tok::Semi)?;
        if actions.len() == 1 {
            Ok(actions.pop().unwrap())
        } else {
            Ok(Stmt::Block(actions))
        }
    }

    fn parse_map_expr(&mut self) -> PResult<Vec<(String, Expr)>> {
        self.expect(&Tok::LBracket)?;
        let mut fields = Vec::new();
        if matches!(self.peek(), Tok::RBracket) {
            self.next();
            return Ok(fields);
        }
        loop {
            let k = self.take_ident()?;
            self.expect(&Tok::Assign)?;
            let v = self.parse_expr(0)?;
            fields.push((k, v));
            match self.next() {
                Tok::Comma => continue,
                Tok::RBracket => return Ok(fields),
                n => return Err(format!("expected , or ], got {}", n.describe())),
            }
        }
    }

    // ---- expressions ----

    fn parse_expr(&mut self, min_prec: u8) -> PResult<Expr> {
        let mut left = self.parse_unary()?;
        loop {
            let (op, prec) = match self.peek() {
                Tok::Or => (BinOp::Or, 1),
                Tok::And => (BinOp::And, 2),
                Tok::Eq => (BinOp::Eq, 3),
                Tok::Ne => (BinOp::Ne, 3),
                Tok::Lt => (BinOp::Lt, 3),
                Tok::Le => (BinOp::Le, 3),
                Tok::Gt => (BinOp::Gt, 3),
                Tok::Ge => (BinOp::Ge, 3),
                Tok::Plus => (BinOp::Add, 4),
                Tok::Minus => (BinOp::Sub, 4),
                Tok::Star => (BinOp::Mul, 5),
                Tok::Slash => (BinOp::Div, 5),
                _ => break,
            };
            if prec <= min_prec {
                break;
            }
            self.next();
            let right = self.parse_expr(prec)?;
            left = Expr::Binary(op, Box::new(left), Box::new(right));
        }
        Ok(left)
    }

    fn parse_unary(&mut self) -> PResult<Expr> {
        match self.peek() {
            Tok::Minus => {
                self.next();
                Ok(Expr::Unary(UnOp::Neg, Box::new(self.parse_unary()?)))
            }
            Tok::Not => {
                self.next();
                Ok(Expr::Unary(UnOp::Not, Box::new(self.parse_unary()?)))
            }
            _ => self.parse_primary(),
        }
    }

    fn parse_primary(&mut self) -> PResult<Expr> {
        match self.next() {
            Tok::Number(n) => Ok(Expr::Num(n)),
            Tok::Str(s) => Ok(Expr::Str(s)),
            Tok::Field(p) => Ok(Expr::Field(p)),
            Tok::LParen => {
                let e = self.parse_expr(0)?;
                self.expect(&Tok::RParen)?;
                Ok(e)
            }
            Tok::LBracket => {
                self.pos -= 1;
                Ok(Expr::Map(self.parse_map_expr()?))
            }
            Tok::Ident(name) => {
                if name == "true" {
                    return Ok(Expr::Num(1.0));
                }
                if name == "false" {
                    return Ok(Expr::Num(0.0));
                }
                if name == "fn" && matches!(self.peek(), Tok::LParen) {
                    let params = self.parse_fn_params()?;
                    let body = self.parse_block()?;
                    return Ok(Expr::Fn(params, Box::new(body)));
                }
                if matches!(self.peek(), Tok::LParen) {
                    self.next();
                    let mut args = Vec::new();
                    if matches!(self.peek(), Tok::RParen) {
                        self.next();
                    } else {
                        loop {
                            args.push(self.parse_expr(0)?);
                            match self.next() {
                                Tok::Comma => continue,
                                Tok::RParen => break,
                                n => return Err(format!("expected , or ), got {}", n.describe())),
                            }
                        }
                    }
                    return Ok(Expr::Call(name, args));
                }
                Ok(Expr::Ident(name))
            }
            n => Err(format!("unexpected token in expression: {}", n.describe())),
        }
    }
}

impl Tok {
    fn is_action(&self) -> bool {
        matches!(self, Tok::Ident(s) if is_action_key(s))
    }
}

pub fn parse(input: &str) -> PResult<Config> {
    let toks = lex(input)?;
    let mut p = Parser {
        toks,
        pos: 0,
        cfg: Config {
            settings: Settings::default(),
            energy: EnergySettings::default(),
            hurt: HurtSettings::default(),
            targets: Vec::new(),
            characters: Vec::new(),
            initial_char: None,
            player_x: 0.0,
            player_y: 0.0,
            player_radius: 0.3,
            program: Stmt::Block(Vec::new()),
        },
        program: Vec::new(),
        current: None,
    };
    let _ = ACTION_KEYS;
    let _ = KNOWN_CHARS;
    loop {
        match p.peek().clone() {
            Tok::Eof => break,
            Tok::Ident(k) => {
                if k == "options" {
                    p.next();
                    p.parse_options()?;
                } else if k == "target" {
                    p.next();
                    p.parse_target()?;
                } else if k == "active" {
                    p.next();
                    p.parse_active()?;
                } else if k == "energy" || k == "hurt" {
                    p.next();
                    p.parse_drops(k == "hurt")?;
                } else if canonical_char(&k).is_some()
                    && matches!(p.peek_at(1), Tok::Ident(x) if x == "char" || x == "add")
                {
                    p.parse_char_row()?;
                } else {
                    let s = p.parse_stmt()?;
                    p.program.push(s);
                }
            }
            Tok::LBrace => {
                let s = p.parse_block()?;
                p.program.push(s);
            }
            n => {
                // expression statement without leading identifier
                let e = p.parse_expr(0)?;
                let _ = n;
                p.expect(&Tok::Semi)?;
                p.program.push(Stmt::Expr(e));
            }
        }
    }
    p.cfg.program = Stmt::Block(std::mem::take(&mut p.program));
    if p.cfg.initial_char.is_none() {
        return Err("config does not contain active char".into());
    }
    if p.cfg.targets.is_empty() {
        return Err("config does not contain any targets".into());
    }
    Ok(p.cfg)
}
