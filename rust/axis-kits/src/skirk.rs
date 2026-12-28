use std::collections::VecDeque;

use axis_core::trace::BurstState;
use crate::kit::*;
use axis_data::talents::skirk as t;

/// Serpent's Subtlety, read by the burst panel too.
const SS: &str = "skirk_ss";
const FLASH: &str = "seven-phase-flash";
const EXTINCT: &str = "skirk-burst-extinction";
const HOLD_ANIM: &str = "skirk-hold-e-anim";
const C2: &str = "skirk-c2";
const C2_ATK: f64 = 0.7;
const RIFT_DUR: i32 = 1054;
const C1_DELAY: i32 = 3;
const C6_DUR: i32 = 900;
const WINDUP: i32 = 2;

/// One hit: `(hitmark, hitlag, hitlag factor, width, height, offset)`; a circle has no height.
type NormalHit = (i32, f64, f64, f64, f64, f64);
const HITS: [&[NormalHit]; 5] = [
    &[(13, 0.02, 0.01, 2.0, 0.0, 0.3)],
    &[(7, 0.03, 0.01, 2.2, 0.0, -0.3)],
    &[(8, 0.03, 0.01, 2.5, 3.5, -1.8), (22, 0.0, 0.0, 2.5, 3.5, -1.8)],
    &[(11, 0.05, 0.01, 2.5, 6.0, -1.0)],
    &[(35, 0.06, 0.01, 3.2, 0.0, -0.3)],
];
// The skill can interrupt the physical N3 after the first slash.
const N3_SKILL_CANCEL: i32 = HITS[2][0].0 - WINDUP;
static FRAMES: [[i32; FRAMES_LEN]; 5] = [
    normal_frames(13, 27, [(CHARGE, 20), (ATTACK, 19)]),
    normal_frames(7, 25, [(ATTACK, 18), (CHARGE, 21)]),
    normal_frames(22, 43, [(ATTACK, 37), (CHARGE, 30), (SKILL, N3_SKILL_CANCEL)]),
    normal_frames(11, 23, [(ATTACK, 19), (CHARGE, 20)]),
    // Physical N5 to the first charged slash took 36f on contact.
    // N5 hits at 33f and adds 4f hitlag. The charged slash takes 27f.
    normal_frames(35, 72, [(ATTACK, 67), (CHARGE, 38)]),
];
const FLASH_HITS: [&[NormalHit]; 5] = [
    &[(12, 0.02, 0.01, 7.0, 5.0, -0.4)],
    &[(11, 0.03, 0.01, 7.0, 3.5, -0.4)],
    &[(11, 0.03, 0.01, 6.0, 3.5, -0.4), (23, 0.0, 0.0, 6.0, 3.5, -0.2)],
    &[(11, 0.03, 0.01, 5.0, 6.0, -0.5), (27, 0.0, 0.0, 5.0, 6.0, -0.5)],
    &[(25, 0.06, 0.01, 11.0, 6.0, -0.4)],
];
static FLASH_FRAMES: [[i32; FRAMES_LEN]; 5] = [
    normal_frames(12, 30, [(ATTACK, 12), (CHARGE, 13)]),
    normal_frames(11, 43, [(ATTACK, 21), (CHARGE, 12)]),
    // N3 can start a charged attack as its second slash connects.
    normal_frames(23, 42, [(ATTACK, 31), (CHARGE, 23)]),
    normal_frames(27, 60, [(ATTACK, 33), (CHARGE, 40)]),
    // With 4f hitlag the next charged hit lands 36f after N5 (29 - 25 + 4 + 28).
    normal_frames(25, 72, [(ATTACK, 51), (CHARGE, 29)]),
];

#[derive(Default)]
struct State {
    /// Frame she entered Seven-Phase Flash, or -1.
    src: Cell<i32>,
    /// The last normal attack was made in Seven-Phase Flash.
    flash_normal: Cell<bool>,
    burst_count: Cell<i32>,
    burst_voids: Cell<usize>,
    /// When the void rifts on the field appeared, three at most.
    rifts: RefCell<VecDeque<i32>>,
    /// Ticks left during which absorbed rifts stop the drain.
    pause: Cell<i32>,
    c6: RefCell<VecDeque<i32>>,
}

type Shared = Rc<State>;

#[derive(Default)]
pub struct SkirkKit(Shared);

