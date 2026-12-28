//! The simulation state. `Sim` owns everything about one run; each submodule adds the part of its
//! behavior the module is named after.

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_gcsl::attr::*;
use axis_gcsl::{CharConfig, Config, TargetConfig};

use crate::action::*;
use crate::combat::*;
use crate::events::*;
use crate::geometry::*;
use crate::rng::GoRand;
use crate::stats::*;
use crate::trace::*;

mod actions;
mod areas;
mod character;
mod constructs;
mod cooldowns;
mod enemies;
mod energy;
mod gadgets;
mod health;
mod hooks;
mod kit;
mod modifiers;
mod moon;
mod nightsoul;
mod shields;
mod tasks;

pub use actions::*;
pub use character::*;
pub use constructs::*;
pub use cooldowns::*;
pub use enemies::*;
pub use gadgets::*;
pub use health::*;
pub use hooks::*;
pub use kit::*;
pub use modifiers::*;
pub use shields::*;
pub use tasks::*;

pub struct Flags {
    pub enable_hitlag: bool,
    pub def_halt: bool,
    pub damage_mode: bool,
    pub ignore_burst_energy: bool,
}

pub struct Sim {
    pub cfg: Config,
    pub source: String,
    pub f: i32,
    pub seed: i64,
    pub rng: GoRand,
    pub debug: bool,
    pub flags: Flags,
    pub custom_flags: HashMap<String, f64>,
    pub events: EventBus,
    /// Weapon and artifact `Init` callbacks, run right after their holder's kit init.
    pub gear_init: Vec<Vec<Box<dyn FnOnce(&mut Sim)>>>,
    /// Attack tag and element of the attack whose reactions are being resolved.
    pub react_ctx: (i32, Element),
    pub enemy_hit_hooks: Vec<EnemyHitHook>,
    pub statuses: HashMap<String, StatusEntry>,
    pub constructs: Vec<Construct>,
    pub shields: Vec<Shield>,
    /// Go `OnPlayerPreHPDrain`: may change the amount of HP about to be lost.
    pub pre_drain: Vec<std::rc::Rc<dyn Fn(&mut Sim, &mut Drain)>>,
    shield_hooks: HashMap<i32, std::rc::Rc<dyn Fn(&mut Sim, ShieldHook)>>,
    /// Damage sequence counters for hits on the player: (char, tag, group) -> count.
    pub player_dmg_counter: HashMap<(usize, u32, usize), usize>,
    pub shield_bonus_mods: Vec<ShieldBonusMod>,
    pub verdant_dew: i32,
    pub moonridge_dew: i32,
    pub partial_dew_count: i32,
    pub verdant_dew_expiry_frame: i32,
    pub tasks: TaskQueue,
    pub chars: Vec<Char>,
    pub active: usize,
    pub airborne: AirborneSource,
    pub char_queues: Vec<TaskQueue>,
    pub enemies: Vec<Enemy>,
    pub enemy_queues: Vec<TaskQueue>,
    pub gadgets: Vec<Gadget>,
    pub next_target_key: i32,
    pub default_target_key: i32,
    pub player_pos: Point,
    pub player_radius: f64,
    pub player_dir: Point,
    /// Index in `enemies` of the stand-in that holds the player's own auras.
    pub player_proxy: Option<usize>,
    /// Set while a stand-in reacts: listeners only care about real enemies.
    pub proxy_reacting: bool,
    pub stam: f64,
    pub last_stam_use: i32,
    pub swap_cd: i32,
    pub swap_icd: i32,
    pub dash_cd_exp: i32,
    pub dash_lockout: bool,
    pub ani: Option<ActiveAction>,
    pub anim_state: AnimState,
    pub anim_state_expiry: i32,
    pub anim_state_started: i32,
    pub anim_state_char: i32,
    /// Set by a kit when the action it returns continues the previous charged attack.
    /// Go `OnRemoved` of the action being cast: called with the state that replaces it.
    pub next_on_removed: Option<OnRemoved>,
    /// Work an attack modifier leaves for when all modifiers of the hit are evaluated.
    pub(crate) after_mods: std::cell::RefCell<Vec<Box<dyn FnOnce(&mut Sim)>>>,
    on_removed: Option<OnRemoved>,
    pub next_segmented: bool,
    pub anim_last_act: Action,
    pub last_action: LastAction,
    /// Set by a kit during `action` for the action it returns; see `ActiveAction`.
    pub normalized_next: Option<Action>,
    pub total_damage: f64,
    pub attack_sequence: i32,
    pub next_attack_id: u64,
    pub tracing: bool,
    pub trace: Option<TraceRecorder>,
    pub stats: Option<IterStats>,
    pub particle_flights: Vec<(i32, f64, Element)>,
    pub na_energy: [[f64; 5]; 4],
    pub na_energy_icd: i32,
    pub no_more_actions: bool,
    pub awaiting_action: bool,
    pub pre_action_delay: i32,
    pub queue: Vec<EvalAction>,
    pub collect_stats: bool,
    pub infusions: Vec<Option<Infusion>>,
    pub pre_dmg_hooks: Vec<(String, PreDmgHook)>,
    /// Per character `JumpModified`: a jump upgraded mid-air by a Stellar Vortex.
    pub jump_modified: Vec<i32>,
    /// Go `Player.stamPercentMod`: (modifier, done flag).
    pub stam_percent_mods: Vec<StamMod>,
    pub star_resonance: bool,
    pub electro_res_next: i32,
    pub(crate) end_frame: i32,
    pub ended: bool,
    pub initial_snapshot: Vec<Stats>,
    pub logs: Vec<crate::log::LogEvent>,
}

