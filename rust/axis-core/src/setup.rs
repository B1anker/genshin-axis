use axis_gcsl::attr::*;

use crate::combat::*;
use crate::sim::*;

pub fn prop_stat(prop: &str) -> Option<usize> {
    Some(match prop {
        "FIGHT_PROP_BASE_HP" => BASE_HP,
        "FIGHT_PROP_HP" => HP,
        "FIGHT_PROP_HP_PERCENT" => HPP,
        "FIGHT_PROP_BASE_ATTACK" => BASE_ATK,
        "FIGHT_PROP_ATTACK" => ATK,
        "FIGHT_PROP_ATTACK_PERCENT" => ATKP,
        "FIGHT_PROP_BASE_DEFENSE" => BASE_DEF,
        "FIGHT_PROP_DEFENSE" => DEF,
        "FIGHT_PROP_DEFENSE_PERCENT" => DEFP,
        "FIGHT_PROP_CRITICAL" => CR,
        "FIGHT_PROP_CRITICAL_HURT" => CD,
        "FIGHT_PROP_CHARGE_EFFICIENCY" => ER,
        "FIGHT_PROP_HEAL_ADD" => HEAL,
        "FIGHT_PROP_ELEMENT_MASTERY" => EM,
        "FIGHT_PROP_PHYSICAL_ADD_HURT" => PHY_P,
        "FIGHT_PROP_FIRE_ADD_HURT" => PYRO_P,
        "FIGHT_PROP_ELEC_ADD_HURT" => ELECTRO_P,
        "FIGHT_PROP_WATER_ADD_HURT" => HYDRO_P,
        "FIGHT_PROP_GRASS_ADD_HURT" => DENDRO_P,
        "FIGHT_PROP_WIND_ADD_HURT" => ANEMO_P,
        "FIGHT_PROP_ROCK_ADD_HURT" => GEO_P,
        "FIGHT_PROP_ICE_ADD_HURT" => CRYO_P,
        _ => return None,
    })
}

impl Sim {
    pub fn update_base_stats(&mut self, i: usize) -> Result<(), String> {
        let key = self.chars[i].key.clone();
        let data = axis_data::character(&key).ok_or_else(|| format!("unexpected nil char data for {key}"))?;
        let level = (self.chars[i].level - 1).clamp(0, 99) as usize;
        let mut base = new_stats();
        base[BASE_HP] = data.base_hp * data.hp_curve[level];
        base[BASE_ATK] = data.base_atk * data.atk_curve[level];
        base[BASE_DEF] = data.base_def * data.def_curve[level];
        base[EM] = data.em;
        base[ER] += 1.0;
        base[CD] += 0.5;
        base[CR] += 0.05;
        let mut ind = 0usize;
        for (idx, p) in data.promo.iter().enumerate() {
            if self.chars[i].max_level >= p.max_level {
                ind = idx;
            }
        }
        if !data.promo.is_empty() {
            if let Some(p) = data.promo.get(ind) {
                for a in p.props {
                    if let Some(s) = prop_stat(a.prop) {
                        base[s] += a.value;
                    }
                }
            }
        }
        let asc = ind as i32;
        if let Some(d) = axis_data::character(&key) {
            self.chars[i].rarity = d.rarity;
        }
        for k in 0..STAT_COUNT {
            self.chars[i].base_stats[k] += base[k];
        }
        self.chars[i].ascension = asc;
        let wkey = self.chars[i].weapon_key.clone();
        let wdata = axis_data::weapon(&wkey).ok_or_else(|| format!("unexpected nil weapon data for {wkey}"))?;
        let wlvl = (self.chars[i].weapon_level - 1).clamp(0, 89) as usize;
        let mut wbase = new_stats();
        for p in wdata.props {
            if let Some(s) = prop_stat(p.prop) {
                wbase[s] = p.value * p.curve[wlvl];
            }
        }
        let mut wind = 0usize;
        for (idx, p) in wdata.promo.iter().enumerate() {
            if self.chars[i].weapon_max_level >= p.max_level {
                wind = idx;
            }
        }
        if !wdata.promo.is_empty() {
            if let Some(p) = wdata.promo.get(wind) {
                for a in p.props {
                    if let Some(s) = prop_stat(a.prop) {
                        wbase[s] += a.value;
                    }
                }
            }
        }
        for k in 0..STAT_COUNT {
            self.chars[i].base_stats[k] += wbase[k];
        }
        self.chars[i].element = Element::from_data_name(data.element).ok_or_else(|| format!("bad element {}", data.element))?;
        self.chars[i].weapon_class = weapon_class_from_data(data.weapon_class);
        self.chars[i].body = data.body.to_string();
        self.chars[i].zone = data.region.to_string();
        Ok(())
    }

