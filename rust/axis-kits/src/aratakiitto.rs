use crate::kit::*;
use axis_data::talents::aratakiitto as T;

const BURST_KEY: &str = "itto-q";
const BURST_SPD_KEY: &str = "itto-q-atkspd";
const BURST_DURATION: i32 = 660 + 90 + 45;
const PARTICLE_ICD: &str = "itto-particle-icd";

const HITMARKS: [i32; 4] = [23, 25, 16, 48];
/// Normal attack frames without Superlative Superstrength, then with it.
static ATTACK_FRAMES: [[[i32; FRAMES_LEN]; 4]; 2] = [
    [
        normal_frames(23, 41, [(ATTACK, 33)]),
        normal_frames(25, 51, [(ATTACK, 36)]),
        normal_frames(16, 57, [(ATTACK, 43)]),
        normal_frames(48, 83, []),
    ],
    [
        normal_frames(23, 33, [(CHARGE, 23)]),
        normal_frames(25, 36, [(CHARGE, 27)]),
        normal_frames(16, 43, [(CHARGE, 21)]),
        normal_frames(48, 83, [(CHARGE, 52)]),
    ],
];

const CHARGE_HITMARKS: [i32; 4] = [89, 51, 24, 71];
const CHARGE_FRAMES: [[i32; FRAMES_LEN]; 4] = [
    abil_frames(131, [(DASH, 89), (JUMP, 89), (SWAP, 130)]),
    abil_frames(104, [(CHARGE, 57), (SKILL, 51), (BURST, 51), (DASH, 51), (JUMP, 51), (SWAP, 51)]),
    abil_frames(77, [(CHARGE, 29), (SKILL, 24), (BURST, 24), (DASH, 24), (JUMP, 24), (SWAP, 24)]),
    abil_frames(109, [(SKILL, 76), (BURST, 76), (DASH, 71), (JUMP, 71), (SWAP, 76)]),
];
const SKILL_FRAMES: [i32; FRAMES_LEN] = abil_frames(42, [(CHARGE, 28), (SKILL, 28), (DASH, 28), (JUMP, 28), (SWAP, 41)]);
const BURST_FRAMES: [i32; FRAMES_LEN] = abil_frames(91, [(DASH, 84), (JUMP, 85), (SWAP, 90)]);

// Charged attack slashes.
const IDLE: i32 = -1;
const SAICHI: i32 = 0;
const LEFT: i32 = 1;
const RIGHT: i32 = 2;
const FINAL: i32 = 3;
const SLASH_NAMES: [&str; 4] = [
    "Saichimonji Slash",
    "Arataki Kesagiri Combo Slash Left",
    "Arataki Kesagiri Combo Slash Right",
    "Arataki Kesagiri Final Slash",
];

#[derive(Default, Clone)]
struct State {
    /// Superlative Superstrength.
    stacks: Var,
    slash: Var,
    a1: Var,
    consumed: Var,
    saved_normal: Var,
    c4: Var<bool>,
    c6: Var<bool>,
}

fn next_slash(slash: i32, stacks: i32, c6: bool) -> i32 {
    match (slash, stacks) {
        (LEFT | RIGHT, 1) if !c6 => FINAL,
        (LEFT, _) => RIGHT,
        (RIGHT, _) => LEFT,
        (_, 1) if !c6 => FINAL,
        (_, 1..) => LEFT,
        _ => SAICHI,
    }
}

impl State {
    fn next(&self) -> i32 {
        next_slash(self.slash.get(), self.stacks.get(), self.c6.get())
    }
    fn reset_charge(&self) {
        self.slash.set(IDLE);
        self.a1.set(0);
        self.consumed.set(0);
    }
    fn add(&self, s: &mut Sim, i: usize, src: &str, inc: i32) {
        let old = self.stacks.get();
        let v = (old + inc).clamp(0, 5);
        if v < old {
            self.consumed.set(self.consumed.get() + 1);
        }
        self.stacks.set(v);
        let what = if v > old { "gained" } else if v < old { "lost" } else { "current" };
        let l = s.log_new("character", i as i32, format!("itto {what} SSS stacks from {src}"));
        s.log_w(l, "old_stacks", old);
        s.log_w(l, "inc", inc);
        s.log_w(l, "cur_stacks", v);
    }
    fn c4(&self, s: &mut Sim) {
        if self.c4.replace(false) {
            for c in all(s) {
                stat(s, c, "itto-c4", 600, &[(ATKP, 0.2), (DEFP, 0.2)]);
            }
        }
    }
}