fn push(q: &RefCell<VecDeque<i32>>, v: i32) {
    let mut q = q.borrow_mut();
    if q.len() == 3 {
        q.pop_front();
    }
    q.push_back(v);
}
fn fresh(q: &RefCell<VecDeque<i32>>, dur: i32, now: i32) -> i32 {
    q.borrow().iter().filter(|&&src| src + dur >= now).count() as i32
}

/// Gain or, with a negative amount, spend Serpent's Subtlety.
fn add_ss(s: &mut Sim, i: usize, src: &str, v: f64) {
    let pre = s.var(i, SS);
    let post = (pre + v).clamp(0.0, 100.0);
    s.set_var(i, SS, post);
    if s.debug {
        let (amount, before, after) = if v < 0.0 { ("reduced", "pre", "post") } else { ("added", "pre_recovery", "post_recovery") };
        let row = s.log_new("energy", i as i32, format!("{v:+.1} serpent's subtlety, next: {post:.1}"));
        s.log_w(row, amount, v.abs());
        s.log_w(row, before, pre);
        s.log_w(row, after, post);
        s.log_w(row, "source", src);
    }
}
fn empty_ss(s: &mut Sim, i: usize, src: &str) {
    if s.debug {
        let row = s.log_new("energy", i as i32, "draining serpent's subtlety");
        s.log_w(row, "pre_drain", s.var(i, SS));
        s.log_w(row, "post_drain", 0);
        s.log_w(row, "source", src);
    }
    s.set_var(i, SS, 0.0);
}

fn a4_key(c: usize) -> String {
    format!("deaths-crossing-char{c}")
}
fn a4_stacks(s: &Sim, i: usize) -> usize {
    all(s).filter(|&c| on(s, i, &a4_key(c))).count()
}
fn a4_attack(s: &Sim, i: usize) -> f64 {
    [1.0, 1.1, 1.2, 1.7][a4_stacks(s, i)]
}
fn a4_burst(s: &Sim, i: usize) -> f64 {
    [1.0, 1.05, 1.15, 1.6][a4_stacks(s, i)]
}

fn pause_tick(s: &mut Sim, k: Shared) {
    k.pause.set(k.pause.get() - 1);
    if k.pause.get() != 0 {
        core_later(s, 9, move |s| pause_tick(s, k));
    }
}

fn on_absorb(s: &mut Sim, i: usize, k: &Shared, count: i32, c1_delay: i32) {
    if count <= 0 {
        return;
    }
    add_ss(s, i, "a1-void-rifts", count as f64 * 8.0);
    if k.pause.get() == 0 {
        let k = k.clone();
        core_later(s, 9, move |s| pause_tick(s, k));
    }
    k.pause.set((k.pause.get() + count * 2).min(6));
    for _ in 0..count {
        if s.chars[i].cons >= 1 {
            let mut ai = attack_info(i, "Far to Fall (C1)", tag::EXTRA, Element::Cryo, 5.0);
            ai.icd_tag = icd_tag::SKIRK_CONS;
            let ap = s.pat_box_on_player(Some(Point::new(0.0, -3.0)), 4.0, 8.0);
            s.queue_attack(ai, ap, c1_delay, c1_delay, Vec::new());
        }
        if s.chars[i].cons >= 6 {
            push(&k.c6, s.chars[i].time_passed);
        }
    }
}

fn absorb_rifts(s: &mut Sim, i: usize, k: &Shared, c1_delay: i32) -> i32 {
    let count = fresh(&k.rifts, RIFT_DUR, s.f);
    k.rifts.borrow_mut().clear();
    on_absorb(s, i, k, count, c1_delay);
    count
}

fn new_rift(s: &mut Sim, i: usize, k: &Shared) {
    if on(s, i, HOLD_ANIM) {
        on_absorb(s, i, k, 1, C1_DELAY);
    } else {
        push(&k.rifts, s.f);
    }
}

fn exit_flash(s: &mut Sim, i: usize, k: &Shared, src: i32) {
    if k.src.get() != src {
        return;
    }
    k.src.set(-1);
    for key in [C2, FLASH, EXTINCT] {
        s.delete_mod(i, key);
    }
    s.set_cd(i, Action::Skill, 480);
    empty_ss(s, i, "skirk-skill-exit");
}

