//! Stellar reactions from Go's `pkg/reactable/stellar*.go`. While a Snezhnaya kit
//! sets the enable flags, Stellar Conduct replaces Superconduct and Stellar Swirl
//! replaces Cryo swirl. Both reactions are area effects backed by gadgets (the
//! Polestar Field and the Stellar Vortex), and the Swirl hits are shared between
//! every character that contributed aura or triggered the reaction.

use std::rc::Rc;

use axis_gcsl::attr::*;

use crate::combat::*;
use crate::events::*;
use crate::geometry::*;
use crate::sim::*;
use crate::trace::ReactionPanel;

pub const STELLAR_CONDUCT_ENABLE_KEY: &str = "stellar-conduct-enabled";
pub const STELLAR_SWIRL_ENABLE_KEY: &str = "stellar-swirl-enabled";
/// Character status granted by a Stellar Swirl (Go `reactable.RadianceSwirlKey`).
pub const RADIANCE_SWIRL_KEY: &str = "stellar-swirl";
pub const STELLAR_SWIRL_BONUS_DUR_KEY: &str = "stellar-swirl-bonus-dur";
pub const STELLAR_SWIRL_BONUS_MULT_KEY: &str = "stellar-swirl-bonus-mult";
pub const POLESTAR_FIELD_KEY: &str = "polestar-field";
pub const STELLAR_CONDUCT_SHRED_KEY: &str = "polestar-field-phys-shred";
pub const POLESTAR_FIELD_BONUS_STACKS_KEY: &str = "polestar-field-bonus-stacks";
pub const POLESTAR_FIELD_STACKS_KEY: &str = "polestar-field-stacks";
/// Go `player.StellarSwirlAirborneBuff`: core status left by a detonating vortex.
pub const STELLAR_SWIRL_AIRBORNE_BUFF: &str = "ssw-airborne-buff";

const SSC_RECORD_KEY: &str = "polestar-field-recorded";
const SSC_STACK_ICD_KEY: &str = "polestar-field-icd";
const SSW_UPGRADE_CD: &str = "anastasya-a4-vortex-cd";

const SSC_FIELD_DUR: i32 = 6 * 60;
const SSC_STACK_ICD_DUR: i32 = 6;
const SSC_MAX_STACKS: i32 = 12;
const SSC_THINK_INTERVAL: i32 = 4 * 60;
// one frame longer than the pulse so it isn't constantly expiring and re-applying on the same frame
const SSC_BUFF_DUR: i32 = SSC_THINK_INTERVAL + 1;
const SSW_MAX_STACKS: i32 = 6;
const SSW_UPGRADED_STACKS: i32 = SSW_MAX_STACKS - 2;
const SSW_GROUP_RADIUS: f64 = 6.0;
const SSW_GROUP_OPENING: bool = true;
const SSW_UPGRADE: bool = true;
const SSW_DUR: i32 = 181;

/// Go `info.GadgetTyp` values of the stellar gadgets.
pub mod gadget_typ {
    pub const POLESTAR_FIELD: i32 = 16;
    pub const STELLAR_VORTEX: i32 = 17;
    /// Vodyanitsa A1 converts a Stellar Vortex into a Wandering Vortex in place.
    pub const WANDERING_VORTEX: i32 = 18;
}

/// Go `player.AirborneSource` values used by stellar kits.
pub mod airborne {
    pub const GROUNDED: i32 = 0;
    pub const STELLAR_SWIRL: i32 = 5;
}

pub const STELLARCONDUCT_MULT: [f64; 13] = [1.0, 1.45, 1.5, 1.55, 1.6, 1.65, 1.7, 1.75, 1.8, 1.85, 1.9, 1.95, 2.0];
const STELLAR_CONDUCT_BUFF: [f64; 13] = [0.2, 0.29, 0.3, 0.31, 0.32, 0.33, 0.34, 0.35, 0.36, 0.37, 0.38, 0.39, 0.4];

