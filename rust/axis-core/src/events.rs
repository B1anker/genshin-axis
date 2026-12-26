use std::rc::Rc;

use axis_gcsl::attr::{Action, Element};

use crate::action::{AnimState, Failure};
use crate::combat::StrikeType;
use crate::sim::Sim;

/// Hooks are shared `Fn`s so an event raised from inside a hook can reach that hook again,
/// as Go closures do. `Sim::subscribe` wraps a `FnMut` in a `RefCell` and is not re-entrant.
pub type Hook = Rc<dyn Fn(&mut Sim, &Event)>;
pub type AttackHook = Rc<dyn Fn(&mut Sim, usize, &mut crate::combat::AttackEvent)>;

pub const EVENT_KINDS: &[&str] = &[
    "enemy_hit",
    "enemy_damage",
    "element_applied",
    "aura_added",
    "aura_depleted",
    "overload",
    "superconduct",
    "melt",
    "vaporize",
    "frozen",
    "electrocharged",
    "quicken",
    "bloom",
    "character_swap",
    "particle_received",
    "energy_change",
    "energy_burst",
    "state_change",
    "action_failed",
    "action_exec",
    "burst",
    "target_died",
    "heal",
    "initialize",
    "sim_ended",
    "nightsoul_burst",
    "nightsoul_generate",
    "nightsoul_consume",
    "skill",
    "reaction",
    "tick",
    "lunar_charged",
    "lunar_bloom",
    "lunar_crystallize",
    "moondrift_harmony",
    "construct_spawned",
    "crystallize_hydro",
    "crystallize_pyro",
    "crystallize_cryo",
    "crystallize_electro",
    "swirl_electro",
    "aggravate",
    "spread",
    "hyperbloom",
    "stellar_conduct",
    "stellar_swirl",
    "stellar_vortex",
    "stellar_vortex_detonate",
    "burning",
    "shielded",
    "shield_break",
    "shatter",
    "apply_attack",
    "hp_drain",
    "crystallize_pickup",
    "hp_debt",
    "player_hit",
    "dendro_core",
    "react",
    "attack",
    "charge_attack",
    "plunge",
    "aim_shoot",
    "dash",
    "movement",
    "stam_use",
    "shield_damaged",
];

