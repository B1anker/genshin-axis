//! What a character kit usually needs in scope.
pub use std::cell::RefCell;
pub use std::collections::HashMap;

pub use axis_core::action::*;
// Over the attack tag list of the same name.
pub use axis_core::action::BURST;
pub use crate::start_delay::{animation_start_delay, StartDelay};

pub use crate::common::*;
pub use crate::gear::dsl::*;

/// The `as_any` pair every `CharacterKit` repeats.
#[macro_export]
macro_rules! as_any {
    () => {
        fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
            self
        }
        fn as_any(&self) -> &dyn std::any::Any {
            self
        }
    };
}
pub use crate::as_any;

pub type Params = HashMap<String, i32>;
pub type Acted = Result<ActionInfo, String>;

/// Go `CharacterProfile.Params`: `+params=[..]` on the character's own line.
pub fn char_param(s: &Sim, i: usize, key: &str) -> Option<i32> {
    s.chars[i].params.get(key).copied()
}

/// Go's usual `particleCB`: `count` particles, at most once per `icd` frames.
pub fn particles(i: usize, src: &'static str, ele: Element, icd_key: &'static str, frames: i32, hitlag: bool, count: f64) -> AttackCallback {
    on_enemy_cb(move |s| {
        if !on(s, i, icd_key) {
            s.add_status(i, icd_key, frames, hitlag);
            let delay = s.chars[i].particle_delay;
            s.queue_particle(src, count, ele, delay);
        }
    })
}

/// Go `AddWeaponInfuse` for normal, charged and plunging attacks.
pub fn infuse(s: &mut Sim, i: usize, key: &str, ele: Element, dur: i32, can_be_overridden: bool) {
    s.add_char_infusion(i, key, ele, NACAPL.to_vec(), dur, can_be_overridden);
}
/// Go `WeaponInfuseIsActive`.
pub fn infused(s: &Sim, i: usize, key: &str) -> bool {
    s.infusions[i].as_ref().is_some_and(|x| x.key == key && (x.expiry >= s.f as f64 || x.expiry <= -1.0))
}

/// Go `GadgetsWithinArea`: the hostile ones, such as Dendro Cores.
pub fn gadgets_within(s: &Sim, area: &AttackPattern) -> Vec<usize> {
    let hostile = |g: &Gadget| g.alive && (g.kind == 1 || matches!(g.typ, 2..=4));
    (0..s.gadgets.len()).filter(|&g| hostile(&s.gadgets[g]) && s.attack_will_land_gadget(g, area)).collect()
}

/// Go `RandomGadgetWithinArea`: where the picked gadget is.
pub fn random_gadget(s: &mut Sim, area: &AttackPattern) -> Option<Point> {
    let near = gadgets_within(s, area);
    if near.is_empty() {
        return None;
    }
    let n = s.rng.intn(near.len() as i32) as usize;
    Some(s.gadgets[near[n]].pos)
}

fn shuffled(s: &mut Sim, all: Vec<usize>, max: usize) -> Vec<usize> {
    s.rng.perm(all.len()).into_iter().take(max).map(|n| all[n]).collect()
}

/// Go `RandomEnemiesWithinArea`.
pub fn random_enemies(s: &mut Sim, area: &AttackPattern, max: usize) -> Vec<usize> {
    let all = s.enemies_within_area(area);
    shuffled(s, all, max)
}

/// Go `RandomGadgetsWithinArea`: where the picked gadgets are.
pub fn random_gadgets(s: &mut Sim, area: &AttackPattern, max: usize) -> Vec<Point> {
    let all = gadgets_within(s, area);
    shuffled(s, all, max).into_iter().map(|g| s.gadgets[g].pos).collect()
}

/// The arrow of an aimed shot or a bow's normal attack.
pub fn arrow(s: &Sim) -> AttackPattern {
    pat_box_player_to_primary(s, Some(Point::new(0.0, -0.5)), 0.1, 1.0)
}

/// One arrow per normal attack.
pub fn bow_normal(s: &mut Sim, i: usize, p: &Params, mults: &[&[f64]], hitmarks: &[i32], frames: &'static [[i32; FRAMES_LEN]]) -> ActionInfo {
    let n = s.chars[i].normal_counter as usize;
    let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, mults[n][char_talent(s, i, 0)]);
    ai.icd_tag = icd_tag::NONE;
    ai.strike_type = StrikeType::Pierce;
    let hm = hitmarks[n];
    let ap = arrow(s);
    s.queue_attack(ai, ap, hm, hm + arg(p, "travel", 10), Vec::new());
    let info = normal_attack_info(s, i, frames, n, hm);
    advance_normal(s, i);
    info
}

