use axis_gcsl::attr::*;

use crate::combat::*;
use crate::events::*;
use crate::geometry::*;
use crate::sim::*;

type ReactionBonus = (f64, serde_json::Map<String, serde_json::Value>);

impl Sim {
    pub fn next_attack_sequence(&mut self) -> i32 {
        self.attack_sequence += 1;
        self.attack_sequence
    }

    pub fn make_snapshot(&mut self, idx: usize, ai: &mut AttackInfo) -> Snapshot {
        let orig_ele = ai.element;
        let snap_log = if self.debug {
            let evt = self.log_new("snapshot", idx as i32, ai.abil.clone());
            self.log_w(evt, "abil", ai.abil.clone());
            self.log_w(evt, "mult", ai.mult);
            self.log_w(evt, "ele", orig_ele.name());
            self.log_w(evt, "durability", ai.durability);
            self.log_w(evt, "icd_tag", ai.icd_tag);
            self.log_w(evt, "icd_group", ai.icd_group as i64);
            Some(evt)
        } else {
            None
        };
        let f = self.f;
        let base_stats = self.chars[idx].base_stats;
        let mut snap = Snapshot {
            stats: base_stats,
            char_lvl: self.chars[idx].level,
            source_frame: f,
            tracing: self.tracing,
            trace_bonuses: Vec::new(),
            logs: Vec::new(),
        };
        snap.trace_stats("base-stats", "base", &base_stats);
        // Evaluate active stat mods without holding a borrow across log writes.
        let results: Vec<(String, i32, Option<Stats>, bool, Option<usize>)> = {
            let mods = &self.chars[idx].mods;
            let mut out = Vec::new();
            for m in mods.iter() {
                if !m.active(f) {
                    continue;
                }
                if let ModKind::Stat { amount, .. } = &m.kind {
                    let vals = amount(self, idx);
                    out.push((m.key.clone(), m.exp(), vals, m.key == "engulfing-lightning", m.trace_owner));
                }
            }
            out
        };
        // Mirror Go SnapshotStats pruning expired StatMods in-place.
        self.chars[idx].mods.retain(|m| !matches!(m.kind, ModKind::Stat { .. }) || m.active(f));
        let mut debug_pairs: Vec<(String, serde_json::Value)> = Vec::new();
        for (key, exp, vals, is_engulf, owner) in results {
            if is_engulf && self.debug {
                let er = (self.non_extra_stat(idx, ER) - 1.0).max(0.0);
                let we = self.log_new("weapon", idx as i32, "engulfing lightning snapshot");
                self.log_w(we, "er", er);
            }
            let status: Vec<String> = match &vals {
                Some(st) => {
                    let mut v = vec!["status: added".to_string(), format!("expiry_frame: {exp}")];
                    v.extend(pretty_stats_slice(st));
                    v
                }
                None => vec!["status: rejected".to_string(), "reason: conditions not met".to_string()],
            };
            debug_pairs.push((key.clone(), serde_json::json!(status)));
            if let Some(st) = &vals {
                snap.trace_stats_owned(&key, "snapshot", owner, st);
                for k in 0..STAT_COUNT {
                    snap.stats[k] += st[k];
                }
            }
        }
        let mut infused = None;
        if !ai.ignore_infusion {
            if let Some(inf) = &self.infusions[idx] {
                let active = inf.expiry == -1.0 || inf.expiry > self.f as f64;
                if active && inf.tags.contains(&ai.attack_tag) {
                    ai.element = inf.ele;
                    infused = Some(inf.ele.name());
                }
            }
        }
        if let Some(evt) = snap_log {
            for (k, v) in &debug_pairs {
                self.log_write(evt, k, v.clone());
            }
            self.log_w(evt, "final_stats", serde_json::json!(pretty_stats_slice(&snap.stats)));
            if let Some(inf) = infused {
                self.log_w(evt, "infused_ele", inf);
            }
        }
        snap.logs = debug_pairs;
        if let Some(f) = &self.chars[idx].on_snapshot {
            f(self, ai, &mut snap);
        }
        snap
    }

    pub fn generate_snapshot(&mut self, ae: &mut AttackEvent) {
        let idx = ae.info.actor_index;
        let snap = self.make_snapshot(idx, &mut ae.info);
        ae.snapshot = snap;
    }

    pub fn queue_attack(
        &mut self,
        a: AttackInfo,
        p: AttackPattern,
        snapshot_delay: i32,
        dmg_delay: i32,
        callbacks: Vec<AttackCallback>,
    ) {
        let ae = AttackEvent {
            info: a,
            pattern: p,
            snapshot: Snapshot::empty(),
            source_frame: self.f,
            callbacks,
            reacted: false,
            trace_reactions: Vec::new(),
            attack_sequence: 0,
            attack_id: 0,
            special_reaction: None,
        };
        match snapshot_delay {
            d if d < 0 => self.queue_dmg(ae, dmg_delay),
            0 => {
                let mut ae = ae;
                self.generate_snapshot(&mut ae);
                self.queue_dmg(ae, dmg_delay);
            }
            _ => {
                let mut ae = ae;
                let rem = dmg_delay - snapshot_delay;
                self.add_task(
                    Box::new(move |sim: &mut Sim| {
                        sim.generate_snapshot(&mut ae);
                        sim.queue_dmg(ae, rem);
                    }),
                    snapshot_delay,
                );
            }
        }
    }

    pub fn queue_attack_with_snap(
        &mut self,
        a: AttackInfo,
        s: Snapshot,
        p: AttackPattern,
        dmg_delay: i32,
        callbacks: Vec<AttackCallback>,
    ) {
        let source_frame = self.f;
        self.queue_attack_with_snap_source(a, s, p, dmg_delay, callbacks, source_frame);
    }

    pub fn queue_attack_with_snap_source(
        &mut self,
        a: AttackInfo,
        s: Snapshot,
        p: AttackPattern,
        dmg_delay: i32,
        callbacks: Vec<AttackCallback>,
        source_frame: i32,
    ) {
        let ae = AttackEvent {
            info: a,
            pattern: p,
            snapshot: s,
            source_frame,
            callbacks,
            reacted: false,
            trace_reactions: Vec::new(),
            attack_sequence: 0,
            attack_id: 0,
            special_reaction: None,
        };
        self.queue_dmg(ae, dmg_delay);
    }

    pub fn queue_dmg(&mut self, ae: AttackEvent, delay: i32) {
        if delay == 0 {
            self.apply_attack(ae);
        } else {
            self.add_task(Box::new(move |sim: &mut Sim| sim.apply_attack(ae)), delay);
        }
    }