pub const EV_ENEMY_HIT: usize = 0;
pub const EV_ENEMY_DAMAGE: usize = 1;
pub const EV_ELEMENT_APPLIED: usize = 2;
pub const EV_AURA_ADDED: usize = 3;
pub const EV_AURA_DEPLETED: usize = 4;
pub const EV_OVERLOAD: usize = 5;
pub const EV_SUPERCONDUCT: usize = 6;
pub const EV_MELT: usize = 7;
pub const EV_VAPORIZE: usize = 8;
pub const EV_FROZEN: usize = 9;
pub const EV_ELECTROCHARGED: usize = 10;
pub const EV_QUICKEN: usize = 11;
pub const EV_BLOOM: usize = 12;
pub const EV_CHARACTER_SWAP: usize = 13;
pub const EV_PARTICLE_RECEIVED: usize = 14;
pub const EV_ENERGY_CHANGE: usize = 15;
pub const EV_ENERGY_BURST: usize = 16;
pub const EV_STATE_CHANGE: usize = 17;
pub const EV_ACTION_FAILED: usize = 18;
pub const EV_ACTION_EXEC: usize = 19;
pub const EV_BURST: usize = 20;
pub const EV_TARGET_DIED: usize = 21;
pub const EV_HEAL: usize = 22;
pub const EV_INITIALIZE: usize = 23;
pub const EV_SIM_ENDED: usize = 24;
pub const EV_NIGHTSOUL_BURST: usize = 25;
pub const EV_NIGHTSOUL_GENERATE: usize = 26;
pub const EV_NIGHTSOUL_CONSUME: usize = 27;
pub const EV_SKILL: usize = 28;
pub const EV_REACTION: usize = 29;
pub const EV_TICK: usize = 30;
pub const EV_LUNAR_CHARGED: usize = 31;
pub const EV_LUNAR_BLOOM: usize = 32;
pub const EV_LUNAR_CRYSTALLIZE: usize = 33;
pub const EV_MOONDRIFT_HARMONY: usize = 34;
pub const EV_CONSTRUCT_SPAWNED: usize = 35;
pub const EV_CRYSTALLIZE_HYDRO: usize = 36;
pub const EV_CRYSTALLIZE_PYRO: usize = 37;
pub const EV_CRYSTALLIZE_CRYO: usize = 38;
pub const EV_CRYSTALLIZE_ELECTRO: usize = 39;
pub const EV_SWIRL_ELECTRO: usize = 40;
pub const EV_AGGRAVATE: usize = 41;
pub const EV_SPREAD: usize = 42;
pub const EV_HYPERBLOOM: usize = 43;
pub const EV_STELLAR_CONDUCT: usize = 44;
pub const EV_STELLAR_SWIRL: usize = 45;
pub const EV_STELLAR_VORTEX: usize = 46;
pub const EV_STELLAR_VORTEX_DETONATE: usize = 47;
pub const EV_BURNING: usize = 48;
pub const EV_SHIELDED: usize = 49;
pub const EV_SHIELD_BREAK: usize = 50;
pub const EV_SHATTER: usize = 51;
pub const EV_APPLY_ATTACK: usize = 52;
pub const EV_HP_DRAIN: usize = 53;
pub const EV_CRYSTALLIZE_PICKUP: usize = 54;
pub const EV_HP_DEBT: usize = 55;
pub const EV_PLAYER_HIT: usize = 56;
pub const EV_DENDRO_CORE: usize = 57;
pub const EV_REACT: usize = 58;
pub const EV_ATTACK: usize = 59;
pub const EV_CHARGE_ATTACK: usize = 60;
pub const EV_PLUNGE: usize = 61;
pub const EV_AIM_SHOOT: usize = 62;
pub const EV_DASH: usize = 63;
pub const EV_MOVEMENT: usize = 64;
pub const EV_STAM_USE: usize = 65;
pub const EV_SHIELD_DAMAGED: usize = 66;

/// Reaction names `Event::React` uses, except hyperbloom and burgeon.
pub const REACT_KINDS: &[&str] = &[
    "overload", "superconduct", "melt", "vaporize", "freeze", "electrocharged",
    "swirl-hydro", "swirl-cryo", "swirl-electro", "swirl-pyro",
    "crystallize-hydro", "crystallize-cryo", "crystallize-electro", "crystallize-pyro",
    "aggravate", "spread", "quicken", "bloom", "burning", "lunarcharged", "lunarbloom",
    "lunarcrystallize", "stellar-conduct", "stellar-swirl", "shatter",
];

