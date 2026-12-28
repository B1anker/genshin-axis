use std::cell::RefCell;
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};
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

pub struct TaskItem {
    pub execute_by: i32,
    pub id: u64,
    pub f: Box<dyn FnOnce(&mut Sim)>,
}
impl PartialEq for TaskItem {
    fn eq(&self, o: &Self) -> bool {
        self.execute_by == o.execute_by && self.id == o.id
    }
}
impl Eq for TaskItem {}
impl PartialOrd for TaskItem {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for TaskItem {
    fn cmp(&self, o: &Self) -> Ordering {
        // BinaryHeap is a max-heap; reverse so earliest (execute_by, id) comes first.
        (o.execute_by, o.id).cmp(&(self.execute_by, self.id))
    }
}

pub struct TaskQueue {
    heap: BinaryHeap<TaskItem>,
    counter: u64,
}

impl TaskQueue {
    pub fn new() -> Self {
        TaskQueue { heap: BinaryHeap::new(), counter: 0 }
    }
    pub fn add(&mut self, f: Box<dyn FnOnce(&mut Sim)>, delay: i32, current_frame: i32) {
        let id = self.counter;
        self.counter += 1;
        self.heap.push(TaskItem { execute_by: current_frame + delay, id, f });
    }
    pub fn extend(&mut self, delay: i32) {
        let items: Vec<TaskItem> = self.heap.drain().collect();
        self.heap = items
            .into_iter()
            .map(|mut it| {
                it.execute_by += delay;
                it
            })
            .collect();
    }
    pub fn is_due(&self, f: i32) -> bool {
        self.heap.peek().map(|t| t.execute_by <= f).unwrap_or(false)
    }
    pub fn pop_due(&mut self, f: i32) -> Option<TaskItem> {
        if self.is_due(f) {
            self.heap.pop()
        } else {
            None
        }
    }
    pub fn len(&self) -> usize {
        self.heap.len()
    }
}

pub type OnRemoved = Box<dyn FnOnce(&mut Sim, AnimState)>;
pub type StatFn = Box<dyn Fn(&Sim, usize) -> Option<Stats>>;
pub type AttackFn = Box<dyn Fn(&Sim, usize, &AttackInfo, i32, bool) -> Option<Stats>>;
pub type EnemyHitHook = Rc<RefCell<dyn FnMut(&mut Sim, &mut AttackEvent, usize)>>;
pub type ReactFn = Box<dyn Fn(&Sim, usize, &AttackInfo) -> f64>;
pub type CdFn = Box<dyn Fn(Action) -> f64>;
pub type HealFn = Box<dyn Fn(&Sim, usize) -> f64>;

pub enum ModKind {
    Status,
    Stat { affected: usize, extra: bool, amount: StatFn, preview: Option<StatFn> },
    Attack(AttackFn),
    ReactBonus(ReactFn),
    Cooldown(CdFn),
    HealBonus(HealFn),
}

/// What a modifier does beyond the stats it returns; see `Sim::set_mod_hooks`.
#[derive(Clone, Default)]
pub struct ModHooks {
    /// Stat modifier: runs whenever the holder's stats are snapshotted for an attack.
    pub on_snapshot: Option<Rc<dyn Fn(&mut Sim)>>,
    /// Attack modifier: changes the attack itself, just before the modifier's stats are added.
    pub on_attack: Option<Rc<dyn Fn(&Sim, &mut AttackInfo)>>,
    /// Attack modifier: fills in how a traced bonus was calculated.
    pub trace: Option<Rc<dyn Fn(&Sim, &mut TraceSource)>>,
}

pub struct Mod {
    pub key: String,
    pub dur: i32,
    pub hitlag: bool,
    pub expiry: i32,
    pub extension: i32,
    pub event_idx: usize,
    pub trace_owner: Option<usize>,
    pub kind: ModKind,
    pub hooks: ModHooks,
}

impl Mod {
    pub fn exp(&self) -> i32 {
        if self.expiry == -1 {
            -1
        } else {
            self.expiry + self.extension
        }
    }
    pub fn active(&self, f: i32) -> bool {
        let e = self.exp();
        e > f || e == -1
    }
}

pub struct CooldownState {
    pub queue: Vec<i32>,
    pub started: i32,
    pub charges: i32,
    pub max_charges: i32,
    pub additional: i32,
    pub token: u64,
}

impl CooldownState {
    fn new() -> Self {
        CooldownState { queue: Vec::new(), started: 0, charges: 1, max_charges: 1, additional: 0, token: 0 }
    }
}

pub trait CharacterKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String>;
    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String>;
    fn reset_normal_counter(&self, _vars: &mut HashMap<String, f64>) {}
    fn condition(&mut self, _sim: &Sim, _idx: usize, _fields: &[String]) -> Option<Result<f64, String>> {
        None
    }
    fn on_enemy_hit_event(&mut self, _sim: &mut Sim, _idx: usize, _atk: &mut AttackEvent, _enemy: usize) {}
    fn action_ready(&self, _sim: &Sim, _idx: usize, _action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        None
    }
    fn on_enemy_hit(&mut self, _sim: &Sim, _idx: usize, _atk: &mut AttackInfo, _enemy: usize) {}
    fn on_team_enemy_hit(&mut self, _sim: &mut Sim, _owner: usize, _actor: usize, _atk: &mut AttackInfo, _enemy: usize) {}
    fn action_stam(&self, _sim: &Sim, _idx: usize, _action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        None
    }
    fn allow_charge_without_normal(&self, _sim: &Sim, _idx: usize) -> bool {
        false
    }
    fn next_queue_item_is_valid(&self, _sim: &Sim, _idx: usize, _action: Action) -> Option<Result<(), String>> {
        None
    }
    // Go CharWrapper cooldown/charge overrides (templates dispatch back to the kit).
    fn cooldown(&self, _sim: &Sim, _idx: usize, _action: Action) -> Option<i32> {
        None
    }
    fn charges(&self, _sim: &Sim, _idx: usize, _action: Action) -> Option<i32> {
        None
    }
    fn reset_action_cooldown(&mut self, _sim: &mut Sim, _idx: usize, _action: Action) -> bool {
        false
    }
    fn reduce_action_cooldown(&mut self, _sim: &mut Sim, _idx: usize, _action: Action, _v: i32) -> bool {
        false
    }
    fn lunar_extra_hit_chance(&self, _sim: &Sim, _idx: usize, _reaction: &str) -> f64 {
        0.0
    }
    /// Whether casting `Action::Skill` with these parameters counts as using the skill (`Event::Skill`).
    fn counts_as_skill_use(&self, _params: &HashMap<String, i32>) -> bool {
        true
    }
    /// Keep the normal attack combo when anyone uses something other than a normal attack.
    fn keeps_normal_combo(&self, _sim: &Sim, _idx: usize) -> bool {
        false
    }
    /// An action this character has to take on field before `next` may be swapped in.
    fn action_before_swap(&self, _sim: &Sim, _idx: usize, _next: usize) -> Option<(Action, HashMap<String, i32>)> {
        None
    }
    /// Describe a burst that is not paid for with a full energy bar. `burst` starts as the energy bar.
    fn trace_burst(&self, _sim: &Sim, _idx: usize, _burst: &mut BurstState) {}
    fn can_receive_heal(&self, _idx: usize, _caller: usize, _message: &str) -> bool { true }
    fn intercept_heal(&mut self, _sim: &mut Sim, _idx: usize, _caller: usize, _message: &str, _amount: f64) -> bool { false }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any;
    fn as_any(&self) -> &dyn std::any::Any;
}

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

pub enum EnemyModKind {
    Status,
    Resist { ele: Element, value: f64 },
    Def { value: f64 },
}

pub struct EnemyMod {
    pub key: String,
    pub hitlag: bool,
    pub expiry: i32,
    pub extension: i32,
    pub event_idx: usize,
    pub kind: EnemyModKind,
}

impl EnemyMod {
    pub fn exp(&self) -> i32 {
        if self.expiry == -1 {
            -1
        } else {
            self.expiry + self.extension
        }
    }
}

pub struct Enemy {
    pub key: i32,
    pub level: i32,
    pub resists: [f64; 10],
    pub pos: Point,
    pub radius: f64,
    pub alive: bool,
    pub hp: f64,
    pub max_hp: f64,
    pub damage_taken: f64,
    pub last_particle_drop: i32,
    pub particle_drop_index: i32,
    pub mods: Vec<EnemyMod>,
    pub frozen_frames: i32,
    pub tags: HashMap<String, i32>,
    pub icd_tag_until: HashMap<(usize, u32, usize), i32>,
    pub icd_tag_counter: HashMap<(usize, u32, usize), i32>,
    pub icd_dmg_on_timer: HashMap<(usize, u32, usize), bool>,
    pub icd_dmg_counter: HashMap<(usize, u32, usize), i32>,
    // reactable
    pub dura: [[f64; 4]; mod_key::END],
    pub decay_rate: [f64; mod_key::END],
    pub live: u16,
    pub ec_atk: Option<AttackInfo>,
    pub ec_snapshot: Option<Snapshot>,
    pub ec_tick_src: i32,
    pub lc_atk_owner: usize,
    pub overload_gcd: i32,
    pub superconduct_gcd: i32,
    pub shatter_gcd: i32,
    pub swirl_electro_gcd: i32,
    pub swirl_hydro_gcd: i32,
    pub swirl_cryo_gcd: i32,
    pub swirl_pyro_gcd: i32,
    pub crystallize_gcd: i32,
    pub burning_atk: Option<AttackInfo>,
    pub burning_snapshot: Option<Snapshot>,
    pub burning_tick_src: i32,
    pub freeze_resist: f64,
    pub particle_drop_threshold: f64,
    pub particle_drop_count: f64,
    pub particle_element: Element,
    pub particle_drops: Option<&'static [axis_data::MonsterHpDrop]>,
    /// Stand-in for the auras of a gadget or the player: never alive, so never a target.
    pub proxy: bool,
}

impl Enemy {
    pub fn aura_dura(&self, key: usize) -> f64 {
        let d = &self.dura[key];
        d[0].max(d[1]).max(d[2]).max(d[3])
    }
    /// Go `AuraContains`: any reaction mod key carrying this element with durability
    /// above zero (so Pyro also matches a burning aura, Frozen matches the frozen aura).
    pub fn has_aura(&self, ele: Element) -> bool {
        if ele == Element::NoElement {
            return false;
        }
        (0..mod_key::END).any(|k| mod_key::element_of(k) == ele && self.aura_dura(k) > ZERO_DUR)
            || (ele == Element::Cryo && self.aura_dura(mod_key::FROZEN) > ZERO_DUR)
    }
}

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

pub struct ActiveAction {
    pub char_idx: usize,
    pub started: i32,
    pub act: Action,
    pub info: ActionInfo,
    pub time_passed: f64,
    pub normalized: f64,
    /// Go `UseNormalizedTime`: this action may follow without waiting out hitlag.
    pub normalized_next: Option<Action>,
}

#[derive(Clone)]
pub struct LastAction {
    pub used_at: i32,
    pub kind: Action,
    pub char_idx: usize,
}

pub struct Flags {
    pub enable_hitlag: bool,
    pub def_halt: bool,
    pub damage_mode: bool,
    pub ignore_burst_energy: bool,
}

#[derive(Clone)]
pub struct EvalAction {
    pub char_key: String,
    pub action: Action,
    pub params: HashMap<String, i32>,
}

pub struct StatusEntry {
    pub expiry: i32,
    event_idx: usize,
}

/// Status that turns its holder's next jump into a `AirborneSource::Xianyun` one.
pub const XIANYUN_AIRBORNE_KEY: &str = "xianyun-airborne-buff";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AirborneSource {
    Grounded,
    Xianyun,
    StellarSwirl,
}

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

/// What just happened to a shield, for `Sim::on_shield`.
#[derive(Clone, Copy, Debug)]
pub enum ShieldHook {
    Expire,
    Overwrite,
    Damage { dmg: f64, broke: bool },
}

/// Go `shield.Type` (iota order).
pub mod shield_type {
    pub const CRYSTALLIZE: i32 = 0;
    pub const NOELLE_SKILL: i32 = 1;
    pub const NOELLE_A1: i32 = 2;
    pub const ZHONGLI_JADE_SHIELD: i32 = 3;
    pub const DIONA_SKILL: i32 = 4;
    pub const BEIDOU_THUNDER_SHIELD: i32 = 5;
    pub const BEIDOU_C1: i32 = 6;
    pub const XINYAN_SKILL: i32 = 7;
    pub const XINYAN_C2: i32 = 8;
    pub const KAEYA_C4: i32 = 9;
    pub const YANFEI_C4: i32 = 10;
    pub const BELL: i32 = 11;
    pub const YUNJIN_SKILL: i32 = 12;
    pub const THOMA_SKILL: i32 = 13;
    pub const CANDACE_SKILL: i32 = 14;
    pub const LAYLA_SKILL: i32 = 15;
    pub const BAIZHU_BURST: i32 = 16;
    pub const KIRARA_SKILL: i32 = 17;
    pub const TRAVELER_HYDRO_C4: i32 = 18;
    pub const SIGEWINNE_C2: i32 = 19;
    pub const LANYAN_SHIELD: i32 = 20;
    pub const CITLALI_SKILL: i32 = 21;
    pub const DAHLIA_BURST: i32 = 22;
    pub const INEFFA_SKILL: i32 = 23;
    pub const COLUMBINA_C1: i32 = 24;
    pub const NICOLE_SKILL: i32 = 25;
    pub const VALERIY_SKILL: i32 = 26;
    pub const DANICA_SKILL: i32 = 27;
}

pub struct StamMod {
    pub key: String,
    pub expiry: i32,
    pub amount: Box<dyn Fn(&Sim, Action) -> (f64, bool)>,
    pub done: std::cell::Cell<bool>,
}

