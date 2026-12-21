use std::cell::RefCell;
use std::rc::Rc;

use axis_gcsl::attr::Action;

use crate::sim::Sim;

pub const INVALID: usize = 0;
pub const SKILL: usize = 1;
pub const BURST: usize = 2;
pub const ATTACK: usize = 3;
pub const CHARGE: usize = 4;
pub const HIGH_PLUNGE: usize = 5;
pub const LOW_PLUNGE: usize = 6;
pub const AIM: usize = 7;
pub const DASH: usize = 8;
pub const JUMP: usize = 9;
pub const SWAP: usize = 10;
pub const WALK: usize = 11;
pub const WAIT: usize = 12;
pub const DELAY: usize = 13;
pub const SPECIAL_SKILL: usize = 14;
pub const END_ACTION_TYPE: usize = 15;
pub const FRAMES_LEN: usize = 16;

pub const fn init_normal_cancel_slice(hitmark: i32, animation: i32) -> [i32; FRAMES_LEN] {
    let mut t = [animation; FRAMES_LEN];
    t[AIM] = hitmark;
    t[SKILL] = hitmark;
    t[BURST] = hitmark;
    t[DASH] = hitmark;
    t[JUMP] = hitmark;
    t[SWAP] = hitmark;
    t
}

pub const fn init_abil_slice(animation: i32) -> [i32; FRAMES_LEN] {
    [animation; FRAMES_LEN]
}

pub fn atk_spd_adjust(f: i32, mut atk_spd: f64) -> i32 {
    if atk_spd > 0.6 {
        atk_spd = 0.6;
    }
    f - ((atk_spd.min(0.1 + (atk_spd - 0.1) / 2.0)) * f as f64) as i32
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AnimState {
    Idle = 0,
    NormalAttack = 1,
    ChargeAttack = 2,
    PlungeAttack = 3,
    Skill = 4,
    Burst = 5,
    Aim = 6,
    Dash = 7,
    Jump = 8,
    Walk = 9,
    Swap = 10,
}

impl AnimState {
    pub fn name(self) -> &'static str {
        match self {
            AnimState::Idle => "idle",
            AnimState::NormalAttack => "normal",
            AnimState::ChargeAttack => "charge",
            AnimState::PlungeAttack => "plunge",
            AnimState::Skill => "skill",
            AnimState::Burst => "burst",
            AnimState::Aim => "aim",
            AnimState::Dash => "dash",
            AnimState::Jump => "jump",
            AnimState::Walk => "walk",
            AnimState::Swap => "swap",
        }
    }
}

#[derive(Clone)]
pub enum Frames {
    Normal { table: &'static [[i32; FRAMES_LEN]], row: usize, atk_spd: f64 },
    NormalWindup { table: &'static [[i32; FRAMES_LEN]], row: usize, atk_spd: f64, windup: i32 },
    Abil([i32; FRAMES_LEN]),
    AbilOffset([i32; FRAMES_LEN], i32),
    NormalOffset { table: &'static [[i32; FRAMES_LEN]], row: usize, atk_spd: f64, offset: i32 },
    Constant(i32),
    Dynamic(std::rc::Rc<dyn Fn(&crate::sim::Sim, Action) -> i32>),
}

impl Frames {
    pub fn get(&self, sim: &crate::sim::Sim, next: Action) -> i32 {
        match self {
            Frames::Normal { table, row, atk_spd } => {
                atk_spd_adjust(table[*row][next.index()], *atk_spd)
            }
            Frames::NormalWindup { table, row, atk_spd, windup } => {
                atk_spd_adjust(table[*row][next.index()], *atk_spd) + *windup
            }
            Frames::Abil(t) => t[next.index()],
            Frames::AbilOffset(t, off) => t[next.index()] + off,
            Frames::NormalOffset { table, row, atk_spd, offset } => {
                atk_spd_adjust(table[*row][next.index()], *atk_spd) + offset
            }
            Frames::Constant(v) => *v,
            Frames::Dynamic(f) => f(sim, next),
        }
    }
}

impl ActionInfo {
    /// `frames.NewAbilFuncWithOffset`: every cancel window shifted by `offset`.
    pub fn abil_offset(frames: [i32; FRAMES_LEN], offset: i32, can_queue_after: i32, state: AnimState) -> Self {
        let mut info = ActionInfo::abil(frames, can_queue_after, state);
        info.frames = Frames::AbilOffset(frames, offset);
        info.animation_length = frames[INVALID] + offset;
        info
    }
}

#[derive(Clone)]
pub enum ActionQueued {
    SwapTo(usize),
    /// Go `Info.QueueAction`: runs once the animation's (hitlag-paused) time passes the delay.
    Call(Rc<RefCell<Box<dyn FnMut(&mut Sim)>>>),
}

pub type RemovedFn = Rc<RefCell<Box<dyn FnMut(&mut Sim, AnimState)>>>;

#[derive(Clone)]
pub struct ActionInfo {
    pub frames: Frames,
    pub animation_length: i32,
    pub can_queue_after: i32,
    pub state: AnimState,
    pub queued: Vec<(f64, ActionQueued)>,
    /// Go `Info.OnRemoved`: called with the next state when the animation ends or is replaced.
    pub on_removed: Option<RemovedFn>,
    pub paused_char: Option<usize>,
}

impl ActionInfo {
    pub fn abil(frames: [i32; FRAMES_LEN], can_queue_after: i32, state: AnimState) -> Self {
        ActionInfo {
            frames: Frames::Abil(frames),
            animation_length: frames[INVALID],
            can_queue_after,
            state,
            queued: Vec::new(),
            on_removed: None,
            paused_char: None,
        }
    }
    /// `frames.NewAttackFuncWithOffset`: attack-speed adjusted normal frames shifted by `offset`.
    pub fn normal_offset(
        table: &'static [[i32; FRAMES_LEN]],
        row: usize,
        atk_spd: f64,
        offset: i32,
        can_queue_after: i32,
        state: AnimState,
    ) -> Self {
        ActionInfo {
            frames: Frames::NormalOffset { table, row, atk_spd, offset },
            animation_length: table[row][INVALID] + offset,
            can_queue_after,
            state,
            queued: Vec::new(),
            on_removed: None,
            paused_char: None,
        }
    }
    /// Go `Info.QueueAction(f, delay)`.
    pub fn queue_action(&mut self, delay: i32, f: impl FnMut(&mut Sim) + 'static) {
        self.queued.push((delay as f64, ActionQueued::Call(Rc::new(RefCell::new(Box::new(f))))));
    }
    /// Go `Info.OnRemoved`.
    pub fn on_removed(&mut self, f: impl FnMut(&mut Sim, AnimState) + 'static) {
        self.on_removed = Some(Rc::new(RefCell::new(Box::new(f))));
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Failure {
    NoFailure = 0,
    SwapCD,
    SkillCD,
    BurstCD,
    InsufficientEnergy,
    InsufficientStamina,
    CharacterDeceased,
    DashCD,
    Unsupported,
}

impl Failure {
    pub fn name(self) -> &'static str {
        match self {
            Failure::NoFailure => "no_failure",
            Failure::SwapCD => "swap_cd",
            Failure::SkillCD => "skill_cd",
            Failure::BurstCD => "burst_cd",
            Failure::InsufficientEnergy => "insufficient_energy",
            Failure::InsufficientStamina => "insufficient_stamina",
            Failure::CharacterDeceased => "character_deceased",
            Failure::DashCD => "dash_cd",
            Failure::Unsupported => "unsupported",
        }
    }
}