#[derive(Clone, Debug)]
pub enum Event {
    EnemyHit { enemy: usize, actor: usize, attack_tag: i32, element: Element, strike_type: StrikeType, source_frame: i32, nightsoul: bool },
    EnemyDamage {
        enemy: usize,
        enemy_key: i32,
        actor: usize,
        abil: String,
        attack_tag: i32,
        element: Element,
        strike_type: StrikeType,
        source_frame: i32,
        dmg: f64,
        crit: bool,
        durability: f64,
        reacted: bool,
        amped: bool,
        amp_type: &'static str,
        catalyzed: bool,
        catalyzed_type: &'static str,
        nightsoul: bool,
        weak_point: bool,
        /// Go `Info.NoImpulse`: asked for by the attack, or the enemy was frozen when it hit.
        no_impulse: bool,
        /// Total ATK in the attack's snapshot after attack modifiers.
        total_atk: f64,
    },
    ElementApplied { enemy: usize, actor: usize, attack_tag: i32, element: Element, durability: f64 },
    AuraAdded { enemy: usize, key: usize },
    AuraDepleted { enemy: usize, key: usize },
    Overload { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    Superconduct { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    Melt { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    Vaporize { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    Frozen { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    ElectroCharged { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    Quicken { enemy: usize, actor: usize, abil: String, source_frame: i32 },
    Bloom { enemy: usize },
    CharacterSwap { prev: usize, next: usize },
    ParticleReceived { element: Element, num: f64 },
    EnergyChange { char_idx: usize, pre: f64, amount: f64, src: String, is_particle: bool },
    EnergyBurst { char_idx: usize, pre: f64, amount: f64 },
    /// `segmented` marks a charged attack that continues the previous one.
    StateChange { prev: AnimState, next: AnimState, segmented: bool },
    ActionFailed { char_idx: usize, action: Action, reason: Failure },
    ActionExec { char_idx: usize, action: Action },
    Burst { char_idx: usize },
    TargetDied { enemy: usize, actor: usize, attack_tag: i32 },
    Heal { caller: usize, target: usize, requested_target: Option<usize>, party_was_full: bool, message: String, amount: f64, overheal: f64, before_debt: f64 },
    Initialize,
    SimEnded,
    NightsoulBurst { enemy: usize },
    NightsoulGenerate { char_idx: usize, amount: f64 },
    NightsoulConsume { char_idx: usize, amount: f64 },
    Skill { char_idx: usize },
    Reaction { actor: usize, reaction: String, target_key: i32 },
    Tick,
    LunarCharged { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    LunarBloom { enemy: usize, actor: usize },
    LunarCrystallize { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    MoondriftHarmony { enemy: usize, actor: usize },
    ConstructSpawned { kind: i32 },
    CrystallizeHydro { enemy: usize, actor: usize },
    CrystallizePyro { enemy: usize, actor: usize },
    CrystallizeCryo { enemy: usize, actor: usize },
    CrystallizeElectro { enemy: usize, actor: usize },
    /// Snezhnaya: Swirl Electro, Aggravate, Spread and Hyperbloom carry the triggering attack.
    SwirlElectro { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    Aggravate { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    Spread { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    Hyperbloom { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    /// Stellar Conduct replaced a Superconduct on `enemy` (Go `OnStellarConduct`).
    StellarConduct { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    /// Stellar Swirl of a Cryo or Frozen aura (Go `OnStellarSwirl`).
    StellarSwirl { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    /// A Stellar Vortex gadget was created; `gadget` is its index in `Sim::gadgets`.
    StellarVortex { gadget: usize },
    /// A Stellar Vortex detonated; `owner` is the character credited for the blast.
    StellarVortexDetonate { owner: usize, gadget: usize },
    /// Burning was triggered on `enemy` (Go `OnBurning`).
    Burning { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    /// `owner` added a shield of type `typ` for `target` (-1 = active only); Go `OnShielded`.
    Shielded { typ: i32, target: i32, owner: usize },
    /// A shield of type `typ` expired or broke; Go `OnShieldBreak`.
    ShieldBreak { typ: i32 },
    Shatter { enemy: usize, actor: usize },
    ApplyAttack { actor: usize, attack_tag: i32, durability: f64, plunge: bool },
    /// `external` marks damage taken, as opposed to a cost paid by the character's own kit.
    HpDrain { target: usize, ability: String, amount: f64, external: bool },
    CrystallizePickup { actor: usize, element: Element },
    HpDebt { target: usize, change: f64 },
    /// Active character was hit (self-damage or enemy attack); Go `OnPlayerHit`.
    PlayerHit { target: usize, actor: usize, attack_tag: i32, element: Element, abil: String, source_frame: i32 },
    /// A dendro core gadget spawned; `gadget` is its index in `Sim::gadgets`.
    DendroCore { gadget: usize, actor: usize },
    /// Any reaction, raised where Go raises its per-reaction event. `enemy` is `None` when a
    /// gadget reacted (hyperbloom and burgeon), which Go hooks tell apart by target type.
    React { kind: &'static str, enemy: Option<usize>, actor: usize, attack_tag: i32, element: Element },
    Attack { char_idx: usize },
    ChargeAttack { char_idx: usize },
    Plunge { char_idx: usize },
    AimShoot { char_idx: usize },
    Dash { char_idx: usize },
    Movement { distance: f64 },
    StamUse { action: Action },
    /// A shield of type `typ` absorbed (part of) a hit of `dmg`.
    ShieldDamaged { typ: i32, dmg: f64 },
}

impl Event {
    pub fn kind(&self) -> usize {
        match self {
            Event::EnemyHit { .. } => EV_ENEMY_HIT,
            Event::EnemyDamage { .. } => EV_ENEMY_DAMAGE,
            Event::ElementApplied { .. } => EV_ELEMENT_APPLIED,
            Event::AuraAdded { .. } => EV_AURA_ADDED,
            Event::AuraDepleted { .. } => EV_AURA_DEPLETED,
            Event::Overload { .. } => EV_OVERLOAD,
            Event::Superconduct { .. } => EV_SUPERCONDUCT,
            Event::Melt { .. } => EV_MELT,
            Event::Vaporize { .. } => EV_VAPORIZE,
            Event::Frozen { .. } => EV_FROZEN,
            Event::ElectroCharged { .. } => EV_ELECTROCHARGED,
            Event::Quicken { .. } => EV_QUICKEN,
            Event::Bloom { .. } => EV_BLOOM,
            Event::CharacterSwap { .. } => EV_CHARACTER_SWAP,
            Event::ParticleReceived { .. } => EV_PARTICLE_RECEIVED,
            Event::EnergyChange { .. } => EV_ENERGY_CHANGE,
            Event::EnergyBurst { .. } => EV_ENERGY_BURST,
            Event::StateChange { .. } => EV_STATE_CHANGE,
            Event::ActionFailed { .. } => EV_ACTION_FAILED,
            Event::ActionExec { .. } => EV_ACTION_EXEC,
            Event::Burst { .. } => EV_BURST,
            Event::TargetDied { .. } => EV_TARGET_DIED,
            Event::Heal { .. } => EV_HEAL,
            Event::Initialize => EV_INITIALIZE,
            Event::SimEnded => EV_SIM_ENDED,
            Event::NightsoulBurst { .. } => EV_NIGHTSOUL_BURST,
            Event::NightsoulGenerate { .. } => EV_NIGHTSOUL_GENERATE,
            Event::NightsoulConsume { .. } => EV_NIGHTSOUL_CONSUME,
            Event::Skill { .. } => EV_SKILL,
            Event::Reaction { .. } => EV_REACTION,
            Event::Tick => EV_TICK,
            Event::LunarCharged { .. } => EV_LUNAR_CHARGED,
            Event::LunarBloom { .. } => EV_LUNAR_BLOOM,
            Event::LunarCrystallize { .. } => EV_LUNAR_CRYSTALLIZE,
            Event::MoondriftHarmony { .. } => EV_MOONDRIFT_HARMONY,
            Event::ConstructSpawned { .. } => EV_CONSTRUCT_SPAWNED,
            Event::CrystallizeHydro { .. } => EV_CRYSTALLIZE_HYDRO,
            Event::CrystallizePyro { .. } => EV_CRYSTALLIZE_PYRO,
            Event::CrystallizeCryo { .. } => EV_CRYSTALLIZE_CRYO,
            Event::CrystallizeElectro { .. } => EV_CRYSTALLIZE_ELECTRO,
            Event::SwirlElectro { .. } => EV_SWIRL_ELECTRO,
            Event::Aggravate { .. } => EV_AGGRAVATE,
            Event::Spread { .. } => EV_SPREAD,
            Event::Hyperbloom { .. } => EV_HYPERBLOOM,
            Event::StellarConduct { .. } => EV_STELLAR_CONDUCT,
            Event::StellarSwirl { .. } => EV_STELLAR_SWIRL,
            Event::StellarVortex { .. } => EV_STELLAR_VORTEX,
            Event::StellarVortexDetonate { .. } => EV_STELLAR_VORTEX_DETONATE,
            Event::Burning { .. } => EV_BURNING,
            Event::Shielded { .. } => EV_SHIELDED,
            Event::ShieldBreak { .. } => EV_SHIELD_BREAK,
            Event::Shatter { .. } => EV_SHATTER,
            Event::ApplyAttack { .. } => EV_APPLY_ATTACK,
            Event::HpDrain { .. } => EV_HP_DRAIN,
            Event::CrystallizePickup { .. } => EV_CRYSTALLIZE_PICKUP,
            Event::HpDebt { .. } => EV_HP_DEBT,
            Event::PlayerHit { .. } => EV_PLAYER_HIT,
            Event::DendroCore { .. } => EV_DENDRO_CORE,
            Event::React { .. } => EV_REACT,
            Event::Attack { .. } => EV_ATTACK,
            Event::ChargeAttack { .. } => EV_CHARGE_ATTACK,
            Event::Plunge { .. } => EV_PLUNGE,
            Event::AimShoot { .. } => EV_AIM_SHOOT,
            Event::Dash { .. } => EV_DASH,
            Event::Movement { .. } => EV_MOVEMENT,
            Event::StamUse { .. } => EV_STAM_USE,
            Event::ShieldDamaged { .. } => EV_SHIELD_DAMAGED,
        }
    }
}

pub struct EventBus {
    hooks: Vec<Vec<(String, Option<Hook>)>>,
    pub apply_attack_hooks: Vec<(String, Option<AttackHook>)>,
    pub special_contrib_hooks: Vec<(String, Option<AttackHook>)>,
    pub enemy_hit_hooks: Vec<(String, Option<AttackHook>)>,
}

impl EventBus {
    pub fn new() -> Self {
        EventBus {
            hooks: (0..EVENT_KINDS.len()).map(|_| Vec::new()).collect(),
            apply_attack_hooks: Vec::new(),
            special_contrib_hooks: Vec::new(),
            enemy_hit_hooks: Vec::new(),
        }
    }
    pub fn subscribe_apply_attack(&mut self, key: &str, hook: AttackHook) {
        for slot in self.apply_attack_hooks.iter_mut() {
            if slot.0 == key {
                slot.1 = Some(hook);
                return;
            }
        }
        self.apply_attack_hooks.push((key.to_string(), Some(hook)));
    }
    pub fn unsubscribe_apply_attack(&mut self, key: &str) {
        for slot in self.apply_attack_hooks.iter_mut() {
            if slot.0 == key {
                slot.1 = None;
            }
        }
    }
    pub fn subscribe_special_contrib(&mut self, key: &str, hook: AttackHook) {
        for slot in self.special_contrib_hooks.iter_mut() {
            if slot.0 == key {
                slot.1 = Some(hook);
                return;
            }
        }
        self.special_contrib_hooks.push((key.to_string(), Some(hook)));
    }
    pub fn unsubscribe_special_contrib(&mut self, key: &str) {
        for slot in self.special_contrib_hooks.iter_mut() {
            if slot.0 == key {
                slot.1 = None;
            }
        }
    }
    pub fn subscribe_enemy_hit(&mut self, key: &str, hook: AttackHook) {
        for slot in self.enemy_hit_hooks.iter_mut() {
            if slot.0 == key {
                slot.1 = Some(hook);
                return;
            }
        }
        self.enemy_hit_hooks.push((key.to_string(), Some(hook)));
    }
    pub fn unsubscribe_enemy_hit(&mut self, key: &str) {
        for slot in self.enemy_hit_hooks.iter_mut() {
            if slot.0 == key {
                slot.1 = None;
            }
        }
    }
    pub fn subscribe(&mut self, ev: usize, key: &str, hook: Hook) {
        let list = &mut self.hooks[ev];
        for slot in list.iter_mut() {
            if slot.0 == key {
                slot.1 = Some(hook);
                return;
            }
        }
        list.push((key.to_string(), Some(hook)));
    }
    pub fn unsubscribe(&mut self, ev: usize, key: &str) {
        for slot in self.hooks[ev].iter_mut() {
            if slot.0 == key {
                slot.1 = None;
            }
        }
    }
    pub fn emit_hooks(&self, ev: usize) -> Vec<Hook> {
        self.hooks[ev].iter().filter_map(|s| s.1.clone()).collect()
    }
    pub fn has_hooks(&self, ev: usize) -> bool {
        self.hooks[ev].iter().any(|s| s.1.is_some())
    }
}
