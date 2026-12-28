//! Gadgets, crystallize shards and the auras gadgets and the player can hold.

use super::*;

pub struct Gadget {
    pub key: i32,
    pub owner: usize,
    pub pos: Point,
    pub radius: f64,
    pub direction: Point,
    pub alive: bool,
    pub duration: i32,
    pub timer: i32,
    pub src: i32,
    pub info: AttackInfo,
    pub snapshot: Snapshot,
    pub guoba_flame_range: f64,
    pub callbacks: Vec<AttackCallback>,
    pub kind: i32, // 0 guoba, 1 dendro core, 2 crystallize shard
    pub core_actor: usize,
    pub core_src: i32,
    pub char_src: i32,
    pub ele: Element,
    pub earliest_pickup: i32,
    pub shield_hp: f64,
    pub shield_em_bonus: f64,
    pub on_hit: Option<Rc<RefCell<dyn FnMut(&mut Sim, usize, &mut AttackEvent)>>>,
    pub on_tick: Option<Rc<RefCell<dyn FnMut(&mut Sim, usize)>>>,
    /// Go `info.GadgetTyp`.
    pub typ: i32,
    /// Go `OnCollision` with the player: checked every frame before anything ticks.
    pub on_player_touch: Option<Box<dyn FnMut(&mut Sim, i32)>>,
    /// Go `ThinkInterval` / `OnThinkInterval`: the think counter repeats this often.
    pub think_interval: i32,
    pub since_last_think: i32,
    pub on_think: Option<Box<dyn FnMut(&mut Sim, i32)>>,
    /// Only called when the gadget is explicitly killed.
    pub on_kill: Option<Box<dyn FnOnce(&mut Sim, i32)>>,
    /// Only called when the gadget dies from expiry.
    pub on_expiry: Option<Box<dyn FnOnce(&mut Sim, i32)>>,
    /// Stellar reaction gadgets (Polestar Field, Stellar Vortex); see `stellar.rs`.
    pub stellar: Option<crate::stellar::StellarGadget>,
    /// Nilou A1 Bountiful Core (shorter fuse, larger AoE, no hyperbloom/burgeon).
    pub bountiful: bool,
    /// Index in `Sim::enemies` of the stand-in that holds this gadget's auras.
    pub proxy: Option<usize>,
}

impl Gadget {
    pub fn new(pos: Point, radius: f64, typ: i32) -> Self {
        Gadget {
            key: 0,
            owner: 0,
            pos,
            radius,
            direction: default_direction(),
            alive: true,
            duration: -1,
            timer: 0,
            src: 0,
            info: AttackInfo::new(0, "", tag::NONE, Element::NoElement),
            snapshot: Snapshot::empty(),
            guoba_flame_range: 0.0,
            callbacks: Vec::new(),
            kind: 0,
            core_actor: 0,
            core_src: 0,
            char_src: 0,
            ele: Element::NoElement,
            earliest_pickup: 0,
            shield_hp: 0.0,
            shield_em_bonus: 0.0,
            on_hit: None,
            on_tick: None,
            typ,
            on_player_touch: None,
            think_interval: 0,
            since_last_think: 0,
            on_think: None,
            on_kill: None,
            on_expiry: None,
            stellar: None,
            bountiful: false,
            proxy: None,
        }
    }
}