pub struct ShieldBonusMod {
    pub key: String,
    pub expiry: i32,
    pub amount: Box<dyn Fn() -> (f64, bool)>,
}

/// Mirrors Go's `shield.Tmpl`: a shield with a type, an element and a HP pool.
#[derive(Clone, Debug)]
pub struct Shield {
    pub key: String,
    /// -1 protects only the active character; otherwise a character index.
    pub target: i32,
    pub owner: usize,
    pub typ: i32,
    pub hp: f64,
    pub expiry: i32,
    pub ele: Element,
    /// Crystallize shields snapshot an EM strength bonus.
    pub em_bonus: f64,
}

/// One party heal emits an event per member, all sharing the initial HP check.
#[derive(Clone, Copy)]
pub struct PartyHeal {
    was_full: bool,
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

#[derive(Clone)]
pub struct Drain<'a> {
    pub target: usize,
    pub ability: &'a str,
    pub amount: f64,
    pub external: bool,
}

#[derive(Clone)]
pub struct Infusion {
    pub key: String,
    pub ele: Element,
    pub tags: Vec<i32>,
    pub expiry: f64,
    pub can_be_overridden: bool,
    pub ignore_override: bool,
}

#[derive(Clone)]
pub struct ShieldEntry {
    pub ele: Element,
    pub hp: f64,
    pub expiry: i32,
}

