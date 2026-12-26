use axis_gcsl::attr::*;

use crate::combat::*;
use crate::events::*;
use crate::geometry::*;
use crate::sim::*;

pub const LUNAR_CHARGE_ENABLE_KEY: &str = "lunarcharge-enabled";
pub const LUNAR_BLOOM_ENABLE_KEY: &str = "lunarbloom-enabled";
pub const LUNAR_CRYSTALLIZE_ENABLE_KEY: &str = "lunarcrystallize-enabled";
pub const LC_KEY: &str = "lunarcharged-cloud";
const LC_SRC_KEY: &str = "lunarcharged-cloud-src";
const LC_ICD_KEY: &str = "lunarcharged-cloud-icd";
const LCR_CONTRIBUTION_KEY: &str = "lunarcrystallize-contribution";
const LCR_COUNT_KEY: &str = "lunarcrystallize-count";
const LCR_DUR: i32 = 9 * 60;
// Natural Harmony landed 24.93 frames after the third application on average
// across 20 observed groups. Keep the launch snapshots at 13/25/37 frames.
const LCR_TRAVEL: i32 = 12;
const MOONDRIFT_HARMONY_ICD_KEY: &str = "moondrift-harmony-icd";

pub fn reaction_lvl_base(lvl: i32) -> f64 {
    let idx = (lvl - 1).clamp(0, 99) as usize;
    REACTION_LVL_BASE[idx]
}

impl Sim {
    pub fn set_aura_durability(&mut self, e: usize, key: usize, dur: f64, src: usize) {
        self.enemies[e].dura[key][src] = dur;
        self.enemies[e].live |= 1u16 << key;
        self.emit(Event::AuraAdded { enemy: e, key });
    }
    pub fn set_aura_decay_rate(&mut self, e: usize, key: usize, decay: f64) {
        self.enemies[e].decay_rate[key] = decay;
    }
    pub fn add_aura_durability(&mut self, e: usize, key: usize, amt: f64, src: usize) {
        self.enemies[e].dura[key][src] += amt;
        self.enemies[e].live |= 1u16 << key;
        self.emit(Event::AuraAdded { enemy: e, key });
    }
    fn aura_above(enemy: &Enemy, key: usize, x: f64) -> bool {
        let d = &enemy.dura[key];
        (d[0] > x || d[1] > x || d[2] > x || d[3] > x)
            && d[0] == d[0]
            && d[1] == d[1]
            && d[2] == d[2]
            && d[3] == d[3]
    }
    fn aura_below(enemy: &Enemy, key: usize, x: f64) -> bool {
        let d = &enemy.dura[key];
        d[0] < x && d[1] < x && d[2] < x && d[3] < x
    }
    fn aura_at_most(enemy: &Enemy, key: usize, x: f64) -> bool {
        let d = &enemy.dura[key];
        d[0] <= x && d[1] <= x && d[2] <= x && d[3] <= x
    }
    pub fn reduce_mod(&mut self, e: usize, key: usize, amt: f64) {
        {
            let en = &mut self.enemies[e];
            for s in 0..4 {
                let take = amt.min(en.dura[key][s]).max(0.0);
                // minDur(amt, d[s]): NaN handling not relevant for our finite values
                let take = if amt.is_nan() || en.dura[key][s].is_nan() { amt } else { take };
                en.dura[key][s] -= take;
            }
            en.live |= 1u16 << key;
        }
        let at_most = Self::aura_at_most(&self.enemies[e], key, ZERO_DUR);
        if at_most {
            self.emit(Event::AuraDepleted { enemy: e, key });
        }
    }
    pub fn remove_mod(&mut self, e: usize, key: usize) {
        {
            let en = &mut self.enemies[e];
            for s in 0..4 {
                en.dura[key][s] = 0.0;
            }
            en.decay_rate[key] = 0.0;
        }
        self.emit(Event::AuraDepleted { enemy: e, key });
    }
    fn deplete(&mut self, e: usize, key: usize) {
        if Self::aura_at_most(&self.enemies[e], key, ZERO_DUR) {
            self.enemies[e].decay_rate[key] = 0.0;
            let ele = mod_key::element_of(key);
            let _ = ele;
            self.emit(Event::AuraDepleted { enemy: e, key });
        }
    }
    pub fn reduce_element(&mut self, e: usize, ele: Element, dur: f64, factor: f64) -> f64 {
        let m = dur * factor;
        let mut reduced = 0.0f64;
        for key in 0..mod_key::END {
            if mod_key::element_of(key) != ele {
                continue;
            }
            if Self::aura_below(&self.enemies[e], key, ZERO_DUR) {
                continue;
            }
            let aura = self.enemies[e].aura_dura(key);
            let red = m.min(aura);
            self.reduce_mod(e, key, red);
            if red > reduced {
                reduced = red;
            }
        }
        reduced / factor
    }
    pub fn enemy_react_tick(&mut self, e: usize) {
        // Normal elemental decay (keys before SpecialDecayDelim).
        let mut i = 1usize;
        while i < mod_key::SPECIAL_DECAY_DELIM {
            if self.enemies[e].live & (1u16 << i) != 0 {
                let decay = self.enemies[e].decay_rate[i];
                if decay != 0.0 && Self::aura_above(&self.enemies[e], i, ZERO_DUR) {
                    self.reduce_mod(e, i, decay);
                    self.deplete(e, i);
                } else if Self::aura_below(&self.enemies[e], i, ZERO_DUR) {
                    self.enemies[e].live &= !(1u16 << i);
                }
            }
            i += 1;
        }
        // burning cleanup first since it affects dendro/quicken decay
        if self.enemies[e].burning_tick_src > -1 && Self::aura_below(&self.enemies[e], mod_key::BURNING_FUEL, ZERO_DUR) {
            self.enemies[e].burning_tick_src = -1;
            self.remove_mod(e, mod_key::BURNING);
            self.remove_mod(e, mod_key::DENDRO);
            self.remove_mod(e, mod_key::QUICKEN);
        }
        // dendro + quicken decay (burning fuel overrides)
        for i in mod_key::DENDRO..=mod_key::QUICKEN {
            if self.enemies[e].live & (1u16 << i) == 0 {
                continue;
            }
            if self.clear_if_below_zero(e, i) {
                continue;
            }
            let mut rate = self.enemies[e].decay_rate[i];
            if self.enemies[e].live & (1u16 << mod_key::BURNING_FUEL) != 0
                && Self::aura_above(&self.enemies[e], mod_key::BURNING_FUEL, ZERO_DUR)
            {
                rate = self.enemies[e].decay_rate[mod_key::BURNING_FUEL];
                if i == mod_key::DENDRO {
                    rate = rate.max(self.enemies[e].decay_rate[i] * 2.0);
                }
            }
            self.reduce_mod(e, i, rate);
            self.deplete(e, i);
        }
        // freeze has custom quadratic decay
        const FRZ_DELTA: f64 = 2.5 / (60.0 * 60.0);
        const FRZ_DECAY_CAP: f64 = 10.0 / 60.0;
        if self.enemies[e].live & (1u16 << mod_key::FROZEN) != 0
            && Self::aura_above(&self.enemies[e], mod_key::FROZEN, ZERO_DUR)
        {
            self.enemies[e].decay_rate[mod_key::FROZEN] += FRZ_DELTA;
            let rate = self.enemies[e].decay_rate[mod_key::FROZEN];
            let resist = self.enemies[e].freeze_resist;
            self.reduce_mod(e, mod_key::FROZEN, rate / (1.0 - resist));
            self.check_freeze(e);
        } else if self.enemies[e].decay_rate[mod_key::FROZEN] > FRZ_DECAY_CAP {
            self.clear_if_below_zero(e, mod_key::FROZEN);
            self.enemies[e].decay_rate[mod_key::FROZEN] -= FRZ_DELTA * 2.0;
            if self.enemies[e].decay_rate[mod_key::FROZEN] < FRZ_DECAY_CAP {
                self.enemies[e].decay_rate[mod_key::FROZEN] = FRZ_DECAY_CAP;
            }
        }
        if self.enemies[e].ec_tick_src > -1
            && (Self::aura_below(&self.enemies[e], mod_key::ELECTRO, ZERO_DUR)
                || Self::aura_below(&self.enemies[e], mod_key::HYDRO, ZERO_DUR))
        {
            self.enemies[e].ec_tick_src = -1;
        }
    }
    fn clear_if_below_zero(&mut self, e: usize, key: usize) -> bool {
        if Self::aura_below(&self.enemies[e], key, ZERO_DUR) {
            self.enemies[e].live &= !(1u16 << key);
            true
        } else {
            false
        }
    }