/// State of the two stellar gadgets, stored on the `Gadget` itself.
pub enum StellarGadget {
    Field(PolestarField),
    Vortex(StellarVortex),
}

pub struct PolestarField {
    /// R15 circle around the field's position.
    pub area: AttackPattern,
    /// Pulse length in thousandths of a frame (`polestar-ms` setting).
    pub period: i32,
    pub remainder: i32,
}

pub struct StellarVortex {
    /// Enemy the vortex was spawned on (Go keeps the whole `Reactable`).
    pub origin: usize,
    /// `AttackSequence` of the reaction that created the vortex.
    pub opening: i32,
    pub owner: usize,
    pub stacks: i32,
    pub contributors: [bool; 4],
    pub upgraded: bool,
    pub exploded: bool,
}

impl StellarVortex {
    pub fn level(&self) -> i32 {
        if self.upgraded || self.stacks >= 3 {
            2
        } else {
            1
        }
    }
}

impl Sim {
    /// Go `core.Flags.Custom[key]`; missing keys read as 0.
    pub fn custom(&self, key: &str) -> f64 {
        self.custom_flags.get(key).copied().unwrap_or(0.0)
    }
    pub fn has_custom(&self, key: &str) -> bool {
        self.custom_flags.contains_key(key)
    }
    pub fn set_custom(&mut self, key: &str, v: f64) {
        self.custom_flags.insert(key.to_string(), v);
    }

    /// Go `CharWrapper.TraceReaction`: the react bonus mods summed as if the character
    /// attacked with `attack_tag` (trace preview; no other attack fields are set).
    pub fn trace_reaction(&self, idx: usize, attack_tag: i32) -> f64 {
        let ai = AttackInfo::new(idx, "", attack_tag, Element::NoElement);
        let mut total = 0.0;
        for m in &self.chars[idx].mods {
            if let ModKind::ReactBonus(f) = &m.kind {
                let exp = m.exp();
                if exp != -1 && exp <= self.f {
                    continue;
                }
                total += f(self, idx, &ai);
            }
        }
        total
    }

    /// Go `reactionsAt`: the per-character stellar/lunar part of the trace panel.
    pub fn reactions_at(&self, idx: usize) -> ReactionPanel {
        // Match the actual per-character lookup in calcDirectReaction.
        let count = self.chars[idx].tags.get(POLESTAR_FIELD_STACKS_KEY).copied().unwrap_or(0).clamp(0, 12);
        ReactionPanel {
            conduct: self.trace_reaction(idx, tag::DIRECT_STELLAR_CONDUCT),
            swirl: self.trace_reaction(idx, tag::DIRECT_STELLAR_SWIRL),
            charged: self.trace_reaction(idx, tag::DIRECT_LUNAR_CHARGED),
            bloom: self.trace_reaction(idx, tag::DIRECT_LUNAR_BLOOM),
            crystallize: self.trace_reaction(idx, tag::DIRECT_LUNAR_CRYSTALLIZE),
            shared_swirl: self.trace_reaction(idx, tag::REACTION_STELLAR_SWIRL),
            shared_charged: self.trace_reaction(idx, tag::REACTION_LUNAR_CHARGE),
            shared_crystal: self.trace_reaction(idx, tag::REACTION_LUNAR_CRYSTALLIZE),
            stacks: if self.mod_active(idx, POLESTAR_FIELD_KEY) { count } else { -1 },
            coefficient: STELLARCONDUCT_MULT[count as usize],
        }
    }

    fn vortex_of(&self, gi: usize) -> Option<&StellarVortex> {
        match self.gadgets.get(gi)?.stellar.as_ref()? {
            StellarGadget::Vortex(v) => Some(v),
            StellarGadget::Field(_) => None,
        }
    }

    /// Live Stellar Vortexes and Wandering Vortexes (Go type `*StellarVortex`).
    pub fn stellar_vortexes(&self) -> Vec<usize> {
        (0..self.gadgets.len()).filter(|&gi| self.gadgets[gi].alive && self.vortex_of(gi).is_some()).collect()
    }