pub type PreDmgHook = Rc<RefCell<dyn FnMut(&mut Sim, &mut AttackEvent, usize)>>;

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

    pub fn swap_icd(&self) -> i32 {
        self.swap_icd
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

    // ---- tasks ----
    pub fn add_task(&mut self, f: Box<dyn FnOnce(&mut Sim)>, delay: i32) {
        let fnow = self.f;
        self.tasks.add(f, delay, fnow);
    }
    pub fn queue_char_task(&mut self, idx: usize, f: Box<dyn FnOnce(&mut Sim)>, delay: i32) {
        if delay == 0 {
            f(self);
        } else {
            let fnow = self.f;
            self.char_queues[idx].add(f, delay, fnow);
        }
    }
    pub fn queue_enemy_task(&mut self, idx: usize, f: Box<dyn FnOnce(&mut Sim)>, delay: i32) {
        if delay == 0 {
            f(self);
        } else {
            let fnow = self.f;
            self.enemy_queues[idx].add(f, delay, fnow);
        }
    }
    pub fn run_core_tasks(&mut self) {
        loop {
            let t = match self.tasks.pop_due(self.f) {
                Some(t) => t,
                None => break,
            };
            (t.f)(self);
        }
    }
    pub fn run_char_queue(&mut self, idx: usize) {
        loop {
            let t = match self.char_queues[idx].pop_due(self.f) {
                Some(t) => t,
                None => break,
            };
            (t.f)(self);
        }
    }
    pub fn run_enemy_queue(&mut self, idx: usize) {
        loop {
            let t = match self.enemy_queues[idx].pop_due(self.f) {
                Some(t) => t,
                None => break,
            };
            (t.f)(self);
        }
    }

    // ---- events ----
    pub fn subscribe<F: FnMut(&mut Sim, &Event) + 'static>(&mut self, ev: EventKind, key: &str, f: F) {
        let f = RefCell::new(f);
        self.events.subscribe(ev, key, Rc::new(move |s, e| (f.borrow_mut())(s, e)));
    }
    /// Re-entrant subscription: `f` keeps its state in cells.
    pub fn on<F: Fn(&mut Sim, &Event) + 'static>(&mut self, ev: EventKind, key: &str, f: F) {
        self.events.subscribe(ev, key, Rc::new(f));
    }
    pub fn unsubscribe(&mut self, ev: EventKind, key: &str) {
        self.events.unsubscribe(ev, key);
    }
    pub fn subscribe_apply_attack<F: FnMut(&mut Sim, usize, &mut AttackEvent) + 'static>(&mut self, key: &str, f: F) {
        let f = RefCell::new(f);
        self.events.apply_attack.subscribe(key, Rc::new(move |s, e, a| (f.borrow_mut())(s, e, a)));
    }
    pub fn unsubscribe_apply_attack(&mut self, key: &str) {
        self.events.apply_attack.unsubscribe(key);
    }
    fn trace_hook_around<F: FnOnce(&mut Sim, &mut AttackEvent)>(&mut self, key: &str, stage: &'static str, ae: &mut AttackEvent, f: F) {
        if !self.tracing {
            f(self, ae);
            return;
        }
        let st = ae.info.element.dmg_stat();
        let b_flat = ae.info.flat_dmg;
        let b_elev = ae.info.elevation;
        let b_dmg = ae.snapshot.stats[DMG_P];
        let b_ele = if st != NO_STAT { ae.snapshot.stats[st] } else { 0.0 };
        let b_cr = ae.snapshot.stats[CR];
        let b_cd = ae.snapshot.stats[CD];
        let n_flat = ae.info.trace_flat.len();
        let n_elev = ae.info.trace_elevation.len();
        let n_bonus = ae.snapshot.trace_bonuses.len();
        f(self, ae);
        if n_flat == ae.info.trace_flat.len() {
            let d = ae.info.flat_dmg - b_flat;
            if d != 0.0 {
                ae.info.trace_flat.push(TraceSource::base(key, stage, d));
            }
        }
        if n_elev == ae.info.trace_elevation.len() {
            let d = ae.info.elevation - b_elev;
            if d.abs() > 1e-12 {
                ae.info.trace_elevation.push(TraceSource::base(key, stage, d));
            }
        }
        if n_bonus == ae.snapshot.trace_bonuses.len() {
            let mut push_b = |col: usize, d: f64| {
                if d.abs() > 1e-12 {
                    let mut src = TraceSource::base(key, stage, d);
                    src.column = col;
                    ae.snapshot.trace_bonuses.push(src);
                }
            };
            push_b(DMG_P, ae.snapshot.stats[DMG_P] - b_dmg);
            if st != NO_STAT {
                push_b(st, ae.snapshot.stats[st] - b_ele);
            }
            push_b(CR, ae.snapshot.stats[CR] - b_cr);
            push_b(CD, ae.snapshot.stats[CD] - b_cd);
        }
    }
    fn run_attack_hooks(&mut self, hooks: Vec<(String, AttackHook)>, enemy: usize, ae: &mut AttackEvent) {
        for (key, hook) in hooks {
            self.trace_hook_around(&key, "event", ae, |sim, ae| hook(sim, enemy, ae));
        }
    }
    pub fn emit_apply_attack(&mut self, enemy: usize, ae: &mut AttackEvent) {
        let hooks = self.events.apply_attack.active().map(|(k, h)| (k.to_string(), h.clone())).collect();
        self.run_attack_hooks(hooks, enemy, ae);
    }
    pub fn subscribe_special_contrib<F: FnMut(&mut Sim, usize, &mut AttackEvent) + 'static>(&mut self, key: &str, f: F) {
        let f = RefCell::new(f);
        self.events.special_contrib.subscribe(key, Rc::new(move |s, e, a| (f.borrow_mut())(s, e, a)));
    }
    pub fn unsubscribe_special_contrib(&mut self, key: &str) {
        self.events.special_contrib.unsubscribe(key);
    }
    pub fn emit_special_contrib(&mut self, enemy: usize, ae: &mut AttackEvent) {
        let hooks = self.events.special_contrib.active().map(|(k, h)| (k.to_string(), h.clone())).collect();
        self.run_attack_hooks(hooks, enemy, ae);
    }
    pub fn subscribe_enemy_hit<F: FnMut(&mut Sim, usize, &mut AttackEvent) + 'static>(&mut self, key: &str, f: F) {
        let f = RefCell::new(f);
        self.events.enemy_hit.subscribe(key, Rc::new(move |s, e, a| (f.borrow_mut())(s, e, a)));
    }
    pub fn unsubscribe_enemy_hit(&mut self, key: &str) {
        self.events.enemy_hit.unsubscribe(key);
    }
    pub fn emit_enemy_hit_mut(&mut self, enemy: usize, ae: &mut AttackEvent) {
        let hooks = self.events.enemy_hit.active().map(|(k, h)| (k.to_string(), h.clone())).collect();
        self.run_attack_hooks(hooks, enemy, ae);
    }

    // ---- moonsign & verdant dew ----
    pub fn get_moonsign_level(&self) -> i32 {
        self.chars.iter().map(|c| c.moonsign).sum()
    }
    pub fn get_hexerei_count(&self) -> i32 {
        self.chars.iter().filter(|c| c.is_hexerei).count() as i32
    }
    pub fn verdant_dew_tick(&mut self) {
        if self.verdant_dew >= 3 || self.verdant_dew_expiry_frame < self.f {
            return;
        }
        if self.verdant_dew_expiry_frame == self.f && self.debug {
            self.log_new("element", -1, "verdant dew generation stopped");
        }
        self.advance_verdant_dew(1);
    }
    fn advance_verdant_dew(&mut self, frames: i32) {
        const PERIOD: i32 = 146;
        self.partial_dew_count += frames;
        if self.partial_dew_count >= PERIOD {
            self.add_verdant_dew();
            self.partial_dew_count = if self.verdant_dew == 3 { 0 } else { self.partial_dew_count - PERIOD };
        }
    }
    pub fn on_lunar_bloom(&mut self) {
        // The first dew after an inactive interval takes ~140 frames, then 146.
        // Refreshing an active window or spending from the cap gives no head start.
        if self.verdant_dew_expiry_frame < self.f && self.verdant_dew < 3 {
            self.advance_verdant_dew(6);
        }
        self.verdant_dew_expiry_frame = self.f + 149;
    }
    pub fn dew(&self) -> i32 {
        self.verdant_dew + self.moonridge_dew
    }
    pub fn set_verdant_dew(&mut self, amt: i32) {
        self.verdant_dew = amt.clamp(0, 3);
    }
    pub fn add_verdant_dew(&mut self) {
        if self.verdant_dew >= 3 {
            return;
        }
        self.verdant_dew += 1;
        if self.debug {
            let v = self.verdant_dew;
            let eidx = self.log_new("element", -1, format!("verdant dew gained: {v}"));
            self.log_w(eidx, "max", 3);
        }
    }
    pub fn add_moonridge_dew(&mut self) {
        if self.moonridge_dew >= 3 {
            return;
        }
        self.moonridge_dew += 1;
        if self.debug {
            let v = self.moonridge_dew;
            let eidx = self.log_new("element", -1, format!("moonridge dew gained: {v}"));
            self.log_w(eidx, "max", 3);
        }
    }
    pub fn consume_dew(&mut self, amt: i32) -> i32 {
        let mut consumed = 0;
        if self.verdant_dew > 0 {
            let c = amt.min(self.verdant_dew);
            self.verdant_dew -= c;
            consumed += c;
            if self.debug {
                let v = self.verdant_dew;
                let eidx = self.log_new("element", -1, format!("{c} verdant dew consumed: {v}"));
                self.log_w(eidx, "max", 3);
            }
        }
        if consumed == amt {
            return consumed;
        }
        if self.moonridge_dew > 0 {
            let c = (amt - consumed).min(self.moonridge_dew);
            self.moonridge_dew -= c;
            consumed += c;
            if self.debug {
                let v = self.moonridge_dew;
                let eidx = self.log_new("element", -1, format!("{c} moonridge dew consumed: {v}"));
                self.log_w(eidx, "max", 3);
            }
        }
        consumed
    }

    // ---- global statuses ----
    pub fn status_add(&mut self, key: &str, dur: i32) {
        self.add_core_status(key, dur);
    }
    pub fn status_duration(&self, key: &str) -> i32 {
        match self.statuses.get(key) {
            Some(s) if s.expiry == -1 => -1,
            Some(s) if s.expiry > self.f => s.expiry - self.f,
            _ => 0,
        }
    }
    pub fn status_delete(&mut self, key: &str) {
        self.delete_core_status(key);
    }

    // ---- constructs ----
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

    // ---- shields ----
    /// `add_typed_shield` with the common fields spelled out; `dur` counts from this frame.
    pub fn add_shield(&mut self, owner: usize, typ: i32, key: &str, target: i32, hp: f64, dur: i32, ele: Element) {
        self.add_typed_shield(Shield { key: key.to_string(), target, owner, typ, hp, expiry: self.f + dur, ele, em_bonus: 0.0 });
    }
    /// Go `Shields.Add`: a typed shield replaces the previous shield of the same type
    /// and target, then every OnShielded listener runs.
    pub fn add_typed_shield(&mut self, shd: Shield) {
        let typ = shd.typ;
        let target = shd.target;
        let owner = shd.owner;
        let old = self.shields.iter().position(|s| s.typ == typ && s.target == target);
        if self.debug {
            let i = self.log_new("shield", -1, if old.is_some() { "shield overridden" } else { "shield added" });
            self.log_w(i, "overwrite", old.is_some());
            self.log_w(i, "name", shd.key.clone());
            self.log_w(i, "hp", shd.hp);
            self.log_w(i, "ele", shd.ele as i32);
            self.log_w(i, "expiry", shd.expiry);
        }
        match old {
            Some(i) => {
                self.shield_hook(typ, ShieldHook::Overwrite);
                self.shields[i] = shd;
            }
            None => self.shields.push(shd),
        }
        self.emit(Event::Shielded { typ, target, owner });
    }
    /// React to what happens to shields of `typ` (Go: a kit's own `Shield` implementation).
    pub fn on_shield(&mut self, typ: i32, f: impl Fn(&mut Sim, ShieldHook) + 'static) {
        self.shield_hooks.insert(typ, std::rc::Rc::new(f));
    }
    fn shield_hook(&mut self, typ: i32, what: ShieldHook) {
        if let Some(f) = self.shield_hooks.get(&typ).cloned() {
            f(self, what);
        }
    }
    pub fn shield_of_type(&self, typ: i32) -> Option<&Shield> {
        self.shields.iter().find(|s| s.typ == typ)
    }
    pub fn character_is_shielded(&self, char: usize, active: usize) -> bool {
        self.shields.iter().any(|s| (s.target == -1 && char == active) || s.target == char as i32)
    }
    pub fn player_is_shielded(&self) -> bool {
        self.character_is_shielded(self.active, self.active)
    }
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
    /// Go `Shields.OnDamage`: every shield covering `char` takes the hit; the best one decides
    /// how much gets through.
    pub fn shields_on_damage(&mut self, char: usize, dmg: f64, ele: Element) -> f64 {
        let bonus = self.shield_bonus();
        let mut min_taken = dmg;
        let mut broken = Vec::new();
        for i in 0..self.shields.len() {
            let s = &mut self.shields[i];
            if (s.target == -1 && char != self.active) || (s.target != -1 && char as i32 != s.target) {
                continue;
            }
            let mut same = 1.0;
            if ele == s.ele { same = 2.5; }
            if ele == Element::Geo { same = 1.5; }
            let previous = s.hp;
            let block = s.hp * same * (1.0 + (bonus + s.em_bonus));
            s.hp -= s.hp * (dmg / block);
            if s.hp < 0.0 { s.hp = 0.0; }
            let taken = (dmg - block).max(0.0);
            min_taken = min_taken.min(taken);
            let broke = s.hp == 0.0;
            let (typ, target) = (s.typ, s.target);
            self.shield_hook(typ, ShieldHook::Damage { dmg, broke });
            if self.debug {
                let s = &self.shields[i];
                let (name, ele, hp, expiry) = (s.key.clone(), s.ele as i32, s.hp, s.expiry);
                let l = self.log_new("shield", -1, "shield taking damage");
                self.log_w(l, "name", name.clone());
                self.log_w(l, "ele", ele);
                self.log_w(l, "dmg", dmg);
                self.log_w(l, "previous_hp", previous);
                self.log_w(l, "dmg_after_shield", taken);
                self.log_w(l, "current_hp", hp);
                self.log_w(l, "expiry", expiry);
                if broke {
                    let l = self.log_new("shield", -1, "shield broken");
                    self.log_w(l, "name", name);
                    self.log_w(l, "ele", ele);
                    self.log_w(l, "expiry", expiry);
                }
            }
            if broke { broken.push((typ, target)); }
        }
        self.drop_shields(broken);
        min_taken
    }
    fn drop_shields(&mut self, gone: Vec<(i32, i32)>) {
        self.shields.retain(|s| !gone.contains(&(s.typ, s.target)));
        for (typ, _) in gone {
            self.emit(Event::ShieldBreak { typ });
        }
    }
    pub fn tick_shields(&mut self) {
        let mut gone = Vec::new();
        for i in 0..self.shields.len() {
            if self.shields[i].expiry != self.f {
                continue;
            }
            let (typ, target) = (self.shields[i].typ, self.shields[i].target);
            self.shield_hook(typ, ShieldHook::Expire);
            if self.debug {
                let (name, hp) = (self.shields[i].key.clone(), self.shields[i].hp);
                let l = self.log_new("shield", -1, "shield expired");
                self.log_w(l, "name", name);
                self.log_w(l, "hp", hp);
            }
            gone.push((typ, target));
        }
        if !gone.is_empty() {
            self.drop_shields(gone);
        }
    }
    /// Go `ShieldBonus`: active shield strength mods; a mod that reports done is dropped.
    pub fn shield_bonus(&mut self) -> f64 {
        let f = self.f;
        let mut amt = 0.0;
        self.shield_bonus_mods.retain_mut(|m| {
            if m.expiry > f || m.expiry == -1 {
                let (a, done) = (m.amount)();
                amt += a;
                return !done;
            }
            true
        });
        amt
    }
    pub fn add_shield_bonus_mod(&mut self, key: &str, dur: i32, f: Box<dyn Fn() -> (f64, bool)>) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        let m = ShieldBonusMod { key: key.to_string(), expiry, amount: f };
        match self.shield_bonus_mods.iter().position(|x| x.key == key) {
            Some(i) => self.shield_bonus_mods[i] = m,
            None => self.shield_bonus_mods.push(m),
        }
    }

    // ---- heal ----
    pub fn begin_party_heal(&self) -> PartyHeal {
        PartyHeal { was_full: self.chars.iter().all(|c| c.hp_ratio >= 1.0) }
    }
    pub fn heal_all(&mut self, caller: usize, msg: &str, src: f64, bonus: f64) {
        let party = self.begin_party_heal();
        for i in 0..self.chars.len() {
            self.heal_party_member(party, caller, i, msg, src, bonus);
        }
    }

    // ---- target queries ----
    pub fn primary_target(&self) -> usize {
        self.enemies.iter().position(|e| e.key == self.default_target_key).unwrap_or(0)
    }
    /// Go `Enemy.Kill`: the default target moves on to the enemy closest to the player.
    pub fn kill_enemy(&mut self, e: usize) {
        self.enemies[e].alive = false;
        if self.enemies[e].key != self.default_target_key {
            return;
        }
        if let Some(n) = self.closest_enemy_to(self.player_pos) {
            self.default_target_key = self.enemies[n].key;
            self.log_new("warnings", -1, "default target changed on enemy death");
            let pos = self.enemies[n].pos;
            self.player_dir = calc_direction(self.player_pos, pos);
        }
    }
    /// Matches Go `Target.IsWithinArea(a)`: tests `a.Shape.PointInShape(pos)`.
    pub fn point_in_area(&self, pos: Point, p: &AttackPattern) -> bool {
        match &p.shape {
            Shape::Circle(c) => c.point_in_shape(pos),
            Shape::Rectangle(r) => r.point_in_shape(pos),
            Shape::SingleTarget(_) => false,
        }
    }
    /// Matches Go `enemy.IsWithinArea(a)` (does not check `alive`).
    pub fn enemy_within_area(&self, e: usize, p: &AttackPattern) -> bool {
        self.point_in_area(self.enemies[e].pos, p)
    }
    pub fn enemies_within_area(&self, p: &AttackPattern) -> Vec<usize> {
        let mut out = Vec::new();
        for e in 0..self.enemies.len() {
            let en = &self.enemies[e];
            if en.alive && !p.ignored_keys.contains(&en.key) && self.point_in_area(en.pos, p) {
                out.push(e);
            }
        }
        out
    }
    pub fn random_enemy_within_area(&mut self, p: &AttackPattern) -> Option<usize> {
        let list = self.enemies_within_area(p);
        if list.is_empty() {
            return None;
        }
        let idx = self.rng.intn(list.len() as i32) as usize;
        Some(list[idx])
    }

    // ---- infusions & enemy status/def mods ----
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
    pub fn add_char_infusion(&mut self, idx: usize, key: &str, ele: Element, tags: Vec<i32>, dur: i32, can_be_overridden: bool) {
        if let Some(current) = &self.infusions[idx] {
            if !current.can_be_overridden && current.expiry > self.f as f64 { return; }
        }
        let expiry = if dur < 0 { -1.0 } else { (self.f + dur) as f64 };
        self.infusions[idx] = Some(Infusion { key: key.to_string(), ele, tags, expiry, can_be_overridden, ignore_override: !can_be_overridden });
    }
    pub fn delete_char_infusion(&mut self, idx: usize, key: &str) {
        if let Some(inf) = &self.infusions[idx] {
            if inf.key == key {
                self.infusions[idx] = None;
            }
        }
    }
    pub fn add_cooldown_mod(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool, amount: CdFn) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::Cooldown(amount), "cd");
    }
    pub fn add_enemy_status(&mut self, e: usize, key: &str, dur: i32, hitlag: bool) {
        self.upsert_enemy_mod(e, key, dur, hitlag, EnemyModKind::Status);
    }
    pub fn enemy_status_active(&self, e: usize, key: &str) -> bool {
        let f = self.f;
        self.enemies[e].mods.iter().any(|m| m.key == key && (m.exp() > f || m.exp() == -1))
    }
    pub fn delete_enemy_status(&mut self, e: usize, key: &str) {
        self.delete_enemy_mod(e, key);
    }
    pub fn add_enemy_def_mod(&mut self, e: usize, key: &str, value: f64, dur: i32, hitlag: bool) {
        self.upsert_enemy_mod(e, key, dur, hitlag, EnemyModKind::Def { value });
    }
    pub fn emit(&mut self, ev: Event) {
        // Gear counts reactions on gadgets too; everything else only looks at enemies.
        if self.proxy_reacting && !matches!(ev, Event::React { .. }) {
            return;
        }
        if let Event::AuraAdded { enemy, .. } | Event::AuraDepleted { enemy, .. } = &ev {
            if self.enemies[*enemy].proxy {
                return;
            }
        }
        // stats/state updates that mirror Go's stats collector subscriptions
        self.on_event_record(&ev);
        for h in self.events.hooks(ev.kind()) {
            h(self, &ev);
        }
    }

    // ---- character stat evaluation ----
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
    pub fn current_hp(&self, idx: usize) -> f64 {
        self.chars[idx].hp_ratio * self.char_max_hp(idx)
    }
    pub fn char_max_hp(&self, idx: usize) -> f64 {
        let c = &self.chars[idx];
        let mut base_hp = c.base_stats[BASE_HP];
        let mut hpp = c.base_stats[HPP];
        let mut hp = c.base_stats[HP];
        for m in &c.mods {
            if let ModKind::Stat { affected, amount, .. } = &m.kind {
                if *affected != NO_STAT
                    && *affected != BASE_HP
                    && *affected != HPP
                    && *affected != HP
                {
                    continue;
                }
                if m.active(self.f) {
                    if let Some(st) = amount(self, idx) {
                        base_hp += st[BASE_HP];
                        hpp += st[HPP];
                        hp += st[HP];
                    }
                }
            }
        }
        crate::combat::fma_f64(base_hp, 1.0 + hpp, hp)
    }

    // ---- modifier helpers ----
    pub fn add_status(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::Status, "status");
    }
    pub fn add_stat_mod(
        &mut self,
        idx: usize,
        key: &str,
        dur: i32,
        hitlag: bool,
        affected: usize,
        extra: bool,
        amount: StatFn,
        preview: Option<StatFn>,
    ) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::Stat { affected, extra, amount, preview }, "stat");
    }
    pub fn add_stat_mod_owned(
        &mut self,
        idx: usize,
        owner: usize,
        key: &str,
        dur: i32,
        hitlag: bool,
        affected: usize,
        extra: bool,
        amount: StatFn,
        preview: Option<StatFn>,
    ) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod_owned(idx, Some(owner), key, dur, hitlag, expiry, ModKind::Stat { affected, extra, amount, preview }, "stat");
    }
    pub fn add_attack_mod(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool, amount: AttackFn) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::Attack(amount), "attack");
    }
    pub fn add_heal_bonus_mod_for(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool, amount: HealFn) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::HealBonus(amount), "heal-bonus");
    }
    pub fn add_heal_bonus_mod(&mut self, idx: usize, key: &str, amount: HealFn) {
        self.upsert_mod(idx, key, -1, false, -1, ModKind::HealBonus(amount), "heal-bonus");
    }
    pub fn add_attack_mod_owned(&mut self, idx: usize, owner: usize, key: &str, dur: i32, hitlag: bool, amount: AttackFn) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod_owned(idx, Some(owner), key, dur, hitlag, expiry, ModKind::Attack(amount), "attack");
    }
    pub fn add_react_bonus_mod(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool, amount: ReactFn) {
        let expiry = if dur == -1 { -1 } else { self.f + dur };
        self.upsert_mod(idx, key, dur, hitlag, expiry, ModKind::ReactBonus(amount), "react bonus");
    }
    fn upsert_mod(&mut self, idx: usize, key: &str, dur: i32, hitlag: bool, expiry: i32, kind: ModKind, prefix: &str) {
        self.upsert_mod_owned(idx, None, key, dur, hitlag, expiry, kind, prefix);
    }
    fn upsert_mod_owned(&mut self, idx: usize, trace_owner: Option<usize>, key: &str, dur: i32, hitlag: bool, expiry: i32, kind: ModKind, prefix: &str) {
        let existing = self.chars[idx].mods.iter().position(|x| x.key == key);
        let event_idx;
        match existing {
            Some(pos) => {
                let old_active = {
                    let old = &self.chars[idx].mods[pos];
                    old.active(self.f)
                };
                if old_active {
                    let old_event = self.chars[idx].mods[pos].event_idx;
                    let eidx = self.log_new("status", idx as i32, format!("{prefix} mod refreshed"));
                    self.log_w(eidx, "overwrite", true);
                    self.log_w(eidx, "key", key);
                    self.log_w(eidx, "expiry", expiry);
                    self.log_set_ended(old_event, expiry);
                    event_idx = old_event;
                    let m = Mod { key: key.to_string(), dur, hitlag, expiry, extension: 0, event_idx, trace_owner, kind, hooks: ModHooks::default() };
                    self.chars[idx].mods[pos] = m;
                } else {
                    let eidx = self.log_new("status", idx as i32, format!("{prefix} mod added"));
                    self.log_w(eidx, "overwrite", false);
                    self.log_w(eidx, "key", key);
                    self.log_w(eidx, "expiry", expiry);
                    self.log_set_ended(eidx, expiry);
                    event_idx = eidx;
                    let m = Mod { key: key.to_string(), dur, hitlag, expiry, extension: 0, event_idx, trace_owner, kind, hooks: ModHooks::default() };
                    self.chars[idx].mods[pos] = m;
                }
            }
            None => {
                let eidx = self.log_new("status", idx as i32, format!("{prefix} mod added"));
                self.log_w(eidx, "overwrite", false);
                self.log_w(eidx, "key", key);
                self.log_w(eidx, "expiry", expiry);
                self.log_set_ended(eidx, expiry);
                event_idx = eidx;
                let m = Mod { key: key.to_string(), dur, hitlag, expiry, extension: 0, event_idx, trace_owner, kind, hooks: ModHooks::default() };
                self.chars[idx].mods.push(m);
            }
        }
    }
    /// Attach hooks to the modifier just added under `key`. Adding it again clears them.
    pub fn set_mod_hooks(&mut self, idx: usize, key: &str, hooks: ModHooks) {
        if let Some(m) = self.chars[idx].mods.iter_mut().find(|m| m.key == key) {
            m.hooks = hooks;
        }
    }
    pub fn delete_mod(&mut self, idx: usize, key: &str) {
        let f = self.f;
        let mut ended = Vec::new();
        for m in &self.chars[idx].mods {
            if m.key == key && (m.exp() > f || m.exp() == -1) {
                ended.push(m.event_idx);
            }
        }
        for e in ended {
            self.log_set_ended(e, f);
        }
        self.chars[idx].mods.retain(|m| m.key != key);
    }
    pub fn mod_active(&self, idx: usize, key: &str) -> bool {
        let c = &self.chars[idx];
        c.mods.iter().any(|m| m.key == key && m.active(self.f))
    }
    pub fn mod_duration(&self, idx: usize, key: &str) -> i32 {
        self.chars[idx].status_duration(key, self.f)
    }
    pub fn extend_mod(&mut self, idx: usize, key: &str, dur: i32) -> bool {
        let f = self.f;
        let Some(pos) = self.chars[idx].mods.iter().position(|m| m.key == key && m.active(f)) else {
            return false;
        };
        let (old_event, new_exp) = {
            let m = &mut self.chars[idx].mods[pos];
            if m.expiry == -1 {
                return true;
            }
            m.expiry += dur;
            (m.event_idx, m.exp())
        };
        self.log_set_ended(old_event, new_exp);
        true
    }
    pub fn extend_status(&mut self, idx: usize, key: &str, ext: i32) -> bool {
        let f = self.f;
        for m in self.chars[idx].mods.iter_mut() {
            if m.key == key && m.active(f) {
                if m.expiry != -1 {
                    m.extension += ext;
                    let (event, expiry, total) = (m.event_idx, m.exp(), m.extension);
                    self.log_mod_extension(idx as i32, event, key, ext, expiry, total);
                }
                return true;
            }
        }
        false
    }

    pub fn add_enemy_resist_mod(&mut self, e: usize, key: &str, ele: Element, value: f64, dur: i32, hitlag: bool) {
        self.upsert_enemy_mod(e, key, dur, hitlag, EnemyModKind::Resist { ele, value });
    }
    fn upsert_enemy_mod(&mut self, e: usize, key: &str, dur: i32, hitlag: bool, kind: EnemyModKind) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        let pos = self.enemies[e].mods.iter().position(|m| m.key == key);
        let mut event_idx = crate::log::NO_LOG;
        if self.debug {
            let previous = pos.map(|i| &self.enemies[e].mods[i])
                .filter(|m| m.exp() == -1 || m.exp() > self.f)
                .map(|m| m.event_idx);
            let msg = match (&kind, previous.is_some()) {
                (EnemyModKind::Status, false) => "status mod added",
                (EnemyModKind::Status, true) => "status mod refreshed",
                (_, false) => "enemy mod added",
                (_, true) => "enemy mod refreshed",
            };
            let event = self.log_new("status", -1, msg);
            self.log_w(event, "overwrite", previous.is_some());
            self.log_w(event, "key", key);
            self.log_w(event, "expiry", expiry);
            if self.tracing {
                self.log_w(event, "target", self.enemies[e].key);
                match &kind {
                    EnemyModKind::Resist { ele, value } => {
                        self.log_w(event, "ele", ele.name());
                        self.log_w(event, "value", *value);
                    }
                    EnemyModKind::Def { value } => self.log_w(event, "value", *value),
                    EnemyModKind::Status => {}
                }
            }
            event_idx = previous.unwrap_or(event);
            self.log_set_ended(event_idx, expiry);
        }
        if let Some(i) = pos {
            let m = &mut self.enemies[e].mods[i];
            m.expiry = expiry;
            m.extension = 0;
            m.hitlag = hitlag;
            m.kind = kind;
            m.event_idx = event_idx;
        } else {
            self.enemies[e].mods.push(EnemyMod {
                key: key.to_string(),
                hitlag,
                expiry,
                extension: 0,
                event_idx,
                kind,
            });
        }
    }
    pub fn delete_enemy_mod(&mut self, e: usize, key: &str) {
        let f = self.f;
        let mut ended = Vec::new();
        for m in &self.enemies[e].mods {
            if m.key == key && (m.exp() > f || m.exp() == -1) {
                ended.push(m.event_idx);
            }
        }
        for ev in ended {
            self.log_set_ended(ev, f);
        }
        self.enemies[e].mods.retain(|m| m.key != key);
    }
    pub fn enemy_has_mod(&self, e: usize, key: &str) -> bool {
        self.enemies[e].mods.iter().any(|m| m.key == key && (m.exp() > self.f || m.exp() == -1))
    }

    // ---- energy & particles ----
    pub fn add_energy(&mut self, idx: usize, src: &str, e: f64) {
        let pre = self.chars[idx].energy;
        let mut post = pre + e;
        if post > self.chars[idx].energy_max {
            post = self.chars[idx].energy_max;
        }
        if post < 0.0 {
            post = 0.0;
        }
        self.chars[idx].energy = post;
        self.emit(Event::EnergyChange { char_idx: idx, pre, amount: e, src: src.to_string(), is_particle: false });
        if self.debug {
            let max = self.chars[idx].energy_max;
            let eidx = self.log_new("energy", idx as i32, "adding energy");
            self.log_w(eidx, "rec'd", e);
            self.log_w(eidx, "pre_recovery", pre);
            self.log_w(eidx, "post_recovery", post);
            self.log_w(eidx, "source", src.to_string());
            self.log_w(eidx, "max_energy", max);
        }
    }
    pub fn consume_energy_partial(&mut self, idx: usize, delay: i32, amount: f64) {
        let fnow = self.f;
        let run = move |sim: &mut Sim| {
            let pre = sim.chars[idx].energy;
            let post = (pre - amount).max(0.0);
            sim.chars[idx].energy = post;
            sim.emit(Event::EnergyBurst { char_idx: idx, pre, amount });
            if sim.debug {
                let key = sim.chars[idx].key.clone();
                let max = sim.chars[idx].energy_max;
                let eidx = sim.log_new("energy", idx as i32, "draining energy");
                sim.log_w(eidx, "pre_drain", pre);
                sim.log_w(eidx, "post_drain", post);
                sim.log_w(eidx, "source", format!("{key}-burst-energy-drain"));
                sim.log_w(eidx, "max_energy", max);
            }
        };
        if delay == 0 {
            run(self);
        } else {
            self.tasks.add(Box::new(run), delay, fnow);
        }
    }
    pub fn consume_energy(&mut self, idx: usize, delay: i32) {
        let max = self.chars[idx].energy_max;
        self.consume_energy_partial(idx, delay, max);
    }
    pub fn track_particle(&mut self, num: f64, ele: Element, delay: i32) {
        if delay <= 0 || num <= 0.0 {
            return;
        }
        let now = self.f;
        self.particle_flights.retain(|f| f.0 > now);
        self.particle_flights.push((now + delay, num, ele));
    }
    pub fn particle_forecast(&self, idx: usize, field: &str) -> f64 {
        let mut amount = 0.0;
        let mut earliest = 0i32;
        let mut share = 1.0;
        if field == "incomingoff" {
            share -= 0.1 * self.chars.len() as f64;
        }
        let mut er = 0.0;
        for &(due, count, ele) in &self.particle_flights {
            let left = due - self.f;
            if left <= 0 || left > 120 {
                continue;
            }
            if field == "arrival" {
                if earliest == 0 || left < earliest {
                    earliest = left;
                }
                continue;
            }
            if self.chars[idx].energy_max <= 0.0 {
                return 0.0;
            }
            if er == 0.0 {
                er = self.stat(idx, ER);
            }
            let base = if ele == self.chars[idx].element {
                3.0
            } else if ele == Element::NoElement {
                2.0
            } else {
                1.0
            };
            amount += base * share * er * count;
        }
        if field == "arrival" {
            earliest as f64
        } else {
            amount
        }
    }
    pub fn queue_particle(&mut self, src: &str, num: f64, ele: Element, delay: i32) {
        if self.debug {
            let eidx = self.log_new("energy", -1, "particle queued");
            self.log_w(eidx, "source", src.to_string());
            self.log_w(eidx, "count", num);
            self.log_w(eidx, "ele", ele.name());
            self.log_w(eidx, "delay", delay);
        }
        let produced = self.f;
        if delay == 0 {
            self.distribute_particle_at(src, num, ele, produced, false);
            return;
        }
        if delay < 0 {
            return;
        }
        self.track_particle(num, ele, delay);
        let src = src.to_string();
        let fnow = self.f;
        self.tasks.add(
            Box::new(move |sim: &mut Sim| {
                sim.distribute_particle_at(&src, num, ele, produced, true);
            }),
            delay,
            fnow,
        );
    }
    pub fn distribute_particle(&mut self, src: &str, num: f64, ele: Element) {
        let produced = self.f;
        self.distribute_particle_at(src, num, ele, produced, false);
    }
    fn distribute_particle_at(&mut self, src: &str, num: f64, ele: Element, produced: i32, queued: bool) {
        let party = self.chars.len() as f64;
        let active = self.active;
        for i in 0..self.chars.len() {
            let mut base = 1.0;
            if ele == self.chars[i].element {
                base = 3.0;
            } else if ele == Element::NoElement {
                base = 2.0;
            }
            let mut r = 1.0;
            if i != active {
                r = 1.0 - 0.1 * party;
            }
            let er = self.stat(i, ER);
            let amt = base * r * er * num;
            let pre = self.chars[i].energy;
            let mut post = pre + amt;
            if post > self.chars[i].energy_max {
                post = self.chars[i].energy_max;
            }
            self.chars[i].energy = post;
            self.emit(Event::EnergyChange { char_idx: i, pre, amount: amt, src: src.to_string(), is_particle: true });
            if self.debug {
                let max = self.chars[i].energy_max;
                let eidx = self.log_new("energy", i as i32, "particle");
                self.log_w(eidx, "source", src.to_string());
                self.log_w(eidx, "count", num);
                self.log_w(eidx, "ele", ele.name());
                self.log_w(eidx, "ER", er);
                self.log_w(eidx, "is_active", i == active);
                self.log_w(eidx, "party_count", party as i64);
                self.log_w(eidx, "pre_recovery", pre);
                self.log_w(eidx, "amt", amt);
                self.log_w(eidx, "post_recovery", post);
                self.log_w(eidx, "max_energy", max);
                self.log_w(eidx, "produced", produced);
                let _ = queued;
            }
        }
        self.emit(Event::ParticleReceived { element: ele, num });
    }

    // ---- cooldowns ----
    pub fn cd_reduction(&mut self, idx: usize, action: Action, dur: i32) -> i32 {
        let mut cd = 1.0;
        let mut logs: Vec<(String, f64, i32)> = Vec::new();
        for m in &self.chars[idx].mods {
            if let ModKind::Cooldown(f) = &m.kind {
                if m.active(self.f) {
                    let amt = f(action);
                    if self.debug {
                        logs.push((m.key.clone(), amt, m.exp()));
                    }
                    cd += amt;
                }
            }
        }
        for (key, amt, exp) in logs {
            let eidx = self.log_new("cooldown", idx as i32, "applying cooldown modifier");
            self.log_w(eidx, "key", key);
            self.log_w(eidx, "modifier", amt);
            self.log_w(eidx, "expiry", exp);
        }
        (dur as f64 * cd) as i32
    }
    pub fn set_cd(&mut self, idx: usize, action: Action, dur: i32) {
        let modified = self.cd_reduction(idx, action, dur);
        let a = action.index();
        let (start_worker, delay, token) = {
            let cd = &mut self.chars[idx].cooldowns[a];
            cd.queue.push(modified);
            cd.charges -= 1;
            if cd.queue.len() == 1 {
                cd.started = self.f;
                cd.token += 1;
                (true, cd.queue[0], cd.token)
            } else {
                (false, 0, 0)
            }
        };
        if start_worker {
            let fnow = self.f;
            self.tasks.add(
                Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, token)),
                delay,
                fnow,
            );
        }
        if self.debug {
            let expiry = self.raw_cooldown(idx, action);
            let cd = &self.chars[idx].cooldowns[a];
            let queue = cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
            let charges_remain = cd.charges;
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown triggered", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "expiry", expiry);
            self.log_w(eidx, "original_cd", dur);
            self.log_w(eidx, "modified_cd_by_cdr", modified);
            self.log_w(eidx, "charges_remain", charges_remain);
            self.log_w(eidx, "cooldown_queue", queue);
        }
    }
    pub fn set_cd_with_delay(&mut self, idx: usize, action: Action, dur: i32, delay: i32) {
        if delay == 0 {
            self.set_cd(idx, action, dur);
            return;
        }
        let fnow = self.f;
        self.tasks.add(
            Box::new(move |sim: &mut Sim| sim.set_cd(idx, action, dur)),
            delay,
            fnow,
        );
    }
    fn cd_worker_fire(&mut self, idx: usize, a: usize, token: u64) {
        let start = {
            let cd = &mut self.chars[idx].cooldowns[a];
            if cd.token != token {
                return;
            }
            if cd.queue.is_empty() {
                return;
            }
            cd.charges += 1;
            cd.queue.remove(0);
            if cd.charges > 1 + cd.additional {
                cd.charges = 1 + cd.additional;
            }
            if !cd.queue.is_empty() {
                cd.started = self.f;
                cd.token += 1;
                Some((cd.queue[0], cd.token))
            } else {
                None
            }
        };
        if self.debug {
            let action = action_from_index(a);
            let (queue, charges) = {
                let cd = &self.chars[idx].cooldowns[a];
                (cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(","), cd.charges)
            };
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown ready", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "charges_remain", charges);
            self.log_w(eidx, "cooldown_queue", queue);
        }
        if let Some((delay, new_token)) = start {
            let fnow = self.f;
            self.tasks.add(
                Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, new_token)),
                delay,
                fnow,
            );
        }
    }
    pub fn raw_cooldown(&self, idx: usize, action: Action) -> i32 {
        let cd = &self.chars[idx].cooldowns[action.index()];
        if cd.queue.is_empty() {
            return 0;
        }
        cd.started + cd.queue[0] - self.f
    }
    pub fn cooldown(&self, idx: usize, action: Action) -> i32 {
        if let Some(k) = &self.chars[idx].kit {
            if let Some(v) = k.cooldown(self, idx, action) {
                return v;
            }
        }
        self.raw_cooldown(idx, action)
    }
    pub fn charges(&self, idx: usize, action: Action) -> i32 {
        if let Some(k) = &self.chars[idx].kit {
            if let Some(v) = k.charges(self, idx, action) {
                return v;
            }
        }
        self.chars[idx].cooldowns[action.index()].charges
    }
    pub fn set_num_charges(&mut self, idx: usize, action: Action, n: i32) {
        let cd = &mut self.chars[idx].cooldowns[action.index()];
        cd.charges = n;
        cd.max_charges = n;
        cd.additional = (n - 1).max(0);
    }
    pub fn reset_action_cooldown(&mut self, idx: usize, action: Action) {
        let mut kit = self.chars[idx].kit.take();
        let handled = kit.as_mut().map_or(false, |k| k.reset_action_cooldown(self, idx, action));
        self.chars[idx].kit = kit;
        if handled {
            return;
        }
        self.reset_action_cooldown_base(idx, action);
    }
    pub fn reset_action_cooldown_base(&mut self, idx: usize, action: Action) {
        let a = action.index();
        let start = {
            let cd = &mut self.chars[idx].cooldowns[a];
            if cd.charges == 1 + cd.additional {
                return;
            }
            cd.charges += 1;
            if !cd.queue.is_empty() {
                cd.queue.remove(0);
            }
            cd.started = self.f;
            cd.token += 1;
            if !cd.queue.is_empty() {
                Some((cd.queue[0], cd.token))
            } else {
                None
            }
        };
        if self.debug {
            let cd = &self.chars[idx].cooldowns[a];
            let queue = cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
            let charges = cd.charges;
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown forcefully reset", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "charges_remain", charges);
            self.log_w(eidx, "cooldown_queue", queue);
        }
        if let Some((delay, token)) = start {
            let fnow = self.f;
            self.tasks.add(
                Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, token)),
                delay,
                fnow,
            );
        }
    }
    pub fn reduce_action_cooldown(&mut self, idx: usize, action: Action, v: i32) {
        let mut kit = self.chars[idx].kit.take();
        let handled = kit.as_mut().map_or(false, |k| k.reduce_action_cooldown(self, idx, action, v));
        self.chars[idx].kit = kit;
        if handled {
            return;
        }
        self.reduce_action_cooldown_base(idx, action, v);
    }
    pub fn reduce_action_cooldown_base(&mut self, idx: usize, action: Action, v: i32) {
        let a = action.index();
        let cd = &self.chars[idx].cooldowns[a];
        if cd.charges == 1 + cd.additional {
            return;
        }
        let remain = cd.started + cd.queue[0] - self.f;
        let logged_expiry = cd.started + remain - v - self.f;
        if v >= remain {
            self.reset_action_cooldown(idx, action);
            return;
        }
        self.chars[idx].cooldowns[a].queue[0] = remain - v;
        if self.debug {
            let cd = &self.chars[idx].cooldowns[a];
            let queue = cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
            let charges = cd.charges;
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown forcefully reduced", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "expiry", logged_expiry);
            self.log_w(eidx, "charges_remain", charges);
            self.log_w(eidx, "cooldown_queue", queue);
        }
        let (delay, token) = {
            let cd = &mut self.chars[idx].cooldowns[a];
            cd.started = self.f;
            cd.token += 1;
            (cd.queue[0], cd.token)
        };
        let fnow = self.f;
        self.tasks.add(
            Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, token)),
            delay,
            fnow,
        );
    }

    pub fn increase_action_cooldown(&mut self, idx: usize, action: Action, v: i32) {
        let a = action.index();
        if v <= 0 || self.chars[idx].cooldowns[a].queue.is_empty() {
            return;
        }
        let cur = self.raw_cooldown(idx, action);
        let (delay, token) = {
            let cd = &mut self.chars[idx].cooldowns[a];
            cd.queue[0] = cur + v;
            cd.started = self.f;
            cd.token += 1;
            (cd.queue[0], cd.token)
        };
        let fnow = self.f;
        self.tasks.add(
            Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, token)),
            delay,
            fnow,
        );
        if self.debug {
            let expiry = self.raw_cooldown(idx, action);
            let cd = &self.chars[idx].cooldowns[a];
            let queue = cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
            let charges = cd.charges;
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown forcefully increased", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "expiry", expiry);
            self.log_w(eidx, "charges_remain", charges);
            self.log_w(eidx, "cooldown_queue", queue);
        }
    }

    pub fn discard_action_cooldown(&mut self, idx: usize, action: Action, dur: i32) {
        let a = action.index();
        {
            let cd = &self.chars[idx].cooldowns[a];
            if cd.charges == 1 + cd.additional || cd.queue.is_empty() {
                return;
            }
        }
        {
            let cd = &mut self.chars[idx].cooldowns[a];
            cd.queue.remove(0);
            cd.started = self.f;
            cd.token += 1;
        }
        let modified = self.cd_reduction(idx, action, dur);
        let (delay, token) = {
            let cd = &mut self.chars[idx].cooldowns[a];
            cd.queue.push(modified);
            cd.started = self.f;
            cd.token += 1;
            (cd.queue[0], cd.token)
        };
        let fnow = self.f;
        self.tasks.add(
            Box::new(move |sim: &mut Sim| sim.cd_worker_fire(idx, a, token)),
            delay,
            fnow,
        );
        if self.debug {
            let expiry = self.raw_cooldown(idx, action);
            let cd = &self.chars[idx].cooldowns[a];
            let queue = cd.queue.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
            let charges = cd.charges;
            let eidx = self.log_new("cooldown", idx as i32, format!("{} cooldown forcefully discarded", action.name()));
            self.log_w(eidx, "type", action.name());
            self.log_w(eidx, "expiry", expiry);
            self.log_w(eidx, "original_cd", dur);
            self.log_w(eidx, "modified_cd_by_cdr", modified);
            self.log_w(eidx, "charges_remain", charges);
            self.log_w(eidx, "cooldown_queue", queue);
        }
    }

    // ---- action readiness ----
    pub fn action_ready(&self, idx: usize, action: Action, params: &HashMap<String, i32>) -> (bool, Failure) {
        // A swap is checked against the incoming character. A fallen active
        // character must still be able to leave the field.
        if action != Action::Swap && self.chars[idx].hp_ratio <= 0.0 {
            return (false, Failure::CharacterDeceased);
        }
        if let Some(k) = &self.chars[idx].kit {
            if let Some(res) = k.action_ready(self, idx, action, params) {
                return res;
            }
        }
        match action {
            Action::Burst => {
                if !self.flags.ignore_burst_energy && self.chars[idx].energy != self.chars[idx].energy_max {
                    return (false, Failure::InsufficientEnergy);
                }
                if self.charges(idx, action) <= 0 {
                    return (false, Failure::BurstCD);
                }
            }
            Action::Skill => {
                if self.charges(idx, action) <= 0 {
                    return (false, Failure::SkillCD);
                }
            }
            Action::Charge => {
                let req = self.abil_stam_cost(idx, action, params);
                if self.stam < req {
                    return (false, Failure::InsufficientStamina);
                }
            }
            Action::Dash => {
                let req = self.abil_stam_cost(idx, action, params);
                if self.stam < req {
                    return (false, Failure::InsufficientStamina);
                }
                if self.active == idx && self.dash_lockout && self.dash_cd_exp > self.f {
                    return (false, Failure::DashCD);
                }
                if self.active != idx && self.chars[idx].dash_lockout && self.chars[idx].remaining_dash_cd > 0 {
                    return (false, Failure::DashCD);
                }
            }
            _ => {}
        }
        (true, Failure::NoFailure)
    }
    pub fn action_stam(&self, idx: usize, action: Action, p: &HashMap<String, i32>) -> f64 {
        if let Some(k) = &self.chars[idx].kit {
            if let Some(v) = k.action_stam(self, idx, action, p) {
                return v;
            }
        }
        let c = &self.chars[idx];
        match action {
            Action::Charge => match c.weapon_class {
                WeaponClass::Sword => 20.0,
                WeaponClass::Spear => 25.0,
                WeaponClass::Catalyst => 50.0,
                _ => 0.0,
            },
            Action::Dash => 18.0,
            _ => 0.0,
        }
    }
    pub fn abil_stam_cost(&self, idx: usize, action: Action, p: &HashMap<String, i32>) -> f64 {
        self.stam_percent(action) * self.action_stam(idx, action, p)
    }
    /// Multiplier the active stamina percent mods apply to `action` (never negative).
    pub fn stam_percent(&self, action: Action) -> f64 {
        let mut pct = 0.0;
        for m in self.stam_percent_mods.iter() {
            if !m.done.get() && (m.expiry == -1 || m.expiry > self.f) {
                let (amt, d) = (m.amount)(self, action);
                pct += amt;
                if d {
                    m.done.set(true);
                }
            }
        }
        (1.0 + pct).max(0.0)
    }
    /// Go `Player.UseStam`: spend stamina for an action outside the default dash/charge path.
    pub fn restore_stam(&mut self, v: f64) {
        self.stam = (self.stam + v).min(240.0);
    }
    pub fn use_stam(&mut self, v: f64, action: Action) {
        self.stam = (self.stam - v).max(0.0);
        self.last_stam_use = self.f;
        self.emit(Event::StamUse { action });
    }
    pub fn add_stam_percent_mod(&mut self, key: &str, dur: i32, amount: Box<dyn Fn(&Sim, Action) -> (f64, bool)>) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        let m = StamMod { key: key.to_string(), expiry, amount, done: std::cell::Cell::new(false) };
        match self.stam_percent_mods.iter().position(|x| x.key == key) {
            Some(i) => self.stam_percent_mods[i] = m,
            None => self.stam_percent_mods.push(m),
        }
    }

    // ---- animation / action execution ----
    pub fn set_action_used(&mut self, char_idx: usize, act: Action, info: ActionInfo) {
        let prev = self.anim_state;
        if let Some(f) = self.on_removed.take() {
            f(self, info.state);
        }
        self.on_removed = self.next_on_removed.take();
        self.ani = None;
        self.anim_state_started = self.f;
        let segmented = std::mem::take(&mut self.next_segmented);
        self.emit(Event::StateChange { prev, next: info.state, segmented });
        self.anim_state_char = char_idx as i32;
        self.anim_state_expiry = self.f.saturating_add(info.animation_length);
        self.anim_state = info.state;
        self.anim_last_act = act;
        self.ani = Some(ActiveAction {
            char_idx,
            started: self.f,
            act,
            info,
            time_passed: 0.0,
            normalized: 0.0,
            normalized_next: self.normalized_next.take(),
        });
    }
    pub fn current_state_start(&self) -> i32 {
        self.anim_state_started
    }
    pub fn can_queue_next_action(&self) -> bool {
        match &self.ani {
            None => true,
            Some(a) => a.time_passed >= a.info.can_queue_after as f64,
        }
    }
    pub fn is_animation_locked(&self, next: Action) -> bool {
        let a = match &self.ani {
            None => return false,
            Some(a) => a,
        };
        if a.normalized_next == Some(next) {
            return a.normalized < a.info.frames.get(self, next) as f64;
        }
        let paused = a.info.state != AnimState::Swap && self.chars[a.char_idx].frozen_frames > 0;
        if paused {
            return true;
        }
        let need = match &a.info.frames {
            Frames::AbilStatus { active, inactive, char_idx, status } => {
                let t = if self.mod_active(*char_idx, status) { active } else { inactive };
                t[next.index()]
            }
            other => other.get(self, next),
        };
        !(a.time_passed >= need as f64)
    }
    pub(crate) fn animation_tick(&mut self) {
        let mut finished = false;
        let mut queued_actions: Vec<ActionQueued> = Vec::new();
        if let Some(a) = self.ani.as_mut() {
            a.normalized += 1.0;
            let paused = a.info.state != AnimState::Swap && self.chars[a.char_idx].frozen_frames > 0;
            if !paused {
                a.time_passed += 1.0;
            }
            let tp = a.time_passed;
            let mut remaining = Vec::new();
            for (delay, q) in a.info.queued.drain(..) {
                if delay <= tp {
                    queued_actions.push(q);
                } else {
                    remaining.push((delay, q));
                }
            }
            a.info.queued = remaining;
            if a.time_passed > a.info.animation_length as f64 {
                finished = true;
            }
        }
        for q in queued_actions {
            match q {
                ActionQueued::SwapTo(to) => self.swap(to),
                ActionQueued::Run(f) => f(self),
            }
        }
        if finished {
            if let Some(f) = self.on_removed.take() {
                f(self, AnimState::Idle);
            }
            let prev = self.anim_state;
            self.emit(Event::StateChange { prev, next: AnimState::Idle, segmented: false });
            self.anim_state = AnimState::Idle;
            self.anim_state_started = self.f;
            self.ani = None;
        }
    }
    pub(crate) fn skip_at_zero_hp(&mut self, idx: usize, action: Action) -> bool {
        if self.chars[idx].hp_ratio > 0.0 {
            return false;
        }
        if self.debug {
            let log = self.log_new("warning", idx as i32, "skipped action at zero HP");
            self.log_w(log, "action", action.name());
        }
        true
    }

    pub fn swap(&mut self, to: usize) {
        // A swap has its own animation delay. Check again when it completes.
        if self.skip_at_zero_hp(to, Action::Swap) {
            return;
        }
        let prev = self.active;
        self.active = to;
        let target_key = self.chars[to].key.clone();
        if self.debug {
            let eidx = self.log_new("action", to as i32, "executed swap");
            self.log_w(eidx, "action", "swap");
            self.log_w(eidx, "target", target_key);
        }
        if self.dash_cd_exp > self.f {
            self.chars[prev].remaining_dash_cd = self.dash_cd_exp - self.f;
            self.chars[prev].dash_lockout = self.dash_lockout;
        }
        self.dash_cd_exp = self.f + self.chars[to].remaining_dash_cd;
        self.dash_lockout = self.chars[to].dash_lockout;
        self.chars[to].remaining_dash_cd = 0;
        self.swap_cd = self.swap_icd;
        for c in self.chars.iter_mut() {
            c.normal_counter = 0;
            if let Some(kit) = c.kit.as_ref() {kit.reset_normal_counter(&mut c.kit_vars);}
        }
        self.emit(Event::CharacterSwap { prev, next: to });
    }

    pub fn ready_check(&mut self, action: Action, char_key: &str, params: &HashMap<String, i32>) -> ReadyResult {
        if self.is_animation_locked(action) {
            return ReadyResult::PlayerNotReady;
        }
        let idx = self.active;
        let (ok, reason) = self.action_ready(idx, action, params);
        if !ok {
            // Mualani also uses CharacterDeceased during a retryable attack cooldown.
            if reason == Failure::CharacterDeceased && self.chars[idx].hp_ratio <= 0.0 {
                return ReadyResult::Error("character is at zero HP".into());
            }
            if reason == Failure::Unsupported {
                return ReadyResult::Error(format!("{}: unsupported action {}", self.chars[idx].key, action.name()));
            }
            self.emit(Event::ActionFailed { char_idx: idx, action, reason });
            return ReadyResult::NotReady;
        }
        match action {
            Action::Charge => {
                let req = self.abil_stam_cost(idx, action, params);
                if self.stam < req {
                    self.emit(Event::ActionFailed { char_idx: idx, action, reason: Failure::InsufficientStamina });
                    return ReadyResult::NotReady;
                }
            }
            Action::Dash => {
                let req = self.abil_stam_cost(idx, action, params);
                if self.stam < req {
                    self.emit(Event::ActionFailed { char_idx: idx, action, reason: Failure::InsufficientStamina });
                    return ReadyResult::NotReady;
                }
                if self.dash_lockout && self.dash_cd_exp > self.f {
                    self.emit(Event::ActionFailed { char_idx: idx, action, reason: Failure::DashCD });
                    return ReadyResult::NotReady;
                }
            }
            Action::Swap => {
                let to = match self.char_index_by_key(char_key) {
                    Some(i) => i,
                    None => return ReadyResult::Error(format!("character {char_key} not in team")),
                };
                if self.chars[to].hp_ratio <= 0.0 {
                    return ReadyResult::Error("character is at zero HP".into());
                }
                if self.active == to {
                    return ReadyResult::NoOp;
                }
                if self.swap_cd > 0 || self.chars[to].sealed {
                    self.emit(Event::ActionFailed { char_idx: idx, action, reason: Failure::SwapCD });
                    return ReadyResult::NotReady;
                }
            }
            _ => {}
        }
        ReadyResult::Ready
    }

    pub fn next_queue_item_valid(&self, _char_key: &str, action: Action) -> Result<(), String> {
        let idx = self.active;
        if let Some(k) = &self.chars[idx].kit {
            if let Some(res) = k.next_queue_item_is_valid(self, idx, action) {
                return res;
            }
        }
        self.default_next_queue_item_valid(idx, action)
    }

    /// Go template `NextQueueItemIsValid`: sword and polearm users need a normal attack
    /// before a charge attack.
    pub fn default_next_queue_item_valid(&self, idx: usize, action: Action) -> Result<(), String> {
        if action == Action::Charge {
            let c = self.active_char();
            match c.weapon_class {
                WeaponClass::Sword | WeaponClass::Spear => {
                    if self.chars[idx].normal_counter == 0 {
                        return Err(crate::runner::DEFAULT_CHARGE_RULE_ERROR.into());
                    }
                }
                _ => {}
            }
        }
        Ok(())
    }

    pub fn exec_action(&mut self, action: Action, char_key: &str, params: &HashMap<String, i32>) -> Result<(), String> {
        let idx = self.active;
        // Kits can directly request an action without going through the script queue.
        if action != Action::Swap && self.skip_at_zero_hp(idx, action) {
            return Err("noop".into());
        }
        if let Some(kit) = &self.chars[idx].kit {
            if let Some(result) = kit.next_queue_item_is_valid(self, idx, action) { result?; }
        }
        if self.airborne != AirborneSource::Grounded && !matches!(action, Action::HighPlunge | Action::LowPlunge) {
            if action != Action::Swap || self.chars[idx].hp_ratio > 0.0 {
                return Err("player must use low_plunge or high_plunge while airborne".into());
            }
            self.airborne = AirborneSource::Grounded;
        }
        match action {
            Action::Attack | Action::Skill | Action::Burst | Action::Aim | Action::Dash => {
                self.use_ability(action, params)?;
            }
            Action::Charge => {
                let req = self.abil_stam_cost(idx, action, params);
                self.use_stam(req, action);
                self.use_ability(action, params)?;
            }
            Action::HighPlunge | Action::LowPlunge => {
                let result = self.use_ability(action, params);
                self.airborne = AirborneSource::Grounded;
                result?;
            }
            Action::Jump | Action::Walk => self.use_ability(action, params)?,
            Action::Swap => {
                let to = self
                    .char_index_by_key(char_key)
                    .ok_or_else(|| format!("character {char_key} not in team"))?;
                if self.active == to || self.skip_at_zero_hp(to, action) {
                    return Err("noop".into());
                }
                if self.swap_cd > 0 {
                    self.swap_cd = 0;
                }
                let delay = self.cfg.settings.delays.swap;
                if self.debug {
                    let old_key = self.chars[idx].key.clone();
                    self.log_new("action", idx as i32, format!("swapping {} to {}", old_key, char_key));
                }
                let mut info = ActionInfo::abil(init_abil_slice(delay), delay, AnimState::Swap);
                info.queued.push((delay as f64, ActionQueued::SwapTo(to)));
                self.set_action_used(idx, action, info);
                self.last_action = LastAction { used_at: self.f, kind: action, char_idx: idx };
            }
            _ => return Err(format!("unsupported action {}", action.name())),
        }
        if action != Action::Attack {
            for i in 0..self.chars.len() {
                if self.chars[i].kit.as_ref().is_some_and(|k| k.keeps_normal_combo(self, i)) {
                    continue;
                }
                let c = &mut self.chars[i];
                c.normal_counter = 0;
                if let Some(kit) = c.kit.as_ref() {kit.reset_normal_counter(&mut c.kit_vars);}
            }
        }
        if action != Action::Swap && self.debug {
            let mut msg = format!("executed {}", action.name());
            if !params.is_empty() {
                let mut keys: Vec<&String> = params.keys().collect();
                keys.sort();
                msg.push('[');
                for (i, k) in keys.iter().enumerate() {
                    if i > 0 {
                        msg.push(',');
                    }
                    msg.push_str(k);
                    msg.push('=');
                    msg.push_str(&params[*k].to_string());
                }
                msg.push(']');
            }
            let eidx = self.log_new("action", idx as i32, msg);
            self.log_w(eidx, "action", action.name());
            self.log_w(eidx, "stam_post", self.stam);
            self.log_w(eidx, "swap_cd_post", self.swap_cd);
        }
        if let Some(d) = params.get("movement") {
            self.emit(Event::Movement { distance: *d as f64 });
        }
        self.emit(Event::ActionExec { char_idx: idx, action });
        Ok(())
    }

    fn use_ability(&mut self, action: Action, params: &HashMap<String, i32>) -> Result<(), String> {
        let idx = self.active;
        match action {
            Action::Skill if self.chars[idx].kit.as_ref().is_some_and(|k| !k.counts_as_skill_use(params)) => {}
            Action::Skill => self.emit(Event::Skill { char_idx: idx }),
            Action::Burst => self.emit(Event::Burst { char_idx: idx }),
            Action::Attack => self.emit(Event::Attack { char_idx: idx }),
            Action::Charge => self.emit(Event::ChargeAttack { char_idx: idx }),
            Action::LowPlunge | Action::HighPlunge => self.emit(Event::Plunge { char_idx: idx }),
            Action::Aim => self.emit(Event::AimShoot { char_idx: idx }),
            Action::Dash => self.emit(Event::Dash { char_idx: idx }),
            _ => {}
        }
        let mut kit = self.chars[idx]
            .kit
            .take()
            .ok_or_else(|| format!("no kit for {}", self.chars[idx].key))?;
        let res = kit.action(self, idx, action, params);
        self.chars[idx].kit = Some(kit);
        let mut info = match res {
            Err(e) if e == UNHANDLED_ACTION => match action {
                Action::Dash => self.default_dash(idx, params),
                Action::Jump => self.default_jump(idx),
                Action::Walk => {
                    let f = *params.get("f").unwrap_or(&1);
                    ActionInfo::abil(init_abil_slice(f), f, AnimState::Walk)
                }
                Action::LowPlunge | Action::HighPlunge => {
                    let key = self.chars[idx].key.clone();
                    self.plunge(idx, &key, action, params, |_, _| {})?
                }
                _ => return Err(format!("{}: action {} not implemented", self.chars[idx].key, action.name())),
            },
            other => other?,
        };
        if info.paused_char.is_none() {
            info.paused_char = Some(idx);
        }
        self.set_action_used(idx, action, info);
        self.last_action = LastAction { used_at: self.f, kind: action, char_idx: idx };
        Ok(())
    }
}