    pub fn player_handle_attack(&mut self, ae: &AttackEvent) {
        self.emit(Event::PlayerHit {
            target: self.active,
            actor: ae.info.actor_index,
            attack_tag: ae.info.attack_tag,
            element: ae.info.element,
            abil: ae.info.abil.clone(),
            source_frame: ae.source_frame,
        });
        let info = &ae.info;
        let st = info.element.dmg_stat();
        let ele_per = if st != NO_STAT { ae.snapshot.stats[st] } else { 0.0 };
        let dmg_bonus = ele_per + ae.snapshot.stats[DMG_P];
        let a = if info.use_hp {
            stats_max_hp(&ae.snapshot.stats)
        } else if info.use_def {
            stats_total_def(&ae.snapshot.stats)
        } else if info.use_em {
            ae.snapshot.stats[EM]
        } else {
            stats_total_atk(&ae.snapshot.stats)
        };
        let base = info.mult * a + info.flat_dmg;
        let mut damage = base * (1.0 + dmg_bonus);
        let mut cr = ae.snapshot.stats[CR];
        if cr < 0.0 { cr = 0.0; }
        if cr > 1.0 { cr = 1.0; }
        let active = self.active;
        let def_ign = info.ignore_def_percent.min(1.0);
        let def = self.char_total_def(active) * (1.0 - def_ign);
        let snap_lvl = ae.snapshot.char_lvl as f64;
        let defmod = 1.0 - def / (def + 5.0 * snap_lvl + 500.0);
        damage *= defmod;
        let precrit = damage;
        let is_crit = if info.hit_weak_point {
            true
        } else {
            self.rng.float64() <= cr
        };
        if is_crit {
            damage *= 1.0 + ae.snapshot.stats[CD];
        }
        let preamp = damage;
        let em = ae.snapshot.stats[EM];
        let em_bonus = (2.78 * em) / (1400.0 + em);
        let mut react_bonus = 0.0;
        if info.amped {
            react_bonus = self.react_bonus(info.actor_index, info);
            damage *= info.amp_mult * (1.0 + em_bonus + react_bonus);
        }
        let amp_total = info.amp_mult * (1.0 + em_bonus + react_bonus);
        let grp_mult = if info.source_is_sim {
            1.0
        } else {
            self.player_damage_mult(info.icd_tag, info.icd_group, info.actor_index)
        };
        damage *= grp_mult;
        let damage_pre_shield = damage;
        let damage_after = self.shields_on_damage(active, damage, info.element);
        if self.debug {
            let evt = self.log_new("damage", info.actor_index as i32, info.abil.clone());
            self.log_w(evt, "target", 0);
            self.log_w(evt, "attack-tag", info.attack_tag);
            self.log_w(evt, "ele", info.element.name());
            self.log_w(evt, "damage_pre_shield", damage_pre_shield);
            self.log_w(evt, "damage", damage_after);
            self.log_w(evt, "crit", is_crit);
            self.log_w(evt, "amp", "");
            self.log_w(evt, "cata", "");
            self.log_w(evt, "abil", info.abil.clone());
            self.log_w(evt, "source_frame", ae.source_frame);
            if !info.source_is_sim {
                self.log_w(evt, "pre_damage_mods", serde_json::Value::Null);
            }
            for (k, v) in &ae.snapshot.logs {
                self.log_write(evt, k, v.clone());
            }
            let calc = self.log_new("calc", info.actor_index as i32, info.abil.clone());
            let cd = ae.snapshot.stats[CD];
            let avg = (1.0 - cr) * precrit + cr * precrit * (1.0 + cd);
            self.log_w(calc, "src_frame", ae.source_frame);
            self.log_w(calc, "damage_grp_mult", grp_mult);
            self.log_w(calc, "damage", damage_after);
            self.log_w(calc, "abil", info.abil.clone());
            self.log_w(calc, "talent", info.mult);
            self.log_w(calc, "base_atk", ae.snapshot.stats[BASE_ATK]);
            self.log_w(calc, "flat_atk", ae.snapshot.stats[ATK]);
            self.log_w(calc, "atk_per", ae.snapshot.stats[ATKP]);
            self.log_w(calc, "use_def", info.use_def);
            self.log_w(calc, "base_def", ae.snapshot.stats[BASE_DEF]);
            self.log_w(calc, "flat_def", ae.snapshot.stats[DEF]);
            self.log_w(calc, "def_per", ae.snapshot.stats[DEFP]);
            self.log_w(calc, "base_hp", ae.snapshot.stats[BASE_HP]);
            self.log_w(calc, "flat_hp", ae.snapshot.stats[HP]);
            self.log_w(calc, "hp_per", ae.snapshot.stats[HPP]);
            self.log_w(calc, "use_hp", info.use_hp);
            self.log_w(calc, "use_em", info.use_em);
            self.log_w(calc, "em", em);
            self.log_w(calc, "catalyzed", info.catalyzed);
            self.log_w(calc, "flat_dmg", info.flat_dmg);
            self.log_w(calc, "total_atk_def", a);
            self.log_w(calc, "base_dmg", base);
            self.log_w(calc, "ele", st);
            self.log_w(calc, "ele_per", ele_per);
            self.log_w(calc, "bonus_dmg", dmg_bonus);
            self.log_w(calc, "ignore_def", def_ign);
            self.log_w(calc, "def_adj", 0.0);
            self.log_w(calc, "target_lvl", self.chars[active].level);
            self.log_w(calc, "char_lvl", ae.snapshot.char_lvl);
            self.log_w(calc, "def_mod", defmod);
            self.log_w(calc, "res", 0.0);
            self.log_w(calc, "res_mod", 1.0);
            self.log_w(calc, "cr", cr);
            self.log_w(calc, "cd", cd);
            self.log_w(calc, "pre_crit_dmg", precrit);
            self.log_w(calc, "dmg_if_crit", precrit * (1.0 + cd));
            self.log_w(calc, "avg_crit_dmg", avg);
            self.log_w(calc, "is_crit", is_crit);
            self.log_w(calc, "pre_amp_dmg", preamp);
            self.log_w(calc, "reaction_type", info.amp_type);
            self.log_w(calc, "melt_vape", info.amped);
            self.log_w(calc, "react_mult", info.amp_mult);
            self.log_w(calc, "em_bonus", em_bonus);
            self.log_w(calc, "react_bonus", react_bonus);
            self.log_w(calc, "amp_mult_total", amp_total);
            self.log_w(calc, "react_base_dmg_bonus", info.base_dmg_bonus);
            self.log_w(calc, "pre_crit_dmg_react", precrit * amp_total);
            self.log_w(calc, "dmg_if_crit_react", precrit * (1.0 + cd) * amp_total);
            self.log_w(calc, "avg_crit_dmg_react", avg * amp_total);
            self.log_w(calc, "target", 0);
        }
        if damage_after > 0.0 {
            self.drain_hp_from(active, &info.abil, damage_after, true);
        }
    }

    pub fn attack_will_land_enemy(&self, e: usize, p: &AttackPattern) -> bool {
        let en = &self.enemies[e];
        if !en.alive {
            return false;
        }
        if p.ignored_keys.contains(&en.key) {
            return false;
        }
        let target = Circle::new(en.pos, en.radius, default_direction(), 360.0);
        match &p.shape {
            Shape::Circle(c) => target.intersect_circle(c),
            Shape::Rectangle(r) => r.intersect_circle(&target),
            Shape::SingleTarget(k) => *k == en.key,
        }
    }
    pub fn attack_will_land_gadget(&self, g: usize, p: &AttackPattern) -> bool {
        let gd = &self.gadgets[g];
        if !gd.alive {
            return false;
        }
        if p.ignored_keys.contains(&gd.key) {
            return false;
        }
        let target = Circle::new(gd.pos, gd.radius, default_direction(), 360.0);
        match &p.shape {
            Shape::Circle(c) => target.intersect_circle(c),
            Shape::Rectangle(r) => r.intersect_circle(&target),
            Shape::SingleTarget(k) => *k == gd.key,
        }
    }

    pub fn apply_attack(&mut self, mut ae: AttackEvent) {
        self.emit(Event::ApplyAttack {
            actor: ae.info.actor_index,
            attack_tag: ae.info.attack_tag,
            durability: ae.info.durability,
            // Raiden's shockwaves are burst damage.
            plunge: ae.info.attack_tag == tag::PLUNGE
                || ae.info.abil.contains("Low Plunge")
                || ae.info.abil.contains("High Plunge"),
        });
        if ae.attack_sequence == 0 {
            ae.attack_sequence = self.next_attack_sequence();
        }
        if ae.info.flat_dmg != 0.0
            && ae.info.trace_flat.is_empty()
            && (!tag::is_reaction(ae.info.attack_tag) || tag::is_direct(ae.info.attack_tag))
        {
            let mut src = TraceSource::base("skill-flat", "skill", ae.info.flat_dmg);
            src.source = Some(ae.info.actor_index);
            ae.info.trace_flat.push(src);
        }
        self.emit_apply_attack(0, &mut ae);
        let pattern = ae.pattern.clone();
        let mut total = 0.0;
        let mut landed = false;
        if !pattern.skip_player && pattern.hits_circle(self.player_pos, self.player_radius) {
            let self_ae = ae.clone();
            self.player_handle_attack(&self_ae);
        }
        if !pattern.skip_enemy {
            for e in 0..self.enemies.len() {
                if !self.attack_will_land_enemy(e, &pattern) {
                    continue;
                }
                let mut cpy = ae.clone();
                let dmg = self.enemy_handle_attack(e, &mut cpy);
                total += dmg;
                landed = true;
            }
        }
        if !pattern.skip_gadget {
            for g in 0..self.gadgets.len() {
                if !self.attack_will_land_gadget(g, &pattern) {
                    continue;
                }
                let mut cpy = ae.clone();
                self.gadget_handle_attack(g, &mut cpy);
            }
        }
        if self.flags.enable_hitlag && landed && !ae.info.is_deployable {
            let mut dur = ae.info.hitlag_halt_frames;
            if self.flags.def_halt && ae.info.can_be_defense_halted {
                dur += 3.6;
            }
            if dur > 0.0 {
                self.apply_hitlag_char(ae.info.actor_index, ae.info.hitlag_factor, dur);
            }
        }
        let _ = total;
    }

