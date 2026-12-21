use crate::combat::*;
use crate::events::*;
use crate::geometry::*;
use crate::sim::*;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::rc::Rc;

pub const STELLAR_CONDUCT_ENABLE_KEY: &str = "stellar-conduct-enabled";
pub const POLESTAR_FIELD: &str = "polestar-field";
pub const STELLAR_MULT: [f64; 13] = [
    1.0, 1.45, 1.5, 1.55, 1.6, 1.65, 1.7, 1.75, 1.8, 1.85, 1.9, 1.95, 2.0,
];
const FIELD_KIND: i32 = 7;
impl Sim {
    pub fn setup_stellar_conduct(&mut self) {
        self.subscribe(EV_ELEMENT_APPLIED, "polestar-field-record", |s, e| {
            let Event::ElementApplied {
                enemy,
                actor,
                element,
                durability,
                ..
            } = e
            else {
                return;
            };
            if !matches!(element, Element::Cryo | Element::Electro)
                || *durability <= ZERO_DUR
                || s.mod_active(*actor, "polestar-field-icd")
            {
                return;
            }
            let pos = s.enemies[*enemy].pos;
            if !s
                .gadgets
                .iter()
                .any(|g| g.alive && g.kind == FIELD_KIND && g.pos.distance(pos) <= 15.0)
            {
                return;
            }
            s.add_status(*actor, "polestar-field-icd", 6, true);
            let n = s
                .custom_flags
                .get("polestar-field-recorded")
                .copied()
                .unwrap_or(0.0);
            s.custom_flags
                .insert("polestar-field-recorded".into(), (n + 1.0).min(12.0));
        });
    }
    pub fn stellar_conduct(&mut self, e: usize, ae: &AttackEvent) {
        let actor = ae.info.actor_index;
        let key = self.enemies[e].key;
        self.record_reaction(
            actor,
            "stellar-conduct",
            &ae.info.abil,
            key,
            ae.source_frame,
        );
        if let Some(g) = self.gadgets.iter().position(|g| {
            g.alive && g.kind == FIELD_KIND && g.pos.distance(self.player_pos) <= 15.0
        }) {
            self.gadgets[g].duration = 360;
            return;
        }
        let pos = self.player_pos;
        let period = if self.cfg.settings.polestar_ms == 0 {
            240_000
        } else {
            self.cfg.settings.polestar_ms * 60
        };
        let on_tick = Rc::new(RefCell::new(move |s: &mut Sim, g: usize| {
            let next = s.gadgets[g].core_src;
            if s.gadgets[g].timer + 1 >= next {
                s.polestar_refresh(g);
                let rem = s.gadgets[g].char_src + period;
                let frames = rem / 1000;
                s.gadgets[g].char_src = rem % 1000;
                s.gadgets[g].core_src += frames;
            }
        }));
        let rem = 500 + period;
        let g = Gadget {
            key: 0,
            owner: actor,
            pos,
            radius: 1.0,
            direction: default_direction(),
            alive: true,
            duration: 360,
            timer: 0,
            src: self.f,
            info: AttackInfo::new(actor, "Polestar Field", tag::NONE, Element::NoElement),
            snapshot: Snapshot::empty(),
            guoba_flame_range: 0.0,
            callbacks: Vec::new(),
            kind: FIELD_KIND,
            core_actor: actor,
            core_src: rem / 1000,
            char_src: rem % 1000,
            ele: Element::NoElement,
            earliest_pickup: 0,
            shield_hp: 0.0,
            on_hit: None,
            on_tick: Some(on_tick),
        };
        self.add_gadget(g);
        let g = self.gadgets.len() - 1;
        self.polestar_refresh(g);
        self.add_status(actor, "polestar-field-icd", 6, true);
    }
    fn polestar_refresh(&mut self, g: usize) {
        let n = (self
            .custom_flags
            .get("polestar-field-recorded")
            .copied()
            .unwrap_or(0.0)
            + self
                .custom_flags
                .get("polestar-field-bonus-stacks")
                .copied()
                .unwrap_or(0.0))
        .clamp(0.0, 12.0) as i32;
        self.custom_flags
            .insert("polestar-field-stacks".into(), n as f64);
        self.custom_flags
            .insert("polestar-field-recorded".into(), 0.0);
        let pos = self.gadgets[g].pos;
        let es: Vec<usize> = self
            .enemies
            .iter()
            .enumerate()
            .filter(|(_, e)| e.alive && e.pos.distance(pos) <= 15.0 + e.radius)
            .map(|(i, _)| i)
            .collect();
        for e in es {
            self.add_enemy_resist_mod(
                e,
                "polestar-field-phys-shred",
                Element::Physical,
                -0.4,
                241,
                true,
            );
        }
        if self.player_pos.distance(pos) > 15.0 {
            return;
        }
        let bonus = [
            0.2, 0.29, 0.3, 0.31, 0.32, 0.33, 0.34, 0.35, 0.36, 0.37, 0.38, 0.39, 0.4,
        ][n as usize];
        for i in 0..self.chars.len() {
            for (key, stat) in [
                ("polestar-field-cryo", CRYO_P),
                ("polestar-field-electro", ELECTRO_P),
            ] {
                let m: StatFn = Box::new(move |s, idx| {
                    if !s.mod_active(idx, POLESTAR_FIELD) {
                        return None;
                    }
                    let mut v = new_stats();
                    v[stat] = bonus;
                    Some(v)
                });
                self.add_stat_mod(i, key, 241, true, stat, false, m, None);
            }
            self.add_status(i, POLESTAR_FIELD, 241, true);
            self.chars[i].tags.insert("polestar-field-stacks".into(), n);
        }
    }
}
