//! Characters and their stats.

use super::*;

pub struct Char {
    pub key: String,
    pub element: Element,
    pub weapon_key: String,
    pub weapon_class: WeaponClass,
    pub body: String,
    pub zone: String,
    pub rarity: i64,
    pub level: i32,
    pub max_level: i32,
    pub ascension: i32,
    pub cons: i32,
    pub talents: [i32; 3],
    /// Talent levels from party passives (Tartaglia, Skirk).
    pub talent_add: [i32; 3],
    pub weapon_refine: i32,
    pub weapon_level: i32,
    pub weapon_max_level: i32,
    pub sets: Vec<(String, i32)>,
    pub profile_stats: Stats,
    pub base_stats: Stats,
    pub hp_ratio: f64,
    pub hp_debt: f64,
    pub start_hp: i32,
    pub start_hp_ratio: i32,
    pub energy: f64,
    pub energy_max: f64,
    pub particle_delay: i32,
    pub(crate) particle_delay_overridden: bool,
    pub normal_counter: i32,
    pub normal_hit_num: i32,
    pub normal_con: i32,
    pub skill_con: i32,
    pub burst_con: i32,
    pub moonsign: i32,
    pub is_hexerei: bool,
    pub tags: HashMap<String, i32>,
    pub mods: Vec<Mod>,
    pub cooldowns: Vec<CooldownState>,
    pub frozen_frames: i32,
    pub time_passed: i32,
    pub remaining_dash_cd: i32,
    pub dash_lockout: bool,
    pub sealed: bool,
    pub kit: Option<Box<dyn CharacterKit>>,
    /// A kit's `Snapshot` override that also has to work while the kit is executing an action.
    pub on_snapshot: Option<std::rc::Rc<dyn Fn(&Sim, &mut AttackInfo, &mut Snapshot)>>,
    pub kit_vars: HashMap<String, f64>,
    pub params: HashMap<String, i32>,
    pub nightsoul_points: f64,
    pub nightsoul_max: f64,
    pub nightsoul_exit_f: i32,
    pub nightsoul_extend_states: Vec<AnimState>,
}

impl Char {
    /// A measured skill flight time only applies to that skill. A script
    /// override applies to all sources, even when it equals the default.
    pub fn skill_particle_delay(&self, measured: i32) -> i32 {
        if self.particle_delay_overridden { self.particle_delay } else { measured }
    }
    pub fn has_mod_active(&self, key: &str, f: i32) -> bool {
        self.mods.iter().any(|m| m.key == key && m.active(f))
    }
    pub fn mod_expiry(&self, key: &str) -> i32 {
        self.mods.iter().find(|m| m.key == key).map(|m| m.exp()).unwrap_or(0)
    }
    pub fn status_duration(&self, key: &str, f: i32) -> i32 {
        match self.mods.iter().find(|m| m.key == key) {
            Some(m) if m.exp() > f => m.exp() - f,
            _ => 0,
        }
    }
    pub fn talent_lvl(&self, which: usize) -> usize {
        let con_lvl = match which {
            0 => self.normal_con,
            1 => self.skill_con,
            _ => self.burst_con,
        };
        let mut add = -1 + self.talent_add[which.min(2)];
        if con_lvl > 0 && self.cons >= con_lvl {
            add += 3;
        }
        if add >= 4 {
            add = 4;
        }
        let lvl = self.talents[which] + add;
        lvl.max(0) as usize
    }
}

