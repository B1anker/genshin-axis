use std::rc::Rc;

use axis_gcsl::attr::{Action, Element};

use crate::action::{AnimState, Failure};
use crate::combat::{AttackEvent, StrikeType};
use crate::sim::Sim;

/// Hooks are shared `Fn`s so an event raised from inside a hook can reach that hook again,
/// as Go closures do. `Sim::subscribe` wraps a `FnMut` in a `RefCell` and is not re-entrant.
pub type Hook = Rc<dyn Fn(&mut Sim, &Event)>;
pub type AttackHook = Rc<dyn Fn(&mut Sim, usize, &mut AttackEvent)>;

/// Reaction names `Event::React` uses, except hyperbloom and burgeon.
pub const REACT_KINDS: &[&str] = &[
    "overload", "superconduct", "melt", "vaporize", "freeze", "electrocharged",
    "swirl-hydro", "swirl-cryo", "swirl-electro", "swirl-pyro",
    "crystallize-hydro", "crystallize-cryo", "crystallize-electro", "crystallize-pyro",
    "aggravate", "spread", "quicken", "bloom", "burning", "lunarcharged", "lunarbloom",
    "lunarcrystallize", "stellar-conduct", "stellar-swirl", "shatter",
];

/// Declares every event once: its subscription constant, its variant and its fields.
macro_rules! events {
    ($( $(#[$doc:meta])* $konst:ident = $name:ident $({ $($(#[$field_doc:meta])* $field:ident: $ty:ty),* $(,)? })?, )*) => {
        #[derive(Clone, Debug)]
        pub enum Event {
            $( $(#[$doc])* $name $({ $($(#[$field_doc])* $field: $ty),* })?, )*
        }

        /// What a hook subscribes to: an `Event` without its fields.
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        pub enum EventKind { $($name,)* }

        $( pub const $konst: EventKind = EventKind::$name; )*

        impl EventKind {
            const COUNT: usize = [$(EventKind::$name),*].len();
        }

        impl Event {
            pub fn kind(&self) -> EventKind {
                match self {
                    $( Event::$name { .. } => EventKind::$name, )*
                }
            }
        }
    };
}

events! {
    EV_ENEMY_HIT = EnemyHit { enemy: usize, actor: usize, attack_tag: i32, element: Element, strike_type: StrikeType, source_frame: i32, nightsoul: bool },
    EV_ENEMY_DAMAGE = EnemyDamage {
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
    EV_ELEMENT_APPLIED = ElementApplied { enemy: usize, actor: usize, attack_tag: i32, element: Element, durability: f64 },
    EV_AURA_ADDED = AuraAdded { enemy: usize, key: usize },
    EV_AURA_DEPLETED = AuraDepleted { enemy: usize, key: usize },
    EV_OVERLOAD = Overload { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_SUPERCONDUCT = Superconduct { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_MELT = Melt { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_VAPORIZE = Vaporize { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_FROZEN = Frozen { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_ELECTROCHARGED = ElectroCharged { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_QUICKEN = Quicken { enemy: usize, actor: usize, abil: String, source_frame: i32 },
    EV_BLOOM = Bloom { enemy: usize },
    EV_CHARACTER_SWAP = CharacterSwap { prev: usize, next: usize },
    EV_PARTICLE_RECEIVED = ParticleReceived { element: Element, num: f64 },
    EV_ENERGY_CHANGE = EnergyChange { char_idx: usize, pre: f64, amount: f64, src: String, is_particle: bool },
    EV_ENERGY_BURST = EnergyBurst { char_idx: usize, pre: f64, amount: f64 },
    /// `segmented` marks a charged attack that continues the previous one.
    EV_STATE_CHANGE = StateChange { prev: AnimState, next: AnimState, segmented: bool },
    EV_ACTION_FAILED = ActionFailed { char_idx: usize, action: Action, reason: Failure },
    EV_ACTION_EXEC = ActionExec { char_idx: usize, action: Action },
    EV_BURST = Burst { char_idx: usize },
    EV_TARGET_DIED = TargetDied { enemy: usize, actor: usize, attack_tag: i32 },
    EV_HEAL = Heal { caller: usize, target: usize, requested_target: Option<usize>, party_was_full: bool, message: String, amount: f64, overheal: f64, before_debt: f64 },
    EV_INITIALIZE = Initialize,
    EV_SIM_ENDED = SimEnded,
    EV_NIGHTSOUL_BURST = NightsoulBurst { enemy: usize },
    EV_NIGHTSOUL_GENERATE = NightsoulGenerate { char_idx: usize, amount: f64 },
    EV_NIGHTSOUL_CONSUME = NightsoulConsume { char_idx: usize, amount: f64 },
    EV_SKILL = Skill { char_idx: usize },
    EV_REACTION = Reaction { actor: usize, reaction: String, target_key: i32 },
    EV_TICK = Tick,
    EV_LUNAR_CHARGED = LunarCharged { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_LUNAR_BLOOM = LunarBloom { enemy: usize, actor: usize },
    EV_LUNAR_CRYSTALLIZE = LunarCrystallize { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_MOONDRIFT_HARMONY = MoondriftHarmony { enemy: usize, actor: usize },
    EV_CONSTRUCT_SPAWNED = ConstructSpawned { kind: i32 },
    EV_CRYSTALLIZE_HYDRO = CrystallizeHydro { enemy: usize, actor: usize },
    EV_CRYSTALLIZE_PYRO = CrystallizePyro { enemy: usize, actor: usize },
    EV_CRYSTALLIZE_CRYO = CrystallizeCryo { enemy: usize, actor: usize },
    EV_CRYSTALLIZE_ELECTRO = CrystallizeElectro { enemy: usize, actor: usize },
    /// Snezhnaya: Swirl Electro, Aggravate, Spread and Hyperbloom carry the triggering attack.
    EV_SWIRL_ELECTRO = SwirlElectro { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_AGGRAVATE = Aggravate { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_SPREAD = Spread { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    EV_HYPERBLOOM = Hyperbloom { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    /// Stellar Conduct replaced a Superconduct on `enemy` (Go `OnStellarConduct`).
    EV_STELLAR_CONDUCT = StellarConduct { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    /// Stellar Swirl of a Cryo or Frozen aura (Go `OnStellarSwirl`).
    EV_STELLAR_SWIRL = StellarSwirl { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    /// A Stellar Vortex gadget was created; `gadget` is its index in `Sim::gadgets`.
    EV_STELLAR_VORTEX = StellarVortex { gadget: usize },
    /// A Stellar Vortex detonated; `owner` is the character credited for the blast.
    EV_STELLAR_VORTEX_DETONATE = StellarVortexDetonate { owner: usize, gadget: usize },
    /// Burning was triggered on `enemy` (Go `OnBurning`).
    EV_BURNING = Burning { enemy: usize, enemy_key: i32, actor: usize, abil: String, source_frame: i32 },
    /// `owner` added a shield of type `typ` for `target` (-1 = active only); Go `OnShielded`.
    EV_SHIELDED = Shielded { typ: i32, target: i32, owner: usize },
    /// A shield of type `typ` expired or broke; Go `OnShieldBreak`.
    EV_SHIELD_BREAK = ShieldBreak { typ: i32 },
    EV_SHATTER = Shatter { enemy: usize, actor: usize },
    EV_APPLY_ATTACK = ApplyAttack { actor: usize, attack_tag: i32, durability: f64, plunge: bool },
    /// `external` marks damage taken, as opposed to a cost paid by the character's own kit.
    EV_HP_DRAIN = HpDrain { target: usize, ability: String, amount: f64, external: bool },
    EV_CRYSTALLIZE_PICKUP = CrystallizePickup { actor: usize, element: Element },
    EV_HP_DEBT = HpDebt { target: usize, change: f64 },
    /// Active character was hit (self-damage or enemy attack); Go `OnPlayerHit`.
    EV_PLAYER_HIT = PlayerHit { target: usize, actor: usize, attack_tag: i32, element: Element, abil: String, source_frame: i32 },
    /// A dendro core gadget spawned; `gadget` is its index in `Sim::gadgets`.
    EV_DENDRO_CORE = DendroCore { gadget: usize, actor: usize },
    /// Any reaction, raised where Go raises its per-reaction event. `enemy` is `None` when a
    /// gadget reacted (hyperbloom and burgeon), which Go hooks tell apart by target type.
    EV_REACT = React { kind: &'static str, enemy: Option<usize>, actor: usize, attack_tag: i32, element: Element },
    EV_ATTACK = Attack { char_idx: usize },
    EV_CHARGE_ATTACK = ChargeAttack { char_idx: usize },
    EV_PLUNGE = Plunge { char_idx: usize },
    EV_AIM_SHOOT = AimShoot { char_idx: usize },
    EV_DASH = Dash { char_idx: usize },
    EV_MOVEMENT = Movement { distance: f64 },
    EV_STAM_USE = StamUse { action: Action },
    /// A shield of type `typ` absorbed (part of) a hit of `dmg`.
    EV_SHIELD_DAMAGED = ShieldDamaged { typ: i32, dmg: f64 },
}

/// Named hooks in subscription order. Subscribing again under a key takes over its place, also
/// after an unsubscribe, so refreshing an effect never changes the order hooks run in.
pub struct Hooks<H: ?Sized>(Vec<(String, Option<Rc<H>>)>);

impl<H: ?Sized> Hooks<H> {
    fn new() -> Self {
        Hooks(Vec::new())
    }
    pub fn subscribe(&mut self, key: &str, hook: Rc<H>) {
        match self.0.iter_mut().find(|slot| slot.0 == key) {
            Some(slot) => slot.1 = Some(hook),
            None => self.0.push((key.to_string(), Some(hook))),
        }
    }
    pub fn unsubscribe(&mut self, key: &str) {
        if let Some(slot) = self.0.iter_mut().find(|slot| slot.0 == key) {
            slot.1 = None;
        }
    }
    pub fn active(&self) -> impl Iterator<Item = (&str, &Rc<H>)> {
        self.0.iter().filter_map(|(key, hook)| Some((key.as_str(), hook.as_ref()?)))
    }
}

type AttackHooks = Hooks<dyn Fn(&mut Sim, usize, &mut AttackEvent)>;

pub struct EventBus {
    hooks: [Hooks<dyn Fn(&mut Sim, &Event)>; EventKind::COUNT],
    /// The attack lands and is about to look for its targets.
    pub apply_attack: AttackHooks,
    /// One character's share of a Lunar or Stellar reaction is about to be calculated.
    pub special_contrib: AttackHooks,
    /// The attack connected and its damage is about to be calculated.
    pub enemy_hit: AttackHooks,
}

impl EventBus {
    pub fn new() -> Self {
        EventBus {
            hooks: std::array::from_fn(|_| Hooks::new()),
            apply_attack: Hooks::new(),
            special_contrib: Hooks::new(),
            enemy_hit: Hooks::new(),
        }
    }
    pub fn subscribe(&mut self, ev: EventKind, key: &str, hook: Hook) {
        self.hooks[ev as usize].subscribe(key, hook);
    }
    pub fn unsubscribe(&mut self, ev: EventKind, key: &str) {
        self.hooks[ev as usize].unsubscribe(key);
    }
    /// The hooks to run now. A copy, because hooks subscribe and unsubscribe while they run.
    pub fn hooks(&self, ev: EventKind) -> Vec<Hook> {
        self.hooks[ev as usize].active().map(|(_, hook)| hook.clone()).collect()
    }
    pub fn has_hooks(&self, ev: EventKind) -> bool {
        self.hooks[ev as usize].active().next().is_some()
    }
}