impl Sim {
    /// The common airborne plunge of set `key` (`axis_data::plunges`). `tweak` may adjust the
    /// landing hit and the falling one (which has no durability) and their radius.
    pub fn plunge(
        &mut self,
        idx: usize,
        key: &str,
        action: Action,
        params: &HashMap<String, i32>,
        tweak: impl FnMut(&mut AttackInfo, &mut f64),
    ) -> Result<ActionInfo, String> {
        self.plunge_with(idx, key, action, params, tweak, Vec::new())
    }

    /// [`Sim::plunge`] with callbacks on the landing hit.
    pub fn plunge_with(
        &mut self,
        idx: usize,
        key: &str,
        action: Action,
        params: &HashMap<String, i32>,
        mut tweak: impl FnMut(&mut AttackInfo, &mut f64),
        cbs: Vec<AttackCallback>,
    ) -> Result<ActionInfo, String> {
        let set = axis_data::plunges(key).ok_or_else(|| format!("{key}: action {} not implemented", action.name()))?;
        if self.airborne != AirborneSource::Xianyun {
            return Err(format!("{} can only be used while airborne", action.name()));
        }
        let p = if action == Action::LowPlunge { &set.low } else { &set.high };
        let level = self.chars[idx].talent_lvl(if set.burst_talent { 2 } else { 0 });
        let strike = |s: &str| match s {
            "pierce" => StrikeType::Pierce,
            "blunt" => StrikeType::Blunt,
            "slash" => StrikeType::Slash,
            "spear" => StrikeType::Spear,
            _ => StrikeType::Default,
        };
        let at = |y: Option<f64>| y.map(|y| Point::new(0.0, y));
        if params.get("collision").copied().unwrap_or(0) > 0 {
            let c = &set.collision;
            let mut ai = AttackInfo::new(idx, c.abil, tag::PLUNGE, Element::parse(c.element).unwrap_or(Element::Physical));
            ai.strike_type = strike(c.strike);
            ai.ignore_infusion = c.ignore_infusion;
            ai.mult = c.mult[level];
            let mut radius = c.radius;
            tweak(&mut ai, &mut radius);
            let pat = self.pat_circle_on_player(at(c.offset), radius);
            self.queue_attack(ai, pat, c.delay, c.delay, cbs.clone());
        }
        let mut ai = AttackInfo::new(idx, p.abil, tag::PLUNGE, Element::parse(p.element).unwrap_or(Element::Physical));
        ai.strike_type = strike(p.strike);
        ai.poise_dmg = p.poise;
        ai.durability = 25.0;
        ai.ignore_infusion = p.ignore_infusion;
        ai.mult = p.mult[level];
        let mut radius = p.radius;
        tweak(&mut ai, &mut radius);
        let pat = self.pat_circle_on_player(at(p.offset), radius);
        self.queue_attack(ai, pat, p.hitmark, p.hitmark, cbs);
        let mut f = init_abil_slice(p.frames[0]);
        for (i, a) in [ATTACK, CHARGE, SKILL, BURST, DASH, JUMP, WALK, SWAP, AIM, LOW_PLUNGE, HIGH_PLUNGE, WAIT].into_iter().enumerate() {
            f[a] = p.frames[i + 1];
        }
        Ok(ActionInfo::abil(f, p.cancel, AnimState::PlungeAttack))
    }
}