/// Seven-Phase Flash drains 7 points a second.
fn drain(s: &mut Sim, i: usize, k: Shared, src: i32) {
    core_later(s, 12, move |s| {
        if k.src.get() != src {
            return;
        }
        if k.pause.get() == 0 {
            add_ss(s, i, "skirkskill", -1.4);
            if s.var(i, SS) == 0.0 && on(s, i, FLASH) {
                exit_flash(s, i, &k, src);
            }
        }
        drain(s, i, k, src);
    });
}

fn skill_gain(s: &mut Sim, i: usize, src: &str) {
    add_ss(s, i, src, 45.0);
    if s.chars[i].cons >= 2 {
        add_ss(s, i, "skirk-c2", 10.0);
    }
}

/// C6: a stored rift adds three slashes to the third and fifth normal attack.
fn c6_cb(s: &Sim, i: usize, k: &Shared) -> Vec<AttackCallback> {
    if s.chars[i].cons < 6 || !matches!(s.chars[i].normal_counter, 2 | 4) {
        return Vec::new();
    }
    let k = k.clone();
    vec![on_enemy_cb(move |s| {
        let now = s.chars[i].time_passed;
        loop {
            match k.c6.borrow_mut().pop_front() {
                None => return,
                Some(src) if src + C6_DUR >= now => break,
                _ => {}
            }
        }
        if !icd(s, i, "skirk-c6-icd", 14) {
            return;
        }
        let mut ai = attack_info(i, "Havoc: Sever (Normal)", tag::NORMAL, Element::Cryo, 1.8 * a4_attack(s, i));
        ai.strike_type = StrikeType::Slash;
        for n in 1..=3 {
            let ap = s.pat_circle_on_player(None, 5.0);
            s.queue_attack(ai.clone(), ap, n * 3, n * 3, Vec::new());
        }
    })]
}

impl SkirkKit {
    fn attack(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let flash = on(s, i, FLASH);
        let c2 = flash && on(s, i, C2);
        let n = s.chars[i].normal_counter as usize;
        let skip = n == 0 && (s.anim_state == AnimState::NormalAttack || !flash && s.anim_state == AnimState::Burst);
        let early = if skip { WINDUP } else { 0 };
        let (hits, table) = if flash { (&FLASH_HITS, &FLASH_FRAMES) } else { (&HITS, &FRAMES) };
        let started = s.f;
        let physical_n3 = !flash && n == 2;
        let mut last = 0;
        for (hit, &(hitmark, halt, factor, w, h, y)) in hits[n].iter().enumerate() {
            let (abil, ele, mult) = if flash {
                (format!("Normal (Skill) {n}"), Element::Cryo, t::SKILLATTACK[n][hit][char_talent(s, i, 1)] * a4_attack(s, i))
            } else {
                (format!("Normal {n}"), Element::Physical, t::ATTACK[n][hit][char_talent(s, i, 0)])
            };
            let mut ai = attack_info(i, abil, tag::NORMAL, ele, mult);
            ai.strike_type = StrikeType::Slash;
            ai.ignore_infusion = flash;
            hitlag(&mut ai, halt, factor, false);
            let off = Some(Point::new(0.0, y));
            let ap = if h > 0.0 { s.pat_box_on_player(off, w, h) } else { s.pat_circle_on_player(off, w) };
            let cbs = if flash { c6_cb(s, i, &self.0) } else { Vec::new() };
            // Outside the flash Go always takes the windup off the hit itself.
            let delay = hitmark - if flash { early } else { WINDUP };
            later(s, i, delay, move |s| {
                if physical_n3 && hit > 0 && s.current_state_start() > started {
                    return;
                }
                let mut snap = s.make_snapshot(i, &mut ai);
                // A flash normal already in motion keeps C2 across a natural stance exit.
                // Other bonuses, including Azurelight, still update between hits.
                if c2 && s.active == i && s.anim_state == AnimState::NormalAttack && !on(s, i, FLASH) {
                    skill_bonus(&mut snap, i, ATKP, C2_ATK);
                }
                s.queue_attack_with_snap(ai, snap, ap, 0, cbs);
            });
            last = hitmark;
        }
        self.0.flash_normal.set(flash);
        // An unavailable skill cannot open N3's early queue window. Otherwise
        // even unrelated readiness checks would run before the second slash.
        let mut queue_after = last - early;
        if physical_n3 {
            let ready = s.cooldown(i, Action::Skill);
            if ready < last - WINDUP {
                queue_after = N3_SKILL_CANCEL.max(ready);
            }
        }
        let mut info = normal_attack_info(s, i, table, n, queue_after);
        info.frames = Frames::Dynamic(Rc::new(move |s, next| atk_spd_adjust(table[n][next.index()], s.stat(i, ATK_SPD)) - early));
        info.animation_length -= early;
        advance_normal(s, i);
        info
    }