    fn attach_overlap(&mut self, e: usize, key: usize, amt: f64, length: f64, src: usize) {
        if self.enemies[e].aura_dura(key) > ZERO_DUR {
            let add = (amt - self.enemies[e].dura[key][src]).max(0.0);
            if add > 0.0 {
                self.add_aura_durability(e, key, add, src);
            }
        } else {
            self.set_aura_durability(e, key, amt, src);
            if length > ZERO_DUR {
                self.enemies[e].decay_rate[key] = amt / length;
            }
        }
    }
    fn attach_overlap_refresh_duration(&mut self, e: usize, key: usize, amt: f64, length: f64, src: usize) {
        if amt < self.enemies[e].aura_dura(key) {
            return;
        }
        self.set_aura_durability(e, key, amt, src);
        self.enemies[e].decay_rate[key] = amt / length;
    }
    pub fn attach_or_refill_normal_ele(&mut self, e: usize, ele: Element, dur: f64, src: usize) {
        let amt = 0.8 * dur;
        let length = 6.0 * dur + 420.0;
        let key = match mod_key::from_element(ele) {
            Some(k) => k,
            None => return,
        };
        if ele == Element::Pyro {
            self.attach_overlap_refresh_duration(e, mod_key::PYRO, amt, length, src);
        } else {
            self.attach_overlap(e, key, amt, length, src);
        }
    }
    pub fn attach_or_refill(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        if ae.reacted {
            return false;
        }
        let ele = ae.info.element;
        if mod_key::from_element(ele).is_none() {
            return false;
        }
        self.attach_or_refill_normal_ele(e, ele, ae.info.durability, ae.info.actor_index);
        true
    }

    /// The reactions a Lea Lotus Lamp (Dendro Traveler) takes part in. Returns the element that
    /// transfigures it, if any.
    pub fn react_lea_lotus(&mut self, e: usize, ae: &mut AttackEvent) -> Option<Element> {
        self.react_ctx = (ae.info.attack_tag, ae.info.element);
        let ele = ae.info.element;
        let transfigured = match ele {
            Element::Electro => {
                self.try_aggravate(e, ae);
                self.try_frozen_superconduct(e, ae);
                self.try_superconduct(e, ae);
                self.try_quicken(e, ae)
            }
            Element::Pyro => {
                self.try_melt(e, ae);
                self.try_burning(e, ae)
            }
            Element::Hydro => {
                self.try_freeze(e, ae);
                self.try_bloom(e, ae)
            }
            Element::Anemo => {
                self.try_swirl_hydro(e, ae);
                self.try_swirl_cryo(e, ae);
                self.try_swirl_frozen(e, ae);
                false
            }
            Element::Geo => {
                self.try_crystallize_cryo(e, ae);
                self.try_crystallize_frozen(e, ae);
                false
            }
            Element::Dendro => {
                self.try_spread(e, ae);
                return self.try_bloom(e, ae).then_some(Element::Hydro);
            }
            _ => false,
        };
        transfigured.then_some(ele)
    }

    pub fn react(&mut self, e: usize, ae: &mut AttackEvent) {
        self.react_ctx = (ae.info.attack_tag, ae.info.element);
        self.emit(Event::ElementApplied {
            enemy: e,
            actor: ae.info.actor_index,
            attack_tag: ae.info.attack_tag,
            element: ae.info.element,
            durability: ae.info.durability,
        });
        match ae.info.element {
            Element::Electro => {
                let _ = self.try_aggravate(e, ae);
                let _ = self.try_overload(e, ae);
                let _ = self.try_add_ec(e, ae);
                let _ = self.try_frozen_superconduct(e, ae);
                let _ = self.try_superconduct(e, ae);
                let _ = self.try_quicken(e, ae);
            }
            Element::Pyro => {
                let _ = self.try_overload(e, ae);
                let _ = self.try_vaporize(e, ae);
                let _ = self.try_melt(e, ae);
                let _ = self.try_burning(e, ae);
            }
            Element::Cryo => {
                let _ = self.try_superconduct(e, ae);
                let _ = self.try_melt(e, ae);
                let _ = self.try_freeze(e, ae);
            }
            Element::Hydro => {
                let _ = self.try_vaporize(e, ae);
                let _ = self.try_freeze(e, ae);
                let _ = self.try_bloom(e, ae);
                let _ = self.try_add_ec(e, ae);
            }
            Element::Anemo => {
                let _ = self.try_swirl_electro(e, ae);
                let _ = self.try_swirl_pyro(e, ae);
                let _ = self.try_swirl_hydro(e, ae);
                let _ = self.try_swirl_cryo(e, ae);
                let _ = self.try_swirl_frozen(e, ae);
            }
            Element::Geo => {
                let _ = self.try_crystallize_electro(e, ae);
                let _ = self.try_crystallize_hydro(e, ae);
                let _ = self.try_crystallize_cryo(e, ae);
                let _ = self.try_crystallize_pyro(e, ae);
                let _ = self.try_crystallize_frozen(e, ae);
            }
            Element::Dendro => {
                let _ = self.try_spread(e, ae);
                let _ = self.try_quicken(e, ae);
                let _ = self.try_burning(e, ae);
                let _ = self.try_bloom(e, ae);
            }
            _ => {}
        }
    }