/// Startup saved by what the charged attack follows.
fn windup(s: &Sim, i: usize, prev: i32, cur: i32) -> i32 {
    match (s.anim_state, cur) {
        (AnimState::NormalAttack, SAICHI) => match s.chars[i].normal_counter - 1 {
            0 => 14,
            1 | 2 => 21,
            _ => 0,
        },
        (AnimState::NormalAttack, LEFT | FINAL) => 10,
        (AnimState::ChargeAttack, SAICHI) if prev == FINAL => 14,
        (AnimState::ChargeAttack, LEFT) => match prev {
            SAICHI | FINAL => 17,
            RIGHT => 28,
            _ => 0,
        },
        (AnimState::ChargeAttack, FINAL) => match prev {
            SAICHI | FINAL => 17,
            LEFT | RIGHT => 25,
            _ => 0,
        },
        (AnimState::Skill, SAICHI) => 14,
        (AnimState::Skill, LEFT | FINAL) => 17,
        (AnimState::PlungeAttack, SAICHI) => 11,
        (AnimState::PlungeAttack, LEFT | FINAL) => 10,
        _ => 0,
    }
}

#[derive(Default)]
pub struct AratakiIttoKit {
    st: State,
}

impl AratakiIttoKit {
    fn attack(&mut self, s: &mut Sim, i: usize) -> ActionInfo {
        if matches!(s.anim_state, AnimState::Dash | AnimState::Skill) {
            s.chars[i].normal_counter = self.st.saved_normal.get();
        }
        let n = s.chars[i].normal_counter as usize;
        let burst = on(s, i, BURST_KEY);
        let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, T::ATTACK[n][char_talent(s, i, 0)]);
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = [82.9, 77.9, 98.3, 124.5][n];
        hitlag(&mut ai, [0.08, 0.08, 0.10, 0.10][n], 0.01, true);
        let y = [[0.8, 0.8, 0.85, -1.5], [0.8, 0.8, 0.8, -1.7]][burst as usize][n];
        let at = Some(Point::new(0.0, y));
        let pat = match (n, burst) {
            (3, false) => s.pat_box_on_player(at, 3.2, 6.0),
            (3, true) => s.pat_box_on_player(at, 3.8, 8.0),
            (_, false) => s.pat_circle_on_player(at, 2.5),
            (_, true) => s.pat_circle_on_player(at, 3.5),
        };
        s.queue_attack(ai, pat, HITMARKS[n], HITMARKS[n], Vec::new());
        match n {
            1 => self.st.add(s, i, "attack", 1),
            3 => self.st.add(s, i, "attack", 2),
            _ if burst => self.st.add(s, i, "q-attack", 1),
            _ => {}
        }
        let info = normal_attack_info(s, i, &ATTACK_FRAMES[(self.st.stacks.get() > 0) as usize], n, HITMARKS[n]);
        advance_normal(s, i);
        self.st.saved_normal.set(s.chars[i].normal_counter);
        info
    }

    fn charge(&mut self, s: &mut Sim, i: usize) -> ActionInfo {
        let st = &self.st;
        let prev = st.slash.get();
        let stacks = st.stacks.get();
        let cur = st.next();
        st.slash.set(cur);
        let start = !matches!(prev, LEFT | RIGHT);
        if start {
            st.a1.set(0);
            st.consumed.set(0);
        }
        let skip = windup(s, i, prev, cur);
        let l = s.log_new("character", i as i32, "performing CA");
        s.log_w(l, "slash", SLASH_NAMES[cur as usize]);
        s.log_w(l, "stacks", stacks);

        let t = char_talent(s, i, 0);
        let combo = matches!(cur, LEFT | RIGHT);
        let name = if combo { "Arataki Kesagiri Combo Slash" } else { SLASH_NAMES[cur as usize] };
        let (mult, poise, halt) = match cur {
            SAICHI => (T::SAICHISLASH[t], 120.0, 0.10),
            FINAL => (T::AKFINAL[t], 143.4, 0.10),
            _ => match st.consumed.get() {
                0 => (T::AKCOMBO[t], 143.4, 0.07),
                1 => (T::AKCOMBO[t], 81.7, 0.05),
                _ => (T::AKCOMBO[t], 81.7, 0.03),
            },
        };
        let mut ai = attack_info(i, name, tag::EXTRA, Element::Physical, mult);
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = poise;
        hitlag(&mut ai, halt, 0.01, true);
        if cur != SAICHI && s.chars[i].ascension >= 4 {
            ai.flat_dmg = total_def(s, i) * 0.35;
            s.log_new("character", i as i32, "itto-a4 applied");
        }
        let b = on(s, i, BURST_KEY) as usize;
        let at = Some(Point::new(0.0, [[0.0, -2.0, -2.0, 0.6], [0.0, -2.5, -2.5, 0.8]][b][cur as usize]));
        let pat = match cur {
            SAICHI => s.pat_circle_on_player(at, [3.0, 4.0][b]),
            FINAL => s.pat_circle_on_player(at, [3.5, 4.3][b]),
            _ => s.pat_box_on_player(at, [3.8, 5.0][b], [5.5, 7.0][b]),
        };
        let hitmark = CHARGE_HITMARKS[cur as usize] - skip;
        s.queue_attack(ai, pat, 0, hitmark, Vec::new());
        if !st.c6.get() {
            st.add(s, i, "charge", -1);
        }
        if s.chars[i].ascension >= 1 && cur != FINAL {
            st.a1.set(if cur == SAICHI { 0 } else { (st.a1.get() + 1).min(3) });
            let msg = if cur == SAICHI { "itto-a1 reset atkspd stacks" } else { "itto-a1 atkspd stacks increased" };
            let l = s.log_new("character", i as i32, msg);
            s.log_w(l, "a1Stacks", st.a1.get());
            s.log_w(l, "slash", SLASH_NAMES[cur as usize]);
        }
        st.c6.set(s.chars[i].cons >= 6 && s.rng.float64() < 0.5);
        let spd = s.stat(i, ATK_SPD);
        s.next_segmented = !start;
        let live = st.clone();
        ActionInfo {
            frames: Frames::Dynamic(Rc::new(move |_, next| {
                let mut f = CHARGE_FRAMES[cur as usize][next.index()];
                if next == Action::Charge && next_slash(cur, live.stacks.get(), live.c6.get()) == FINAL {
                    f = match cur {
                        LEFT => 60,
                        RIGHT => 32,
                        _ => f,
                    };
                }
                atk_spd_adjust(f - skip, spd)
            })),
            animation_length: CHARGE_FRAMES[cur as usize][INVALID] - skip,
            can_queue_after: hitmark,
            state: AnimState::ChargeAttack,
            queued: Vec::new(),
            paused_char: None,
        }
    }

    fn skill(&mut self, s: &mut Sim, i: usize, p: &HashMap<String, i32>) -> ActionInfo {
        self.forget_normals(s);
        let travel = arg(p, "travel", 4);
        let hits = arg(p, "ushihit", 0).clamp(0, 3);
        let mut ai =
            attack_info(i, "Masatsu Zetsugi: Akaushi Burst!", tag::ELEMENTAL_ART, Element::Geo, T::SKILL[char_talent(s, i, 1)]);
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = 250.0;
        hitlag(&mut ai, 0.02, 0.01, false);
        ai.is_deployable = true;
        let (dir, pos) = (s.player_dir, s.enemies[s.primary_target()].pos);
        let st = self.st.clone();
        let done = var(false);
        let spawn: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, _: &AttackCB| {
            if done.replace(true) {
                return;
            }
            let leave = st.clone();
            let ushi = Construct {
                kind: CONSTRUCT_ITTO_SKILL,
                pos,
                dir,
                expiry: s.f + 360,
                src: s.f,
                limited: true,
                on_destruct: Some(Rc::new(move |s| leave.add(s, i, "ushi-exit", 1))),
            };
            s.new_construct(ushi, true);
            let start = 6 - 2 * (hits - 1);
            let mut from = 0;
            for h in 0..hits {
                let gain = s.rng.intn((start + 2 * h) * 60 - from) + from;
                let st = st.clone();
                core_later(s, gain, move |s| st.add(s, i, "ushi-hit", 1));
                from = gain + 120;
            }
        }));
        let particles: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, a: &AttackCB| {
            if a.target_is_enemy && icd(s, i, PARTICLE_ICD, 12) {
                let n = if s.rng.float64() < 0.5 { 4.0 } else { 3.0 };
                let delay = s.chars[i].particle_delay;
                s.queue_particle("aratakiitto", n, Element::Geo, delay);
            }
        }));
        let st = self.st.clone();
        core_later(s, 14 + travel, move |s| st.add(s, i, "ushi-dmg", 1));
        let pat = pat_circle_on_primary(s, None, 3.5);
        s.queue_attack(ai, pat, 14, 14 + travel, vec![spawn, particles]);
        s.set_cd_with_delay(i, Action::Skill, 600, 14);
        ActionInfo::abil(SKILL_FRAMES, 28, AnimState::Skill)
    }

    fn burst(&mut self, s: &mut Sim, i: usize, p: &HashMap<String, i32>) -> ActionInfo {
        if arg(p, "prestack", 0) != 0 && s.anim_state == AnimState::NormalAttack && s.chars[i].normal_counter == 1 {
            self.st.add(s, i, "n1-burst-cancel", 1);
        }
        let mut shown = AttackInfo::new(i, "Royal Descent: Behold, Itto the Evil! (Stat Snapshot)", 0, Element::NoElement);
        s.make_snapshot(i, &mut shown);
        let def = total_def_non_extra(s, i);
        let mult = T::DEFCONV[char_talent(s, i, 2)];
        let bonus = mult * def;
        stat_extra(s, i, BURST_KEY, BURST_DURATION, ATK, move |_| bonus);
        stat_fn(s, i, BURST_SPD_KEY, BURST_DURATION, ATK_SPD, |s| {
            (s.anim_state == AnimState::NormalAttack).then(|| sv(&[(ATK_SPD, 0.10)]))
        });
        let l = s.log_new("snapshot", i as i32, "itto burst");
        s.log_w(l, "total def", def);
        s.log_w(l, "atk added", bonus);
        s.log_w(l, "mult", mult);
        let cons = s.chars[i].cons;
        if cons >= 1 {
            let st = self.st.clone();
            core_later(s, 75, move |s| {
                st.add(s, i, "itto-c1-cast", 2);
                for d in [60, 90, 120] {
                    let st = st.clone();
                    later(s, i, d, move |s| st.add(s, i, "itto-c1-timer", 1));
                }
            });
        }
        if cons >= 2 {
            core_later(s, 9, move |s| {
                let n = count(s, |c| c.element == Element::Geo).min(3);
                energy(s, i, "itto-c2", n as f64 * 6.0);
                s.reduce_action_cooldown(i, Action::Burst, n * 90);
            });
        }
        let cast = s.f;
        s.set_var(i, "itto-burst-cast", cast as f64);
        if cons >= 4 {
            self.st.c4.set(true);
            let st = self.st.clone();
            later(s, i, BURST_DURATION, move |s| {
                if s.ivar(i, "itto-burst-cast") == cast {
                    st.c4(s);
                }
            });
        }
        s.set_cd(i, Action::Burst, 1080);
        s.consume_energy(i, 1);
        ActionInfo::abil(BURST_FRAMES, 84, AnimState::Burst)
    }

    /// Only normals, skills and dashes keep the normal attack string going.
    fn forget_normals(&self, s: &Sim) {
        if !matches!(s.last_action.kind, Action::Attack | Action::Skill) {
            self.st.saved_normal.set(0);
        }
    }
}