    fn charge(&self, s: &mut Sim, i: usize) -> ActionInfo {
        // Right after one of the flash's first four normal attacks it still counts as one.
        let after = s.anim_state == AnimState::NormalAttack && s.chars[i].normal_counter > 0 && self.0.flash_normal.get();
        if on(s, i, FLASH) || after {
            const HITMARKS: [i32; 3] = [28, 37, 46];
            for (n, hitmark) in HITMARKS.into_iter().enumerate() {
                let mult = t::SKILLCHARGE[n][char_talent(s, i, 1)];
                let mut ai = attack_info(i, format!("Charge (Skill) {n}"), tag::EXTRA, Element::Cryo, mult);
                ai.strike_type = StrikeType::Slash;
                ai.ignore_infusion = true;
                let ap = s.pat_circle_on_player(None, 3.3);
                let k = self.0.clone();
                // Each slash can absorb a newly created rift. Its C1 blade
                // takes the same time from absorption as the first blade.
                let c1_delay = HITMARKS[2] - HITMARKS[0] + C1_DELAY;
                let cb = on_enemy_cb(move |s| {
                    absorb_rifts(s, i, &k, c1_delay);
                });
                s.queue_attack(ai, ap, hitmark, hitmark, vec![cb]);
            }
            let frames = abil_frames(54, [(CHARGE, 53), (BURST, 43), (DASH, 27), (JUMP, 28), (WALK, 52), (SWAP, 42)]);
            return ActionInfo::abil(frames, 27, AnimState::ChargeAttack);
        }
        for (n, hitmark) in [27, 34].into_iter().enumerate() {
            let mult = t::CHARGE[n][char_talent(s, i, 0)];
            let mut ai = attack_info(i, format!("Charge {n}"), tag::EXTRA, Element::Physical, mult);
            ai.strike_type = StrikeType::Slash;
            let ap = pat_circle_on_primary(s, None, 2.8);
            s.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
        }
        let frames = abil_frames(53, [(ATTACK, 43), (CHARGE, 43), (SKILL, 43), (BURST, 43), (DASH, 27), (JUMP, 28), (SWAP, 42)]);
        ActionInfo::abil(frames, 27, AnimState::ChargeAttack)
    }

    fn skill(&self, s: &mut Sim, i: usize, hold: i32) -> ActionInfo {
        let k = self.0.clone();
        if hold > 0 {
            let extra = hold.min(184) - 1;
            later(s, i, 18, move |s| {
                skill_gain(s, i, "skirk-skill-hold");
                absorb_rifts(s, i, &k, C1_DELAY);
            });
            st(s, i, HOLD_ANIM, extra);
            s.set_cd_with_delay(i, Action::Skill, 480, extra + 18);
            return ActionInfo::abil(abil_frames(18, [(SWAP, 15)]).map(|f| f + extra), 15 + extra, AnimState::Skill);
        }
        later(s, i, 19, move |s| {
            const DUR: i32 = 754;
            let src = s.f;
            k.src.set(src);
            s.add_status(i, FLASH, DUR, false);
            skill_gain(s, i, "skirk-skill");
            drain(s, i, k.clone(), src);
            core_later(s, DUR, move |s| exit_flash(s, i, &k, src));
        });
        let frames = abil_frames(43, [(ATTACK, 21), (CHARGE, 21), (BURST, 31), (DASH, 29), (JUMP, 30), (SWAP, 29)]);
        ActionInfo::abil(frames, 21, AnimState::Skill)
    }