    pub fn setup_resonance(&mut self) {
        if self.chars.len() < 4 {
            return;
        }
        let mut counts: Vec<(Element, i32)> = Vec::new();
        for c in self.chars.iter() {
            if let Some(slot) = counts.iter_mut().find(|(e, _)| *e == c.element) {
                slot.1 += 1;
            } else {
                counts.push((c.element, 1));
            }
        }
        for (ele, count) in counts {
            if count < 2 {
                continue;
            }
            match ele {
                Element::Pyro => {
                    for idx in 0..self.chars.len() {
                        let amount: StatFn = Box::new(|_, _| {
                            let mut m = new_stats();
                            m[ATKP] = 0.25;
                            Some(m)
                        });
                        self.add_stat_mod(idx, "pyro-res", -1, false, NO_STAT, false, amount, None);
                    }
                }
                Element::Hydro => {
                    for idx in 0..self.chars.len() {
                        let amount: StatFn = Box::new(|_, _| {
                            let mut m = new_stats();
                            m[HPP] = 0.25;
                            Some(m)
                        });
                        self.add_stat_mod(idx, "hydro-res-hpp", -1, false, HPP, false, amount, None);
                    }
                }
                Element::Electro => {
                    // Overload, Superconduct (or Stellar Conduct), Electro-Charged,
                    // Lunar-Charged, Quicken, Aggravate and Hyperbloom recover a particle every 5s.
                    // Only Hyperbloom counts without an enemy.
                    self.subscribe(crate::events::EV_REACT, "electro-res", |sim, ev| {
                        let crate::events::Event::React { kind, enemy, .. } = ev else { return };
                        let counts = match *kind {
                            "hyperbloom" => true,
                            "overload" | "electrocharged" | "superconduct" | "quicken" | "stellar-conduct" | "lunarcharged"
                            | "aggravate" => enemy.is_some(),
                            _ => false,
                        };
                        if !counts || sim.f < sim.electro_res_next {
                            return;
                        }
                        sim.electro_res_next = sim.f + 300;
                        let delay = sim.chars[sim.active].particle_delay;
                        sim.queue_particle("electro-res", 1.0, Element::Electro, delay);
                    });
                }
                Element::Cryo => {
                    // +15% CR against enemies with a Cryo or Frozen aura. Shared stellar
                    // and lunar hits apply the same bonus through the contributor hook.
                    for idx in 0..self.chars.len() {
                        let amount: AttackFn = Box::new(|sim, _ci, _info, target_key, is_enemy| {
                            if !is_enemy {
                                return None;
                            }
                            let e = sim.enemies.iter().position(|x| x.key == target_key && x.alive)?;
                            if sim.enemies[e].has_aura(Element::Cryo) || sim.enemies[e].has_aura(Element::Frozen) {
                                let mut m = new_stats();
                                m[CR] = 0.15;
                                Some(m)
                            } else {
                                None
                            }
                        });
                        self.add_attack_mod(idx, "cryo-res", -1, false, amount);
                    }
                    self.subscribe_special_contrib("cryo-res-lunarcharge", |sim, enemy, ae| {
                        if sim.enemies[enemy].has_aura(Element::Cryo) || sim.enemies[enemy].has_aura(Element::Frozen) {
                            ae.snapshot.stats[CR] += 0.15;
                        }
                    });
                }
                Element::Anemo => {
                    self.add_stam_percent_mod("anemo-res-stam", -1, Box::new(|_, _| (-0.15, false)));
                    for idx in 0..self.chars.len() {
                        self.add_cooldown_mod(idx, "anemo-res-cd", -1, false, Box::new(|_a| -0.05));
                    }
                }
                Element::Dendro => {
                    for idx in 0..self.chars.len() {
                        self.add_stat_mod(idx, "dendro-res-50", -1, false, EM, false, dendro_em_mod(50.0), None);
                    }
                    // Reactions on enemies are seen through `Reaction`, which is raised before every
                    // kit listener; gear hears `React` first. Both match Go's subscription order.
                    let grant = |sim: &mut Sim, key: &str, em: f64| {
                        for idx in 0..sim.chars.len() {
                            sim.add_stat_mod(idx, key, 6 * 60, true, EM, false, dendro_em_mod(em), None);
                        }
                    };
                    self.subscribe(crate::events::EV_REACTION, "dendro-res", move |sim, ev| {
                        let crate::events::Event::Reaction { reaction, .. } = ev else { return };
                        match reaction.as_str() {
                            "burning" | "bloom" | "lunarbloom" | "quicken" => grant(sim, "dendro-res-30", 30.0),
                            "aggravate" | "spread" => grant(sim, "dendro-res-20", 20.0),
                            _ => {}
                        }
                    });
                    // Hyperbloom and Burgeon count when the core is hit.
                    self.subscribe(crate::events::EV_HYPERBLOOM, "dendro-res", move |sim, _| grant(sim, "dendro-res-20", 20.0));
                    self.subscribe(crate::events::EV_REACT, "dendro-res", move |sim, ev| {
                        if matches!(ev, crate::events::Event::React { kind: "burgeon", .. }) {
                            grant(sim, "dendro-res-20", 20.0);
                        }
                    });
                }
                Element::Geo => {
                    // Polled each second and on every swap or shield change, so it can lag behind.
                    const KEY: &str = "geo-res";
                    fn update(sim: &mut Sim, src: std::rc::Rc<std::cell::Cell<i32>>, own: i32) {
                        if src.get() != own {
                            return;
                        }
                        let ppos = sim.player_pos;
                        let on = sim.player_is_shielded()
                            || sim.constructs_by_type(CONSTRUCT_LUNAR_CRYSTALLIZE).iter().any(|c| ppos.distance(c.pos) < 16.0);
                        sim.set_custom(KEY, on as i32 as f64);
                        let active = sim.active;
                        sim.queue_char_task(active, Box::new(move |sim| update(sim, src, own)), 60);
                    }
                    let geo_active = |sim: &Sim| sim.custom(KEY) == 1.0;
                    let src = std::rc::Rc::new(std::cell::Cell::new(0));
                    for (ev, key) in [
                        (crate::events::EV_CHARACTER_SWAP, "geo-res-on-swap"),
                        (crate::events::EV_SHIELDED, "geo-res-on-shielded"),
                        (crate::events::EV_SHIELD_BREAK, "geo-res-on-shield-break"),
                    ] {
                        let src = src.clone();
                        self.subscribe(ev, key, move |sim, _| {
                            src.set(sim.f);
                            let f = sim.f;
                            update(sim, src.clone(), f);
                        });
                    }
                    self.add_shield_bonus_mod(KEY, -1, Box::new(|| (0.15, true)));
                    self.subscribe(crate::events::EV_ENEMY_DAMAGE, "geo res", move |sim, ev| {
                        let (e, actor) = match ev {
                            crate::events::Event::EnemyDamage { enemy, actor, .. } => (*enemy, *actor),
                            _ => return,
                        };
                        if sim.active == actor && geo_active(sim) {
                            sim.add_enemy_resist_mod(e, "geo-res", Element::Geo, -0.2, 900, true);
                        }
                    });
                    let mut m = new_stats();
                    m[DMG_P] = 0.15;
                    for idx in 0..self.chars.len() {
                        let b = m;
                        self.add_attack_mod(
                            idx,
                            "geo-res",
                            -1,
                            false,
                            Box::new(move |sim, ci, _, _, _| {
                                if sim.active == ci && geo_active(sim) {
                                    Some(b)
                                } else {
                                    None
                                }
                            }),
                        );
                    }
                }
                _ => {}
            }
        }
        self.setup_ascendant_gleam();
    }