    fn gadget_handle_attack(&mut self, g: usize, atk: &mut AttackEvent) {
        if !self.gadgets[g].alive {
            return;
        }
        if let Some(handler) = self.gadgets[g].on_hit.clone() {
            (handler.borrow_mut())(self, g, atk);
            return;
        }
        if self.gadgets[g].kind != 1 || self.gadgets[g].bountiful {
            return;
        }
        if atk.info.durability < ZERO_DUR {
            return;
        }
        let actor = atk.info.actor_index;
        let core_pos = self.gadgets[g].pos;
        let core_char = self.gadgets[g].core_actor;
        let core_src = self.gadgets[g].core_src;
        // Count the core trigger even if delayed damage falls beyond the simulation or misses.
        let core_key = self.gadgets[g].key;
        match atk.info.element {
            Element::Electro => {
                self.log_reaction(actor, "hyperbloom", &atk.info.abil, core_key, atk.source_frame);
                let trigger_abil = atk.info.abil.clone();
                let trigger_sf = atk.source_frame;
                self.gadgets[g].alive = false;
                let (hb_enemy, hb_key) = match self.closest_enemy_within(core_pos, 15.0) {
                    Some(e) => (e, self.enemies[e].key),
                    None => (0, 0),
                };
                self.emit(Event::React { kind: "hyperbloom", enemy: None, actor, attack_tag: atk.info.attack_tag, element: atk.info.element });
                self.emit(Event::Hyperbloom {
                    enemy: hb_enemy,
                    enemy_key: hb_key,
                    actor,
                    abil: trigger_abil,
                    source_frame: trigger_sf,
                });
                if self.debug {
                    let eidx = self.log_new("element", actor as i32, "hyperbloom triggered");
                    self.log_w(eidx, "dendro_core_char", core_char as i64);
                    self.log_w(eidx, "dendro_core_src", core_src);
                }
                let fnow = self.f;
                self.tasks.add(Box::new(move |sim: &mut Sim| {
                    if let Some(e) = sim.closest_enemy_within(core_pos, 15.0) {
                        let key = sim.enemies[e].key;
                        let mut ai = AttackInfo::new(actor, "hyperbloom", tag::HYPERBLOOM, Element::Dendro);
                        ai.damage_src = key;
                        ai.icd_tag = icd_tag::HYPERBLOOM_DAMAGE;
                        ai.icd_group = icd_group::REACTION_A;
                        ai.ignore_def_percent = 1.0;
                        let lvl = sim.chars[actor].level;
                        let em = sim.stat(actor, EM);
                        let (flat, snap, mut terms) = sim.reaction_dmg(lvl, actor, &ai, em);
                        ai.flat_dmg = 3.0 * flat;
                        terms.insert("reaction_coefficient".into(), serde_json::json!(3.0));
                        terms.insert("reaction_flat".into(), serde_json::json!(ai.flat_dmg));
                        ai.trace_transform = Some(terms);
                        sim.emit_reaction(actor, "hyperbloom", key);
                        let pos = sim.enemies[e].pos;
                        let pat = AttackPattern::new_circle(pos, 1.0, default_direction(), 360.0);
                        sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat.clone(), 0, Vec::new());
                        let mut self_ai = ai;
                        self_ai.abil.push_str(" (self damage)");
                        self_ai.flat_dmg *= 0.02;
                        let sp = AttackPattern { skip_player: false, skip_enemy: true, skip_gadget: true, ..pat };
                        sim.queue_attack_with_snap(self_ai, snap, sp, 0, Vec::new());
                    }
                }), 60, fnow);
            }
            Element::Pyro => {
                self.log_reaction(actor, "burgeon", &atk.info.abil, core_key, atk.source_frame);
                self.gadgets[g].alive = false;
                self.emit(Event::React { kind: "burgeon", enemy: None, actor, attack_tag: atk.info.attack_tag, element: atk.info.element });
                if self.debug {
                    let eidx = self.log_new("element", actor as i32, "burgeon triggered");
                    self.log_w(eidx, "dendro_core_char", core_char as i64);
                    self.log_w(eidx, "dendro_core_src", core_src);
                }
                let fnow = self.f;
                self.tasks.add(Box::new(move |sim: &mut Sim| {
                    let mut ai = AttackInfo::new(actor, "burgeon", tag::BURGEON, Element::Dendro);
                    ai.icd_tag = icd_tag::BURGEON_DAMAGE;
                    ai.icd_group = icd_group::REACTION_A;
                    ai.ignore_def_percent = 1.0;
                    let lvl = sim.chars[actor].level;
                    let em = sim.stat(actor, EM);
                    let (flat, snap, mut terms) = sim.reaction_dmg(lvl, actor, &ai, em);
                    ai.flat_dmg = 3.0 * flat;
                    terms.insert("reaction_coefficient".into(), serde_json::json!(3.0));
                    terms.insert("reaction_flat".into(), serde_json::json!(ai.flat_dmg));
                    ai.trace_transform = Some(terms);
                    sim.emit_reaction(actor, "burgeon", 0);
                    let pat = AttackPattern::new_circle(core_pos, 5.0, default_direction(), 360.0);
                    sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat.clone(), 0, Vec::new());
                    let mut self_ai = ai;
                    self_ai.abil.push_str(" (self damage)");
                    self_ai.flat_dmg *= 0.02;
                    let sp = AttackPattern { skip_player: false, skip_enemy: true, skip_gadget: true, ..pat };
                    sim.queue_attack_with_snap(self_ai, snap, sp, 0, Vec::new());
                }), 1, fnow);
            }
            _ => {}
        }
    }

    pub fn closest_enemy_within(&self, pos: Point, radius: f64) -> Option<usize> {
        let mut best: Option<usize> = None;
        let mut best_d = f64::INFINITY;
        for (i, en) in self.enemies.iter().enumerate() {
            if !en.alive {
                continue;
            }
            let d = pos.distance(en.pos);
            if d <= radius + en.radius && d < best_d {
                best_d = d;
                best = Some(i);
            }
        }
        best
    }

    /// Attack modifiers only read the simulation; one that has to change it does so through this.
    pub fn after_mods(&self, f: impl FnOnce(&mut Sim) + 'static) {
        self.after_mods.borrow_mut().push(Box::new(f));
    }

    pub fn apply_attack_mods(&mut self, actor: usize, ae: &mut AttackEvent, enemy_key: i32, enemy_is_enemy: bool) -> Vec<serde_json::Value> {
        let mut debug = Vec::new();
        if tag::is_reaction(ae.info.attack_tag) && !tag::is_direct(ae.info.attack_tag) {
            return debug;
        }
        ae.info.snapshot_frame = ae.snapshot.source_frame;
        let active: Vec<(String, i32, Option<Stats>, Option<usize>)> = {
            let mods = &self.chars[actor].mods;
            let mut out = Vec::new();
            for m in mods.iter() {
                if let ModKind::Attack(f) = &m.kind {
                    if m.active(self.f) {
                        out.push((m.key.clone(), m.exp(), f(self, actor, &ae.info, enemy_key, enemy_is_enemy), m.trace_owner));
                    }
                }
            }
            out
        };
        // Expired ones go, so that one added again later moves to the end.
        let now = self.f;
        self.chars[actor].mods.retain(|m| !matches!(m.kind, ModKind::Attack(_)) || m.active(now));
        for f in self.after_mods.take() {
            f(self);
        }
        for (key, exp, vals, owner) in active {
            // The one attack mod that adds flat damage instead of stats.
            if key == "xilonen-c6" && matches!(ae.info.attack_tag, tag::NORMAL | tag::PLUNGE) && ae.info.is_nightsoul() {
                let actor = ae.info.actor_index;
                let def = self.char_total_def(actor);
                ae.info.flat_dmg += ae.info.trace_scale(self.tracing, &key, "attack", actor, "def", def, 3.0, None);
            }
            let status = match &vals {
                Some(st) => {
                    let mut v = vec!["status: added".to_string(), format!("expiry_frame: {exp}")];
                    v.extend(pretty_stats_slice(st));
                    v
                }
                None => vec!["status: rejected".to_string(), "reason: conditions not met".to_string()],
            };
            debug.push(serde_json::json!(key));
            debug.push(serde_json::json!(status));
            if let Some(st) = vals {
                let before_cr = ae.snapshot.stats[CR];
                let before_cd = ae.snapshot.stats[CD];
                let before_dmg = ae.snapshot.stats[DMG_P];
                let st_ele = ae.info.element.dmg_stat();
                let before_ele = if st_ele != NO_STAT { ae.snapshot.stats[st_ele] } else { 0.0 };
                for k in 0..STAT_COUNT {
                    ae.snapshot.stats[k] += st[k];
                }
                if ae.snapshot.tracing {
                    let add = |list: &mut Vec<TraceSource>, column: usize, amount: f64| {
                        if amount.abs() > 1e-12 {
                            let mut src = TraceSource::base(&key, "attack", amount);
                            src.column = column;
                            src.source = owner;
                            if key == "mavuika-a4-buff" && column == DMG_P {
                                if let Some(mav) = owner {
                                    src.stacks = self.var(mav, "mav_burst_stacks");
                                    src.rate = 0.002;
                                    src.extra = if self.chars[mav].cons >= 4 { 0.1 } else { 0.0 };
                                    src.factor = self.ivar(mav, "mav_a4_stacks") as f64 / 20.0;
                                }
                            } else if key == "starcallerswatch-buff" && column == DMG_P {
                                if let Some(holder) = owner {
                                    src.stacks = self.chars[holder].weapon_refine as f64;
                                    src.rate = 0.07;
                                    src.extra = 0.21;
                                    src.factor = 1.0;
                                }
                            }
                            list.push(src);
                        }
                    };
                    add(&mut ae.snapshot.trace_bonuses, CR, ae.snapshot.stats[CR] - before_cr);
                    add(&mut ae.snapshot.trace_bonuses, CD, ae.snapshot.stats[CD] - before_cd);
                    add(&mut ae.snapshot.trace_bonuses, DMG_P, ae.snapshot.stats[DMG_P] - before_dmg);
                    if st_ele != NO_STAT {
                        add(&mut ae.snapshot.trace_bonuses, st_ele, ae.snapshot.stats[st_ele] - before_ele);
                    }
                }
            }
        }
        debug
    }

    fn write_trace_sources(&mut self, log_idx: usize, ae: &AttackEvent, st: usize) {
        if log_idx == crate::log::NO_LOG {
            return;
        }
        if !ae.info.trace_flat.is_empty() {
            let v: Vec<_> = ae.info.trace_flat.iter().map(|s| s.to_value()).collect();
            self.log_w(log_idx, "flat_sources", serde_json::json!(v));
        }
        if !ae.info.trace_elevation.is_empty() {
            let v: Vec<_> = ae.info.trace_elevation.iter().map(|s| s.to_value()).collect();
            self.log_w(log_idx, "elevation_sources", serde_json::json!(v));
        }
        let mut cr = Vec::new();
        let mut cd = Vec::new();
        let mut dmg = Vec::new();
        let mut ele = Vec::new();
        for row in &ae.snapshot.trace_bonuses {
            if row.column == CR {
                cr.push(row.to_value());
            } else if row.column == CD {
                cd.push(row.to_value());
            } else if !tag::is_reaction(ae.info.attack_tag) && row.column == DMG_P {
                dmg.push(row.to_value());
            } else if !tag::is_reaction(ae.info.attack_tag) && st != NO_STAT && row.column == st {
                ele.push(row.to_value());
            }
        }
        if !cr.is_empty() {
            self.log_w(log_idx, "cr_sources", serde_json::json!(cr));
        }
        if !cd.is_empty() {
            self.log_w(log_idx, "cd_sources", serde_json::json!(cd));
        }
        if !dmg.is_empty() {
            self.log_w(log_idx, "dmg_sources", serde_json::json!(dmg));
        }
        if !ele.is_empty() {
            self.log_w(log_idx, "element_sources", serde_json::json!(ele));
        }
    }

    pub fn log_application(&mut self, e: usize, actor: usize, attack_tag: i32, ele: Element, applied: f64, abil: &str, existing: serde_json::Value) {
        if !self.debug {
            return;
        }
        let after = self.active_aura_string(e);
        let target = self.enemies[e].key;
        let eidx = self.log_new("element", actor as i32, "application");
        self.log_w(eidx, "attack_tag", attack_tag);
        self.log_w(eidx, "applied_ele", ele.name());
        self.log_w(eidx, "dur", applied);
        self.log_w(eidx, "abil", abil.to_string());
        self.log_w(eidx, "target", target);
        self.log_w(eidx, "existing", existing);
        self.log_w(eidx, "after", after);
    }

    fn enemy_handle_attack(&mut self, e: usize, ae: &mut AttackEvent) -> f64 {
        let grp_mult = if !ae.info.source_is_sim {
            self.group_tag_damage_mult(e, ae.info.icd_tag, ae.info.icd_group, ae.info.actor_index)
        } else {
            1.0
        };
        let actor = ae.info.actor_index;
        if grp_mult > 0.0 {
            let nightsoul = ae.info.is_nightsoul();
            self.emit(Event::EnemyHit {
                enemy: e,
                actor,
                attack_tag: ae.info.attack_tag,
                element: ae.info.element,
                strike_type: ae.info.strike_type,
                source_frame: ae.source_frame,
                nightsoul,
            });
            self.emit_enemy_hit_mut(e, ae);
            // Character-specific OnEnemyHit mutations (Raiden C2).
            let mut kit = self.chars[actor].kit.take();
            if let Some(k) = kit.as_mut() {
                k.on_enemy_hit(self, actor, &mut ae.info, e);
                k.on_enemy_hit_event(self, actor, ae, e);
            }
            self.chars[actor].kit = kit;
            let hooks = self.enemy_hit_hooks.clone();
            for hook in hooks {
                (hook.borrow_mut())(self, ae, e);
            }
            // Team-wide OnEnemyHit mutations (e.g. Citlali C1, Xilonen C4).
            let n = self.chars.len();
            for ci in 0..n {
                let mut kit = self.chars[ci].kit.take();
                if let Some(k) = kit.as_mut() {
                    k.on_team_enemy_hit(self, ci, actor, &mut ae.info, e);
                }
                self.chars[ci].kit = kit;
            }
            self.run_pre_dmg_hooks(ae, e);
        }
        // TraceInitialFlat: capture attack-owned flat damage before mods/listeners.
        if ae.info.flat_dmg != 0.0 && ae.info.trace_flat.is_empty()
            && (!tag::is_reaction(ae.info.attack_tag) || tag::is_direct(ae.info.attack_tag))
        {
            let mut src = TraceSource::base("skill-flat", "skill", ae.info.flat_dmg);
            src.source = Some(actor);
            ae.info.trace_flat.push(src);
        }
        let log_idx = if self.debug {
            let evt = self.log_new("damage", actor as i32, ae.info.abil.clone());
            self.log_w(evt, "target", self.enemies[e].key);
            self.log_w(evt, "attack-tag", ae.info.attack_tag);
            self.log_w(evt, "ele", ae.info.element.name());
            self.log_w(evt, "damage", 0.0);
            self.log_w(evt, "crit", false);
            self.log_w(evt, "amp", "");
            self.log_w(evt, "cata", "");
            self.log_w(evt, "abil", ae.info.abil.clone());
            self.log_w(evt, "source_frame", ae.source_frame);
            for (k, v) in &ae.snapshot.logs {
                self.log_write(evt, k, v.clone());
            }
            if self.tracing || ae.special_reaction.is_some() {
                self.log_w(evt, "attack_sequence", ae.attack_sequence);
                if let Some(r) = ae.special_reaction {
                    self.log_w(evt, "trigger", r.trigger as i64);
                    self.log_w(evt, "credit", r.credit as i64);
                }
            }
            if self.tracing {
                if ae.info.trace_spin_start > 0 {
                    self.log_w(evt, "combo", ae.info.trace_spin_start);
                }
                self.log_w(evt, "snapshot_frame", ae.snapshot.source_frame);
                self.log_w(evt, "attempted_dur", ae.info.durability);
            }
            evt
        } else {
            crate::log::NO_LOG
        };
        let pre_mods = if !ae.info.source_is_sim {
            self.apply_attack_mods(actor, ae, self.enemies[e].key, true)
        } else {
            Vec::new()
        };
        if log_idx != crate::log::NO_LOG {
            self.log_w(log_idx, "pre_damage_mods", serde_json::json!(pre_mods));
            if self.tracing {
                let aura = self.active_aura_string(e);
                self.log_w(log_idx, "aura_before", aura);
            }
        }
        let calc_idx = if self.debug {
            let evt = self.log_new("calc", actor as i32, ae.info.abil.clone());
            evt
        } else {
            crate::log::NO_LOG
        };
        if self.enemies[e].aura_dura(mod_key::FROZEN) > ZERO_DUR {
            ae.info.no_impulse = true;
        }
        let (dmg, crit) = self.enemy_attack_calc(e, ae, grp_mult, calc_idx, log_idx);
        if log_idx != crate::log::NO_LOG {
            self.log_w(log_idx, "damage", dmg);
            self.log_w(log_idx, "crit", crit);
            self.log_w(log_idx, "amp", if ae.info.amped { ae.info.amp_type } else { "" });
            self.log_w(log_idx, "cata", if ae.info.catalyzed { ae.info.catalyzed_type } else { "" });
            self.log_w(log_idx, "reacted", ae.reacted);
            let triggers = if ae.trace_reactions.is_empty() { serde_json::Value::Null } else { serde_json::json!(ae.trace_reactions) };
            self.log_w(log_idx, "triggers", triggers);
            let trace_queued = self.tracing && !ae.reacted && ae.info.durability > 0.0 && ae.info.element != Element::Physical;
            if self.tracing && !trace_queued {
                let aura = self.active_aura_string(e);
                self.log_w(log_idx, "aura_after", aura);
            }
        }

        let enemy_key = self.enemies[e].key;
        let actor_idx = ae.info.actor_index;
        let abil = ae.info.abil.clone();
        let attack_tag = ae.info.attack_tag;
        let element = ae.info.element;
        let strike_type = ae.info.strike_type;
        let source_frame = ae.source_frame;
        let durability = ae.info.durability;
        let reacted = ae.reacted;
        let amped = ae.info.amped;
        let amp_type = ae.info.amp_type;
        let catalyzed = ae.info.catalyzed;
        let catalyzed_type = ae.info.catalyzed_type;
        let nightsoul = ae.info.is_nightsoul();
        let trace_queued = log_idx != crate::log::NO_LOG && self.tracing && !ae.reacted && ae.info.durability > 0.0 && ae.info.element != Element::Physical;
        let weak_point = ae.info.hit_weak_point;
        let no_impulse = ae.info.no_impulse;
        let ae_for_task = ae.clone();
        self.add_task(
            Box::new(move |sim: &mut Sim| {
                if trace_queued {
                    let aura = sim.active_aura_string(e);
                    sim.log_w(log_idx, "aura_apply_before", aura);
                    sim.log_w(log_idx, "apply_frame", sim.f);
                }
                let actual = sim.enemy_apply_damage(e, &ae_for_task, dmg, crit);
                if trace_queued {
                    let aura = sim.active_aura_string(e);
                    sim.log_w(log_idx, "aura_after", aura);
                }
                if log_idx != crate::log::NO_LOG {
                    sim.log_w(log_idx, "actual_damage", actual);
                }
                sim.total_damage += actual;
                let st = &ae_for_task.snapshot.stats;
                let total_atk = st[BASE_ATK] * (1.0 + st[ATKP]) + st[ATK];
                sim.emit(Event::EnemyDamage {
                    enemy: e,
                    enemy_key,
                    actor: actor_idx,
                    abil: abil.clone(),
                    attack_tag,
                    element,
                    strike_type,
                    source_frame,
                    dmg: actual,
                    crit,
                    durability,
                    reacted,
                    amped,
                    amp_type,
                    catalyzed,
                    catalyzed_type,
                    nightsoul,
                    weak_point,
                    no_impulse,
                    total_atk,
                });
                let cb = AttackCB {
                    target_key: enemy_key,
                    target_is_enemy: true,
                    damage: actual,
                    is_crit: crit,
                    actor_index: actor_idx,
                    abil,
                    attack_tag,
                    element,
                    source_frame,
                    snapshot: ae_for_task.snapshot.clone(),
                };
                for callback in ae_for_task.callbacks.iter() {
                    let mut f = callback.borrow_mut();
                    f(sim, &cb);
                }
            }),
            0,
        );
        dmg
    }

    pub fn enemy_attack_calc(&mut self, e: usize, ae: &mut AttackEvent, grp_mult: f64, calc_idx: usize, log_idx: usize) -> (f64, bool) {
        // Enemy.attack: poise / shatter checks run before ICD and reactions.
        self.poise_dmg_check(e, ae);
        self.shatter_check(e, ae);
        // Enemy.attack: aura application & reactions happen before damage calculation.
        let existing = self.active_aura_string(e);
        if ae.info.durability > 0.0 {
            let mult = self.will_apply_ele(e, ae.info.icd_tag, ae.info.icd_group, ae.info.actor_index);
            ae.info.durability *= mult;
            if self.tracing && log_idx != crate::log::NO_LOG {
                self.log_w(log_idx, "applied_dur", ae.info.durability);
            }
            if ae.info.durability > 0.0 && ae.info.element != Element::Physical {
                let applied = ae.info.durability;
                self.react(e, ae);
                if self.debug && ae.reacted {
                    self.log_application(e, ae.info.actor_index, ae.info.attack_tag, ae.info.element, applied, &ae.info.abil.clone(), existing);
                }
            }
        }
        let (damage, crit) = self.enemy_calc(e, ae, grp_mult, calc_idx, log_idx);

        // Hitlag applied to enemy.
        if self.flags.enable_hitlag {
            let will_apply = if ae.info.hitlag_on_headshot_only { ae.info.hit_weak_point } else { true };
            let mut dur = ae.info.hitlag_halt_frames;
            if self.flags.def_halt && ae.info.can_be_defense_halted {
                dur += 3.6;
            }
            dur = dur.ceil();
            if will_apply && dur > 0.0 {
                self.apply_hitlag_enemy(e, ae.info.hitlag_factor, dur);
            }
        }

        let (drop_count, drop_ele) = self.try_hp_drop_particle(e);
        if drop_count > 0.0 {
            self.queue_particle("hp_drop", drop_count, drop_ele, 100);
        }

        (damage, crit)
    }

    fn try_hp_drop_particle(&mut self, e: usize) -> (f64, Element) {
        const PARTICLE_ID_TO_ELE: [Element; 8] = [
            Element::NoElement,
            Element::Pyro,
            Element::Hydro,
            Element::Dendro,
            Element::Electro,
            Element::Anemo,
            Element::Cryo,
            Element::Geo,
        ];
        let en = &mut self.enemies[e];
        if let Some(drops) = en.particle_drops {
            let idx = en.particle_drop_index as usize;
            if idx >= drops.len() {
                return (0.0, Element::NoElement);
            }
            let info = &drops[idx];
            if en.max_hp > 0.0 && (en.hp / en.max_hp) > info.hp_percent {
                return (0.0, Element::NoElement);
            }
            en.particle_drop_index += 1;
            if info.drop_id <= 22010000 || info.drop_id >= 22010100 {
                return (0.0, Element::NoElement);
            }
            let count = (info.drop_id / 10) % 10;
            if count <= 0 {
                return (0.0, Element::NoElement);
            }
            let ele = PARTICLE_ID_TO_ELE.get((info.drop_id % 10) as usize).copied().unwrap_or(Element::NoElement);
            return (count as f64, ele);
        }
        if en.particle_drop_threshold <= 0.0 {
            return (0.0, Element::NoElement);
        }
        let next = (en.damage_taken / en.particle_drop_threshold) as i32;
        if next <= en.last_particle_drop {
            return (0.0, Element::NoElement);
        }
        let prev = en.last_particle_drop;
        let count = next - prev;
        en.last_particle_drop = next;
        let out = (en.particle_drop_count * count as f64, en.particle_element);
        let l = self.log_new("energy", -1, "particle hp threshold triggered");
        self.log_w(l, "last", prev);
        self.log_w(l, "current", next);
        out
    }

    pub fn enemy_calc(&mut self, e: usize, ae: &mut AttackEvent, grp_mult: f64, calc_idx: usize, log_idx: usize) -> (f64, bool) {
        let info = &ae.info;
        if tag::is_direct(info.attack_tag) {
            return self.enemy_calc_direct(e, ae, grp_mult, calc_idx, log_idx);
        }
        let mut ele_per = 0.0;
        let mut dmg_bonus = 0.0;
        let st = info.element.dmg_stat();
        if !tag::is_reaction(info.attack_tag) {
            if st != NO_STAT {
                ele_per = ae.snapshot.stats[st];
            }
            dmg_bonus = ele_per + ae.snapshot.stats[DMG_P];
        }
        let a = if info.use_hp {
            stats_max_hp(&ae.snapshot.stats)
        } else if info.use_def {
            stats_total_def(&ae.snapshot.stats)
        } else if info.use_em {
            ae.snapshot.stats[EM]
        } else {
            stats_total_atk(&ae.snapshot.stats)
        };
        let base = info.mult * a * (1.0 + info.base_dmg_bonus) + info.flat_dmg;
        let mut damage = base * (1.0 + dmg_bonus);
        if ae.snapshot.stats[CR] < 0.0 {
            ae.snapshot.stats[CR] = 0.0;
        }
        if ae.snapshot.stats[CR] > 1.0 {
            ae.snapshot.stats[CR] = 1.0;
        }
        let res = self.enemy_resist(e, ae.info.element);
        let mut defadj = self.enemy_def_adj(e);
        if log_idx != crate::log::NO_LOG {
            self.log_enemy_mods(log_idx, e, ae.info.element);
        }
        if defadj > 0.9 {
            defadj = 0.9;
        }
        let def_ign = ae.info.ignore_def_percent.min(1.0);
        let char_lvl = ae.snapshot.char_lvl as f64;
        let defmod = (char_lvl + 100.0)
            / ((char_lvl + 100.0)
                + (self.enemies[e].level as f64 + 100.0) * (1.0 + defadj) * (1.0 - def_ign));
        damage *= defmod;
        let resmod = if res >= 0.0 && res < 0.75 {
            1.0 - res
        } else if res >= 0.75 {
            1.0 / (4.0 * res + 1.0)
        } else {
            1.0 - res / 2.0
        };
        damage *= resmod;
        let precritdmg = damage;
        let rolled = if ae.info.hit_weak_point {
            true
        } else {
            self.rng.float64() <= ae.snapshot.stats[CR]
        };
        // Hits in a crit group share the first roll made against that target.
        let is_crit = ae.info.crit_group_resolve(self.enemies[e].key, rolled);
        if is_crit {
            damage *= 1.0 + ae.snapshot.stats[CD];
        }
        let preampdmg = damage;
        let em = ae.snapshot.stats[EM];
        let mut em_bonus = 0.0;
        let mut react_bonus = 0.0;
        let mut react_sources = if calc_idx != crate::log::NO_LOG && ae.info.amped {
            Some(serde_json::Map::new())
        } else {
            None
        };
        if ae.info.amped {
            em_bonus = (2.78 * em) / (1400.0 + em);
            react_bonus = self.react_bonus_traced(ae.info.actor_index, &ae.info, react_sources.as_mut());
            damage *= ae.info.amp_mult * (1.0 + em_bonus + react_bonus);
        }
        let amp_total = ae.info.amp_mult * (1.0 + em_bonus + react_bonus);
        damage *= grp_mult;
        let elevation = ae.info.elevation;
        damage *= 1.0 + elevation;
        if calc_idx != crate::log::NO_LOG {
            // Snapshot calc inputs before mutable self borrows in logging.
            let snap = ae.snapshot.clone();
            let info = ae.info.clone();
            let src_frame = ae.source_frame;
            let target_lvl = self.enemies[e].level;
            let target_key = self.enemies[e].key;
            let cr = snap.stats[CR];
            let cd = snap.stats[CD];
            let avg = (1.0 - cr) * precritdmg + cr * precritdmg * (1.0 + cd);
            let l = calc_idx;
            let w = |sim: &mut Sim, k: &str, v: serde_json::Value| sim.log_w(l, k, v);
            if let Some(sources) = react_sources {
                w(self, "reaction_mods", serde_json::Value::Object(sources));
            }
            w(self, "src_frame", serde_json::json!(src_frame));
            w(self, "damage_grp_mult", serde_json::json!(grp_mult));
            w(self, "damage", serde_json::json!(damage));
            w(self, "abil", serde_json::json!(info.abil));
            w(self, "talent", serde_json::json!(info.mult));
            w(self, "base_atk", serde_json::json!(snap.stats[BASE_ATK]));
            w(self, "flat_atk", serde_json::json!(snap.stats[ATK]));
            w(self, "atk_per", serde_json::json!(snap.stats[ATKP]));
            w(self, "use_def", serde_json::json!(info.use_def));
            w(self, "base_def", serde_json::json!(snap.stats[BASE_DEF]));
            w(self, "flat_def", serde_json::json!(snap.stats[DEF]));
            w(self, "def_per", serde_json::json!(snap.stats[DEFP]));
            w(self, "use_hp", serde_json::json!(info.use_hp));
            w(self, "base_hp", serde_json::json!(snap.stats[BASE_HP]));
            w(self, "flat_hp", serde_json::json!(snap.stats[HP]));
            w(self, "hp_per", serde_json::json!(snap.stats[HPP]));
            w(self, "use_em", serde_json::json!(info.use_em));
            w(self, "em", serde_json::json!(snap.stats[EM]));
            w(self, "total_scaling", serde_json::json!(a));
            w(self, "catalyzed", serde_json::json!(info.catalyzed));
            w(self, "flat_dmg", serde_json::json!(info.flat_dmg));
            w(self, "base_dmg", serde_json::json!(base));
            w(self, "ele", serde_json::json!(st));
            w(self, "ele_per", serde_json::json!(ele_per));
            w(self, "bonus_dmg", serde_json::json!(dmg_bonus));
            w(self, "ignore_def", serde_json::json!(def_ign));
            w(self, "def_adj", serde_json::json!(defadj));
            w(self, "target_lvl", serde_json::json!(target_lvl));
            w(self, "char_lvl", serde_json::json!(snap.char_lvl));
            w(self, "def_mod", serde_json::json!(defmod));
            w(self, "res", serde_json::json!(res));
            w(self, "res_mod", serde_json::json!(resmod));
            w(self, "elevation_bonus", serde_json::json!(elevation));
            w(self, "cr", serde_json::json!(cr));
            w(self, "cd", serde_json::json!(cd));
            w(self, "pre_crit_dmg", serde_json::json!(precritdmg));
            w(self, "dmg_if_crit", serde_json::json!(precritdmg * (1.0 + cd)));
            w(self, "avg_crit_dmg", serde_json::json!(avg));
            w(self, "is_crit", serde_json::json!(is_crit));
            w(self, "pre_amp_dmg", serde_json::json!(preampdmg));
            w(self, "reaction_type", serde_json::json!(info.amp_type));
            w(self, "melt_vape", serde_json::json!(info.amped));
            w(self, "react_mult", serde_json::json!(info.amp_mult));
            w(self, "em_bonus", serde_json::json!(em_bonus));
            w(self, "react_bonus", serde_json::json!(react_bonus));
            w(self, "amp_mult_total", serde_json::json!(amp_total));
            w(self, "react_base_dmg_bonus", serde_json::json!(info.base_dmg_bonus));
            w(self, "pre_crit_dmg_react", serde_json::json!(precritdmg * amp_total));
            w(self, "dmg_if_crit_react", serde_json::json!(precritdmg * (1.0 + cd) * amp_total));
            w(self, "avg_crit_dmg_react", serde_json::json!(avg * amp_total));
            w(self, "target", serde_json::json!(target_key));
            if let Some(terms) = &info.trace_transform {
                for (k, v) in terms {
                    self.log_write(l, k, v.clone());
                }
            } else if let Some(terms) = &info.trace_catalyze {
                for (k, v) in terms {
                    self.log_write(l, k, v.clone());
                }
            } else if info.trace_catalyze.is_some() {
                // unreachable; kept safe
            }
            if info.trace_transform.is_some() && info.trace_catalyze.is_some() {
                if let Some(sec) = &info.trace_catalyze {
                    self.log_write(l, "secondary_reaction", serde_json::Value::Object(sec.clone()));
                }
            }
            let src_ae = AttackEvent {
                info: info.clone(),
                pattern: AttackPattern::single_target(0),
                snapshot: snap.clone(),
                source_frame: src_frame,
                callbacks: Vec::new(),
                reacted: ae.reacted,
                trace_reactions: Vec::new(),
                attack_sequence: 0,
                attack_id: 0,
                special_reaction: None,
            };
            self.write_trace_sources(l, &src_ae, st);
        }
        (damage, is_crit)
    }

    fn enemy_calc_direct(&mut self, e: usize, ae: &mut AttackEvent, grp_mult: f64, calc_idx: usize, log_idx: usize) -> (f64, bool) {
        // Go calcDirectReaction: no DMG% bonus; EM and reaction bonus scale the
        // multiplier damage only, flat damage is added afterwards.
        let info = &ae.info;
        let a = if info.use_hp {
            stats_max_hp(&ae.snapshot.stats)
        } else if info.use_def {
            stats_total_def(&ae.snapshot.stats)
        } else if info.use_em {
            ae.snapshot.stats[EM]
        } else {
            stats_total_atk(&ae.snapshot.stats)
        };
        let mut damage = info.mult * a * (1.0 + info.base_dmg_bonus);
        // Direct stellar hits scale with the attacker's Polestar Field stacks (or the
        // Stellar Swirl bonus); the lunar coefficients are kept for parity.
        let mut reaction_mult = 1.0;
        let mut trace_stacks: Option<i32> = None;
        match info.attack_tag {
            tag::DIRECT_LUNAR_CHARGED => reaction_mult = 3.0,
            tag::DIRECT_LUNAR_CRYSTALLIZE => reaction_mult = 1.6,
            tag::DIRECT_STELLAR_CONDUCT => {
                let actor = info.actor_index;
                let stacks = if self.mod_active(actor, crate::stellar::POLESTAR_FIELD_KEY) {
                    self.chars[actor].tags.get(crate::stellar::POLESTAR_FIELD_STACKS_KEY).copied().unwrap_or(0)
                } else {
                    0
                };
                if self.tracing {
                    trace_stacks = Some(stacks);
                }
                reaction_mult = crate::stellar::STELLARCONDUCT_MULT[stacks.clamp(0, 12) as usize];
            }
            tag::DIRECT_STELLAR_SWIRL => reaction_mult = 1.0 + self.custom(crate::stellar::STELLAR_SWIRL_BONUS_MULT_KEY),
            _ => {}
        }
        damage *= reaction_mult;
        let base = damage;
        let em = ae.snapshot.stats[EM];
        let em_bonus = (6.0 * em) / (2000.0 + em);
        let mut sources = self.tracing.then(serde_json::Map::new);
        let react_bonus = self.react_bonus_traced(ae.info.actor_index, &ae.info, sources.as_mut());
        let preampdmg = damage;
        damage *= 1.0 + em_bonus + react_bonus;
        damage += ae.info.flat_dmg;
        let mut defadj = self.enemy_def_adj(e);
        if log_idx != crate::log::NO_LOG {
            self.log_enemy_mods(log_idx, e, ae.info.element);
        }
        if defadj > 0.9 {
            defadj = 0.9;
        }
        let def_ign = ae.info.ignore_def_percent.min(1.0);
        let char_lvl = ae.snapshot.char_lvl as f64;
        let defmod = (char_lvl + 100.0)
            / ((char_lvl + 100.0)
                + (self.enemies[e].level as f64 + 100.0) * (1.0 + defadj) * (1.0 - def_ign));
        damage *= defmod;
        let res = self.enemy_resist(e, ae.info.element);
        let resmod = if res >= 0.0 && res < 0.75 {
            1.0 - res
        } else if res >= 0.75 {
            1.0 / (4.0 * res + 1.0)
        } else {
            1.0 - res / 2.0
        };
        damage *= resmod;
        damage *= grp_mult;
        let elevation = ae.info.elevation;
        damage *= 1.0 + elevation;
        if ae.snapshot.stats[CR] < 0.0 {
            ae.snapshot.stats[CR] = 0.0;
        }
        if ae.snapshot.stats[CR] > 1.0 {
            ae.snapshot.stats[CR] = 1.0;
        }
        let precritdmg = damage;
        let rolled = if ae.info.hit_weak_point {
            true
        } else {
            self.rng.float64() <= ae.snapshot.stats[CR]
        };
        // Hits in a crit group share the first roll made against that target.
        let is_crit = ae.info.crit_group_resolve(self.enemies[e].key, rolled);
        if is_crit {
            damage *= 1.0 + ae.snapshot.stats[CD];
        }
        if calc_idx != crate::log::NO_LOG {
            let snap = ae.snapshot.clone();
            let info = ae.info.clone();
            let target_key = self.enemies[e].key;
            let target_lvl = self.enemies[e].level;
            let l = calc_idx;
            let w = |sim: &mut Sim, k: &str, v: serde_json::Value| sim.log_w(l, k, v);
            let flat_sources = if info.trace_flat.is_empty() {
                serde_json::Value::Null
            } else {
                serde_json::json!(info.trace_flat.iter().map(|s| s.to_value()).collect::<Vec<_>>())
            };
            w(self, "reaction_coefficient", serde_json::json!(reaction_mult));
            w(self, "polestar_stacks", trace_stacks.map(|v| serde_json::json!(v)).unwrap_or(serde_json::Value::Null));
            w(
                self,
                "reaction_mods",
                match &sources {
                    Some(s) => serde_json::Value::Object(s.clone()),
                    None => serde_json::Value::Null,
                },
            );
            w(self, "flat_sources", flat_sources);
            w(self, "src_frame", serde_json::json!(ae.source_frame));
            w(self, "damage_grp_mult", serde_json::json!(grp_mult));
            w(self, "damage", serde_json::json!(damage));
            w(self, "abil", serde_json::json!(info.abil));
            w(self, "talent", serde_json::json!(info.mult));
            w(self, "base_atk", serde_json::json!(snap.stats[BASE_ATK]));
            w(self, "flat_atk", serde_json::json!(snap.stats[ATK]));
            w(self, "atk_per", serde_json::json!(snap.stats[ATKP]));
            w(self, "use_def", serde_json::json!(info.use_def));
            w(self, "base_def", serde_json::json!(snap.stats[BASE_DEF]));
            w(self, "flat_def", serde_json::json!(snap.stats[DEF]));
            w(self, "def_per", serde_json::json!(snap.stats[DEFP]));
            w(self, "use_hp", serde_json::json!(info.use_hp));
            w(self, "base_hp", serde_json::json!(snap.stats[BASE_HP]));
            w(self, "flat_hp", serde_json::json!(snap.stats[HP]));
            w(self, "hp_per", serde_json::json!(snap.stats[HPP]));
            w(self, "use_em", serde_json::json!(info.use_em));
            w(self, "em", serde_json::json!(em));
            w(self, "total_scaling", serde_json::json!(a));
            w(self, "catalyzed", serde_json::json!(info.catalyzed));
            w(self, "flat_dmg", serde_json::json!(info.flat_dmg));
            w(self, "base_dmg", serde_json::json!(base));
            w(self, "ele", serde_json::json!(info.element.dmg_stat()));
            w(self, "ele_per", serde_json::json!(0.0));
            w(self, "bonus_dmg", serde_json::json!(0.0));
            w(self, "ignore_def", serde_json::json!(def_ign));
            w(self, "def_adj", serde_json::json!(defadj));
            w(self, "target_lvl", serde_json::json!(target_lvl));
            w(self, "char_lvl", serde_json::json!(snap.char_lvl));
            w(self, "def_mod", serde_json::json!(defmod));
            w(self, "res", serde_json::json!(res));
            w(self, "res_mod", serde_json::json!(resmod));
            w(self, "elevation_bonus", serde_json::json!(elevation));
            let cr = snap.stats[CR];
            let cd = snap.stats[CD];
            w(self, "cr", serde_json::json!(cr));
            w(self, "cd", serde_json::json!(cd));
            w(self, "pre_crit_dmg", serde_json::json!(precritdmg));
            w(self, "dmg_if_crit", serde_json::json!(precritdmg * (1.0 + cd)));
            w(self, "avg_crit_dmg", serde_json::json!((1.0 - cr) * precritdmg + cr * precritdmg * (1.0 + cd)));
            w(self, "is_crit", serde_json::json!(is_crit));
            w(self, "pre_amp_dmg", serde_json::json!(preampdmg));
            w(self, "reaction_type", serde_json::json!(info.amp_type));
            w(self, "melt_vape", serde_json::json!(info.amped));
            w(self, "react_mult", serde_json::json!(info.amp_mult));
            w(self, "em", serde_json::json!(em));
            w(self, "em_bonus", serde_json::json!(em_bonus));
            w(self, "react_bonus", serde_json::json!(react_bonus));
            w(self, "amp_mult_total", serde_json::json!(0.0));
            w(self, "react_base_dmg_bonus", serde_json::json!(info.base_dmg_bonus));
            w(self, "pre_crit_dmg_react", serde_json::json!(0.0));
            w(self, "dmg_if_crit_react", serde_json::json!(0.0));
            w(self, "avg_crit_dmg_react", serde_json::json!(0.0));
            w(self, "target", serde_json::json!(target_key));
            if self.tracing {
                w(self, "base_damage_mods", serde_json::json!(info.trace_base_mods));
                let base_inputs: Vec<serde_json::Value> = info
                    .trace_base_inputs
                    .iter()
                    .map(|x| match x {
                        Some(v) => v.to_value(),
                        None => serde_json::Value::Null,
                    })
                    .collect();
                w(self, "base_damage_inputs", serde_json::Value::Array(base_inputs));
                self.log_crit_and_elevation(l, &snap, &info.trace_elevation);
            }
        }
        (damage, is_crit)
    }

    /// Go writes the elevation and crit-rate/crit-dmg source lists of a hit's calc log.
    pub(crate) fn log_crit_and_elevation(&mut self, log_idx: usize, snapshot: &Snapshot, elevation: &[TraceSource]) {
        if log_idx == crate::log::NO_LOG {
            return;
        }
        if !elevation.is_empty() {
            self.log_w(log_idx, "elevation_sources", serde_json::json!(elevation.iter().map(|s| s.to_value()).collect::<Vec<_>>()));
        }
        let mut cr = Vec::new();
        let mut cd = Vec::new();
        for row in &snapshot.trace_bonuses {
            if row.column == CR {
                cr.push(row.to_value());
            } else if row.column == CD {
                cd.push(row.to_value());
            }
        }
        if !cr.is_empty() {
            self.log_w(log_idx, "cr_sources", serde_json::json!(cr));
        }
        if !cd.is_empty() {
            self.log_w(log_idx, "cd_sources", serde_json::json!(cd));
        }
    }

    // ---- special reaction attacks (Lunar-Charged, Lunar-Crystallize) ----
    pub fn queue_special_reaction_attack(
        &mut self,
        r: SpecialReaction,
        ai: AttackInfo,
        snapshot_delay: i32,
        dmg_delay: i32,
        callbacks: Vec<AttackCallback>,
    ) {
        let do_snap = move |sim: &mut Sim| {
            let mut snaps: [Snapshot; 4] = [Snapshot::empty(), Snapshot::empty(), Snapshot::empty(), Snapshot::empty()];
            let n = sim.chars.len().min(4);
            for i in 0..n {
                if r.contributors[i] {
                    let mut part = ai.clone();
                    part.actor_index = i;
                    snaps[i] = sim.make_snapshot(i, &mut part);
                }
            }
            sim.queue_special_reaction_attack_with_snap(r, ai, snaps, dmg_delay - snapshot_delay, callbacks);
        };
        if snapshot_delay > 0 {
            self.add_task(Box::new(do_snap), snapshot_delay);
        } else {
            do_snap(self);
        }
    }

    fn contributor_bonus(&self, ai: &AttackInfo) -> ReactionBonus {
        let mut sources = serde_json::Map::new();
        let value = self.react_bonus_traced(ai.actor_index, ai, self.debug.then_some(&mut sources));
        (value, sources)
    }

    pub fn queue_special_reaction_attack_with_snap(
        &mut self,
        r: SpecialReaction,
        ai: AttackInfo,
        snaps: [Snapshot; 4],
        dmg_delay: i32,
        callbacks: Vec<AttackCallback>,
    ) {
        if dmg_delay <= 0 {
            self.apply_special_reaction_attack_with_snap(r, ai, snaps, None, callbacks);
            return;
        }
        // Each Moondrift projectile takes its contributors' reaction bonuses
        // with their EM at launch. Keep the matching trace through the flight.
        let bonuses = (ai.attack_tag == tag::REACTION_LUNAR_CRYSTALLIZE).then(|| {
            let mut part = ai.clone();
            std::array::from_fn(|i| {
                if i >= self.chars.len() || !r.contributors[i] {
                    return None;
                }
                part.actor_index = i;
                Some(self.contributor_bonus(&part))
            })
        });
        self.add_task(
            Box::new(move |sim: &mut Sim| {
                sim.apply_special_reaction_attack_with_snap(r, ai, snaps, bonuses, callbacks);
            }),
            dmg_delay,
        );
    }

    fn apply_special_reaction_attack_with_snap(
        &mut self,
        r: SpecialReaction,
        ai: AttackInfo,
        snaps: [Snapshot; 4],
        mut bonuses: Option<[Option<ReactionBonus>; 4]>,
        callbacks: Vec<AttackCallback>,
    ) {
        if r.target >= self.enemies.len() || !self.enemies[r.target].alive {
            return;
        }
        let target_key = self.enemies[r.target].key;
        let pattern = AttackPattern::single_target(target_key);
        let seq = self.next_attack_sequence();
        // Stellar Swirl's Anemo hit and Cryo detonation scale the level term
        // only. Vodyanitsa's flat bonus is added after that coefficient.
        let (coeff, special_multiplier) = match ai.attack_tag {
            tag::REACTION_STELLAR_SWIRL => (ai.mult, 1.0),
            tag::REACTION_LUNAR_CHARGE => (3.0, ai.mult),
            tag::REACTION_LUNAR_CRYSTALLIZE => (1.6, ai.mult),
            _ => (1.0, ai.mult),
        };
        struct Contrib {
            atk: AttackEvent,
            damage: f64,
            crit: bool,
            level: i32,
            base: f64,
            coeff: f64,
            em_bonus: f64,
            react_bonus: f64,
            sources: serde_json::Map<String, serde_json::Value>,
        }
        let mut parts: Vec<Contrib> = Vec::with_capacity(4);
        let n = self.chars.len().min(4);
        for i in 0..n {
            if !r.contributors[i] {
                continue;
            }
            let mut atk = AttackEvent {
                info: ai.clone(),
                pattern: pattern.clone(),
                snapshot: snaps[i].clone(),
                source_frame: snaps[i].source_frame,
                callbacks: Vec::new(),
                reacted: false,
                trace_reactions: Vec::new(),
                attack_sequence: seq,
                attack_id: 0,
                special_reaction: Some(r),
            };
            atk.info.actor_index = i;
            self.emit_special_contrib(r.target, &mut atk);
            let lvl = self.chars[i].level;
            let em = atk.snapshot.stats[EM];
            let base = crate::reaction::reaction_lvl_base(lvl);
            let em_bonus = (6.0 * em) / (2000.0 + em);
            let (react_bonus, sources) = bonuses
                .as_mut()
                .and_then(|b| b[i].take())
                .unwrap_or_else(|| self.contributor_bonus(&atk.info));
            let mut damage = (coeff * (1.0 + em_bonus + react_bonus) * base * (1.0 + atk.info.base_dmg_bonus) + atk.info.flat_dmg)
                * (1.0 + atk.info.elevation)
                * special_multiplier;
            let crit = self.rng.float64() <= atk.snapshot.stats[CR];
            if crit {
                damage *= 1.0 + atk.snapshot.stats[CD];
            }
            parts.push(Contrib { atk, damage, crit, level: lvl, base, coeff, em_bonus, react_bonus, sources });
        }
        if parts.is_empty() {
            return;
        }
        parts.sort_by(|a, b| b.damage.total_cmp(&a.damage));
        let weights = [0.6, 0.3, 0.05, 0.05];
        let mut aggregate = AttackEvent {
            info: ai.clone(),
            pattern,
            snapshot: Snapshot::empty(),
            source_frame: self.f,
            callbacks,
            reacted: false,
            trace_reactions: Vec::new(),
            attack_sequence: seq,
            attack_id: 0,
            special_reaction: Some(r),
        };
        aggregate.snapshot.source_frame = parts[0].atk.source_frame;
        aggregate.info.actor_index = r.credit;
        aggregate.info.mult = 0.0;
        aggregate.info.flat_dmg = 0.0;
        aggregate.info.elevation = 0.0;
        if parts[0].crit {
            aggregate.snapshot.stats[CR] = 1.0;
        }
        for (idx, part) in parts.iter().enumerate() {
            aggregate.info.flat_dmg += part.damage * weights[idx];
            if self.debug {
                let rank = idx + 1;
                let eidx = self.log_new(
                    "element",
                    part.atk.info.actor_index as i32,
                    format!("{} contributor {}", part.atk.info.abil, rank),
                );
                self.log_w(eidx, "attack_sequence", seq);
                self.log_w(eidx, "trigger", r.trigger as i64);
                self.log_w(eidx, "credit", r.credit as i64);
                self.log_w(eidx, "target", target_key);
                self.log_w(eidx, "snapshot_frame", part.atk.source_frame);
                self.log_w(eidx, "contrib_map", serde_json::json!(r.contributors));
                self.log_w(eidx, "damage", part.damage);
                self.log_w(eidx, "crit", part.crit);
                self.log_w(eidx, "mult", weights[idx]);
                self.log_w(eidx, "special_multiplier", special_multiplier);
                self.log_w(eidx, "cr", part.atk.snapshot.stats[CR]);
                self.log_w(eidx, "cd", part.atk.snapshot.stats[CD]);
                self.log_w(eidx, "em", part.atk.snapshot.stats[EM]);
                self.log_w(eidx, "reaction_mods", serde_json::Value::Object(part.sources.clone()));
                self.log_w(eidx, "char_lvl", part.level);
                self.log_w(eidx, "reaction_base", part.base);
                self.log_w(eidx, "reaction_coefficient", part.coeff);
                self.log_w(eidx, "em_bonus", part.em_bonus);
                self.log_w(eidx, "base_damage_bonus", part.atk.info.base_dmg_bonus);
                self.log_w(eidx, "react_bonus", part.react_bonus);
                self.log_w(eidx, "flat_dmg", part.atk.info.flat_dmg);
                self.log_w(eidx, "elevation", part.atk.info.elevation);
                if self.tracing {
                    self.log_w(eidx, "base_damage_mods", serde_json::json!(part.atk.info.trace_base_mods));
                    let base_inputs: Vec<serde_json::Value> = part
                        .atk
                        .info
                        .trace_base_inputs
                        .iter()
                        .map(|x| match x {
                            Some(v) => v.to_value(),
                            None => serde_json::Value::Null,
                        })
                        .collect();
                    self.log_w(eidx, "base_damage_inputs", serde_json::Value::Array(base_inputs));
                    if !part.atk.info.trace_elevation.is_empty() {
                        let v: Vec<_> = part.atk.info.trace_elevation.iter().map(|s| s.to_value()).collect();
                        self.log_w(eidx, "elevation_sources", serde_json::json!(v));
                    }
                    let mut cr_s = Vec::new();
                    let mut cd_s = Vec::new();
                    for row in &part.atk.snapshot.trace_bonuses {
                        if row.column == CR {
                            cr_s.push(row.to_value());
                        } else if row.column == CD {
                            cd_s.push(row.to_value());
                        }
                    }
                    if !cr_s.is_empty() {
                        self.log_w(eidx, "cr_sources", serde_json::json!(cr_s));
                    }
                    if !cd_s.is_empty() {
                        self.log_w(eidx, "cd_sources", serde_json::json!(cd_s));
                    }
                }
            }
        }
        self.apply_attack(aggregate);
    }

    fn log_enemy_mods(&mut self, log_idx: usize, e: usize, ele: Element) {
        let mut res = Vec::new();
        let mut def = Vec::new();
        for m in &self.enemies[e].mods {
            match &m.kind {
                EnemyModKind::Resist { ele: mele, value } if m.exp() > self.f && *mele == ele => {
                    res.push(serde_json::json!(m.key));
                    res.push(serde_json::json!([
                        "status: added",
                        format!("expiry_frame: {}", m.exp()),
                        format!("ele: {}", mele.name()),
                        format!("amount: {}", value),
                    ]));
                }
                EnemyModKind::Def { value } if m.exp() > self.f => {
                    def.push(serde_json::json!(m.key));
                    def.push(serde_json::json!([
                        "status: added",
                        format!("expiry_frame: {}", m.exp()),
                        format!("amount: {}", value),
                    ]));
                }
                _ => {}
            }
        }
        if !res.is_empty() {
            self.log_w(log_idx, "resist_mods", res);
        }
        if !def.is_empty() {
            self.log_w(log_idx, "def_mods", def);
        }
    }

    pub fn enemy_resist(&self, e: usize, ele: Element) -> f64 {
        let en = &self.enemies[e];
        let mut r = en.resists[ele as usize];
        for m in &en.mods {
            if let EnemyModKind::Resist { ele: mele, value } = &m.kind {
                if m.exp() > self.f && *mele == ele {
                    r += value;
                }
            }
        }
        r
    }
    pub fn enemy_def_adj(&self, e: usize) -> f64 {
        let en = &self.enemies[e];
        let mut r = 0.0;
        for m in &en.mods {
            if let EnemyModKind::Def { value } = &m.kind {
                if m.exp() > self.f {
                    r += value;
                }
            }
        }
        r
    }

    pub fn enemy_apply_damage(&mut self, e: usize, ae: &AttackEvent, damage: f64, _crit: bool) -> f64 {
        let actual = damage.min(self.enemies[e].hp);
        self.enemies[e].hp -= actual;
        self.enemies[e].damage_taken += actual;
        if self.flags.damage_mode && self.enemies[e].hp <= 0.0 {
            self.kill_enemy(e);
            self.emit(Event::TargetDied { enemy: e, actor: ae.info.actor_index, attack_tag: ae.info.attack_tag });
            return actual;
        }
        if ae.info.durability > 0.0 && !ae.reacted && ae.info.element != Element::Physical {
            let existing = self.active_aura_string(e);
            let mut copy = ae.clone();
            let applied = copy.info.durability;
            self.attach_or_refill(e, &mut copy);
            self.log_application(e, copy.info.actor_index, copy.info.attack_tag, copy.info.element, applied, &copy.info.abil.clone(), existing);
        }
        damage
    }

    // ---- ICD ----
    pub fn will_apply_ele(&mut self, e: usize, tag: u32, group: usize, char_idx: usize) -> f64 {
        if tag == icd_tag::NONE {
            return 1.0;
        }
        let key = if tag == icd_tag::BURNING_DAMAGE { (0, tag, group) } else { (char_idx, tag, group) };
        let f = self.f;
        let en = &mut self.enemies[e];
        let until = en.icd_tag_until.get(&key).copied();
        let x = match until {
            Some(u) => f < u,
            None => false,
        };
        if !x {
            en.icd_tag_counter.insert(key, 0);
            en.icd_tag_until.insert(key, f + icd_reset_timer(group));
        }
        let val = *en.icd_tag_counter.get(&key).unwrap_or(&0);
        en.icd_tag_counter.insert(key, val + 1);
        ele_application_seq(group, val)
    }

    /// `group_tag_damage_mult` for hits on the player.
    fn player_damage_mult(&mut self, tag: u32, group: usize, char_idx: usize) -> f64 {
        let key = (char_idx, tag, group);
        let n = match self.player_dmg_counter.get_mut(&key) {
            Some(n) => {
                *n += 1;
                *n
            }
            None => {
                self.player_dmg_counter.insert(key, 0);
                self.add_task(
                    Box::new(move |sim: &mut Sim| {
                        sim.player_dmg_counter.remove(&key);
                    }),
                    icd_reset_timer(group) - 1,
                );
                0
            }
        };
        damage_seq(group, n as _)
    }

    pub fn group_tag_damage_mult(&mut self, e: usize, tag: u32, group: usize, char_idx: usize) -> f64 {
        let key = (char_idx, tag, group);
        let f = self.f;
        let on_timer = *self.enemies[e].icd_dmg_on_timer.get(&key).unwrap_or(&false);
        if !on_timer {
            self.enemies[e].icd_dmg_on_timer.insert(key, true);
            self.add_task(
                Box::new(move |sim: &mut Sim| {
                    let en = &mut sim.enemies[e];
                    en.icd_dmg_counter.insert(key, 0);
                    en.icd_dmg_on_timer.insert(key, false);
                }),
                icd_reset_timer(group) - 1,
            );
        }
        let _ = f;
        let val = *self.enemies[e].icd_dmg_counter.get(&key).unwrap_or(&0);
        self.enemies[e].icd_dmg_counter.insert(key, val + 1);
        damage_seq(group, val)
    }

    // ---- hitlag ----
    pub fn apply_hitlag_char(&mut self, idx: usize, factor: f64, dur: f64) {
        if idx != self.active {
            return;
        }
        let new_hitlag = (dur * (1.0 - factor)).ceil() as i32;
        let old = self.chars[idx].frozen_frames;
        let new_frozen = new_hitlag.max(old);
        let ext = new_frozen - old;
        self.chars[idx].frozen_frames = new_frozen;
        let f = self.f;
        let mut extended = Vec::new();
        for m in self.chars[idx].mods.iter_mut() {
            if m.hitlag && m.exp() != -1 && m.exp() > f {
                m.extension += ext;
                if self.debug {
                    extended.push((m.event_idx, m.key.clone(), m.exp(), m.extension));
                }
            }
        }
        for (event, key, expiry, total) in extended {
            self.log_mod_extension(idx as i32, event, &key, ext, expiry, total);
        }
        self.char_queues[idx].extend(ext);
        if let Some(infusion) = &mut self.infusions[idx] {
            if infusion.expiry != -1.0 && infusion.expiry >= f as f64 {
                infusion.expiry += dur * (1.0 - factor);
            }
        }
        // The dash cooldown is extended by the hitlag of the hit, whatever was already frozen.
        if self.dash_cd_exp > f {
            self.dash_cd_exp += new_hitlag;
            if self.debug {
                let what = if self.dash_lockout { "dash cd" } else { "dash lockout evaluation" };
                let l = self.log_new("hitlag", idx as i32, format!("{what} hitlag extended"));
                self.log_w(l, "extension", new_hitlag);
                self.log_w(l, "expiry", self.dash_cd_exp - f);
                self.log_w(l, "expiry_frame", self.dash_cd_exp);
                self.log_w(l, "lockout", self.dash_lockout);
            }
        }
    }
    pub fn apply_hitlag_enemy(&mut self, e: usize, factor: f64, dur: f64) {
        let new_hitlag = (dur * (1.0 - factor)).ceil() as i32;
        let old = self.enemies[e].frozen_frames;
        let new_frozen = new_hitlag.max(old);
        let ext = new_frozen - old;
        self.enemies[e].frozen_frames = new_frozen;
        let f = self.f;
        let mut extended = Vec::new();
        for m in self.enemies[e].mods.iter_mut() {
            if m.hitlag && m.exp() != -1 && m.exp() > f {
                m.extension += ext;
                if self.debug {
                    extended.push((m.event_idx, m.key.clone(), m.exp(), m.extension));
                }
            }
        }
        for (event, key, expiry, total) in extended {
            self.log_mod_extension(-1, event, &key, ext, expiry, total);
        }
        self.enemy_queues[e].extend(ext);
    }
}