    fn burst_ruin(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let lvl = char_talent(s, i, 2);
        let cons = s.chars[i].cons;
        let bonus = (s.var(i, SS) - 50.0).min(if cons >= 2 { 22.0 } else { 12.0 }).max(0.0);
        let mult = |s: &Sim, base: f64| (base + bonus * t::BURSTBONUS[lvl]) * a4_burst(s, i);
        let mut ai = attack_info(i, "Havoc: Ruin (DoT)", tag::ELEMENTAL_BURST, Element::Cryo, mult(s, t::BURSTDOT[lvl]));
        let ap = s.pat_box_on_player(Some(Point::new(0.0, -5.0)), 14.0, 12.0);
        for hitmark in [109, 111, 114, 125, 135] {
            s.queue_attack(ai.clone(), ap.clone(), hitmark, hitmark, Vec::new());
        }
        ai.abil = "Havoc: Ruin (Final)".into();
        ai.mult = mult(s, t::BURSTFINAL[lvl]);
        s.queue_attack(ai, ap, 158, 158, Vec::new());
        if cons >= 6 {
            let ai = attack_info(i, "Havoc: Sever (Burst)", tag::ELEMENTAL_BURST, Element::Cryo, 7.5 * a4_burst(s, i));
            let count = fresh(&self.0.c6, C6_DUR, s.chars[i].time_passed);
            self.0.c6.borrow_mut().clear();
            for _ in 0..count {
                let ap = s.pat_circle_on_player(None, 5.0);
                s.queue_attack(ai.clone(), ap, 12, 12, Vec::new());
            }
        }
        core_later(s, 7, move |s| empty_ss(s, i, "skirk-burst-ruin"));
        s.set_cd_with_delay(i, Action::Burst, 900, 0);
        let frames = abil_frames(151, [(ATTACK, 100), (CHARGE, 102), (SKILL, 102), (DASH, 102), (JUMP, 102), (SWAP, 101)]);
        ActionInfo::abil(frames, 100, AnimState::Burst)
    }

    fn burst_extinction(&self, s: &mut Sim, i: usize) -> ActionInfo {
        s.add_status(i, EXTINCT, 750, false);
        self.0.burst_count.set(10);
        // Extinction absorbs on cast. Rifts created during the animation
        // remain on the field, unlike those encountered during the hold.
        let voids = absorb_rifts(s, i, &self.0, C1_DELAY);
        self.0.burst_voids.set(voids as usize);
        if s.chars[i].cons >= 2 {
            // Only from the end of the animation: C1 hits of this burst go without it.
            later(s, i, 39, move |s| {
                let buff: StatFn = Box::new(move |s, _| on(s, i, FLASH).then(|| sv(&[(ATKP, C2_ATK)])));
                s.add_stat_mod(i, C2, 750, false, ATKP, false, buff, None);
            });
        }
        s.set_cd_with_delay(i, Action::Burst, 900, 0);
        ActionInfo::abil(abil_frames(41, [(ATTACK, 39), (CHARGE, 39), (DASH, 40), (JUMP, 40), (SWAP, 39)]), 39, AnimState::Burst)
    }

    /// The next ten normal attack hits deal more damage, by the rifts absorbed on cast.
    fn burst_bonus(&self, s: &mut Sim, i: usize) {
        let k = self.0.clone();
        atk_fn(s, i, "skirk-burst-extinction-dmg", -1, move |s, ai, _| {
            let left = k.burst_count.get();
            if left <= 0 || ai.attack_tag != tag::NORMAL || !on(s, i, EXTINCT) {
                return None;
            }
            k.burst_count.set(left - 1);
            // Go also starts a 0.1s cooldown here, but drops it again: `ApplyAttackMods` cuts off
            // modifiers that were added while it ran.
            if left == 1 {
                s.after_mods(move |s| s.add_status(i, EXTINCT, 0, false));
            }
            Some(sv(&[(DMG_P, t::BURSTDMG[k.burst_voids.get()][char_talent(s, i, 2)])]))
        });
    }
}

impl CharacterKit for SkirkKit {
    fn trace_burst(&self, s: &Sim, i: usize, burst: &mut BurstState) {
        burst.value = s.var(i, SS);
        burst.max = 100.0;
        (burst.need, burst.mode) = if on(s, i, FLASH) { (0.0, "flash") } else { (50.0, "subtlety") };
    }

    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let start = char_param(s, i, "start_energy").or(char_param(s, i, "start_serpents_subtlety")).unwrap_or(100);
        s.set_var(i, SS, start.clamp(0, 100) as f64);