impl CharacterKit for AratakiIttoKit {
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let st = self.st.clone();
        st.slash.set(IDLE);
        if s.chars[i].ascension >= 1 {
            let a1 = st.a1.clone();
            stat_fn(s, i, "itto-a1", -1, ATK_SPD, move |s| {
                (a1.get() > 0 && s.anim_state == AnimState::ChargeAttack).then(|| sv(&[(ATK_SPD, 0.10 * a1.get() as f64)]))
            });
        }
        on_swap(s, "itto-exit", move |s, prev, _| {
            if prev == i && on(s, i, BURST_KEY) {
                s.delete_mod(i, BURST_KEY);
                s.delete_mod(i, BURST_SPD_KEY);
                st.c4(s);
            }
        });
        s.chars[i].on_snapshot = Some(Rc::new(move |s, ai, _| {
            if on(s, i, BURST_KEY) && NACAPL.contains(&ai.attack_tag) {
                ai.element = Element::Geo;
            }
        }));
        let st = self.st.clone();
        s.subscribe(EV_ACTION_EXEC, "itto-ca-counter-reset", move |_, ev| {
            if !matches!(ev, Event::ActionExec { action: Action::Charge, .. }) {
                st.reset_charge();
            }
        });
        let st = self.st.clone();
        on_state(s, "itto-ca-removed", move |_, prev, next| {
            if prev == AnimState::ChargeAttack && next != AnimState::ChargeAttack {
                st.reset_charge();
            }
        });
        if s.chars[i].cons >= 6 {
            atk(s, i, "itto-c6", -1, CA, &[(CD, 0.7)]);
            self.st.c6.set(s.rng.float64() < 0.5);
        }
        Ok(())
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn action_stam(&self, _: &Sim, _: usize, a: Action, _: &HashMap<String, i32>) -> Option<f64> {
        (a == Action::Charge).then(|| if self.st.stacks.get() > 0 { 0.0 } else { 20.0 })
    }
    fn next_queue_item_is_valid(&self, s: &Sim, i: usize, a: Action) -> Option<Result<(), String>> {
        if a != Action::Charge {
            return None;
        }
        if s.last_action.kind == Action::Attack && s.chars[i].normal_counter == 0 && self.st.stacks.get() == 0 {
            return Some(Err("need to use attack right before charge".into()));
        }
        if self.st.slash.get() == SAICHI && self.st.next() == SAICHI {
            return Some(Err("aratakiitto: Saichi Slash into Saichi Slash is invalid".into()));
        }
        None
    }
    fn condition(&mut self, _: &Sim, _: usize, f: &[String]) -> Option<Result<f64, String>> {
        let f: Vec<&str> = f.iter().map(|x| x.as_str()).collect();
        let v = match f[..] {
            ["will-c6-proc", ..] => self.st.c6.get() as i32,
            ["slash-type", "idle", ..] => IDLE,
            ["slash-type", "saichi", ..] => SAICHI,
            ["slash-type", "left", ..] => LEFT,
            ["slash-type", "right", ..] => RIGHT,
            ["slash-type", "final", ..] => FINAL,
            ["slash", "current", ..] => self.st.slash.get(),
            ["slash", "next", ..] => self.st.next(),
            _ => return None,
        };
        Some(Ok(v as f64))
    }
    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &HashMap<String, i32>) -> Result<ActionInfo, String> {
        Ok(match action {
            Action::Attack => self.attack(s, i),
            Action::Charge => self.charge(s, i),
            Action::Skill => self.skill(s, i, p),
            Action::Burst => self.burst(s, i, p),
            Action::Dash => {
                self.forget_normals(s);
                s.default_dash(i, p)
            }
            Action::LowPlunge | Action::HighPlunge => {
                let burst = on(s, i, BURST_KEY);
                let big = if action == Action::LowPlunge { (150.0, 4.0) } else { (200.0, 6.0) };
                return s.plunge(i, "aratakiitto", action, p, |ai, radius| {
                    if burst && ai.durability > 0.0 {
                        (ai.poise_dmg, *radius) = big;
                    }
                });
            }
            other => return make_ability(other),
        })
    }
}