    pub fn setup_ascendant_gleam(&mut self) {
        if self.get_moonsign_level() < 2 {
            return;
        }
        let buff = std::rc::Rc::new(std::cell::Cell::new(0.0f64));
        let src = std::rc::Rc::new(std::cell::Cell::new(-1i32));
        for &ev_id in &[crate::events::EV_SKILL, crate::events::EV_BURST] {
            let b = buff.clone();
            let s = src.clone();
            let key = if ev_id == crate::events::EV_SKILL {
                "ascendant-gleam-on-skill"
            } else {
                "ascendant-gleam-on-burst"
            };
            self.subscribe(ev_id, key, move |sim, _ev| {
                let ci = sim.active;
                if sim.chars[ci].moonsign != 0 {
                    return;
                }
                let cur_src = sim.f;
                s.set(cur_src);
                for i in 0..sim.chars.len() {
                    let b_read = b.clone();
                    sim.add_react_bonus_mod(
                        i,
                        "ascendant-gleam",
                        1200,
                        false,
                        Box::new(move |_, _, ai| {
                            if tag::is_lunar(ai.attack_tag) {
                                b_read.get()
                            } else {
                                0.0
                            }
                        }),
                    );
                }
                fn update(
                    sim: &mut Sim,
                    ci: usize,
                    cur_src: i32,
                    b: std::rc::Rc<std::cell::Cell<f64>>,
                    s: std::rc::Rc<std::cell::Cell<i32>>,
                ) {
                    if s.get() != cur_src || !sim.mod_active(ci, "ascendant-gleam") {
                        return;
                    }
                    let val = match sim.chars[ci].element {
                        Element::Electro | Element::Pyro | Element::Cryo => {
                            let atk = sim.non_extra_stat(ci, BASE_ATK) * (1.0 + sim.non_extra_stat(ci, ATKP))
                                + sim.non_extra_stat(ci, ATK);
                            (atk * 0.009 / 100.0).min(0.36)
                        }
                        Element::Hydro => {
                            let hp = crate::combat::fma_f64(
                                sim.non_extra_stat(ci, BASE_HP),
                                1.0 + sim.non_extra_stat(ci, HPP),
                                sim.non_extra_stat(ci, HP),
                            );
                            (hp * 0.006 / 1000.0).min(0.36)
                        }
                        Element::Dendro | Element::Anemo => (sim.non_extra_stat(ci, EM) * 0.0225 / 100.0).min(0.36),
                        Element::Geo => {
                            let def = sim.non_extra_stat(ci, BASE_DEF) * (1.0 + sim.non_extra_stat(ci, DEFP))
                                + sim.non_extra_stat(ci, DEF);
                            (def * 0.01 / 100.0).min(0.36)
                        }
                        _ => return,
                    };
                    b.set(val);
                    sim.add_task(Box::new(move |sim| update(sim, ci, cur_src, b, s)), 60);
                }
                update(sim, ci, cur_src, b.clone(), s.clone());
            });
        }
    }