        let k = self.0.clone();
        on_swap(s, "skirk-exit", move |s, _, _| {
            if on(s, i, FLASH) {
                exit_flash(s, i, &k, k.src.get());
            }
        });
        on_any_dmg(s, "skirk-particles", move |s, h| {
            if h.actor == i && h.ele == Element::Cryo && !on(s, i, "skirk-particle-icd") {
                s.add_status(i, "skirk-particle-icd", 900, false);
                let delay = s.chars[i].particle_delay;
                s.queue_particle("skirk", 4.0, Element::Cryo, delay);
            }
        });
        self.burst_bonus(s, i);
        if s.chars[i].ascension >= 1 {
            const KINDS: &[&str] =
                &["freeze", "superconduct", "stellar-conduct", "swirl-cryo", "stellar-swirl", "crystallize-cryo"];
            let k = self.0.clone();
            on_react(s, KINDS, "skirk-a1", move |s, r| {
                if r.enemy.is_some() && icd(s, i, "skirk-a1-icd", 150) {
                    new_rift(s, i, &k);
                }
            });
        }
        if s.chars[i].ascension >= 4 {
            s.subscribe_enemy_hit("deaths-crossing-hook", move |s, _, ae| {
                let c = ae.info.actor_index;
                let ele = s.chars[c].element;
                if c != i && ae.info.element == ele && matches!(ele, Element::Cryo | Element::Hydro) {
                    st(s, i, &a4_key(c), 1200);
                }
            });
        }
        // An all Cryo and Hydro party with both gains a skill talent level.
        let has = |ele| s.chars.iter().any(|c| c.element == ele);
        if s.chars.iter().all(|c| matches!(c.element, Element::Cryo | Element::Hydro)) && has(Element::Cryo) && has(Element::Hydro) {
            for c in all(s) {
                s.chars[c].talent_add[1] = 1;
            }
        }
        if s.chars[i].cons >= 4 {
            stat_fn(s, i, "skirk-c4", -1, ATKP, move |s| Some(sv(&[(ATKP, [0.0, 0.1, 0.2, 0.4][a4_stacks(s, i)])])));
        }
        Ok(())
    }

    fn condition(&mut self, s: &Sim, i: usize, fields: &[String]) -> Option<Result<f64, String>> {
        Some(Ok(match fields.first()?.as_str() {
            "serpents_subtlety" => s.var(i, SS),
            "void_rifts" => fresh(&self.0.rifts, RIFT_DUR, s.f) as f64,
            "a4_stacks" => a4_stacks(s, i) as f64,
            "c6_stacks" => fresh(&self.0.c6, C6_DUR, s.chars[i].time_passed) as f64,
            _ => return None,
        }))
    }

    fn action_ready(&self, s: &Sim, i: usize, action: Action, _: &Params) -> Option<(bool, Failure)> {
        let flash = on(s, i, FLASH);
        match action {
            Action::Burst if !s.flags.ignore_burst_energy && !flash && s.var(i, SS) < 50.0 => Some((false, Failure::InsufficientEnergy)),
            Action::Skill if flash => Some((false, Failure::SkillCD)),
            _ => None,
        }
    }

    fn next_queue_item_is_valid(&self, s: &Sim, i: usize, action: Action) -> Option<Result<(), String>> {
        match action {
            Action::Charge => Some(Ok(())),
            Action::Skill if on(s, i, FLASH) => Some(Err("skirk: cannot use skill in seven-phase flash".into())),
            _ => None,
        }
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        let flash = on(s, i, FLASH);
        Ok(match action {
            Action::Attack => self.attack(s, i),
            Action::Charge => self.charge(s, i),
            Action::Skill if flash => return Err("skill cannot be used while in seven-phase flash".into()),
            Action::Skill => self.skill(s, i, arg(p, "hold", 0)),
            Action::Burst if flash => self.burst_extinction(s, i),
            Action::Burst => self.burst_ruin(s, i),
            Action::Dash if flash => {
                const LEN: i32 = 11;
                s.apply_dash_cd(i);
                let p = p.clone();
                core_later(s, LEN, move |s| {
                    let req = s.abil_stam_cost(i, Action::Dash, &p);
                    s.use_stam(req, Action::Dash);
                });
                let jump = s.dash_to_jump_length(i);
                ActionInfo::abil(abil_frames(LEN, [(JUMP, jump)]), jump, AnimState::Dash)
            }
            other => return make_ability(other),
        })
    }
}