    pub fn stellar_vortex(&self, gi: usize) -> Option<&StellarVortex> {
        self.vortex_of(gi)
    }

    pub fn log_stellar_vortex(&mut self, gi: usize, phase: &'static str) {
        if !self.debug {
            return;
        }
        let Some(v) = self.vortex_of(gi) else { return };
        let (owner, level, stacks, upgraded) = (v.owner, v.level(), v.stacks, v.upgraded);
        let origin = self.enemies[v.origin].key;
        let event = self.log_new("character", owner as i32, "stellar vortex");
        self.log_w(event, "phase", phase);
        self.log_w(event, "vortex", self.gadgets[gi].key);
        self.log_w(event, "origin", origin);
        self.log_w(event, "level", level);
        self.log_w(event, "stacks", stacks);
        self.log_w(event, "wandering", self.gadgets[gi].typ == gadget_typ::WANDERING_VORTEX);
        self.log_w(event, "upgraded", upgraded);
    }

    /// Go `Gadget.SetGadgetTyp`: Vodyanitsa converts a vortex in place.
    pub fn set_gadget_typ(&mut self, gi: usize, typ: i32) {
        if let Some(g) = self.gadgets.get_mut(gi) {
            g.typ = typ;
        }
    }

    // ---- Stellar Conduct ----

    fn try_stellar_conduct(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        // this is for non frozen one
        if self.enemies[e].aura_dura(mod_key::FROZEN) >= ZERO_DUR {
            return false;
        }
        let consumed = match ae.info.element {
            Element::Electro => {
                if self.enemies[e].aura_dura(mod_key::CRYO) < ZERO_DUR {
                    return false;
                }
                self.reduce_element(e, Element::Cryo, ae.info.durability, 1.0)
            }
            Element::Cryo => {
                if self.enemies[e].aura_dura(mod_key::ELECTRO) < ZERO_DUR {
                    return false;
                }
                self.reduce_element(e, Element::Electro, ae.info.durability, 1.0)
            }
            _ => return false,
        };
        ae.info.durability -= consumed;
        if ae.info.durability < 0.0 {
            ae.info.durability = 0.0;
        }
        ae.reacted = true;
        ae.trace_reactions.push("stellar-conduct".to_string());
        self.queue_stellar_conduct(e, ae);
        true
    }

    fn try_frozen_stellar_conduct(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        // this is for frozen
        if self.enemies[e].aura_dura(mod_key::FROZEN) < ZERO_DUR {
            return false;
        }
        if ae.info.element != Element::Electro {
            return false;
        }
        // first reduce cryo, then frozen with whatever durability is left; still one reaction
        let consumed = self.reduce_element(e, Element::Cryo, ae.info.durability, 1.0);
        ae.info.durability -= consumed;
        self.reduce_element(e, Element::Frozen, ae.info.durability, 1.0);
        ae.info.durability = 0.0;
        ae.reacted = true;
        ae.trace_reactions.push("stellar-conduct".to_string());
        self.queue_stellar_conduct(e, ae);
        false
    }