impl Sim {
    pub fn pick_up_shard(&mut self, g: usize) -> bool {
        if !self.gadgets[g].alive || self.gadgets[g].kind != 2 || self.f < self.gadgets[g].earliest_pickup {
            return false;
        }
        let ele = self.gadgets[g].ele;
        let hp = self.gadgets[g].shield_hp;
        let actor = self.gadgets[g].owner;
        self.gadgets[g].alive = false;
        self.add_typed_shield(Shield {
            key: "crystallize".into(),
            target: -1,
            owner: actor,
            typ: shield_type::CRYSTALLIZE,
            hp,
            expiry: self.f + 906,
            ele: if ele == Element::Frozen { Element::Cryo } else { ele },
            em_bonus: self.gadgets[g].shield_em_bonus,
        });
        self.emit(Event::CrystallizePickup { actor, element: ele });
        true
    }
    pub fn apply_self_infusion(&mut self, ele: Element, durability: f64, frames: i32) {
        let Some(key) = mod_key::from_element(ele) else { return; };
        let p = self.player_reactable();
        let have = self.enemies[p].aura_dura(key);
        let active = self.active;
        if have > ZERO_DUR {
            if have < durability {
                self.set_aura_durability(p, key, durability, active);
            }
            return;
        }
        self.set_aura_durability(p, key, durability, active);
        self.set_aura_decay_rate(p, key, durability / frames as f64);
    }
    fn add_reactable(&mut self, key: i32, pos: Point, radius: f64) -> usize {
        // Stand-ins of gadgets that are gone can be used again.
        let used: Vec<usize> =
            self.gadgets.iter().filter(|g| g.alive).filter_map(|g| g.proxy).chain(self.player_proxy).collect();
        let slot = (0..self.enemies.len()).find(|e| self.enemies[*e].proxy && !used.contains(e) && self.enemies[*e].live == 0);
        let mut en = enemy_from_config(&TargetConfig::default(), key).unwrap();
        en.proxy = true;
        en.alive = false;
        en.pos = pos;
        en.radius = radius;
        en.freeze_resist = 0.0;
        if let Some(e) = slot {
            self.enemies[e] = en;
            return e;
        }
        self.enemies.push(en);
        self.enemy_queues.push(TaskQueue::new());
        self.enemies.len() - 1
    }
    /// The stand-in for the player's auras, created on first use.
    /// Go `AuraCount` of the player.
    pub fn player_aura_count(&mut self) -> usize {
        let p = self.player_reactable();
        let e = &self.enemies[p];
        (0..e.dura.len()).filter(|k| e.aura_dura(*k) > ZERO_DUR).count()
    }
    pub fn player_reactable(&mut self) -> usize {
        if let Some(p) = self.player_proxy {
            return p;
        }
        let p = self.add_reactable(0, self.player_pos, self.player_radius);
        self.player_proxy = Some(p);
        p
    }
    /// The stand-in for a gadget's auras, created on first use.
    pub fn gadget_reactable(&mut self, g: usize) -> usize {
        if let Some(p) = self.gadgets[g].proxy {
            return p;
        }
        let (key, pos, radius) = (self.gadgets[g].key, self.gadgets[g].pos, self.gadgets[g].radius);
        let p = self.add_reactable(key, pos, radius);
        self.gadgets[g].proxy = Some(p);
        p
    }
    /// `react` for a stand-in.
    pub fn react_proxy(&mut self, p: usize, ae: &mut AttackEvent) {
        self.proxy_reacting = true;
        self.react(p, ae);
        self.proxy_reacting = false;
    }
    /// Go `Player.ReactWithSelf`.
    pub fn react_with_self(&mut self, ae: &mut AttackEvent) {
        let Some(p) = self.player_proxy else { return };
        if (0..mod_key::END).all(|k| self.enemies[p].aura_dura(k) <= ZERO_DUR) {
            return;
        }
        let existing = self.active_aura_string(p);
        let applied = ae.info.durability;
        self.react_proxy(p, ae);
        if self.debug {
            let after = self.active_aura_string(p);
            let i = self.log_new("element", ae.info.actor_index as i32, "self reaction occured");
            self.log_w(i, "attack_tag", ae.info.attack_tag);
            self.log_w(i, "applied_ele", ae.info.element.name());
            self.log_w(i, "dur", applied);
            self.log_w(i, "abil", ae.info.abil.clone());
            self.log_w(i, "target", 0);
            self.log_w(i, "existing", existing);
            self.log_w(i, "after", after);
        }
    }
    /// Elemental part of a hit on a gadget that can carry auras; only Cryo sticks to it.
    pub fn gadget_apply_element(&mut self, g: usize, ae: &mut AttackEvent, label: serde_json::Value) {
        self.gadget_apply_element_with(g, ae, label, |s, p, ae| s.react(p, ae));
    }
    /// The same with the gadget's own choice of reactions.
    pub fn gadget_apply_element_with(
        &mut self,
        g: usize,
        ae: &mut AttackEvent,
        label: serde_json::Value,
        react: impl FnOnce(&mut Sim, usize, &mut AttackEvent),
    ) {
        let p = self.gadget_reactable(g);
        self.proxy_reacting = true;
        self.poise_dmg_check(p, ae);
        self.shatter_check(p, ae);
        self.proxy_reacting = false;
        if ae.info.durability > 0.0 {
            ae.info.durability *= self.will_apply_ele(p, ae.info.icd_tag, ae.info.icd_group, ae.info.actor_index);
            if ae.info.durability > 0.0 && ae.info.element != Element::Physical {
                let existing = self.active_aura_string(p);
                let applied = ae.info.durability;
                self.proxy_reacting = true;
                react(self, p, ae);
                self.proxy_reacting = false;
                if ae.reacted {
                    self.log_gadget_application(p, ae, applied, existing, label.clone());
                }
            }
        }
        if ae.info.element != Element::Cryo || ae.info.durability < ZERO_DUR || ae.reacted {
            return;
        }
        let mut ae = ae.clone();
        self.add_task(
            Box::new(move |s: &mut Sim| {
                let existing = s.active_aura_string(p);
                let applied = ae.info.durability;
                s.proxy_reacting = true;
                s.attach_or_refill(p, &mut ae);
                s.proxy_reacting = false;
                s.log_gadget_application(p, &ae, applied, existing, label);
            }),
            0,
        );
    }
    fn log_gadget_application(&mut self, p: usize, ae: &AttackEvent, applied: f64, existing: serde_json::Value, label: serde_json::Value) {
        let i = self.logs.len();
        self.log_application(p, ae.info.actor_index, ae.info.attack_tag, ae.info.element, applied, &ae.info.abil, existing);
        if self.debug {
            self.log_write(i, "target", label);
        }
    }
    /// Go `AbsorbCheck`: the first element of `prio` found on something `pat` touches.
    pub fn absorb_check(&mut self, idx: usize, pat: &AttackPattern, prio: &[Element]) -> Option<Element> {
        for &ele in prio {
            for e in 0..self.enemies.len() {
                if self.attack_will_land_enemy(e, pat) && self.enemies[e].has_aura(ele) {
                    let i = self.log_new("element", idx as i32, format!("infusion check (e) picked up {}", ele.name()));
                    self.log_w(i, "source", "enemy");
                    self.log_w(i, "key", self.enemies[e].key);
                    return Some(ele);
                }
            }
            for g in 0..self.gadgets.len() {
                let Some(p) = self.gadgets[g].proxy else { continue };
                if self.attack_will_land_gadget(g, pat) && self.enemies[p].has_aura(ele) {
                    let i = self.log_new("element", -1, format!("infusion check (g) picked up {}", ele.name()));
                    self.log_w(i, "source", "gadget");
                    self.log_w(i, "key", self.gadgets[g].key);
                    return Some(ele);
                }
            }
            if let Some(p) = self.player_proxy {
                if pat.hits_circle(self.player_pos, self.player_radius) && self.enemies[p].has_aura(ele) {
                    let i = self.log_new("element", -1, format!("infusion check (p) picked up {}", ele.name()));
                    self.log_w(i, "source", "player");
                    return Some(ele);
                }
            }
        }
        None
    }
    /// Pull the first crystallize shard within `radius` to the player at 0.4m per frame.
    pub fn attract_shard(&mut self, radius: f64) {
        let f = self.f;
        let found = self.gadgets.iter().filter(|g| g.alive && g.kind == 2).find_map(|g| {
            let distance = g.pos.distance(self.player_pos);
            let travel = (distance / 0.4).ceil() as i32;
            (distance <= radius && f + travel >= g.earliest_pickup).then_some((g.key, travel))
        });
        if let Some((key, travel)) = found {
            self.add_task(
                Box::new(move |sim| {
                    if let Some(g) = sim.gadget_index_by_key(key) {
                        sim.pick_up_shard(g);
                    }
                }),
                travel,
            );
        }
    }
    pub fn add_gadget(&mut self, mut g: Gadget) -> i32 {
        // Only so many gadgets of a kind can exist: the oldest one gives way (Go `gadgetLimits`).
        let limit = match g.kind {
            1 => 5,
            2 => 3,
            5..=7 => 12,
            _ => match g.typ { 3 => 1, 7 => 2, 8 => 3, 11..=13 => 12, _ => 0 },
        };
        if limit > 0 {
            let same: Vec<usize> = (0..self.gadgets.len())
                .filter(|&i| {
                    let o = &self.gadgets[i];
                    o.alive && o.kind == g.kind && o.typ == g.typ
                })
                .collect();
            if same.len() >= limit {
                if let Some(&oldest) = same.iter().min_by_key(|&&i| self.gadgets[i].src) {
                    self.kill_gadget(oldest);
                }
            }
        }
        let key = self.next_target_key;
        self.next_target_key += 1;
        g.key = key;
        g.alive = true;
        self.gadgets.push(g);
        key
    }
    /// Index of a freshly added gadget (Go gadgets are addressed by key).
    pub fn add_gadget_indexed(&mut self, g: Gadget) -> usize {
        let idx = self.gadgets.len();
        self.add_gadget(g);
        idx
    }
    /// Go's gadget list still includes the gadget during OnKill, just as on expiry.
    pub fn kill_gadget(&mut self, g: usize) {
        if !self.gadgets[g].alive {
            return;
        }
        let key = self.gadgets[g].key;
        if let Some(cb) = self.gadgets[g].on_kill.take() {
            cb(self, key);
        } else if self.gadgets[g].kind == 1 {
            self.explode_core(g, "dendro core killed");
        }
        self.gadgets[g].alive = false;
    }
    pub fn gadget_index_by_key(&self, key: i32) -> Option<usize> {
        self.gadgets.iter().position(|g| g.key == key)
    }
}