pub(super) fn char_from_config(cc: &CharConfig) -> Char {
    let mut cooldowns = Vec::new();
    for _ in 0..16 {
        cooldowns.push(CooldownState::new());
    }
    Char {
        rarity: 4,
        key: cc.key.clone(),
        element: cc.element,
        weapon_key: cc.weapon.key.clone(),
        weapon_class: WeaponClass::Sword,
        body: String::new(),
        zone: axis_data::character(&cc.key).map(|d| d.region.to_string()).unwrap_or_default(),
        level: cc.level,
        max_level: cc.max_level,
        ascension: 0,
        cons: cc.cons,
        talents: cc.talents,
        talent_add: [0; 3],
        weapon_refine: cc.weapon.refine,
        weapon_level: cc.weapon.level,
        weapon_max_level: cc.weapon.max_level,
        sets: cc.sets.clone(),
        profile_stats: cc.stats,
        base_stats: cc.stats,
        hp_ratio: 1.0,
        hp_debt: 0.0,
        start_hp: *cc.params.get("start_hp").unwrap_or(&-1),
        start_hp_ratio: *cc.params.get("start_hp%").unwrap_or(&-1),
        energy: 0.0,
        energy_max: 0.0,
        particle_delay: 100,
        particle_delay_overridden: false,
        normal_counter: 0,
        normal_hit_num: 5,
        normal_con: -1,
        skill_con: -1,
        burst_con: -1,
        moonsign: 0,
        is_hexerei: false,
        tags: HashMap::new(),
        mods: Vec::new(),
        cooldowns,
        frozen_frames: 0,
        time_passed: 0,
        remaining_dash_cd: 0,
        dash_lockout: false,
        sealed: false,
        kit: None,
        on_snapshot: None,
        kit_vars: HashMap::new(),
        params: cc.params.clone(),
        nightsoul_points: 0.0,
        nightsoul_max: -1.0,
        nightsoul_exit_f: -1,
        nightsoul_extend_states: Vec::new(),
    }
}

pub(super) fn generate_rand_subs(r: &axis_gcsl::parser::RandomSubstats, rng: &mut GoRand) -> Result<[f64; STAT_COUNT], String> {
    if r.rarity != 5 {
        return Err("sorry only 5 star artifacts supported currently".into());
    }
    const DELIM: usize = 22;
    let main_stat = |s: usize| -> f64 {
        match s {
            HP => 4780.0,
            ATK => 311.0,
            HPP | ATKP | PYRO_P | HYDRO_P | CRYO_P | ELECTRO_P | ANEMO_P | GEO_P | DENDRO_P | PHY_P => 0.466,
            DEFP => 0.583,
            EM => 186.5,
            ER => 0.518,
            CD => 0.622,
            CR => 0.311,
            HEAL => 0.359,
            _ => 0.0,
        }
    };
    let mut sub_dist = [0.0f64; DELIM];
    sub_dist[HP] = 6.0;
    sub_dist[ATK] = 6.0;
    sub_dist[DEF] = 6.0;
    sub_dist[HPP] = 4.0;
    sub_dist[ATKP] = 4.0;
    sub_dist[DEFP] = 4.0;
    sub_dist[ER] = 4.0;
    sub_dist[EM] = 4.0;
    sub_dist[CR] = 3.0;
    sub_dist[CD] = 3.0;

    let mut sub_upgrade = [[0.0f64; 4]; DELIM];
    sub_upgrade[HP] = [209.0, 239.0, 269.0, 299.0];
    sub_upgrade[DEF] = [16.0, 19.0, 21.0, 23.0];
    sub_upgrade[ATK] = [14.0, 16.0, 18.0, 19.0];
    sub_upgrade[HPP] = [0.041, 0.047, 0.053, 0.058];
    sub_upgrade[DEFP] = [0.051, 0.058, 0.066, 0.073];
    sub_upgrade[ATKP] = [0.041, 0.047, 0.053, 0.058];
    sub_upgrade[EM] = [16.0, 19.0, 21.0, 23.0];
    sub_upgrade[ER] = [0.045, 0.052, 0.058, 0.065];
    sub_upgrade[CR] = [0.027, 0.031, 0.035, 0.039];
    sub_upgrade[CD] = [0.054, 0.062, 0.07, 0.078];

    let mut stats = [0.0f64; STAT_COUNT];
    stats[ATK] = main_stat(ATK);
    stats[HP] = main_stat(HP);
    stats[r.sand] += main_stat(r.sand);
    stats[r.goblet] += main_stat(r.goblet);
    stats[r.circlet] += main_stat(r.circlet);

    let mains = [ATK, HP, r.sand, r.goblet, r.circlet];
    for m in mains {
        let mut weight = sub_dist;
        if m < DELIM {
            weight[m] = 0.0;
        }
        let upgrades = if rng.float64() <= 0.2 { 5 } else { 4 };
        let mut picked = [NO_STAT; 4];
        for slot in &mut picked {
            let sum: f64 = weight.iter().sum();
            let pick = rng.float64() * sum;
            let mut cum = 0.0;
            let mut s = NO_STAT;
            for (i, &w) in weight.iter().enumerate() {
                cum += w;
                if pick <= cum {
                    s = i;
                    break;
                }
            }
            if s == NO_STAT {
                return Err("unexpected error picking random sub; none found".into());
            }
            weight[s] = 0.0;
            stats[s] += sub_upgrade[s][rng.intn(4) as usize];
            *slot = s;
        }
        for _ in 0..upgrades {
            let s = picked[rng.intn(4) as usize];
            stats[s] += sub_upgrade[s][rng.intn(4) as usize];
        }
    }
    Ok(stats)
}