impl Sim {
    pub fn new(cfg: Config, source: String, seed: i64, debug: bool) -> Result<Self, String> {
        let f0 = 0;
        let player_x = cfg.player_x;
        let player_y = cfg.player_y;
        let player_radius = cfg.player_radius;
        let mut rng = GoRand::new(seed);
        let mut chars = Vec::new();
        for cc in &cfg.characters {
            let mut ch = char_from_config(cc);
            if let Some(rs) = &cc.random_substats {
                let stats = generate_rand_subs(rs, &mut rng)?;
                ch.profile_stats = stats;
                ch.base_stats = stats;
            }
            chars.push(ch);
        }
        let n = chars.len();
        let active = cfg
            .initial_char
            .as_ref()
            .and_then(|k| chars.iter().position(|c| &c.key == k))
            .ok_or_else(|| "no active character set".to_string())?;
        let mut enemies = Vec::new();
        let mut enemy_queues = Vec::new();
        let mut next_key = 1;
        for (i, t) in cfg.targets.iter().enumerate() {
            let key = next_key;
            next_key += 1;
            let _ = i;
            enemies.push(enemy_from_config(t, key)?);
            enemy_queues.push(TaskQueue::new());
        }
        if enemies.is_empty() {
            return Err("config does not contain any targets".into());
        }
        let default_target_key = enemies[0].key;
        let mut player_dir = default_direction();
        let player_pos = Point::new(player_x, player_y);
        if let Some(e) = enemies.first() {
            player_dir = calc_direction(player_pos, e.pos);
        }
        let flags = Flags {
            enable_hitlag: cfg.settings.enable_hitlag,
            def_halt: cfg.settings.def_halt,
            damage_mode: cfg.settings.damage_mode,
            ignore_burst_energy: cfg.settings.ignore_burst_energy,
        };
        let collect_stats = true;
        let enemy_count = enemies.len();
        // Go simulation/core.go: the Polestar Field pulse length is a core flag.
        let mut custom_flags = HashMap::new();
        custom_flags.insert("polestar-ms".to_string(), cfg.settings.polestar_ms as f64);
        Ok(Sim {
            rng,
            cfg,
            source,
            f: f0,
            seed,
            debug,
            flags,
            custom_flags,
            events: EventBus::new(),
            gear_init: (0..n).map(|_| Vec::new()).collect(),
            react_ctx: (0, Element::NoElement),
            enemy_hit_hooks: Vec::new(),
            statuses: HashMap::new(),
            constructs: Vec::new(),
            shields: Vec::new(),
            pre_drain: Vec::new(),
            shield_hooks: HashMap::new(),
            player_dmg_counter: HashMap::new(),
            shield_bonus_mods: Vec::new(),
            verdant_dew: 0,
            moonridge_dew: 0,
            partial_dew_count: 0,
            verdant_dew_expiry_frame: -1,
            tasks: TaskQueue::new(),
            char_queues: (0..n).map(|_| TaskQueue::new()).collect(),
            chars,
            active,
            airborne: AirborneSource::Grounded,
            enemies,
            enemy_queues,
            gadgets: Vec::new(),
            next_target_key: next_key,
            default_target_key,
            player_pos,
            player_radius,
            player_dir,
            player_proxy: None,
            proxy_reacting: false,
            stam: 240.0,
            last_stam_use: 0,
            swap_cd: 0,
            swap_icd: 60,
            dash_cd_exp: 0,
            dash_lockout: false,
            ani: None,
            anim_state: AnimState::Idle,
            anim_state_expiry: 0,
            anim_state_started: 0,
            anim_state_char: -1,
            next_segmented: false,
            anim_last_act: Action::Invalid,
            last_action: LastAction { used_at: 0, kind: Action::Invalid, char_idx: 0 },
            normalized_next: None,
            next_on_removed: None,
            after_mods: Default::default(),
            on_removed: None,
            total_damage: 0.0,
            attack_sequence: 0,
            next_attack_id: 1,
            tracing: false,
            trace: None,
            stats: if collect_stats { Some(IterStats::new(n, enemy_count, active)) } else { None },
            particle_flights: Vec::new(),
            na_energy: {
                let mut a = [[0.0; 5]; 4];
                for r in a.iter_mut() {
                    r[WeaponClass::Sword as usize] = 0.10;
                }
                a
            },
            na_energy_icd: 0,
            no_more_actions: false,
            awaiting_action: false,
            pre_action_delay: 0,
            queue: Vec::new(),
            collect_stats,
            infusions: vec![None; n],
            pre_dmg_hooks: Vec::new(),
            jump_modified: vec![0; n],
            stam_percent_mods: Vec::new(),
            star_resonance: false,
            electro_res_next: 0,
            end_frame: 0,
            ended: false,
            initial_snapshot: Vec::new(),
            logs: Vec::new(),
        })
    }
    pub fn active_char(&self) -> &Char {
        &self.chars[self.active]
    }
    pub fn active_char_mut(&mut self) -> &mut Char {
        &mut self.chars[self.active]
    }
    pub fn char_index_by_key(&self, key: &str) -> Option<usize> {
        self.chars.iter().position(|c| c.key == key)
    }
    pub fn var(&self, idx: usize, key: &str) -> f64 {
        *self.chars[idx].kit_vars.get(key).unwrap_or(&0.0)
    }
    pub fn ivar(&self, idx: usize, key: &str) -> i32 {
        self.var(idx, key) as i32
    }
    pub fn set_var(&mut self, idx: usize, key: &str, v: f64) {
        self.chars[idx].kit_vars.insert(key.to_string(), v);
    }
    pub fn add_var(&mut self, idx: usize, key: &str, v: f64) {
        let cur = self.var(idx, key);
        self.chars[idx].kit_vars.insert(key.to_string(), cur + v);
    }
}