    fn queue_stellar_conduct(&mut self, e: usize, ae: &AttackEvent) {
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, "stellar-conduct", &abil, key, sf);
        self.emit(Event::StellarConduct { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        self.ensure_polestar_field(Some(actor));
    }

    pub(crate) fn stellar_conduct_enabled(&mut self, e: usize, ae: &mut AttackEvent, frozen: bool) -> Option<bool> {
        if !self.has_custom(STELLAR_CONDUCT_ENABLE_KEY) {
            return None;
        }
        Some(if frozen { self.try_frozen_stellar_conduct(e, ae) } else { self.try_stellar_conduct(e, ae) })
    }

    /// Go `Reactable.EnsurePolestarField`: refresh the Polestar Field under the player or
    /// create one. `opening` is the actor of the attack that created a new field.
    pub fn ensure_polestar_field(&mut self, opening: Option<usize>) {
        let mut nearby: Option<usize> = None;
        for gi in 0..self.gadgets.len() {
            let g = &self.gadgets[gi];
            if !g.alive {
                continue;
            }
            let area = match &g.stellar {
                Some(StellarGadget::Field(f)) => &f.area,
                _ => continue,
            };
            if !self.player_in_shape(area) {
                continue;
            }
            nearby = Some(gi);
            break;
        }
        match nearby {
            None => {
                self.new_polestar_field();
                if let Some(actor) = opening {
                    self.add_status(actor, SSC_STACK_ICD_KEY, SSC_STACK_ICD_DUR, true);
                }
            }
            Some(gi) => self.gadgets[gi].duration = SSC_FIELD_DUR,
        }
    }

    fn new_polestar_field(&mut self) -> usize {
        let period = {
            let p = self.custom("polestar-ms") as i32 * 60;
            if p == 0 { SSC_THINK_INTERVAL * 1000 } else { p }
        };
        let pos = self.player_pos;
        let mut g = Gadget::new(pos, 1.0, gadget_typ::POLESTAR_FIELD);
        g.src = self.f;
        g.duration = SSC_FIELD_DUR;
        let area = AttackPattern::new_circle(pos, 15.0, default_direction(), 360.0);
        g.stellar = Some(StellarGadget::Field(PolestarField { area: area.clone(), period, remainder: 500 }));
        g.on_think = Some(Box::new(|sim, key| {
            if let Some(gi) = sim.gadget_index_by_key(key) {
                sim.polestar_field_refresh_buffs(gi);
            }
        }));
        g.on_kill = Some(Box::new(|sim, key| {
            if let Some(gi) = sim.gadget_index_by_key(key) {
                sim.polestar_field_unsub(gi);
            }
        }));
        g.on_expiry = Some(Box::new(|sim, key| {
            if let Some(gi) = sim.gadget_index_by_key(key) {
                sim.polestar_field_unsub(gi);
            }
        }));
        let sub_key = format!("stellarconduct-hook-{},{}", pos.x, pos.y);
        let slot = Rc::new(std::cell::Cell::new(-1i32));
        let hook_slot = slot.clone();
        self.subscribe(EV_ELEMENT_APPLIED, &sub_key, move |sim, ev| {
            let gi = hook_slot.get();
            if gi < 0 {
                return;
            }
            let gi = gi as usize;
            if !sim.gadgets[gi].alive {
                return;
            }
            let Event::ElementApplied { enemy, actor, element, durability, .. } = ev else { return };
            if !matches!(element, Element::Electro | Element::Cryo) || *durability <= ZERO_DUR {
                return;
            }
            let area = match &sim.gadgets[gi].stellar {
                Some(StellarGadget::Field(f)) => f.area.clone(),
                _ => return,
            };
            if !sim.attack_will_land_enemy(*enemy, &area) {
                return;
            }
            if sim.mod_active(*actor, SSC_STACK_ICD_KEY) {
                return;
            }
            sim.add_status(*actor, SSC_STACK_ICD_KEY, SSC_STACK_ICD_DUR, true);
            let old_stored = sim.custom(SSC_RECORD_KEY) as i32;
            let new_stored = (old_stored + 1).min(SSC_MAX_STACKS);
            sim.set_custom(SSC_RECORD_KEY, new_stored as f64);
            let i = sim.log_new("element", -1, "Adding polestar field stored stacks");
            sim.log_w(i, "old_stored_stacks", old_stored);
            sim.log_w(i, "new_stored_stacks", new_stored);
        });
        let gi = self.add_gadget_indexed(g);
        slot.set(gi as i32);
        self.polestar_field_refresh_buffs(gi);
        gi
    }

    fn polestar_field_refresh_buffs(&mut self, gi: usize) {
        let area = {
            let g = &mut self.gadgets[gi];
            let f = match g.stellar.as_mut() {
                Some(StellarGadget::Field(f)) => f,
                _ => return,
            };
            f.remainder += f.period;
            g.think_interval = f.remainder / 1000;
            f.remainder %= 1000;
            f.area.clone()
        };
        // Go: int(recorded) + int(bonus), capped at sscMaxStacks.
        let recorded = self.custom(SSC_RECORD_KEY) as i32;
        let bonus = self.custom(POLESTAR_FIELD_BONUS_STACKS_KEY) as i32;
        let old_stacks = self.custom(POLESTAR_FIELD_STACKS_KEY) as i32;
        let new_stacks = (recorded + bonus).min(SSC_MAX_STACKS);
        self.set_custom(POLESTAR_FIELD_STACKS_KEY, new_stacks as f64);
        self.set_custom(SSC_RECORD_KEY, 0.0);
        let i = self.log_new("element", -1, "Updating polestar field buff stacks");
        self.log_w(i, "old_stacks", old_stacks);
        self.log_w(i, "new_stacks", new_stacks);
        let buff = STELLAR_CONDUCT_BUFF[new_stacks as usize];
        for e in self.enemies_within_area(&area) {
            self.add_enemy_resist_mod(e, STELLAR_CONDUCT_SHRED_KEY, Element::Physical, -0.40, SSC_BUFF_DUR, true);
        }
        if !self.player_in_shape(&area) {
            return;
        }
        for ci in 0..self.chars.len() {
            let cryo: StatFn = Box::new(move |sim, idx| {
                if !sim.mod_active(idx, POLESTAR_FIELD_KEY) {
                    return None;
                }
                let mut m = new_stats();
                m[CRYO_P] = buff;
                Some(m)
            });
            self.add_stat_mod(ci, &format!("{POLESTAR_FIELD_KEY}-cryo"), SSC_BUFF_DUR, true, CRYO_P, false, cryo, None);
            let electro: StatFn = Box::new(move |sim, idx| {
                if !sim.mod_active(idx, POLESTAR_FIELD_KEY) {
                    return None;
                }
                let mut m = new_stats();
                m[ELECTRO_P] = buff;
                Some(m)
            });
            self.add_stat_mod(ci, &format!("{POLESTAR_FIELD_KEY}-electro"), SSC_BUFF_DUR, true, ELECTRO_P, false, electro, None);
            self.add_status(ci, POLESTAR_FIELD_KEY, SSC_BUFF_DUR, true);
            self.chars[ci].tags.insert(POLESTAR_FIELD_STACKS_KEY.to_string(), new_stacks);
        }
    }

    /// Go `PolestarField.unsub`: drop the element hook; discard a partial recording
    /// window only when the last field is gone.
    fn polestar_field_unsub(&mut self, gi: usize) {
        let pos = self.gadgets[gi].pos;
        self.events.unsubscribe(EV_ELEMENT_APPLIED, &format!("stellarconduct-hook-{},{}", pos.x, pos.y));
        let other_field = (0..self.gadgets.len()).any(|i| {
            i != gi && self.gadgets[i].alive && matches!(self.gadgets[i].stellar, Some(StellarGadget::Field(_)))
        });
        if !other_field {
            self.set_custom(SSC_RECORD_KEY, 0.0);
        }
    }

    // ---- Stellar Swirl ----

    fn try_stellar_swirl(&mut self, e: usize, ae: &mut AttackEvent, modk: usize) -> bool {
        if ae.info.durability < ZERO_DUR || self.enemies[e].aura_dura(modk) < ZERO_DUR {
            return false;
        }
        ae.reacted = true;
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        ae.trace_reactions.push("stellar-swirl".to_string());
        self.record_reaction(actor, "stellar-swirl", &abil, key, sf);
        self.emit(Event::StellarSwirl { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        self.queue_stellar_swirl(e, actor, modk, ae.attack_sequence);
        let rd = self.reduce_element(e, mod_key::element_of(modk), ae.info.durability, 0.5);
        ae.info.durability -= rd;
        true
    }

    pub(crate) fn stellar_swirl_enabled(&mut self, e: usize, ae: &mut AttackEvent, modk: usize) -> Option<bool> {
        if !self.has_custom(STELLAR_SWIRL_ENABLE_KEY) {
            return None;
        }
        Some(self.try_stellar_swirl(e, ae, modk))
    }

    fn queue_stellar_swirl(&mut self, e: usize, char_index: usize, modk: usize, attack: i32) {
        let bonus_dur = self.custom(STELLAR_SWIRL_BONUS_DUR_KEY) as i32;
        for ci in 0..self.chars.len() {
            if self.chars[ci].status_duration(RADIANCE_SWIRL_KEY, self.f) < 8 * 60 + bonus_dur {
                self.add_status(ci, RADIANCE_SWIRL_KEY, 8 * 60 + bonus_dur, false);
            }
        }
        let key = self.enemies[e].key;
        let mut ai = AttackInfo::new(char_index, "Stellar Swirl", tag::REACTION_STELLAR_SWIRL, Element::Anemo);
        ai.damage_src = key;
        ai.ignore_def_percent = 1.0;
        let ap = AttackPattern::new_circle(self.enemies[e].pos, 5.0, default_direction(), 360.0);
        let mut contributors = [false; 4];
        contributors[char_index] = true;
        // Even targets hit by the opening AoE can have different applicators.
        for s in 0..4 {
            if self.enemies[e].dura[modk][s] > ZERO_DUR {
                contributors[s] = true;
            }
        }
        ai.mult = 0.75 * (1.0 + self.custom(STELLAR_SWIRL_BONUS_MULT_KEY));
        let targets: Vec<usize> = (0..self.enemies.len()).filter(|&t| self.attack_will_land_enemy(t, &ap)).collect();
        for t in targets {
            self.queue_special_reaction_attack(
                SpecialReaction { target: t, trigger: char_index, credit: char_index, contributors },
                ai.clone(),
                3,
                3,
                Vec::new(),
            );
        }
        self.feed_vortex(e, attack, char_index, contributors);
    }

    fn feed_vortex(&mut self, e: usize, attack: i32, owner: usize, contributors: [bool; 4]) {
        let pos = self.enemies[e].pos;
        // nearest live vortex within the grouping radius; ties go to the first one
        let mut nearest: Option<usize> = None;
        let mut distance = SSW_GROUP_RADIUS;
        for gi in 0..self.gadgets.len() {
            let g = &self.gadgets[gi];
            if !g.alive {
                continue;
            }
            match self.vortex_of(gi) {
                Some(v) if !v.exploded => {}
                _ => continue,
            }
            let d = pos.distance(g.pos);
            if d < distance || (d == distance && nearest.is_none()) {
                distance = d;
                nearest = Some(gi);
            }
        }
        let gi = match nearest {
            None => {
                // Anastasya's A4 upgrades only the vortex created while ready.
                let upgraded = SSW_UPGRADE && self.custom(STELLAR_SWIRL_BONUS_MULT_KEY) > 0.0 && self.core_status_duration(SSW_UPGRADE_CD) == 0;
                if upgraded {
                    self.add_core_status(SSW_UPGRADE_CD, 60);
                }
                let mut g = Gadget::new(pos, 1.0, gadget_typ::STELLAR_VORTEX);
                g.src = self.f;
                g.think_interval = SSW_DUR;
                g.duration = SSW_DUR;
                g.stellar = Some(StellarGadget::Vortex(StellarVortex {
                    origin: e,
                    opening: attack,
                    owner,
                    stacks: 1,
                    contributors,
                    upgraded,
                    exploded: false,
                }));
                g.on_kill = Some(Box::new(|sim, key| {
                    if let Some(gi) = sim.gadget_index_by_key(key) {
                        sim.stellar_vortex_explode(gi);
                    }
                }));
                g.on_expiry = Some(Box::new(|sim, key| {
                    if let Some(gi) = sim.gadget_index_by_key(key) {
                        sim.stellar_vortex_explode(gi);
                    }
                }));
                let gi = self.add_gadget_indexed(g);
                self.emit(Event::StellarVortex { gadget: gi });
                gi
            }
            // One creating AoE counts once even when it swirls several enemies.
            Some(gi) => {
                let opening = self.vortex_of(gi).map(|v| v.opening).unwrap_or(attack);
                if !SSW_GROUP_OPENING || opening != attack {
                    if let Some(StellarGadget::Vortex(v)) = self.gadgets[gi].stellar.as_mut() {
                        v.stacks += 1;
                    }
                }
                gi
            }
        };
        let ready = match self.gadgets[gi].stellar.as_mut() {
            Some(StellarGadget::Vortex(v)) => {
                v.owner = owner;
                for i in 0..4 {
                    v.contributors[i] = v.contributors[i] || contributors[i];
                }
                // Upgraded vortices start at the third stack. Keep the
                // logged count equal to the number of actual reactions.
                let required = if v.upgraded { SSW_UPGRADED_STACKS } else { SSW_MAX_STACKS };
                v.stacks >= required
            }
            _ => return,
        };
        self.log_stellar_vortex(gi, if nearest.is_none() { "create" } else { "feed" });
        if ready {
            self.kill_gadget(gi);
        }
    }

    fn stellar_vortex_explode(&mut self, gi: usize) {
        let v = match self.gadgets[gi].stellar.as_mut() {
            Some(StellarGadget::Vortex(v)) => v,
            _ => return,
        };
        if v.exploded {
            return;
        }
        v.exploded = true;
        let owner = v.owner;
        let contributors = v.contributors;
        let level = v.level();
        // An early A4 detonation lands after the triggering Swirl (+3f).
        // Timed expiries have already waited the full lifetime.
        let delay = if v.upgraded && v.stacks >= SSW_UPGRADED_STACKS { 4 } else { 0 };
        self.log_stellar_vortex(gi, "detonate");
        let (pos, src) = (self.gadgets[gi].pos, self.gadgets[gi].key);
        let mut ai = AttackInfo::new(owner, "Stellar Swirl Detonation", tag::REACTION_STELLAR_SWIRL, Element::Cryo);
        ai.damage_src = src;
        ai.durability = 25.0;
        ai.ignore_def_percent = 1.0;
        let (radius, mult) = if level == 2 { (8.0, 3.0) } else { (6.0, 2.0) };
        let ap = AttackPattern::new_circle(pos, radius, default_direction(), 360.0);
        ai.mult = mult * (1.0 + self.custom(STELLAR_SWIRL_BONUS_MULT_KEY));
        let targets: Vec<usize> = (0..self.enemies.len()).filter(|&t| self.attack_will_land_enemy(t, &ap)).collect();
        for t in targets {
            self.queue_special_reaction_attack(
                SpecialReaction { target: t, trigger: owner, credit: owner, contributors },
                ai.clone(),
                delay,
                delay,
                Vec::new(),
            );
        }
        self.add_core_status(STELLAR_SWIRL_AIRBORNE_BUFF, 5 * 60);
        // Every character's template subscribes to this: a jump in progress gets
        // upgraded to a boosted jump when the blast is under the player.
        let since_start = self.f - self.current_state_start();
        if self.player_in_shape(&ap) && self.anim_state == crate::action::AnimState::Jump && self.airborne == AirborneSource::Grounded {
            for i in 0..self.jump_modified.len() {
                self.jump_modified[i] = airborne::STELLAR_SWIRL;
            }
            if since_start <= 10 {
                self.airborne = AirborneSource::StellarSwirl;
            }
        }
        self.emit(Event::StellarVortexDetonate { owner, gadget: gi });
    }
}