impl Sim {
    pub fn stat_value_with(&self, idx: usize, stat: usize, expired_check: bool) -> f64 {
        let c = &self.chars[idx];
        let mut val = c.base_stats[stat];
        for m in &c.mods {
            if let ModKind::Stat { affected, extra, amount, .. } = &m.kind {
                if *affected != NO_STAT && *affected != stat {
                    continue;
                }
                let _ = extra;
                if !expired_check || m.active(self.f) {
                    if let Some(st) = amount(self, idx) {
                        val += st[stat];
                    }
                }
            }
        }
        val
    }
    pub fn stat(&self, idx: usize, stat: usize) -> f64 {
        self.stat_value_with(idx, stat, true)
    }
    pub fn non_extra_stat(&self, idx: usize, stat: usize) -> f64 {
        let c = &self.chars[idx];
        let mut val = c.base_stats[stat];
        for m in &c.mods {
            if let ModKind::Stat { affected, extra, amount, .. } = &m.kind {
                if *affected != NO_STAT && *affected != stat {
                    continue;
                }
                if *extra {
                    continue;
                }
                if m.active(self.f) {
                    if let Some(st) = amount(self, idx) {
                        val += st[stat];
                    }
                }
            }
        }
        val
    }
    pub fn snapshot_stats(&self, idx: usize) -> Stats {
        let c = &self.chars[idx];
        let mut s = c.base_stats;
        for m in &c.mods {
            if let ModKind::Stat { amount, .. } = &m.kind {
                if m.active(self.f) {
                    if let Some(st) = amount(self, idx) {
                        for k in 0..STAT_COUNT {
                            s[k] += st[k];
                        }
                    }
                }
            }
        }
        s
    }
    pub fn trace_stats(&self, idx: usize, mut visit: impl FnMut(&str, &Stats)) -> Stats {
        let (s, mods) = self.trace_stats_collect(idx);
        for (k, v) in mods {
            visit(&k, &v);
        }
        s
    }
    pub fn trace_stats_collect(&self, idx: usize) -> (Stats, Vec<(String, Stats)>) {
        let c = &self.chars[idx];
        let mut s = c.base_stats;
        let mut mods = Vec::new();
        for m in &c.mods {
            if let ModKind::Stat { preview, amount, .. } = &m.kind {
                if !m.active(self.f) && m.exp() != -1 {
                    continue;
                }
                let vals = match preview {
                    Some(p) => p(self, idx),
                    None => amount(self, idx),
                };
                if let Some(v) = vals {
                    if v.iter().any(|x| *x != 0.0) {
                        mods.push((m.key.clone(), v));
                        for k in 0..STAT_COUNT {
                            s[k] += v[k];
                        }
                    }
                }
            }
        }
        s[ATK] = stats_total_atk(&s);
        s[HP] = stats_max_hp(&s);
        s[DEF] = stats_total_def(&s);
        s[ATKP] = 0.0;
        s[HPP] = 0.0;
        s[DEFP] = 0.0;
        (s, mods)
    }
    pub fn char_total_atk(&self, idx: usize) -> f64 {
        let base = self.stat(idx, BASE_ATK);
        let atkp = self.stat(idx, ATKP);
        let atk = self.stat(idx, ATK);
        base * (1.0 + atkp) + atk
    }
    pub fn char_total_def(&self, idx: usize) -> f64 {
        let base = self.stat(idx, BASE_DEF);
        let defp = self.stat(idx, DEFP);
        let def = self.stat(idx, DEF);
        base * (1.0 + defp) + def
    }
}