    pub fn setup_on_normal_hit_energy(&mut self) {
        let inc = [0.05, 0.10, 0.04, 0.05, 0.10];
        self.subscribe(crate::events::EV_ENEMY_DAMAGE, "random-energy-restore-on-hit", move |sim, ev| {
            let (actor, attack_tag) = match ev {
                crate::events::Event::EnemyDamage { actor, attack_tag, .. } => (*actor, *attack_tag),
                _ => return,
            };
            if attack_tag != tag::NORMAL && attack_tag != tag::EXTRA {
                return;
            }
            if sim.na_energy_icd > sim.f || actor != sim.active {
                return;
            }
            let class = sim.chars[actor].weapon_class as usize;
            let chance = sim.na_energy[actor][class];
            if sim.rng.float64() > chance {
                sim.na_energy[actor][class] += inc[class];
                return;
            }
            sim.add_energy(actor, "na-ca-on-hit", 1.0);
            sim.na_energy_icd = sim.f + 12;
            sim.na_energy[actor][class] = if sim.chars[actor].weapon_class == WeaponClass::Sword { 0.10 } else { 0.0 };
        });
        self.subscribe(crate::events::EV_CHARACTER_SWAP, "random-energy-restore-on-hit-swap", |sim, _ev| {
            for a in sim.na_energy.iter_mut() {
                for (j, v) in a.iter_mut().enumerate() {
                    *v = if j == WeaponClass::Sword as usize { 0.10 } else { 0.0 };
                }
            }
        });
    }

    pub fn setup_misc(&mut self) {
        use crate::combat::tag;
        use crate::events::{Event, EV_ENEMY_DAMAGE};
        use axis_gcsl::attr::Element;
        self.subscribe(EV_ENEMY_DAMAGE, "superconduct-phys-shred", |sim, ev| {
            if let Event::EnemyDamage { enemy, attack_tag, .. } = ev {
                if *attack_tag == tag::SUPERCONDUCT_DAMAGE {
                    sim.add_enemy_resist_mod(*enemy, "superconduct-phys-shred", Element::Physical, -0.4, 12 * 60, true);
                }
            }
        });
    }

    pub fn setup_nightsoul_burst(&mut self) {
        use crate::events::{Event, EV_ENEMY_DAMAGE};
        use axis_gcsl::attr::Element;
        let ns_count = self.natlan_char_count();
        if ns_count > 0 {
            const NS_BURST_ICD: [i32; 5] = [0, 18 * 60, 12 * 60, 9 * 60, 9 * 60];
            let trigger_cd = NS_BURST_ICD[ns_count.min(4)];
            self.subscribe(EV_ENEMY_DAMAGE, "nightsoul-burst", move |sim, ev| {
                if sim.core_status_active("nightsoul-burst-icd") {
                    return;
                }
                let Event::EnemyDamage { enemy, element, .. } = ev else {
                    return;
                };
                match element {
                    Element::Electro
                    | Element::Pyro
                    | Element::Cryo
                    | Element::Hydro
                    | Element::Dendro
                    | Element::Anemo
                    | Element::Geo => {}
                    _ => return,
                }
                let e = *enemy;
                sim.emit(Event::NightsoulBurst { enemy: e });
                sim.add_core_status("nightsoul-burst-icd", trigger_cd);
            });
        }
    }

