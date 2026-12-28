//! Casting actions: readiness, stamina, animations, swaps, dashes, jumps and plunges.

use super::*;

pub type OnRemoved = Box<dyn FnOnce(&mut Sim, AnimState)>;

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

#[derive(Clone)]
pub struct EvalAction {
    pub char_key: String,
    pub action: Action,
    pub params: HashMap<String, i32>,
}

/// Status that turns its holder's next jump into a `AirborneSource::Xianyun` one.
pub const XIANYUN_AIRBORNE_KEY: &str = "xianyun-airborne-buff";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AirborneSource {
    Grounded,
    Xianyun,
    StellarSwirl,
}

pub struct StamMod {
    pub key: String,
    pub expiry: i32,
    pub amount: Box<dyn Fn(&Sim, Action) -> (f64, bool)>,
    pub done: std::cell::Cell<bool>,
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

impl Sim {
    pub fn swap_icd(&self) -> i32 {
        self.swap_icd
    }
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
}