/// Error a kit returns for actions it does not define. Dash and jump then use the shared
/// implementation; anything else is an error, as in Go's character template.
pub const UNHANDLED_ACTION: &str = "unhandled action";

pub enum ReadyResult {
    Ready,
    NoOp,
    NotReady,
    PlayerNotReady,
    Error(String),
}

fn char_from_config(cc: &CharConfig) -> Char {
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

fn generate_rand_subs(r: &axis_gcsl::parser::RandomSubstats, rng: &mut GoRand) -> Result<[f64; STAT_COUNT], String> {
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

fn enemy_from_config(t: &TargetConfig, key: i32) -> Result<Enemy, String> {
    let mut res = t.resist.map(Option::unwrap_or_default);
    let mut hp = t.hp;
    let mut freeze_resist = t.freeze_resist;
    let mut particle_drops: Option<&'static [axis_data::MonsterHpDrop]> = None;

    if let Some(name) = &t.target_type {
        if t.level < 1 || t.level > 100 {
            return Err("invalid target level: must be between 1 and 100".into());
        }
        if name == "dummy" {
            hp = t.hp_override.unwrap_or(562949953421311.0);
            for e in [Element::Electro, Element::Cryo, Element::Hydro, Element::Physical, Element::Pyro, Element::Geo, Element::Dendro, Element::Anemo] {
                res[e as usize] += 0.1;
            }
            particle_drops = None;
        } else {
            let m = axis_data::monster(name).ok_or_else(|| format!("invalid target name `{name}`"))?;
            let mult = if t.hp_mult != 0.0 { t.hp_mult } else { 2.5 };
            let base_hp = m.base_hp * m.hp_curve[(t.level - 1) as usize] * mult;
            hp = t.hp_override.unwrap_or(base_hp);
            let eles = [
                (Element::Pyro, 0),
                (Element::Hydro, 1),
                (Element::Dendro, 2),
                (Element::Electro, 3),
                (Element::Cryo, 4),
                (Element::Anemo, 5),
                (Element::Geo, 6),
                (Element::Physical, 7),
            ];
            for (e, idx) in eles {
                res[e as usize] += m.resist[idx];
            }
            freeze_resist = t.freeze_resist_override.unwrap_or(m.freeze_resist);
            particle_drops = if t.particle_drop_threshold > 0.0 {
                None
            } else if t.type_particles {
                Some(m.hp_drops)
            } else {
                Some(&[])
            };
        }
    }

    Ok(Enemy {
        key,
        level: t.level,
        resists: res,
        pos: Point::new(t.x, t.y),
        radius: t.radius,
        alive: true,
        hp,
        max_hp: hp,
        damage_taken: 0.0,
        last_particle_drop: 0,
        particle_drop_index: 0,
        mods: Vec::new(),
        frozen_frames: 0,
        tags: HashMap::new(),
        icd_tag_until: HashMap::new(),
        icd_tag_counter: HashMap::new(),
        icd_dmg_on_timer: HashMap::new(),
        icd_dmg_counter: HashMap::new(),
        dura: [[0.0; 4]; mod_key::END],
        decay_rate: {
            let mut d = [0.0; mod_key::END];
            d[mod_key::FROZEN] = 10.0 / 60.0;
            d
        },
        live: 0,
        ec_atk: None,
        ec_snapshot: None,
        ec_tick_src: -1,
        lc_atk_owner: 0,
        overload_gcd: -1,
        superconduct_gcd: -1,
        shatter_gcd: -1,
        swirl_electro_gcd: -1,
        swirl_hydro_gcd: -1,
        swirl_cryo_gcd: -1,
        swirl_pyro_gcd: -1,
        crystallize_gcd: -1,
        burning_atk: None,
        burning_snapshot: None,
        burning_tick_src: -1,
        freeze_resist,
        particle_drop_threshold: t.particle_drop_threshold,
        particle_drop_count: t.particle_drop_count,
        particle_element: t.particle_element,
        particle_drops,
        proxy: false,
    })
}


impl Sim {
    /// Go `Player().AttackWillLand`: the player's own radius counts.
    pub fn player_hit_by(&self, p: &AttackPattern) -> bool {
        let player = Circle::new(self.player_pos, self.player_radius, self.player_dir, 360.0);
        match &p.shape {
            Shape::Circle(c) => player.intersect_circle(c),
            Shape::Rectangle(r) => r.intersect_circle(&player),
            Shape::SingleTarget(_) => false,
        }
    }
    /// Go `Target.IsWithinArea` for an enemy: only its position counts.
    pub fn enemy_in_area(&self, e: usize, p: &AttackPattern) -> bool {
        match &p.shape {
            Shape::Circle(c) => c.point_in_shape(self.enemies[e].pos),
            Shape::Rectangle(r) => r.point_in_shape(self.enemies[e].pos),
            Shape::SingleTarget(key) => self.enemies[e].key == *key,
        }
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
    pub fn player_in_shape(&self, p: &AttackPattern) -> bool {
        match &p.shape {
            Shape::Circle(c) => c.point_in_shape(self.player_pos),
            Shape::Rectangle(r) => r.point_in_shape(self.player_pos),
            Shape::SingleTarget(_) => true,
        }
    }
    pub fn primary_enemy_idx(&self) -> usize {
        self.enemies
            .iter()
            .position(|e| e.key == self.default_target_key)
            .unwrap_or(0)
    }
    pub fn closest_enemy_to(&self, pos: Point) -> Option<usize> {
        let mut best: Option<(usize, f64)> = None;
        for (i, e) in self.enemies.iter().enumerate() {
            if !e.alive {
                continue;
            }
            let d = pos.sub(e.pos).mag_sq();
            if best.map(|(_, bd)| d < bd).unwrap_or(true) {
                best = Some((i, d));
            }
        }
        best.map(|(i, _)| i)
    }
    // pattern helpers mirroring combat.New*Hit
    pub fn pat_circle_on_player(&self, offset: Option<Point>, r: f64) -> AttackPattern {
        let dir = self.player_dir;
        let center = match offset {
            Some(off) if off.x != 0.0 || off.y != 0.0 => calc_offset_point(self.player_pos, off, dir),
            _ => self.player_pos,
        };
        AttackPattern::new_circle(center, r, dir, 360.0)
    }
    pub fn pat_circle_fan_on_player(&self, offset: Option<Point>, r: f64, fan: f64) -> AttackPattern {
        let dir = self.player_dir;
        let center = match offset {
            Some(off) if off.x != 0.0 || off.y != 0.0 => calc_offset_point(self.player_pos, off, dir),
            _ => self.player_pos,
        };
        AttackPattern::new_circle(center, r, dir, fan)
    }
    pub fn pat_box_on_player(&self, offset: Option<Point>, w: f64, h: f64) -> AttackPattern {
        let dir = self.player_dir;
        let spawn = match offset {
            Some(off) if off.x != 0.0 || off.y != 0.0 => calc_offset_point(self.player_pos, off, dir),
            _ => self.player_pos,
        };
        AttackPattern::new_box(spawn, w, h, dir)
    }
    pub fn pat_circle_on_enemy(&self, enemy_idx: usize, r: f64) -> AttackPattern {
        let e = &self.enemies[enemy_idx];
        AttackPattern::new_circle(e.pos, r, default_direction(), 360.0)
    }
    pub fn pat_circle_player_to_primary(&self, r: f64) -> AttackPattern {
        let ei = self.primary_enemy_idx();
        let e = &self.enemies[ei];
        let dir = calc_direction(self.player_pos, e.pos);
        AttackPattern::new_circle(e.pos, r, dir, 360.0)
    }
    /// The same, `offset` being relative to the player-to-target direction.
    pub fn pat_circle_player_to_primary_offset(&self, offset: Option<Point>, r: f64) -> AttackPattern {
        let e = &self.enemies[self.primary_enemy_idx()];
        let dir = calc_direction(self.player_pos, e.pos);
        let center = offset.map_or(e.pos, |off| calc_offset_point(e.pos, off, dir));
        AttackPattern::new_circle(center, r, dir, 360.0)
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
    pub fn pat_circle_on_primary(&self, r: f64) -> AttackPattern {
        self.pat_circle_on_enemy(self.primary_enemy_idx(), r)
    }
    pub fn primary_target_key(&self) -> i32 {
        self.default_target_key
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
    pub fn heal(&mut self, caller: usize, target: usize, message: &str, src: f64, bonus: f64) {
        self.heal_impl(caller, target, None, message, src, bonus);
    }
    pub fn heal_party_member(&mut self, party: PartyHeal, caller: usize, target: usize, message: &str, src: f64, bonus: f64) {
        self.heal_impl(caller, target, Some(party), message, src, bonus);
    }
    fn heal_impl(&mut self, caller: usize, target: usize, party: Option<PartyHeal>, message: &str, src: f64, bonus: f64) {
        let requested_target = party.is_none().then_some(target);
        let party_was_full = party.unwrap_or_else(|| self.begin_party_heal()).was_full;
        let max_hp = self.char_max_hp(target);
        let heal_bonus = self.heal_bonus(target);
        let b = 1.0 + heal_bonus + bonus;
        let heal_amt = src * b;
        if !self.chars[target].kit.as_ref().map(|k| k.can_receive_heal(target, caller, message)).unwrap_or(true) {
            self.emit(Event::Heal { caller, target, requested_target, party_was_full, message: message.to_string(), amount: 0.0, overheal: 0.0, before_debt: heal_amt });
            return;
        }
        let mut kit = self.chars[target].kit.take();
        let intercepted = kit.as_mut().map(|k| k.intercept_heal(self, target, caller, message, heal_amt)).unwrap_or(false);
        self.chars[target].kit = kit;
        if intercepted {
            self.emit(Event::Heal { caller, target, requested_target, party_was_full, message: message.to_string(), amount: 0.0, overheal: 0.0, before_debt: heal_amt });
            return;
        }
        let debt = self.chars[target].hp_debt;
        let mut heal = heal_amt - debt;
        if heal < 0.0 {
            heal = 0.0;
        }
        if heal_amt != 0.0 {
            self.modify_hp_debt(target, -heal_amt);
        }
        let new_hp = crate::combat::fma_f64(self.chars[target].hp_ratio, max_hp, heal);
        let overheal = (self.current_hp(target) + heal - max_hp).max(0.0);
        let ratio = (new_hp / max_hp).clamp(0.0, 1.0);
        let prev_ratio = self.chars[target].hp_ratio;
        self.chars[target].hp_ratio = ratio;
        if self.debug {
            let i = self.log_new("heal", target as i32, message);
            self.log_w(i, "previous_hp_ratio", prev_ratio);
            self.log_w(i, "previous_hp", prev_ratio * max_hp);
            self.log_w(i, "previous_hp_debt", debt);
            self.log_w(i, "base amount", src);
            self.log_w(i, "bonus", b);
            self.log_w(i, "final amount", heal_amt);
            self.log_w(i, "received amount", heal);
            self.log_w(i, "overheal", overheal);
            self.log_w(i, "current_hp_ratio", ratio);
            self.log_w(i, "current_hp", ratio * max_hp);
            self.log_w(i, "current_hp_debt", self.chars[target].hp_debt);
            self.log_w(i, "max_hp", max_hp);
        }
        self.emit(Event::Heal { caller, target, requested_target, party_was_full, message: message.to_string(), amount: heal, overheal, before_debt: heal_amt });
    }
    /// HP a character spends or loses to its own kit.
    pub fn drain_hp(&mut self, target: usize, ability: &str, amount: f64) {
        self.drain_hp_from(target, ability, amount, false);
    }
    pub fn drain_hp_from(&mut self, target: usize, ability: &str, amount: f64, external: bool) {
        let mut drain = Drain { target, ability, amount, external };
        for f in self.pre_drain.clone() {
            f(self, &mut drain);
        }
        let amount = drain.amount;
        let max_hp = self.char_max_hp(target);
        let prev_ratio = self.chars[target].hp_ratio;
        let new_hp = crate::combat::fma_f64(prev_ratio, max_hp, -amount);
        let ratio = (new_hp / max_hp).clamp(0.0, 1.0);
        self.chars[target].hp_ratio = ratio;
        if self.debug {
            let i = self.log_new("hurt", target as i32, ability);
            self.log_w(i, "previous_hp_ratio", prev_ratio);
            self.log_w(i, "previous_hp", prev_ratio * max_hp);
            self.log_w(i, "amount", amount);
            self.log_w(i, "current_hp_ratio", ratio);
            self.log_w(i, "current_hp", ratio * max_hp);
            self.log_w(i, "max_hp", max_hp);
        }
        self.emit(Event::HpDrain { target, ability: ability.to_owned(), amount, external });
    }
    pub fn modify_hp_debt(&mut self, target: usize, amount: f64) {
        if amount == 0.0 { return; }
        let previous = self.chars[target].hp_debt;
        self.chars[target].hp_debt = (previous + amount).clamp(0.0, self.char_max_hp(target) * 2.0);
        self.emit(Event::HpDebt { target, change: previous - self.chars[target].hp_debt });
    }
    pub fn heal_party(&mut self, caller: usize, message: &str, src: f64, bonus: f64) {
        self.heal_all(caller, message, src, bonus);
    }
    pub fn apply_dash_cd(&mut self, idx: usize) {
        if self.dash_cd_exp > self.f {
            self.dash_lockout = true;
            self.dash_cd_exp = self.f + 90;
        } else {
            self.dash_lockout = false;
            self.dash_cd_exp = self.f + 48;
        }
        if self.debug {
            let lockout = self.dash_lockout;
            let exp_f = self.dash_cd_exp;
            let expiry = exp_f - self.f;
            let msg = if lockout { "dash cooldown triggered" } else { "dash lockout evaluation started" };
            let eidx = self.log_new("cooldown", idx as i32, msg);
            self.log_w(eidx, "lockout", lockout);
            self.log_w(eidx, "expiry", expiry);
            self.log_w(eidx, "expiry_frame", exp_f);
        }
    }
    pub fn dash_length(&self, idx: usize) -> i32 {
        match self.chars[idx].body.as_str() {
            "BODY_BOY" | "BODY_LOLI" => 21,
            "BODY_MALE" => 19,
            "BODY_LADY" => 22,
            _ => 20,
        }
    }
    pub fn dash_to_jump_length(&self, idx: usize) -> i32 {
        match self.chars[idx].body.as_str() {
            "BODY_GIRL" | "BODY_LOLI" => 4,
            "BODY_BOY" => 2,
            _ => 3,
        }
    }
    pub fn jump_length(&self, idx: usize) -> i32 {
        if self.last_action.kind == Action::Dash {
            return match self.chars[idx].body.as_str() {
                "BODY_GIRL" | "BODY_BOY" => 34,
                _ => 37,
            };
        }
        match self.chars[idx].body.as_str() {
            "BODY_BOY" | "BODY_GIRL" => 31,
            "BODY_MALE" => 28,
            "BODY_LADY" => 32,
            "BODY_LOLI" => 29,
            _ => 30,
        }
    }
    /// Go `QueueDashStaminaConsumption`: the cost is paid as the dash ends.
    pub fn queue_dash_stamina(&mut self, idx: usize, params: &HashMap<String, i32>) {
        let p = params.clone();
        self.add_task(
            Box::new(move |s| {
                let req = s.abil_stam_cost(idx, Action::Dash, &p);
                s.use_stam(req, Action::Dash);
            }),
            self.dash_length(idx) - 1,
        );
    }
    pub fn default_dash(&mut self, idx: usize, params: &HashMap<String, i32>) -> ActionInfo {
        self.apply_dash_cd(idx);
        let len = self.dash_length(idx);
        let jlen = self.dash_to_jump_length(idx);
        self.queue_dash_stamina(idx, params);
        let mut fr = init_abil_slice(len);
        fr[JUMP] = jlen;
        ActionInfo::abil(fr, jlen, AnimState::Dash)
    }
    pub fn default_jump(&mut self, idx: usize) -> ActionInfo {
        // 4/8 for claymore/bow/catalyst and 5/9 for sword/polearm
        let sword_like = matches!(self.chars[idx].weapon_class, WeaponClass::Sword | WeaponClass::Spear);
        let (low_plunge, high_plunge) = if sword_like { (5, 9) } else { (4, 8) };
        let boosted = || {
            let mut fr = init_abil_slice(60);
            fr[LOW_PLUNGE] = low_plunge;
            fr[HIGH_PLUNGE] = high_plunge;
            ActionInfo::abil(fr, low_plunge, AnimState::Jump)
        };
        if self.mod_active(idx, XIANYUN_AIRBORNE_KEY) {
            self.airborne = AirborneSource::Xianyun;
            return boosted();
        }
        // A vortex that detonated in the last 5s upgrades this jump.
        if self.core_status_duration(crate::stellar::STELLAR_SWIRL_AIRBORNE_BUFF) > 0 {
            self.airborne = AirborneSource::StellarSwirl;
            self.delete_core_status(crate::stellar::STELLAR_SWIRL_AIRBORNE_BUFF);
            return boosted();
        }
        // A vortex that detonated while this jump was already under way boosts it too.
        if self.jump_modified[idx] == crate::stellar::airborne::STELLAR_SWIRL
            && self.airborne == AirborneSource::StellarSwirl
        {
            return boosted();
        }
        let len = self.jump_length(idx);
        let mut fr = init_abil_slice(len);
        fr[INVALID] = 60;
        ActionInfo::abil(fr, low_plunge, AnimState::Jump)
    }
    pub fn add_core_status(&mut self, key: &str, dur: i32) {
        let expiry = if dur < 0 { -1 } else { self.f + dur };
        // A refresh updates the original interval. Its own event is instantaneous.
        let previous = self.statuses.get(key)
            .filter(|s| s.expiry == -1 || s.expiry > self.f)
            .map(|s| s.event_idx);
        let msg = if previous.is_some() { "status refreshed" } else { "status added" };
        let event = self.log_new("status", -1, msg);
        self.log_w(event, "key", key);
        self.log_w(event, "expiry", expiry);
        let event_idx = previous.unwrap_or(event);
        self.log_set_ended(event_idx, expiry);
        self.statuses.insert(key.to_string(), StatusEntry { expiry, event_idx });
    }
    pub fn extend_core_status(&mut self, key: &str, frames: i32) {
        let f = self.f;
        if let Some(s) = self.statuses.get_mut(key).filter(|s| s.expiry > f) {
            s.expiry += frames;
            let (event_idx, expiry) = (s.event_idx, s.expiry);
            self.log_set_ended(event_idx, expiry);
            let event = self.log_new("status", -1, "status extended");
            self.log_w(event, "key", key);
            self.log_w(event, "amt", frames);
            self.log_w(event, "expiry", expiry);
        }
    }
    pub fn core_status_active(&self, key: &str) -> bool {
        self.statuses.get(key).map(|s| s.expiry == -1 || s.expiry > self.f).unwrap_or(false)
    }
    pub fn delete_core_status(&mut self, key: &str) {
        if let Some(s) = self.statuses.remove(key) {
            if s.expiry == -1 || s.expiry > self.f {
                self.log_set_ended(s.event_idx, self.f);
            }
        }
    }
    pub fn add_pre_dmg_hook(&mut self, key: &str, hook: PreDmgHook) {
        for slot in self.pre_dmg_hooks.iter_mut() {
            if slot.0 == key {
                slot.1 = hook;
                return;
            }
        }
        self.pre_dmg_hooks.push((key.to_string(), hook));
    }
    pub fn delete_pre_dmg_hook(&mut self, key: &str) {
        self.pre_dmg_hooks.retain(|s| s.0 != key);
    }
    pub fn run_pre_dmg_hooks(&mut self, ae: &mut AttackEvent, enemy: usize) {
        let hooks: Vec<PreDmgHook> = self.pre_dmg_hooks.iter().map(|s| s.1.clone()).collect();
        for h in hooks {
            (h.borrow_mut())(self, ae, enemy);
        }
    }
    pub fn set_weapon_infusion(
        &mut self,
        idx: usize,
        key: &str,
        ele: Element,
        tags: Vec<i32>,
        dur: i32,
        ignore_override: bool,
    ) {
        let expiry = if dur < 0 { -1.0 } else { (self.f + dur) as f64 };
        if let Some(cur) = &self.infusions[idx] {
            let active = cur.expiry == -1.0 || cur.expiry > self.f as f64;
            if active && cur.ignore_override && !ignore_override {
                return;
            }
        }
        self.infusions[idx] = Some(Infusion { key: key.to_string(), ele, tags, expiry, ignore_override, can_be_overridden: !ignore_override });
    }
    pub fn delete_weapon_infusion(&mut self, idx: usize, key: &str) {
        if let Some(cur) = &self.infusions[idx] {
            if cur.key == key {
                self.infusions[idx] = None;
            }
        }
    }
    pub fn shield_active(&self, key: &str) -> bool {
        self.shields.iter().any(|s| s.key == key && s.hp > 0.0 && (s.expiry == -1 || s.expiry > self.f))
    }
    pub fn player_shielded(&self) -> bool {
        self.player_is_shielded()
    }
    pub fn delete_shield(&mut self, key: &str) {
        self.shields.retain(|s| s.key != key);
    }
    pub fn set_hp_ratio(&mut self, idx: usize, ratio: f64) {
        self.chars[idx].hp_ratio = ratio.clamp(0.0, 1.0);
    }
    pub fn drain_hp_ratio(&mut self, idx: usize, delta: f64, min_ratio: f64) {
        let next = (self.chars[idx].hp_ratio - delta).max(min_ratio).clamp(0.0, 1.0);
        self.chars[idx].hp_ratio = next;
    }
    pub fn core_status_duration(&self, key: &str) -> i32 {
        match self.statuses.get(key) {
            Some(s) if s.expiry > self.f => s.expiry - self.f,
            _ => 0,
        }
    }
    pub fn natlan_char_count(&self) -> usize {
        self.chars.iter().filter(|c| c.zone == "ASSOC_TYPE_NATLAN").count()
    }
    pub fn ns_has_blessing(&self, idx: usize) -> bool {
        self.mod_active(idx, "nightsoul-blessing")
    }
    pub fn ns_points(&self, idx: usize) -> f64 {
        self.chars[idx].nightsoul_points
    }
    pub fn ns_duration(&self, idx: usize) -> i32 {
        self.mod_duration(idx, "nightsoul-blessing")
    }
    fn ns_clamp(&mut self, idx: usize) {
        let max = self.chars[idx].nightsoul_max;
        if max > 0.0 && self.chars[idx].nightsoul_points > max {
            self.chars[idx].nightsoul_points = max;
        } else if self.chars[idx].nightsoul_points < 0.0 {
            self.chars[idx].nightsoul_points = 0.0;
        }
    }
    pub fn ns_generate(&mut self, idx: usize, amount: f64) {
        let prev = self.chars[idx].nightsoul_points;
        self.chars[idx].nightsoul_points += amount;
        self.ns_clamp(idx);
        let added = self.chars[idx].nightsoul_points - prev;
        self.emit(Event::NightsoulGenerate { char_idx: idx, amount: added });
    }
    pub fn ns_consume(&mut self, idx: usize, amount: f64) {
        let prev = self.chars[idx].nightsoul_points;
        self.chars[idx].nightsoul_points -= amount;
        self.ns_clamp(idx);
        let used = prev - self.chars[idx].nightsoul_points;
        self.emit(Event::NightsoulConsume { char_idx: idx, amount: used });
    }
    pub fn ns_clear(&mut self, idx: usize) {
        self.chars[idx].nightsoul_points = 0.0;
    }
    pub fn ns_enter_blessing(&mut self, idx: usize, amount: f64) {
        self.chars[idx].nightsoul_points = amount;
        self.add_status(idx, "nightsoul-blessing", -1, true);
    }
    pub fn ns_exit_blessing(&mut self, idx: usize) {
        self.chars[idx].nightsoul_exit_f = -1;
        self.delete_mod(idx, "nightsoul-blessing");
    }
    pub fn ns_set_exit_timer(&mut self, idx: usize, duration: i32, cb: Box<dyn FnOnce(&mut Sim)>) {
        if !self.ns_has_blessing(idx) {
            return;
        }
        if self.ns_duration(idx) != duration {
            self.add_status(idx, "nightsoul-blessing", duration, true);
        }
        let src = self.f + duration;
        self.chars[idx].nightsoul_exit_f = src;
        self.queue_char_task(
            idx,
            Box::new(move |sim: &mut Sim| {
                if sim.chars[idx].nightsoul_exit_f != src {
                    return;
                }
                let extend = sim.active == idx
                    && sim.chars[idx].nightsoul_extend_states.contains(&sim.anim_state);
                if !extend {
                    cb(sim);
                    return;
                }
                let key = format!("ns-extend-state-{}", sim.chars[idx].key);
                let cb_cell = std::rc::Rc::new(std::cell::RefCell::new(Some(cb)));
                let key_c = key.clone();
                sim.subscribe(EV_STATE_CHANGE, &key, move |s, _ev| {
                    if s.chars[idx].nightsoul_exit_f == src {
                        if let Some(f) = cb_cell.borrow_mut().take() {
                            f(s);
                        }
                    }
                    s.events.unsubscribe(EV_STATE_CHANGE, &key_c);
                });
                sim.add_status(idx, "nightsoul-blessing", -1, false);
            }),
            duration,
        );
    }
    pub fn ns_enter_timed(&mut self, idx: usize, amount: f64, duration: i32, cb: Option<Box<dyn FnOnce(&mut Sim)>>) {
        self.chars[idx].nightsoul_points = amount;
        self.add_status(idx, "nightsoul-blessing", duration, true);
        if duration > 0 {
            let exit_cb = cb.unwrap_or_else(|| Box::new(move |s: &mut Sim| s.ns_exit_blessing(idx)));
            self.ns_set_exit_timer(idx, duration, exit_cb);
        }
    }
    pub fn ns_condition(&self, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        if fields.len() < 2 || fields[0] != "nightsoul" {
            return None;
        }
        Some(match fields[1].as_str() {
            "state" => Ok(if self.ns_has_blessing(idx) { 1.0 } else { 0.0 }),
            "points" => Ok(self.ns_points(idx)),
            "duration" => Ok(self.ns_duration(idx) as f64),
            other => Err(format!("invalid nightsoul condition: {other}")),
        })
    }
    pub fn heal_bonus(&self, idx: usize) -> f64 {
        let mut amt = 0.0;
        for m in &self.chars[idx].mods {
            if let ModKind::HealBonus(amount) = &m.kind {
                if m.active(self.f) { amt += amount(self, idx); }
            }
        }
        amt
    }
}

pub fn action_from_index(i: usize) -> Action {
    match i {
        1 => Action::Skill,
        2 => Action::Burst,
        3 => Action::Attack,
        4 => Action::Charge,
        5 => Action::HighPlunge,
        6 => Action::LowPlunge,
        7 => Action::Aim,
        8 => Action::Dash,
        9 => Action::Jump,
        10 => Action::Swap,
        11 => Action::Walk,
        12 => Action::Wait,
        13 => Action::Delay,
        14 => Action::SpecialSkill,
        _ => Action::Invalid,
    }
}