    pub fn initialize_team(&mut self) -> Result<(), String> {
        for i in 0..self.chars.len() {
            self.update_base_stats(i)?;
            if self.debug {
                let (key, rarity, element, level, max_level, ascension, cons, weapon_key, refine, wlevel, wmax, base_stats) = {
                    let c = &self.chars[i];
                    (c.key.clone(), c.rarity, c.element.name().to_string(), c.level, c.max_level, c.ascension, c.cons, c.weapon_key.clone(), c.weapon_refine, c.weapon_level, c.weapon_max_level, c.base_stats)
                };
                let eidx = self.log_new("character", i as i32, format!("stat calc done for {key}"));
                self.log_w(eidx, "char_base", serde_json::json!({
                    "key": key, "rarity": rarity, "element": element, "level": level,
                    "max_level": max_level, "ascension": ascension, "cons": cons
                }));
                self.log_w(eidx, "weap_base", serde_json::json!({
                    "name": weapon_key, "key": weapon_key, "refine": refine,
                    "level": wlevel, "max_level": wmax
                }));
                self.log_w(eidx, "final_stats", serde_json::json!(base_stats));
            }
        }
        // Go calls SetupOnNormalHitEnergy in Core.Init before Player.InitializeTeam.
        self.setup_on_normal_hit_energy();
        self.setup_misc();
        for i in 0..self.chars.len() {
            if let Some(mut kit) = self.chars[i].kit.take() {
                let r = kit.init(self, i);
                self.chars[i].kit = Some(kit);
                r?;
            }
            for f in std::mem::take(&mut self.gear_init[i]) {
                f(self);
            }
        }
        self.setup_nightsoul_burst();
        for i in 0..self.chars.len() {
            let start_hp = self.chars[i].start_hp;
            let start_ratio = self.chars[i].start_hp_ratio;
            if start_hp > 0 && start_ratio > 0 {
                self.chars[i].hp_ratio = (start_ratio as f64 / 100.0).clamp(0.0, 1.0);
                let max_hp = self.char_max_hp(i);
                let new_hp = crate::combat::fma_f64(self.chars[i].hp_ratio, max_hp, start_hp as f64);
                self.chars[i].hp_ratio = (new_hp / max_hp).clamp(0.0, 1.0);
            } else if start_hp > 0 {
                let max_hp = self.char_max_hp(i);
                self.chars[i].hp_ratio = (start_hp as f64 / max_hp).clamp(0.0, 1.0);
            } else if start_ratio > 0 {
                self.chars[i].hp_ratio = (start_ratio as f64 / 100.0).clamp(0.0, 1.0);
            } else {
                self.chars[i].hp_ratio = 1.0;
            }
            if self.debug {
                let eidx = self.log_new("character", i as i32, "starting hp set");
                self.log_w(eidx, "starting_hp_ratio", self.chars[i].hp_ratio);
                self.log_w(eidx, "starting_hp", self.current_hp(i));
            }
        }
        let mut snaps = Vec::new();
        for i in 0..self.chars.len() {
            let (s, _) = self.trace_stats_collect(i);
            snaps.push(s);
        }
        self.initial_snapshot = snaps;
        // CharacterDetails runs at frame 0 and emits stats-check snapshots.
        for i in 0..self.chars.len() {
            let mut ai = AttackInfo::new(i, "stats-check", tag::NONE, Element::NoElement);
            let _snap = self.make_snapshot(i, &mut ai);
            if self.debug {
                let (st, _) = self.trace_stats_collect(i);
                let key = self.chars[i].key.clone();
                let eidx = self.log_new("character", i as i32, format!("{key} final stats"));
                for (k, v) in st.iter().enumerate() {
                    if *v != 0.0 {
                        self.log_w(eidx, STAT_NAMES[k], format!("{:.3}", v));
                    }
                }
            }
        }
        self.emit(crate::events::Event::Initialize);
        Ok(())
    }
}

/// Dendro resonance elemental mastery buff.
fn dendro_em_mod(em: f64) -> StatFn {
    Box::new(move |_, _| {
        let mut m = new_stats();
        m[EM] = em;
        Some(m)
    })
}