    fn try_vaporize(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        let consumed;
        match ae.info.element {
            Element::Pyro => {
                if self.enemies[e].aura_dura(mod_key::HYDRO) < ZERO_DUR {
                    return false;
                }
                if self.enemies[e].aura_dura(mod_key::FROZEN) > ZERO_DUR {
                    return false;
                }
                consumed = self.reduce_element(e, Element::Hydro, ae.info.durability, 0.5);
                ae.info.amp_mult = 1.5;
            }
            Element::Hydro => {
                if self.enemies[e].aura_dura(mod_key::PYRO) < ZERO_DUR
                    && self.enemies[e].aura_dura(mod_key::BURNING) < ZERO_DUR
                {
                    return false;
                }
                consumed = self.reduce_element(e, Element::Pyro, ae.info.durability, 2.0);
                ae.info.amp_mult = 2.0;
                self.burning_check(e);
            }
            _ => return false,
        }
        ae.info.durability -= consumed;
        if ae.info.durability < 0.0 {
            ae.info.durability = 0.0;
        }
        ae.reacted = true;
        ae.info.amped = true;
        ae.info.amp_type = reaction_type::VAPORIZE;
        ae.trace_reactions.push("vaporize".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, reaction_type::VAPORIZE, &abil, key, sf);
        self.emit(Event::Vaporize { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        true
    }

    fn try_melt(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        let consumed;
        match ae.info.element {
            Element::Pyro => {
                if self.enemies[e].aura_dura(mod_key::CRYO) < ZERO_DUR
                    && self.enemies[e].aura_dura(mod_key::FROZEN) < ZERO_DUR
                {
                    return false;
                }
                consumed = self.reduce_element(e, Element::Cryo, ae.info.durability, 2.0);
                let f = self.reduce_element(e, Element::Frozen, ae.info.durability, 2.0);
                let consumed = consumed.max(f);
                ae.info.durability -= consumed;
                if ae.info.durability < 0.0 {
                    ae.info.durability = 0.0;
                }
                ae.info.amp_mult = 2.0;
            }
            Element::Cryo => {
                if self.enemies[e].aura_dura(mod_key::PYRO) < ZERO_DUR
                    && self.enemies[e].aura_dura(mod_key::BURNING) < ZERO_DUR
                {
                    return false;
                }
                let c = self.reduce_element(e, Element::Pyro, ae.info.durability, 0.5);
                self.burning_check(e);
                ae.info.durability -= c;
                if ae.info.durability < 0.0 {
                    ae.info.durability = 0.0;
                }
                ae.info.amp_mult = 1.5;
            }
            _ => return false,
        }
        ae.reacted = true;
        ae.info.amped = true;
        ae.info.amp_type = reaction_type::MELT;
        ae.trace_reactions.push("melt".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, reaction_type::MELT, &abil, key, sf);
        self.emit(Event::Melt { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        true
    }

    pub(crate) fn reaction_dmg(&self, lvl: i32, actor: usize, ae: &AttackInfo, em: f64) -> (f64, Snapshot, serde_json::Map<String, serde_json::Value>) {
        let mut snap_stats = new_stats();
        snap_stats[EM] = em;
        let idx = (lvl - 1).clamp(0, 99) as usize;
        let base = REACTION_LVL_BASE[idx];
        let em_bonus = 16.0 * em / (2000.0 + em);
        let mut react_sources = serde_json::Map::new();
        let bonus = self.react_bonus_traced(actor, ae, Some(&mut react_sources));
        let damage = (1.0 + em_bonus + bonus) * base;
        let mut terms = serde_json::Map::new();
        terms.insert("reaction_kind".into(), serde_json::json!("transform"));
        terms.insert("reaction_level".into(), serde_json::json!(lvl));
        terms.insert("reaction_base".into(), serde_json::json!(base));
        terms.insert("reaction_em".into(), serde_json::json!(em));
        terms.insert("reaction_em_bonus".into(), serde_json::json!(em_bonus));
        terms.insert("reaction_bonus".into(), serde_json::json!(bonus));
        terms.insert("reaction_flat_mods".into(), serde_json::Value::Object(react_sources));
        (damage, Snapshot { stats: snap_stats, char_lvl: lvl, source_frame: 0, tracing: false, trace_bonuses: Vec::new(), logs: Vec::new() }, terms)
    }
    pub fn react_bonus_sources(&self, idx: usize, ai: &AttackInfo) -> serde_json::Map<String, serde_json::Value> {
        let mut preview = ai.clone();
        preview.trace_preview = true;
        let mut out = serde_json::Map::new();
        for m in &self.chars[idx].mods {
            if let ModKind::ReactBonus(f) = &m.kind {
                if m.active(self.f) {
                    let v = f(self, idx, &preview);
                    if v != 0.0 {
                        out.insert(m.key.clone(), serde_json::json!(v));
                    }
                }
            }
        }
        out
    }

    /// React bonus mods summed once; non-zero contributions also go into `sources`
    /// (Go `TraceReactBonus`).
    pub fn react_bonus_traced(&self, idx: usize, ai: &AttackInfo, mut sources: Option<&mut serde_json::Map<String, serde_json::Value>>) -> f64 {
        let mut amt = 0.0;
        for m in &self.chars[idx].mods {
            if let ModKind::ReactBonus(f) = &m.kind {
                if m.active(self.f) {
                    let v = f(self, idx, ai);
                    if v != 0.0 {
                        if let Some(s) = sources.as_deref_mut() {
                            let cur = s.get(&m.key).and_then(|x| x.as_f64()).unwrap_or(0.0);
                            s.insert(m.key.clone(), serde_json::json!(cur + v));
                        }
                    }
                    amt += v;
                }
            }
        }
        amt
    }

    pub fn react_bonus(&self, idx: usize, ai: &AttackInfo) -> f64 {
        let c = &self.chars[idx];
        let mut amt = 0.0;
        for m in &c.mods {
            if let ModKind::ReactBonus(f) = &m.kind {
                if m.active(self.f) {
                    amt += f(self, idx, ai);
                }
            }
        }
        amt
    }

    fn try_overload(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        let consumed;
        match ae.info.element {
            Element::Electro => {
                if self.enemies[e].aura_dura(mod_key::PYRO) < ZERO_DUR
                    && self.enemies[e].aura_dura(mod_key::BURNING) < ZERO_DUR
                {
                    return false;
                }
                consumed = self.reduce_element(e, Element::Pyro, ae.info.durability, 1.0);
                self.burning_check(e);
            }
            Element::Pyro => {
                if self.enemies[e].aura_dura(mod_key::ELECTRO) < ZERO_DUR {
                    return false;
                }
                consumed = self.reduce_element(e, Element::Electro, ae.info.durability, 1.0);
            }
            _ => return false,
        }
        ae.info.durability -= consumed;
        if ae.info.durability < 0.0 {
            ae.info.durability = 0.0;
        }
        ae.reacted = true;
        ae.trace_reactions.push(reaction_type::OVERLOAD.to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, reaction_type::OVERLOAD, &abil, key, sf);
        self.emit(Event::Overload { enemy: e, enemy_key: key, actor, abil: abil.clone(), source_frame: sf });
        if self.enemies[e].overload_gcd == -1 || self.f >= self.enemies[e].overload_gcd {
            self.enemies[e].overload_gcd = self.f + 6;
            let mut atk = AttackInfo::new(actor, "overload", tag::OVERLOAD_DAMAGE, Element::Pyro);
            atk.damage_src = key;
            atk.icd_tag = icd_tag::OVERLOAD_DAMAGE;
            atk.icd_group = icd_group::REACTION_B;
            atk.strike_type = StrikeType::Blunt;
            atk.poise_dmg = 90.0;
            atk.ignore_def_percent = 1.0;
            let lvl = self.chars[actor].level;
            let em = self.stat(actor, EM);
            let (flat, snap, mut terms) = self.reaction_dmg(lvl, actor, &atk, em);
            atk.flat_dmg = 2.75 * flat;
            terms.insert("reaction_coefficient".into(), serde_json::json!(2.75));
            terms.insert("reaction_flat".into(), serde_json::json!(atk.flat_dmg));
            atk.trace_transform = Some(terms);
            let pos = self.enemies[e].pos;
            let pat = AttackPattern::new_circle(pos, 3.0, default_direction(), 360.0);
            self.queue_attack_with_snap(atk, snap, pat, 1, Vec::new());
        }
        true
    }

    fn try_add_ec(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if self.custom_flags.contains_key(LUNAR_CHARGE_ENABLE_KEY) {
            return self.try_add_lc(e, ae);
        }
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        if self.enemies[e].aura_dura(mod_key::FROZEN) > ZERO_DUR {
            return false;
        }
        match ae.info.element {
            Element::Hydro => {
                if self.enemies[e].aura_dura(mod_key::ELECTRO) < ZERO_DUR {
                    return false;
                }
                if !ae.reacted {
                    self.attach_or_refill_normal_ele(e, Element::Hydro, ae.info.durability, ae.info.actor_index);
                }
            }
            Element::Electro => {
                if self.enemies[e].aura_dura(mod_key::HYDRO) < ZERO_DUR {
                    return false;
                }
                if !ae.reacted {
                    self.attach_or_refill_normal_ele(e, Element::Electro, ae.info.durability, ae.info.actor_index);
                }
            }
            _ => return false,
        }
        ae.reacted = true;
        ae.trace_reactions.push(reaction_type::ELECTROCHARGED.to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, reaction_type::ELECTROCHARGED, &abil, key, sf);
        self.emit(Event::ElectroCharged { enemy: e, enemy_key: key, actor, abil, source_frame: sf });

        let mut atk = AttackInfo::new(actor, "electrocharged", tag::EC_DAMAGE, Element::Electro);
        atk.damage_src = key;
        atk.icd_tag = icd_tag::EC_DAMAGE;
        atk.icd_group = icd_group::REACTION_B;
        atk.ignore_def_percent = 1.0;
        let lvl = self.chars[actor].level;
        let em = self.stat(actor, EM);
        let (flat, snap, mut terms) = self.reaction_dmg(lvl, actor, &atk, em);
        atk.flat_dmg = 2.0 * flat;
        terms.insert("reaction_coefficient".into(), serde_json::json!(2.0));
        terms.insert("reaction_flat".into(), serde_json::json!(atk.flat_dmg));
        atk.trace_transform = Some(terms);
        let ec_snap = snap.clone();
        self.enemies[e].ec_atk = Some(atk.clone());
        self.enemies[e].ec_snapshot = Some(snap);
        if self.enemies[e].ec_tick_src == -1 {
            self.enemies[e].ec_tick_src = self.f;
            let pat = AttackPattern::single_target(key);
            self.queue_attack_with_snap(atk, ec_snap, pat, 10, Vec::new());
            let src = self.f;
            self.add_task(Box::new(move |sim: &mut Sim| sim.next_ec_tick(e, src)), 70);
            let sub_key = format!("ec-{}", key);
            let sub_key_inner = sub_key.clone();
            self.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                if let Event::EnemyDamage { enemy_key, attack_tag, dmg, .. } = ev {
                    if *enemy_key != key {
                        return;
                    }
                    if *attack_tag != tag::EC_DAMAGE {
                        return;
                    }
                    if *dmg == 0.0 {
                        return;
                    }
                    let en = &sim.enemies[e];
                    if en.aura_dura(mod_key::ELECTRO) < ZERO_DUR || en.aura_dura(mod_key::HYDRO) < ZERO_DUR {
                        sim.events.unsubscribe(EV_ENEMY_DAMAGE, &sub_key_inner);
                        return;
                    }
                    sim.add_task(Box::new(move |sim: &mut Sim| sim.wane_ec(e)), 6);
                }
            });
        }
        true
    }

    fn next_ec_tick(&mut self, e: usize, src: i32) {
        if self.enemies[e].ec_tick_src != src {
            return;
        }
        if self.enemies[e].aura_dura(mod_key::ELECTRO) < ZERO_DUR
            || self.enemies[e].aura_dura(mod_key::HYDRO) < ZERO_DUR
        {
            return;
        }
        let atk = self.enemies[e].ec_atk.clone().unwrap();
        let snap = self.enemies[e].ec_snapshot.clone().unwrap();
        let key = self.enemies[e].key;
        let pat = AttackPattern::single_target(key);
        self.queue_attack_with_snap(atk, snap, pat, 0, Vec::new());
        self.add_task(Box::new(move |sim: &mut Sim| sim.next_ec_tick(e, src)), 60);
    }

    fn wane_ec(&mut self, e: usize) {
        self.reduce_mod(e, mod_key::ELECTRO, 10.0);
        self.reduce_mod(e, mod_key::HYDRO, 10.0);
        if self.debug {
            let (key, hydro, electro) = {
                let en = &self.enemies[e];
                (en.key, en.aura_dura(mod_key::HYDRO), en.aura_dura(mod_key::ELECTRO))
            };
            let eidx = self.log_new("element", -1, "ec wane");
            self.log_w(eidx, "aura", "ec");
            self.log_w(eidx, "target", key);
            self.log_w(eidx, "hydro", hydro);
            self.log_w(eidx, "electro", electro);
        }
        self.check_ec(e);
    }
    pub fn check_ec(&mut self, e: usize) {
        let en = &self.enemies[e];
        if en.aura_dura(mod_key::ELECTRO) < ZERO_DUR || en.aura_dura(mod_key::HYDRO) < ZERO_DUR {
            let key = en.key;
            self.enemies[e].ec_tick_src = -1;
            self.events.unsubscribe(EV_ENEMY_DAMAGE, &format!("ec-{}", key));
            if self.debug {
                let (key, hydro, electro) = {
                    let en = &self.enemies[e];
                    (en.key, en.aura_dura(mod_key::HYDRO), en.aura_dura(mod_key::ELECTRO))
                };
                let eidx = self.log_new("element", -1, "ec expired");
                self.log_w(eidx, "aura", "ec");
                self.log_w(eidx, "target", key);
                self.log_w(eidx, "hydro", hydro);
                self.log_w(eidx, "electro", electro);
            }
        }
    }
}

impl Sim {
    // ---- shared helpers for remaining reactions ----
    fn reaction_attack(&self, actor: usize, abil: &str, attack_tag: i32, icd_tag: u32, group: usize, element: Element, enemy_key: i32) -> (AttackInfo, f64, Snapshot, serde_json::Map<String, serde_json::Value>) {
        let mut atk = AttackInfo::new(actor, abil, attack_tag, element);
        atk.damage_src = enemy_key;
        atk.icd_tag = icd_tag;
        atk.icd_group = group;
        atk.ignore_def_percent = 1.0;
        let lvl = self.chars[actor].level;
        let em = self.stat(actor, EM);
        let (flat, snap, terms) = self.reaction_dmg(lvl, actor, &atk, em);
        (atk, flat, snap, terms)
    }

    // ---- superconduct ----
    fn try_superconduct(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if let Some(r) = self.stellar_conduct_enabled(e, ae, false) {
            return r;
        }
        if ae.info.durability < ZERO_DUR {
            return false;
        }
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
        if ae.info.durability < 0.0 { ae.info.durability = 0.0; }
        ae.reacted = true;
        ae.trace_reactions.push("superconduct".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, reaction_type::SUPERCONDUCT, &abil, key, sf);
        self.emit(Event::Superconduct { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        self.queue_superconduct(e, actor);
        true
    }

    fn try_frozen_superconduct(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if let Some(r) = self.stellar_conduct_enabled(e, ae, true) {
            return r;
        }
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        if self.enemies[e].aura_dura(mod_key::FROZEN) < ZERO_DUR {
            return false;
        }
        if ae.info.element != Element::Electro {
            return false;
        }
        let c = self.reduce_element(e, Element::Cryo, ae.info.durability, 1.0);
        ae.info.durability -= c;
        self.reduce_element(e, Element::Frozen, ae.info.durability, 1.0);
        ae.info.durability = 0.0;
        ae.reacted = true;
        ae.trace_reactions.push("superconduct".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, reaction_type::SUPERCONDUCT, &abil, key, sf);
        self.emit(Event::Superconduct { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        self.queue_superconduct(e, actor);
        false
    }

    fn queue_superconduct(&mut self, e: usize, actor: usize) {
        if self.enemies[e].superconduct_gcd != -1 && self.f < self.enemies[e].superconduct_gcd {
            return;
        }
        self.enemies[e].superconduct_gcd = self.f + 6;
        let key = self.enemies[e].key;
        let (mut atk, flat, snap, mut terms) = self.reaction_attack(actor, reaction_type::SUPERCONDUCT, tag::SUPERCONDUCT_DAMAGE, icd_tag::SUPERCONDUCT_DAMAGE, icd_group::REACTION_A, Element::Cryo, key);
        atk.flat_dmg = 1.5 * flat;
        terms.insert("reaction_coefficient".into(), serde_json::json!(1.5));
        terms.insert("reaction_flat".into(), serde_json::json!(atk.flat_dmg));
        atk.trace_transform = Some(terms);
        let pos = self.enemies[e].pos;
        let pat = AttackPattern::new_circle(pos, 3.0, default_direction(), 360.0);
        self.queue_attack_with_snap(atk, snap, pat, 1, Vec::new());
    }

    // ---- freeze / shatter ----
    fn trigger_freeze(&mut self, e: usize, a: f64, b: f64, srcs: &[usize]) -> f64 {
        let d = a.min(b);
        if self.enemies[e].freeze_resist >= 1.0 {
            return d;
        }
        for &src in srcs {
            self.attach_overlap(e, mod_key::FROZEN, 2.0 * d, ZERO_DUR, src);
        }
        d
    }

    fn try_freeze(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        let consumed;
        match ae.info.element {
            Element::Hydro => {
                let mut contributors = Vec::new();
                for s in 0..4 {
                    if self.enemies[e].dura[mod_key::CRYO][s] > ZERO_DUR {
                        contributors.push(s);
                    }
                }
                if contributors.is_empty() {
                    return false;
                }
                let cryo = self.enemies[e].aura_dura(mod_key::CRYO);
                consumed = self.trigger_freeze(e, cryo, ae.info.durability, &contributors);
                self.reduce_mod(e, mod_key::CRYO, consumed);
            }
            Element::Cryo => {
                if self.enemies[e].aura_dura(mod_key::HYDRO) < ZERO_DUR {
                    return false;
                }
                let hydro = self.enemies[e].aura_dura(mod_key::HYDRO);
                let actor = ae.info.actor_index;
                consumed = self.trigger_freeze(e, hydro, ae.info.durability, &[actor]);
                self.reduce_mod(e, mod_key::HYDRO, consumed);
            }
            _ => return false,
        }
        ae.reacted = true;
        ae.info.durability -= consumed;
        if ae.info.durability < 0.0 { ae.info.durability = 0.0; }
        ae.trace_reactions.push("freeze".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, reaction_type::FREEZE, &abil, key, sf);
        self.emit(Event::Frozen { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        true
    }

    pub fn check_freeze(&mut self, e: usize) {
        if self.enemies[e].aura_dura(mod_key::FROZEN) <= ZERO_DUR {
            self.emit(Event::AuraDepleted { enemy: e, key: mod_key::FROZEN });
            let key = self.enemies[e].key;
            let mut ai = AttackInfo::new(0, "Freeze Broken", tag::NONE, Element::NoElement);
            ai.icd_tag = icd_tag::NONE;
            ai.source_is_sim = true;
            let pat = AttackPattern::single_target(key);
            self.queue_attack(ai, pat, -1, 0, Vec::new());
        }
    }

    pub fn poise_dmg_check(&mut self, e: usize, ae: &AttackEvent) {
        if self.enemies[e].aura_dura(mod_key::FROZEN) < ZERO_DUR {
            return;
        }
        if ae.info.strike_type != StrikeType::Blunt {
            return;
        }
        self.reduce_mod(e, mod_key::FROZEN, 0.15 * ae.info.poise_dmg);
        self.check_freeze(e);
    }

    pub fn shatter_check(&mut self, e: usize, ae: &mut AttackEvent) {
        self.react_ctx = (ae.info.attack_tag, ae.info.element);
        if self.enemies[e].aura_dura(mod_key::FROZEN) < ZERO_DUR {
            return;
        }
        if ae.info.strike_type != StrikeType::Blunt && ae.info.element != Element::Geo {
            return;
        }
        self.reduce_mod(e, mod_key::FROZEN, 200.0);
        self.check_freeze(e);
        self.emit(Event::Shatter { enemy: e, actor: ae.info.actor_index });
        ae.trace_reactions.push("shatter".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, "shatter", &abil, key, sf);
        if self.enemies[e].shatter_gcd == -1 || self.f >= self.enemies[e].shatter_gcd {
            self.enemies[e].shatter_gcd = self.f + 12;
            let (mut atk, flat, snap, mut terms) = self.reaction_attack(actor, "shatter", tag::SHATTER, icd_tag::SHATTER, icd_group::REACTION_A, Element::Physical, key);
            atk.flat_dmg = 3.0 * flat;
            terms.insert("reaction_coefficient".into(), serde_json::json!(3.0));
            terms.insert("reaction_flat".into(), serde_json::json!(atk.flat_dmg));
            atk.trace_transform = Some(terms);
            let pat = AttackPattern::single_target(key);
            self.queue_attack_with_snap(atk, snap, pat, 0, Vec::new());
        }
    }

    // ---- swirl ----
    fn calc_swirl_atk_durability(consumed: f64, src: f64) -> f64 {
        if consumed < src {
            1.25 * (0.5 * consumed - 1.0) + 25.0
        } else {
            1.25 * (src - 1.0) + 25.0
        }
    }

    fn queue_swirl(&mut self, e: usize, rt: &str, ele: Element, attack_tag: i32, icd_tag: u32, dur: f64, char_index: usize) {
        let key = self.enemies[e].key;
        let (mut ai, flat, snap, mut terms) = self.reaction_attack(char_index, rt, attack_tag, icd_tag, icd_group::REACTION_A, ele, key);
        ai.flat_dmg = 0.6 * flat;
        terms.insert("reaction_coefficient".into(), serde_json::json!(0.6));
        terms.insert("reaction_flat".into(), serde_json::json!(ai.flat_dmg));
        ai.trace_transform = Some(terms);
        let pat = AttackPattern::single_target(key);
        self.queue_attack_with_snap(ai.clone(), snap.clone(), pat, 1, Vec::new());
        if ele == Element::Hydro {
            ai.flat_dmg = 0.0;
            ai.trace_transform = None;
        }
        ai.durability = dur;
        ai.abil = format!("{rt} (aoe)");
        let pos = self.enemies[e].pos;
        let mut ap = AttackPattern::new_circle(pos, 5.0, default_direction(), 360.0);
        ap.ignored_keys = vec![key];
        self.queue_attack_with_snap(ai, snap, ap, 5, Vec::new());
    }

    fn try_swirl_electro(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR || self.enemies[e].aura_dura(mod_key::ELECTRO) < ZERO_DUR {
            return false;
        }
        let rd = self.reduce_element(e, Element::Electro, ae.info.durability, 0.5);
        let atk_dur = Self::calc_swirl_atk_durability(rd, ae.info.durability);
        ae.info.durability -= rd;
        ae.reacted = true;
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        ae.trace_reactions.push("swirl-electro".to_string());
        self.record_reaction(actor, "swirl-electro", &abil, key, sf);
        self.emit(Event::SwirlElectro { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        if self.enemies[e].swirl_electro_gcd == -1 || self.f >= self.enemies[e].swirl_electro_gcd {
            self.enemies[e].swirl_electro_gcd = self.f + 6;
            self.queue_swirl(e, "swirl-electro", Element::Electro, tag::SWIRL_ELECTRO, icd_tag::SWIRL_ELECTRO, atk_dur, actor);
        }
        if ae.info.durability > ZERO_DUR && self.enemies[e].aura_dura(mod_key::HYDRO) > ZERO_DUR {
            let _ = self.try_swirl_hydro(e, ae);
            self.check_ec(e);
        }
        true
    }

    fn try_swirl_hydro(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR || self.enemies[e].aura_dura(mod_key::HYDRO) < ZERO_DUR {
            return false;
        }
        let rd = self.reduce_element(e, Element::Hydro, ae.info.durability, 0.5);
        let atk_dur = Self::calc_swirl_atk_durability(rd, ae.info.durability);
        ae.info.durability -= rd;
        ae.reacted = true;
        ae.trace_reactions.push("swirl-hydro".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, "swirl-hydro", &abil, key, sf);
        if self.enemies[e].swirl_hydro_gcd == -1 || self.f >= self.enemies[e].swirl_hydro_gcd {
            self.enemies[e].swirl_hydro_gcd = self.f + 6;
            self.queue_swirl(e, "swirl-hydro", Element::Hydro, tag::SWIRL_HYDRO, icd_tag::SWIRL_HYDRO, atk_dur, actor);
        }
        true
    }

    fn try_swirl_cryo(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if let Some(r) = self.stellar_swirl_enabled(e, ae, mod_key::CRYO) {
            return r;
        }
        if ae.info.durability < ZERO_DUR || self.enemies[e].aura_dura(mod_key::CRYO) < ZERO_DUR {
            return false;
        }
        let rd = self.reduce_element(e, Element::Cryo, ae.info.durability, 0.5);
        let atk_dur = Self::calc_swirl_atk_durability(rd, ae.info.durability);
        ae.info.durability -= rd;
        ae.reacted = true;
        ae.trace_reactions.push("swirl-cryo".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, "swirl-cryo", &abil, key, sf);
        if self.enemies[e].swirl_cryo_gcd == -1 || self.f >= self.enemies[e].swirl_cryo_gcd {
            self.enemies[e].swirl_cryo_gcd = self.f + 6;
            self.queue_swirl(e, "swirl-cryo", Element::Cryo, tag::SWIRL_CRYO, icd_tag::SWIRL_CRYO, atk_dur, actor);
        }
        true
    }

    fn try_swirl_pyro(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR || self.enemies[e].aura_dura(mod_key::PYRO) < ZERO_DUR {
            return false;
        }
        let rd = self.reduce_element(e, Element::Pyro, ae.info.durability, 0.5);
        let atk_dur = Self::calc_swirl_atk_durability(rd, ae.info.durability);
        ae.info.durability -= rd;
        ae.reacted = true;
        self.burning_check(e);
        ae.trace_reactions.push("swirl-pyro".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, "swirl-pyro", &abil, key, sf);
        if self.enemies[e].swirl_pyro_gcd == -1 || self.f >= self.enemies[e].swirl_pyro_gcd {
            self.enemies[e].swirl_pyro_gcd = self.f + 6;
            self.queue_swirl(e, "swirl-pyro", Element::Pyro, tag::SWIRL_PYRO, icd_tag::SWIRL_PYRO, atk_dur, actor);
        }
        true
    }

    fn try_swirl_frozen(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if let Some(r) = self.stellar_swirl_enabled(e, ae, mod_key::FROZEN) {
            return r;
        }
        if ae.info.durability < ZERO_DUR || self.enemies[e].aura_dura(mod_key::FROZEN) < ZERO_DUR {
            return false;
        }
        let rd = self.reduce_element(e, Element::Frozen, ae.info.durability, 0.5);
        let atk_dur = Self::calc_swirl_atk_durability(rd, ae.info.durability);
        ae.info.durability -= rd;
        ae.reacted = true;
        ae.trace_reactions.push("swirl-cryo".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, "swirl-cryo", &abil, key, sf);
        if self.enemies[e].swirl_cryo_gcd == -1 || self.f >= self.enemies[e].swirl_cryo_gcd {
            self.enemies[e].swirl_cryo_gcd = self.f + 6;
            self.queue_swirl(e, "swirl-cryo", Element::Cryo, tag::SWIRL_CRYO, icd_tag::SWIRL_CRYO, atk_dur, actor);
        }
        self.check_freeze(e);
        true
    }

    // ---- catalyze ----
    fn calc_catalyze_dmg(&self, actor: usize, ae: &AttackInfo, em: f64) -> (f64, serde_json::Map<String, serde_json::Value>) {
        let lvl = self.chars[actor].level;
        let idx = (lvl - 1).clamp(0, 99) as usize;
        let base = REACTION_LVL_BASE[idx];
        let em_bonus = 5.0 * em / (1200.0 + em);
        let mut react_sources = serde_json::Map::new();
        let bonus = self.react_bonus_traced(actor, ae, Some(&mut react_sources));
        let damage = (1.0 + em_bonus + bonus) * base;
        let mut terms = serde_json::Map::new();
        terms.insert("reaction_kind".into(), serde_json::json!("catalyze"));
        terms.insert("reaction_level".into(), serde_json::json!(lvl));
        terms.insert("reaction_base".into(), serde_json::json!(base));
        terms.insert("reaction_em".into(), serde_json::json!(em));
        terms.insert("reaction_em_bonus".into(), serde_json::json!(em_bonus));
        terms.insert("reaction_bonus".into(), serde_json::json!(bonus));
        terms.insert("reaction_flat_mods".into(), serde_json::Value::Object(react_sources));
        (damage, terms)
    }

    fn try_aggravate(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        let _ = e;
        if ae.info.durability < ZERO_DUR || self.enemies[e].aura_dura(mod_key::QUICKEN) < ZERO_DUR {
            return false;
        }
        let actor = ae.info.actor_index;
        ae.trace_reactions.push("aggravate".to_string());
        let key = self.enemies[e].key;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, "aggravate", &abil, key, sf);
        self.emit(Event::Aggravate { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        // EM is read after the listeners ran, so it includes what they grant.
        let em = self.stat(actor, EM);
        ae.info.catalyzed = true;
        ae.info.catalyzed_type = "aggravate";
        let (dmg, mut terms) = self.calc_catalyze_dmg(actor, &ae.info.clone(), em);
        let flat = 1.15 * dmg;
        ae.info.flat_dmg += flat;
        terms.insert("reaction_coefficient".into(), serde_json::json!(1.15));
        terms.insert("reaction_flat".into(), serde_json::json!(flat));
        ae.info.trace_catalyze = Some(terms);
        true
    }

    fn try_spread(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR || self.enemies[e].aura_dura(mod_key::QUICKEN) < ZERO_DUR {
            return false;
        }
        let actor = ae.info.actor_index;
        ae.trace_reactions.push("spread".to_string());
        let key = self.enemies[e].key;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, "spread", &abil, key, sf);
        self.emit(Event::Spread { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        // EM is read after the listeners ran, so it includes what they grant.
        let em = self.stat(actor, EM);
        ae.info.catalyzed = true;
        ae.info.catalyzed_type = "spread";
        let (dmg, mut terms) = self.calc_catalyze_dmg(actor, &ae.info.clone(), em);
        let flat = 1.25 * dmg;
        ae.info.flat_dmg += flat;
        terms.insert("reaction_coefficient".into(), serde_json::json!(1.25));
        terms.insert("reaction_flat".into(), serde_json::json!(flat));
        ae.info.trace_catalyze = Some(terms);
        true
    }

    fn try_quicken(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        let consumed;
        match ae.info.element {
            Element::Dendro => {
                if self.enemies[e].aura_dura(mod_key::ELECTRO) < ZERO_DUR {
                    return false;
                }
                consumed = self.reduce_element(e, Element::Electro, ae.info.durability, 1.0);
            }
            Element::Electro => {
                if self.enemies[e].aura_dura(mod_key::DENDRO) < ZERO_DUR {
                    return false;
                }
                consumed = self.reduce_element(e, Element::Dendro, ae.info.durability, 1.0);
            }
            _ => return false,
        }
        ae.info.durability -= consumed;
        if ae.info.durability < 0.0 { ae.info.durability = 0.0; }
        ae.reacted = true;
        ae.trace_reactions.push("quicken".to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, reaction_type::QUICKEN, &abil, key, sf);
        self.emit(Event::Quicken { enemy: e, actor, abil, source_frame: sf });
        self.attach_quicken(e, consumed, actor);
        if self.enemies[e].aura_dura(mod_key::HYDRO) >= ZERO_DUR {
            let fnow = self.f;
            self.tasks.add(Box::new(move |sim: &mut Sim| sim.try_quicken_bloom(e, actor)), 0, fnow);
        }
        true
    }

    fn attach_quicken(&mut self, e: usize, dur: f64, src: usize) {
        self.attach_overlap_refresh_duration(e, mod_key::QUICKEN, dur, 12.0 * dur + 360.0, src);
    }

    fn try_quicken_bloom(&mut self, e: usize, actor: usize) {
        if self.enemies[e].aura_dura(mod_key::QUICKEN) < ZERO_DUR {
            return;
        }
        if self.enemies[e].aura_dura(mod_key::HYDRO) < ZERO_DUR {
            return;
        }
        let avail = self.enemies[e].aura_dura(mod_key::QUICKEN);
        let consumed = self.reduce_element(e, Element::Hydro, avail, 2.0);
        self.reduce_mod(e, mod_key::QUICKEN, consumed);
        let lunar = self.custom_flags.contains_key(LUNAR_BLOOM_ENABLE_KEY);
        if lunar {
            self.on_lunar_bloom();
        }
        self.add_bloom_gadget(e, actor);
        let key = self.enemies[e].key;
        if lunar {
            self.record_reaction(actor, reaction_type::LUNAR_BLOOM, "", key, self.f);
            self.emit(Event::LunarBloom { enemy: e, actor });
        } else {
            self.record_reaction(actor, "bloom", "", key, self.f);
            self.emit(Event::Bloom { enemy: e });
        }
    }

    // ---- bloom / dendro cores ----
    fn add_bloom_gadget(&mut self, e: usize, actor: usize) {
        let fnow = self.f;
        self.tasks.add(Box::new(move |sim: &mut Sim| {
            let (center, radius) = {
                let en = &sim.enemies[e];
                (en.pos, en.radius)
            };
            let r = radius + 0.5;
            let pos = sim.calc_random_point_from_center(center, r, r);
            let src = sim.f;
            // Ordinary cores last six seconds from spawn. Nilou can shorten
            // this duration when the DendroCore event creates a Bountiful Core.
            let duration = 6 * 60;
            let g = Gadget {
                key: 0,
                owner: actor,
                pos,
                radius: 2.0,
                direction: default_direction(),
                alive: true,
                duration,
                timer: 0,
                src,
                info: AttackInfo::new(actor, "dendro core", tag::NONE, Element::NoElement),
                snapshot: Snapshot::empty(),
                guoba_flame_range: 0.0,
                callbacks: Vec::new(),
                kind: 1,
                core_actor: actor,
                core_src: src,
                char_src: src,
                ele: Element::Dendro,
                earliest_pickup: 0,
                shield_hp: 0.0,
                shield_em_bonus: 0.0,
                on_hit: None,
                on_tick: None,
                typ: 0,
                think_interval: 0,
                since_last_think: 0,
                on_think: None,
                on_kill: None,
                on_expiry: None,
                stellar: None,
                bountiful: false,
                on_player_touch: None,
                proxy: None,
            };
            let gi = sim.add_gadget_indexed(g);
            sim.emit(Event::DendroCore { gadget: gi, actor });
            if sim.debug {
                let expiry = sim.f + sim.gadgets[gi].duration;
                let eidx = sim.log_new("element", actor as i32, "dendro core spawned");
                sim.log_w(eidx, "src", src);
                sim.log_w(eidx, "expiry", expiry);
            }
        }), 30, fnow);
    }

    pub fn calc_random_point_from_center(&mut self, center: Point, min_r: f64, max_r: f64) -> Point {
        loop {
            let px = -1.0 + self.rng.float64() * 2.0;
            let py = -1.0 + self.rng.float64() * 2.0;
            let p = Point::new(px, py);
            if p.mag_sq() <= 1.0 {
                let min_sq = min_r * min_r;
                let max_sq = max_r * max_r;
                let r = (min_sq + self.rng.float64() * (max_sq - min_sq)).sqrt();
                let p = if px == 0.0 && py == 0.0 { Point::new(0.0, 1.0) } else { p };
                let factor = r / p.magnitude();
                return p.mul(Point::new(factor, factor)).add(center);
            }
        }
    }

    fn try_bloom(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        let consumed;
        match ae.info.element {
            Element::Hydro => {
                let d = self.enemies[e].aura_dura(mod_key::DENDRO) > ZERO_DUR
                    || self.enemies[e].aura_dura(mod_key::QUICKEN) > ZERO_DUR
                    || self.enemies[e].aura_dura(mod_key::BURNING_FUEL) > ZERO_DUR;
                if !d {
                    return false;
                }
                let a = self.reduce_element(e, Element::Dendro, ae.info.durability, 0.5);
                let f = self.reduce_element(e, Element::Quicken, ae.info.durability, 0.5);
                consumed = a.max(f);
            }
            Element::Dendro => {
                if self.enemies[e].aura_dura(mod_key::HYDRO) < ZERO_DUR {
                    return false;
                }
                consumed = self.reduce_element(e, Element::Hydro, ae.info.durability, 2.0);
            }
            _ => return false,
        }
        ae.info.durability -= consumed;
        if ae.info.durability < 0.0 { ae.info.durability = 0.0; }
        ae.reacted = true;
        let lunar = self.custom_flags.contains_key(LUNAR_BLOOM_ENABLE_KEY);
        if lunar {
            self.on_lunar_bloom();
        }
        let rt = if lunar { reaction_type::LUNAR_BLOOM } else { "bloom" };
        ae.trace_reactions.push(rt.to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, rt, &abil, key, sf);
        self.add_bloom_gadget(e, actor);
        if lunar {
            self.emit(Event::LunarBloom { enemy: e, actor });
        } else {
            self.emit(Event::Bloom { enemy: e });
        }
        true
    }

    // ---- burning ----
    fn attach_burning_fuel(&mut self, e: usize, dur: f64, mult: f64, src: usize) {
        self.remove_mod(e, mod_key::BURNING_FUEL);
        self.set_aura_durability(e, mod_key::BURNING_FUEL, mult * dur, src);
        let mut decay = mult * dur / (6.0 * dur + 420.0);
        if decay < 10.0 / 60.0 {
            decay = 10.0 / 60.0;
        }
        self.enemies[e].decay_rate[mod_key::BURNING_FUEL] = decay;
    }

    fn attach_burning(&mut self, e: usize, src: usize) {
        self.remove_mod(e, mod_key::BURNING);
        self.set_aura_durability(e, mod_key::BURNING, 50.0, src);
    }

    fn calc_burning_dmg(&mut self, e: usize, ae: &AttackEvent) {
        let actor = ae.info.actor_index;
        let key = self.enemies[e].key;
        let mut atk = AttackInfo::new(actor, "burning", tag::BURNING_DAMAGE, Element::Pyro);
        atk.damage_src = key;
        atk.icd_tag = icd_tag::BURNING_DAMAGE;
        atk.icd_group = icd_group::BURNING;
        atk.strike_type = StrikeType::Default;
        atk.element = Element::Pyro;
        atk.durability = 25.0;
        atk.ignore_def_percent = 1.0;
        let lvl = self.chars[actor].level;
        let em = self.stat(actor, EM);
        let (flat, snap, mut terms) = self.reaction_dmg(lvl, actor, &atk, em);
        atk.flat_dmg = 0.25 * flat;
        terms.insert("reaction_coefficient".into(), serde_json::json!(0.25));
        terms.insert("reaction_flat".into(), serde_json::json!(atk.flat_dmg));
        atk.trace_transform = Some(terms);
        self.enemies[e].burning_atk = Some(atk);
        self.enemies[e].burning_snapshot = Some(snap);
    }

    fn next_burning_tick(&mut self, e: usize, src: i32, counter: i32) {
        if self.enemies[e].burning_tick_src != src {
            return;
        }
        if self.enemies[e].aura_dura(mod_key::BURNING_FUEL) < ZERO_DUR
            || self.enemies[e].aura_dura(mod_key::BURNING) < ZERO_DUR
        {
            return;
        }
        if counter != 9 {
            if let (Some(ai), Some(snap)) = (self.enemies[e].burning_atk.clone(), self.enemies[e].burning_snapshot.clone()) {
                let en = &self.enemies[e];
                let pat = AttackPattern::new_circle(en.pos, 1.0, default_direction(), 360.0);
                self.queue_attack_with_snap(ai.clone(), snap.clone(), pat.clone(), 0, Vec::new());
                let mut self_ai = ai;
                self_ai.abil.push_str(" (self damage)");
                let sp = AttackPattern { skip_player: false, skip_enemy: true, skip_gadget: true, ..pat };
                self.queue_attack_with_snap(self_ai, snap, sp, 0, Vec::new());
            }
        }
        let next_counter = counter + 1;
        self.queue_enemy_task(e, Box::new(move |sim: &mut Sim| sim.next_burning_tick(e, src, next_counter)), 15);
    }

    fn try_burning(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        let mut dendro_dur = self.enemies[e].aura_dura(mod_key::DENDRO);
        match ae.info.element {
            Element::Pyro => {
                if self.enemies[e].aura_dura(mod_key::DENDRO) < ZERO_DUR
                    && self.enemies[e].aura_dura(mod_key::QUICKEN) < ZERO_DUR
                {
                    return false;
                }
            }
            Element::Dendro => {
                if self.enemies[e].aura_dura(mod_key::PYRO) < ZERO_DUR
                    && self.enemies[e].aura_dura(mod_key::BURNING) < ZERO_DUR
                {
                    return false;
                }
                dendro_dur = dendro_dur.max(ae.info.durability * 0.8);
            }
            _ => return false,
        }
        if self.enemies[e].aura_dura(mod_key::BURNING_FUEL) < ZERO_DUR {
            let dur = dendro_dur.max(self.enemies[e].aura_dura(mod_key::QUICKEN));
            let actor = ae.info.actor_index;
            self.attach_burning_fuel(e, dur, 1.0, actor);
            self.attach_burning(e, actor);
            ae.trace_reactions.push("burning".to_string());
            let key = self.enemies[e].key;
            let abil = ae.info.abil.clone();
            let sf = ae.source_frame;
            self.record_reaction(actor, "burning", &abil, key, sf);
            self.emit(Event::Burning { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
            self.calc_burning_dmg(e, ae);
            if self.enemies[e].burning_tick_src == -1 {
                let src = self.f;
                self.enemies[e].burning_tick_src = src;
                if !self.enemies[e].proxy {
                    self.queue_enemy_task(e, Box::new(move |sim: &mut Sim| sim.next_burning_tick(e, src, 1)), 15);
                }
            }
            return true;
        }
        if ae.info.element == Element::Dendro {
            let d = ae.info.durability;
            let actor = ae.info.actor_index;
            self.attach_burning_fuel(e, d, 0.8, actor);
        }
        self.calc_burning_dmg(e, ae);
        false
    }

    pub fn burning_check(&mut self, e: usize) {
        if self.enemies[e].aura_dura(mod_key::BURNING) < ZERO_DUR
            && self.enemies[e].aura_dura(mod_key::BURNING_FUEL) > ZERO_DUR
        {
            self.enemies[e].burning_tick_src = -1;
            self.remove_mod(e, mod_key::BURNING_FUEL);
        }
    }

    // ---- crystallize ----
    fn try_crystallize_with_ele(&mut self, e: usize, ae: &mut AttackEvent, ele: Element, rt: &str) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        if self.enemies[e].crystallize_gcd != -1 && self.f < self.enemies[e].crystallize_gcd {
            return false;
        }
        self.enemies[e].crystallize_gcd = self.f + 60;
        let actor = ae.info.actor_index;
        let src_frame = self.f;
        self.add_crystallize_shard(e, actor, rt, ele, src_frame);
        let consumed = self.reduce_element(e, ele, ae.info.durability, 0.5);
        ae.info.durability -= consumed;
        if ae.info.durability < 0.0 { ae.info.durability = 0.0; }
        ae.reacted = true;
        ae.trace_reactions.push(rt.to_string());
        let key = self.enemies[e].key;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, rt, &abil, key, sf);
        match ele {
            Element::Hydro => self.emit(Event::CrystallizeHydro { enemy: e, actor }),
            Element::Pyro => self.emit(Event::CrystallizePyro { enemy: e, actor }),
            Element::Cryo | Element::Frozen => self.emit(Event::CrystallizeCryo { enemy: e, actor }),
            Element::Electro => self.emit(Event::CrystallizeElectro { enemy: e, actor }),
            _ => {}
        }
        if ele == Element::Electro && self.enemies[e].aura_dura(mod_key::HYDRO) > ZERO_DUR {
            self.check_ec(e);
        } else if ele == Element::Frozen {
            self.check_freeze(e);
        }
        true
    }

    fn try_crystallize_electro(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if self.enemies[e].aura_dura(mod_key::ELECTRO) > ZERO_DUR {
            return self.try_crystallize_with_ele(e, ae, Element::Electro, "crystallize-electro");
        }
        false
    }
    fn try_crystallize_hydro(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if self.custom_flags.contains_key(LUNAR_CRYSTALLIZE_ENABLE_KEY) {
            return self.try_add_lcr(e, ae);
        }
        if self.enemies[e].aura_dura(mod_key::HYDRO) > ZERO_DUR {
            return self.try_crystallize_with_ele(e, ae, Element::Hydro, "crystallize-hydro");
        }
        false
    }

    // ---- Lunar reactions (Lunar-Charged, Lunar-Crystallize) ----
    pub fn roll_lunar_extra_hit(&mut self, reaction: &str) -> bool {
        let mut chance = 0.0;
        for i in 0..self.chars.len() {
            if let Some(k) = &self.chars[i].kit {
                let c = k.lunar_extra_hit_chance(self, i, reaction);
                if c > 0.0 {
                    chance = c;
                    break;
                }
            }
        }
        if chance > 0.0 {
            self.rng.float64() < chance
        } else {
            false
        }
    }

    fn try_add_lc(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        if self.enemies[e].aura_dura(mod_key::FROZEN) > ZERO_DUR {
            return false;
        }
        match ae.info.element {
            Element::Hydro => {
                if self.enemies[e].aura_dura(mod_key::ELECTRO) < ZERO_DUR {
                    return false;
                }
                if !ae.reacted {
                    self.attach_or_refill_normal_ele(e, Element::Hydro, ae.info.durability, ae.info.actor_index);
                }
            }
            Element::Electro => {
                if self.enemies[e].aura_dura(mod_key::HYDRO) < ZERO_DUR {
                    return false;
                }
                if !ae.reacted {
                    self.attach_or_refill_normal_ele(e, Element::Electro, ae.info.durability, ae.info.actor_index);
                }
            }
            _ => return false,
        }
        ae.reacted = true;
        ae.trace_reactions.push(reaction_type::LUNAR_CHARGED.to_string());
        let key = self.enemies[e].key;
        let actor = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, reaction_type::LUNAR_CHARGED, &abil, key, sf);
        self.emit(Event::LunarCharged { enemy: e, enemy_key: key, actor, abil, source_frame: sf });
        self.enemies[e].lc_atk_owner = actor;

        if self.status_duration(LC_KEY) == 0 {
            let src = self.f;
            self.custom_flags.insert(LC_SRC_KEY.to_string(), src as f64);
            self.add_task(Box::new(move |sim: &mut Sim| sim.next_lc_tick(src)), 9);
        }
        self.status_add(LC_KEY, 330); // 5.5 * 60
        true
    }

    fn lc_contributors(&self, e: usize) -> [bool; 4] {
        let mut contrib = [false; 4];
        let n = self.chars.len().min(4);
        for i in 0..n {
            if self.enemies[e].dura[mod_key::HYDRO][i] > ZERO_DUR
                || self.enemies[e].dura[mod_key::ELECTRO][i] > ZERO_DUR
            {
                contrib[i] = true;
            }
        }
        contrib
    }

    fn do_lc_attack(&mut self, e: usize) {
        let trigger = self.enemies[e].lc_atk_owner;
        let contrib = self.lc_contributors(e);
        self.do_single_lc_attack(e, trigger, contrib, true);
        if self.roll_lunar_extra_hit(reaction_type::LUNAR_CHARGED) {
            self.add_task(
                Box::new(move |sim: &mut Sim| {
                    sim.do_single_lc_attack(e, trigger, contrib, false);
                }),
                36,
            );
        }
    }

    fn do_single_lc_attack(&mut self, e: usize, trigger: usize, contrib: [bool; 4], consume_aura: bool) {
        let key = self.enemies[e].key;
        let mut ai = AttackInfo::new(0, reaction_type::LUNAR_CHARGED, tag::REACTION_LUNAR_CHARGE, Element::Electro);
        ai.damage_src = key;
        ai.mult = 1.0;
        ai.ignore_def_percent = 1.0;
        let mut cbs: Vec<AttackCallback> = Vec::new();
        if consume_aura {
            cbs.push(std::rc::Rc::new(std::cell::RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                let existing = if sim.debug { Some(sim.active_aura_string(e)) } else { None };
                sim.reduce_mod(e, mod_key::ELECTRO, 10.0);
                sim.reduce_mod(e, mod_key::HYDRO, 10.0);
                if let Some(ex) = existing {
                    let after = sim.active_aura_string(e);
                    let eidx = sim.log_new("element", cb.actor_index as i32, "application");
                    sim.log_w(eidx, "attack_tag", cb.attack_tag);
                    sim.log_w(eidx, "applied_ele", reaction_type::LUNAR_CHARGED);
                    sim.log_w(eidx, "abil", cb.abil.clone());
                    sim.log_w(eidx, "target", key);
                    sim.log_w(eidx, "existing", ex);
                    sim.log_w(eidx, "after", after);
                }
            })));
        }
        let credit = self.enemies[e].lc_atk_owner;
        self.queue_special_reaction_attack(
            SpecialReaction { target: e, trigger, credit, contributors: contrib },
            ai,
            0,
            0,
            cbs,
        );
    }

    fn next_lc_tick(&mut self, src: i32) {
        if *self.custom_flags.get(LC_SRC_KEY).unwrap_or(&-1.0) != src as f64 {
            return;
        }
        if self.status_duration(LC_KEY) == 0 {
            return;
        }
        let pat = AttackPattern::new_circle(self.player_pos, 8.0, default_direction(), 360.0);
        let enemies = self.enemies_within_area(&pat);
        for e in enemies {
            if self.enemy_status_active(e, LC_ICD_KEY) {
                continue;
            }
            if self.enemies[e].aura_dura(mod_key::ELECTRO) <= ZERO_DUR
                || self.enemies[e].aura_dura(mod_key::HYDRO) <= ZERO_DUR
            {
                continue;
            }
            self.add_enemy_status(e, LC_ICD_KEY, 120, true);
            self.do_lc_attack(e);
        }
        self.add_task(Box::new(move |sim: &mut Sim| sim.next_lc_tick(src)), 6);
    }

    fn try_add_lcr(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if self.enemies[e].aura_dura(mod_key::HYDRO) <= ZERO_DUR {
            return false;
        }
        if ae.info.durability < ZERO_DUR {
            return false;
        }
        let cnt = (*self.custom_flags.get(LCR_COUNT_KEY).unwrap_or(&0.0) + 1.0).min(6.0);
        self.custom_flags.insert(LCR_COUNT_KEY.to_string(), cnt);
        let actor = ae.info.actor_index;
        self.custom_flags.insert(format!("{LCR_CONTRIBUTION_KEY}-{actor}"), 1.0);
        let n = self.chars.len().min(4);
        for i in 0..n {
            if self.enemies[e].dura[mod_key::HYDRO][i] > ZERO_DUR {
                self.custom_flags.insert(format!("{LCR_CONTRIBUTION_KEY}-{i}"), 1.0);
            }
        }
        let key = self.enemies[e].key;
        let abil = ae.info.abil.clone();
        let sf = ae.source_frame;
        self.record_reaction(actor, reaction_type::LUNAR_CRYSTALLIZE, &abil, key, sf);
        ae.trace_reactions.push(reaction_type::LUNAR_CRYSTALLIZE.to_string());
        self.emit(Event::LunarCrystallize { enemy: e, enemy_key: key, actor, abil, source_frame: sf });

        let player_pos = self.player_pos;
        let moondrifts_nearby = self
            .constructs_by_type(CONSTRUCT_LUNAR_CRYSTALLIZE)
            .iter()
            .filter(|c| player_pos.distance(c.pos) < 20.0)
            .count();
        let offsets = [
            Point::new(0.0, 1.0),
            Point::new(0.866, -0.5),
            Point::new(-0.866, -0.5),
        ];
        if moondrifts_nearby < 3 {
            let epos = self.enemies[e].pos;
            for i in 0..(3 - moondrifts_nearby) {
                let c = Construct {
                    kind: CONSTRUCT_LUNAR_CRYSTALLIZE,
                    pos: epos.add(offsets[i]),
                    dir: default_direction(),
                    expiry: self.f + LCR_DUR,
                    src: self.f,
                    limited: false,
                    on_destruct: None,
                };
                self.new_construct(c, false);
            }
        } else if cnt >= 3.0 && self.status_duration(MOONDRIFT_HARMONY_ICD_KEY) == 0 {
            self.custom_flags.insert(LCR_COUNT_KEY.to_string(), cnt - 3.0);
            self.emit(Event::MoondriftHarmony { enemy: e, actor });
            if self.debug {
                self.log_new("element", actor as i32, "Moondrift Harmony triggered");
            }
            self.status_add(MOONDRIFT_HARMONY_ICD_KEY, 13 + 12 + 12);
            self.do_lcr_attack(e, actor);
            let fnow = self.f;
            for c in self.constructs.iter_mut() {
                if c.kind == CONSTRUCT_LUNAR_CRYSTALLIZE && player_pos.distance(c.pos) <= 20.0 {
                    c.expiry = fnow + LCR_DUR;
                }
            }
        }

        let consumed = self.reduce_element(e, Element::Hydro, ae.info.durability, 0.5);
        ae.info.durability = (ae.info.durability - consumed).max(0.0);
        ae.reacted = true;
        true
    }

    fn do_lcr_attack(&mut self, e: usize, owner: usize) {
        let mut contrib = [false; 4];
        let n = self.chars.len().min(4);
        for i in 0..n {
            contrib[i] = *self.custom_flags.get(&format!("{LCR_CONTRIBUTION_KEY}-{i}")).unwrap_or(&0.0) == 1.0;
        }
        self.queue_lunar_crystallize(
            SpecialReaction { target: e, trigger: owner, credit: owner, contributors: contrib },
            &[13, 25, 37],
            LCR_TRAVEL,
        );
        for i in 0..n {
            self.custom_flags.insert(format!("{LCR_CONTRIBUTION_KEY}-{i}"), 0.0);
        }
    }

    pub fn queue_lunar_crystallize(&mut self, r: SpecialReaction, hitmarks: &[i32], travel: i32) {
        let key = self.enemies[r.target].key;
        let mut ai = AttackInfo::new(0, reaction_type::LUNAR_CRYSTALLIZE, tag::REACTION_LUNAR_CRYSTALLIZE, Element::Geo);
        ai.damage_src = key;
        ai.mult = 1.0;
        ai.ignore_def_percent = 1.0;
        for &delay in hitmarks {
            self.queue_special_reaction_attack(r, ai.clone(), delay, delay + travel, Vec::new());
            if self.roll_lunar_extra_hit(reaction_type::LUNAR_CRYSTALLIZE) {
                self.queue_special_reaction_attack(r, ai.clone(), delay, delay + travel, Vec::new());
            }
        }
    }
    fn try_crystallize_cryo(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if self.enemies[e].aura_dura(mod_key::CRYO) > ZERO_DUR {
            return self.try_crystallize_with_ele(e, ae, Element::Cryo, "crystallize-cryo");
        }
        false
    }
    fn try_crystallize_pyro(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if self.enemies[e].aura_dura(mod_key::PYRO) > ZERO_DUR || self.enemies[e].aura_dura(mod_key::BURNING) > ZERO_DUR {
            let reacted = self.try_crystallize_with_ele(e, ae, Element::Pyro, "crystallize-pyro");
            self.burning_check(e);
            return reacted;
        }
        false
    }
    fn try_crystallize_frozen(&mut self, e: usize, ae: &mut AttackEvent) -> bool {
        if self.enemies[e].aura_dura(mod_key::FROZEN) > ZERO_DUR {
            return self.try_crystallize_with_ele(e, ae, Element::Frozen, "crystallize-cryo");
        }
        false
    }

    fn add_crystallize_shard(&mut self, e: usize, actor: usize, rt: &str, ele: Element, src_frame: i32) {
        let rt = rt.to_string();
        let fnow = self.f;
        self.tasks.add(Box::new(move |sim: &mut Sim| {
            let mut ai = AttackInfo::new(actor, &rt, tag::NONE, Element::NoElement);
            ai.damage_src = sim.enemies[e].key;
            let snap = sim.make_snapshot(actor, &mut ai);
            let shield_em = snap.stats[EM];
            let spawn = sim.f;
            let earliest = spawn + 31;
            let expiry = spawn + 900;
            let ele_out = if ele == Element::Frozen { Element::Cryo } else { ele };
            let (center, radius) = {
                let en = &sim.enemies[e];
                (en.pos, en.radius)
            };
            let r = radius + 0.5;
            let pos = sim.calc_random_point_from_center(center, r, r);
            let g = Gadget {
                key: 0,
                owner: actor,
                pos,
                radius: 2.0,
                direction: default_direction(),
                alive: true,
                duration: 15 * 60,
                timer: 0,
                src: spawn,
                info: ai,
                snapshot: snap,
                guoba_flame_range: 0.0,
                callbacks: Vec::new(),
                kind: 2,
                core_actor: actor,
                core_src: src_frame,
                char_src: src_frame,
                ele: ele_out,
                earliest_pickup: earliest,
                on_hit: None,
                on_tick: None,
                shield_hp: SHIELD_BASE_HP[(sim.chars[actor].level - 1).clamp(0, 99) as usize],
                shield_em_bonus: (40.0 / 9.0) * (shield_em / (1400.0 + shield_em)),
                typ: 0,
                think_interval: 0,
                since_last_think: 0,
                on_think: None,
                on_kill: None,
                on_expiry: None,
                stellar: None,
                bountiful: false,
                on_player_touch: None,
                proxy: None,
            };
            sim.add_gadget(g);
            if sim.debug {
                let eidx = sim.log_new("element", actor as i32, format!("{} crystallize shard spawned", ele_out.name()));
                sim.log_w(eidx, "src", spawn);
                sim.log_w(eidx, "expiry", expiry);
                sim.log_w(eidx, "earliest_pickup", earliest);
            }
        }), 23, fnow);
    }
}

pub const SHIELD_BASE_HP: [f64; 104] = [
    91.1791, 98.707664, 106.23622, 113.76477, 121.29332, 128.82188, 136.35042, 143.87898,
    151.40752, 158.93608, 169.99149, 181.07625, 192.19037, 204.0482, 215.939, 227.86275,
    247.68594, 267.5421, 287.4312, 303.82642, 320.22522, 336.62762, 352.31927, 368.01093,
    383.70255, 394.43237, 405.18146, 415.94992, 426.73764, 437.5447, 450.6, 463.7003,
    476.84558, 491.1275, 502.55457, 514.0121, 531.4096, 549.9796, 568.5849, 584.9965,
    605.67035, 626.3862, 646.0523, 665.7556, 685.4961, 700.8394, 723.3331, 745.8653,
    768.4357, 786.79193, 809.5388, 832.32904, 855.16266, 878.0396, 899.4848, 919.362,
    946.0396, 974.7642, 1003.5786, 1030.077, 1056.635, 1085.2463, 1113.9244, 1149.2587,
    1178.0648, 1200.2238, 1227.6603, 1257.243, 1284.9174, 1314.7529, 1342.6652, 1372.7524,
    1396.321, 1427.3124, 1458.3745, 1482.3358, 1511.9109, 1541.5493, 1569.1537, 1596.8143,
    1622.4197, 1648.074, 1666.3761, 1684.6782, 1702.9803, 1726.1047, 1754.6715, 1785.8666,
    1817.1375, 1851.0603, 1885.0671, 1921.7493, 1958.5233, 2006.1941, 2041.569, 2054.4722,
    2065.975, 2174.7227, 2186.7683, 2198.814, 2205.506, 2212.198, 2218.8901, 2225.582,
];