/// An aimed shot: the attack, the frame it is released on and the frames it can be cancelled on.
pub struct Aim {
    pub ai: AttackInfo,
    pub hold: usize,
    pub hitmark: i32,
    pub frames: [i32; FRAMES_LEN],
    pub cbs: Vec<AttackCallback>,
}

impl Aim {
    /// `shots` lists `(hitmark, animation)` per charge level, `mults` the uncharged and charged one.
    pub fn new(s: &Sim, i: usize, p: &Params, ele: Element, mults: [&[f64]; 2], shots: &[(i32, i32)]) -> Result<Aim, String> {
        let hold = arg(p, "hold", 1);
        if hold < 0 || hold as usize >= shots.len() {
            return Err(format!("invalid hold param supplied, got {hold}"));
        }
        let (name, ele) = if hold > 0 { ("Fully-Charged Aimed Shot", ele) } else { ("Aimed Shot", Element::Physical) };
        let mut ai = attack_info(i, name, tag::EXTRA, ele, mults[(hold > 0) as usize][char_talent(s, i, 0)]);
        ai.icd_tag = icd_tag::NONE;
        ai.strike_type = StrikeType::Pierce;
        ai.hit_weak_point = arg(p, "weakspot", 0) == 1;
        ai.hitlag_halt_frames = 0.12 * 60.0;
        ai.hitlag_on_headshot_only = true;
        ai.is_deployable = true;
        let mut aim = Aim { ai, hold: hold as usize, hitmark: 0, frames: [0; FRAMES_LEN], cbs: Vec::new() };
        aim.timing(shots[hold as usize]);
        Ok(aim)
    }
    pub fn timing(&mut self, (hitmark, anim): (i32, i32)) {
        self.hitmark = hitmark;
        self.frames = abil_frames(anim, [(DASH, hitmark), (JUMP, hitmark)]);
    }
    pub fn shoot(self, s: &mut Sim, p: &Params) -> ActionInfo {
        let ap = arrow(s);
        s.queue_attack(self.ai, ap, self.hitmark, self.hitmark + arg(p, "travel", 10), self.cbs);
        ActionInfo::abil(self.frames, self.hitmark, AnimState::Aim)
    }
}

/// Go `minazuki.Watcher`: an effect that keeps firing while the active character uses normal attacks.
#[derive(Clone, Copy)]
pub struct Watcher {
    pub caster: usize,
    /// The caster's status that enables it.
    pub status: &'static str,
    /// Blocks triggers on a new attack; may be empty.
    pub icd: &'static str,
    pub delay: StartDelay,
    /// Whose hitlag slows the one second between triggers: the active character's or the caster's.
    pub tick_on_active: bool,
}

impl Watcher {
    pub fn watch(self, s: &mut Sim, key: &str, fire: impl Fn(&mut Sim) + 'static) {
        let fire: Rc<dyn Fn(&mut Sim)> = Rc::new(fire);
        let src = var(-1);
        on_state(s, key, move |s, _, next| {
            if next != AnimState::NormalAttack {
                return;
            }
            let (fire, src) = (fire.clone(), src.clone());
            let start = move |s: &mut Sim| {
                if on(s, self.caster, self.status) && (self.icd.is_empty() || !on(s, self.caster, self.icd)) {
                    fire(s);
                    src.set(s.f);
                    self.queue(s, s.f, src, fire);
                }
            };
            match animation_start_delay(s, s.active, self.delay) {
                ..=0 => start(s),
                delay => core_later(s, delay, start),
            }
        });
    }

    fn queue(self, s: &mut Sim, started: i32, src: Var, fire: Rc<dyn Fn(&mut Sim)>) {
        let clock = if self.tick_on_active { s.active } else { self.caster };
        later(s, clock, 60, move |s| {
            if !on(s, self.caster, self.status) || src.get() != started || s.anim_state != AnimState::NormalAttack {
                return;
            }
            let first = s.chars[s.active].normal_counter == 1;
            if first && s.f - s.current_state_start() < animation_start_delay(s, s.active, self.delay) {
                return;
            }
            fire(s);
            self.queue(s, started, src, fire);
        });
    }
}
