use crate::kit::*;
use axis_data::talents::xianyun as T;

const STATE: &str = "cloud-transmogrification";
const PARTICLE_ICD: &str = "xianyun-particle-icd";
const BURST_KEY: &str = "xianyun-burst";
const BURST_DURATION: i32 = 960;
const AIRBORNE: &str = "xianyun-airborne-buff";
const A1_KEY: &str = "xianyun-a1";
const A4_ICD: &str = "xianyun-a4-icd";
const A4_WINDOW: &str = "xianyun-a4-window";
const C4_ICD: &str = "xianyun-c4-icd";
const C6_KEY: &str = "xianyun-c6";

const HITMARKS: [i32; 4] = [12, 14, 34, 38];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = [
    normal_frames(12, 34, [(ATTACK, 17), (CHARGE, 17)]),
    normal_frames(14, 38, [(ATTACK, 24), (CHARGE, 23)]),
    normal_frames(34, 65, [(ATTACK, 40), (CHARGE, 40)]),
    normal_frames(38, 93, [(ATTACK, 91)]),
];
const CHARGE_FRAMES: [i32; FRAMES_LEN] =
    abil_frames(73, [(ATTACK, 62), (CHARGE, 61), (SKILL, 62), (BURST, 61), (DASH, 56), (JUMP, 56), (SWAP, 56)]);
const BURST_FRAMES: [i32; FRAMES_LEN] =
    abil_frames(103, [(ATTACK, 101), (CHARGE, 102), (SKILL, 101), (DASH, 101), (WALK, 101), (SWAP, 99)]);

const LEAP_DURATION: [i32; 3] = [220, 238, 179];
const LEAP_FRAMES: [[i32; FRAMES_LEN]; 3] = [
    abil_frames(
        244,
        [
            (ATTACK, 221),
            (SKILL, 14),
            (BURST, 40),
            (DASH, 39),
            (JUMP, 41),
            (WALK, 43),
            (SWAP, 36),
            (HIGH_PLUNGE, 14),
            (LOW_PLUNGE, 14),
        ],
    ),
    abil_frames(
        243,
        [(SKILL, 15), (BURST, 60), (DASH, 60), (JUMP, 60), (WALK, 66), (SWAP, 59), (HIGH_PLUNGE, 15), (LOW_PLUNGE, 15)],
    ),
    abil_frames(
        178,
        [(SKILL, 128), (BURST, 126), (DASH, 130), (JUMP, 129), (WALK, 125), (SWAP, 126), (HIGH_PLUNGE, 18), (LOW_PLUNGE, 18)],
    ),
];
const WAVE_HITMARKS: [i32; 3] = [35, 40, 46];
const WAVE_FRAMES: [[i32; FRAMES_LEN]; 3] = [
    abil_frames(65, [(ATTACK, 57), (CHARGE, 49), (SKILL, 56), (BURST, 54), (DASH, 51), (JUMP, 56), (SWAP, 49)]),
    abil_frames(70, [(ATTACK, 60), (CHARGE, 54), (SKILL, 55), (BURST, 61), (DASH, 55), (JUMP, 62), (SWAP, 53)]),
    abil_frames(76, [(ATTACK, 66), (CHARGE, 60), (SKILL, 64), (BURST, 67), (DASH, 63), (JUMP, 68), (SWAP, 62)]),
];

#[derive(Default, Clone)]
struct State {
    /// Skyladders used in the current Cloud Transmogrification.
    leaps: Var,
    leap_src: Var,
    free_skill: Var<bool>,
    hit: Rc<RefCell<Vec<i32>>>,
    a1: Rc<RefCell<Vec<i32>>>,
    a4_atk: Var<f64>,
    a4_src: Var,
    assist: Var,
}

impl State {
    fn update_a4(self, s: &mut Sim, i: usize, src: i32) {
        if self.a4_src.get() == src {
            self.a4_atk.set(total_atk(s, i));
            core_later(s, 30, move |s| self.update_a4(s, i, src));
        }
    }

    fn on_plunge_hit(&self) -> AttackCallback {
        let st = self.clone();
        on_enemy_cb(move |s| {
            for c in all(s) {
                let st = st.clone();
                let add = move |s: &mut Sim, n: i32| {
                    st.a1.borrow_mut()[c] += n;
                    let v = st.a1.borrow()[c].min(4);
                    s.chars[c].tags.insert(A1_KEY.into(), v);
                };
                s.add_status(c, A1_KEY, 1200, true);
                add(s, 1);
                later(s, c, 1200, move |s| add(s, -1));
            }
        })
    }

    fn driftcloud(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let n = self.leaps.get() as usize - 1;
        let area = s.pat_circle_on_player(None, [4.0, 5.0, 6.5][n]);
        let st = self.clone();
        later(s, i, WAVE_HITMARKS[n], move |s| {
            let leaps = st.leaps.get();
            let mult = T::LEAP[n][char_talent(s, i, 1)];
            let mut ai = attack_info(i, format!("Driftcloud Wave ({leaps} Leaps)"), tag::PLUNGE, Element::Anemo, mult);
            ai.icd_tag = icd_tag::NONE;
            let mut snap = snap_for(s, i, &mut ai);
            if s.chars[i].cons >= 6 {
                let old = snap.stats[CD];
                snap.stats[CD] += [0.0, 0.15, 0.35, 0.7][leaps as usize];
                let l = s.log_new("character", i as i32, "c6 adding crit DMG");
                s.log_w(l, "old", old);
                s.log_w(l, "new", snap.stats[CD]);
            }
            let mut cbs = Vec::new();
            if !st.free_skill.get() {
                cbs.push(on_enemy_cb(move |s| {
                    if icd(s, i, PARTICLE_ICD, 12) {
                        let delay = s.chars[i].particle_delay;
                        s.queue_particle("xianyun", 5.0, Element::Anemo, delay);
                    }
                }));
            }
            if s.chars[i].ascension >= 1 {
                cbs.push(st.on_plunge_hit());
            }
            if s.chars[i].cons >= 4 {
                cbs.push(on_enemy_cb(move |s| {
                    if !on(s, i, C4_ICD) {
                        let heal = [0.0, 0.5, 0.8, 1.5][leaps as usize] * total_atk(s, i);
                        let bonus = s.stat(i, HEAL);
                        s.heal_all(i, "Mystery Millet Gourmet (C4)", heal, bonus);
                        s.add_status(i, C4_ICD, 300, true);
                    }
                }));
            }
            s.queue_attack_with_snap(ai, snap, area, 0, cbs);
            s.delete_mod(i, STATE);
            st.leaps.set(0);
            st.hit.borrow_mut().clear();
            st.leap_src.set(-1);
        });
        ActionInfo::abil(WAVE_FRAMES[n], WAVE_FRAMES[n][CHARGE], AnimState::PlungeAttack)
    }

    fn skill(&self, s: &mut Sim, i: usize) -> ActionInfo {
        if !on(s, i, STATE) || self.leaps.get() == 3 {
            self.leaps.set(0);
            // C6: the next eight uses are free but give no particles.
            let free = on(s, i, C6_KEY);
            self.free_skill.set(free);
            if free {
                let left = s.chars[i].tags.get(C6_KEY).copied().unwrap_or(0) - 1;
                s.chars[i].tags.insert(C6_KEY.into(), left);
                if left <= 0 {
                    s.delete_mod(i, C6_KEY);
                }
            } else {
                s.set_cd(i, Action::Skill, 720);
            }
            self.hit.borrow_mut().clear();
        }
        if s.chars[i].cons >= 2 {
            stat(s, i, "xianyun-c2", 900, &[(ATKP, 0.2)]);
        }
        let mut ai = attack_info(i, "Skyladder", tag::ELEMENTAL_ART, Element::Anemo, T::SKILLPRESS[char_talent(s, i, 1)]);
        ai.icd_tag = icd_tag::NONE;
        ai.durability = 0.0;
        // Each enemy is only hit once per Cloud Transmogrification.
        for e in s.enemies_within_area(&s.pat_circle_on_player(None, 1.5)) {
            let key = s.enemies[e].key;
            if !self.hit.borrow().contains(&key) {
                s.queue_attack(ai.clone(), AttackPattern::single_target(key), 3, 3, Vec::new());
                self.hit.borrow_mut().push(key);
            }
        }
        let n = self.leaps.get() as usize;
        let src = s.f;
        self.leap_src.set(src);
        let st = self.clone();
        later(s, i, LEAP_DURATION[n], move |s| {
            if st.leap_src.get() == src {
                s.reduce_action_cooldown(i, Action::Skill, 180);
            }
        });
        s.add_status(i, STATE, LEAP_DURATION[n], true);
        self.leaps.set(n as i32 + 1);
        ActionInfo::abil(LEAP_FRAMES[n], LEAP_FRAMES[n][HIGH_PLUNGE], AnimState::Skill)
    }

    fn burst(&self, s: &mut Sim, i: usize) -> ActionInfo {
        s.set_cd(i, Action::Burst, 1080);
        s.consume_energy(i, 18);
        let st = self.clone();
        later(s, i, 75, move |s| {
            let t = char_talent(s, i, 2);
            let mut ai = attack_info(i, "Stars Gather at Dusk (Initial)", tag::ELEMENTAL_BURST, Element::Anemo, T::BURST[t]);
            ai.icd_tag = icd_tag::NONE;
            let area = s.pat_circle_on_player(None, 7.0);
            s.queue_attack(ai, area, 0, 0, Vec::new());
            let heal = T::HEALINSTANTP[t] * total_atk(s, i) + T::HEALINSTANTFLAT[t];
            let bonus = s.stat(i, HEAL);
            s.heal_all(i, "Stars Gather at Dusk Heal (Initial)", heal, bonus);
            s.add_status(i, BURST_KEY, BURST_DURATION, false);
            if s.chars[i].cons >= 6 {
                s.add_status(i, C6_KEY, 960, true);
                s.chars[i].tags.insert(C6_KEY.into(), 8);
            }
            for c in all(s) {
                s.add_status(c, AIRBORNE, BURST_DURATION, false);
            }
            st.assist.set(8);
            for delay in (4..=4 + BURST_DURATION).step_by(150) {
                core_later(s, delay, move |s| {
                    let t = char_talent(s, i, 2);
                    let heal = T::HEALDOTP[t] * total_atk(s, i) + T::HEALDOTFLAT[t];
                    let bonus = s.stat(i, HEAL);
                    s.heal_all(i, "Starwicker Heal", heal, bonus);
                });
            }
            if s.chars[i].ascension >= 4 {
                st.a4_src.set(s.f);
                st.update_a4(s, i, s.f);
            }
        });
        ActionInfo::abil(BURST_FRAMES, 99, AnimState::Burst)
    }

    /// A shockwave of the active character consumes one Adeptal Assistance.
    fn starwicker(&self, s: &mut Sim, i: usize) {
        s.add_status(i, "xianyun-burst-loss-icd", 3, false);
        let mut ai = attack_info(i, "Starwicker", tag::ELEMENTAL_BURST, Element::Anemo, T::BURSTDOT[char_talent(s, i, 2)]);
        ai.icd_tag = icd_tag::ELEMENTAL_BURST;
        let area = s.pat_circle_on_player(None, 4.8);
        s.queue_attack(ai, area, 5, 5, Vec::new());
        self.assist.set(self.assist.get() - 1);
        if self.assist.get() == 0 {
            for c in all(s) {
                s.delete_mod(c, AIRBORNE);
            }
        }
        s.add_status(i, A4_WINDOW, 1, false);
    }
}

#[derive(Default)]
pub struct XianyunKit {
    st: State,
}

impl CharacterKit for XianyunKit {
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let st = &self.st;
        st.leap_src.set(-1);
        *st.a1.borrow_mut() = vec![0; s.chars.len()];
        if s.chars[i].ascension >= 1 {
            for c in all(s) {
                let a1 = st.a1.clone();
                atk_fn(s, c, "xianyun-a1-buff", -1, move |_, ai, _| {
                    let n = a1.borrow()[c].min(4);
                    (ai.attack_tag == tag::PLUNGE && n != 0).then(|| sv(&[(CR, [0.0, 0.04, 0.06, 0.08, 0.10][n as usize])]))
                });
            }
        }
        if s.chars[i].ascension >= 4 {
            let atk = st.a4_atk.clone();
            s.enemy_hit_hooks.push(Rc::new(RefCell::new(move |s: &mut Sim, ae: &mut AttackEvent, _: usize| {
                // Plunge collisions apply no element and are not buffed.
                if ae.info.attack_tag != tag::PLUNGE || ae.info.durability == 0.0 || !on(s, i, A4_WINDOW) || on(s, i, A4_ICD) {
                    return;
                }
                let (ratio, cap) = if s.chars[i].cons >= 2 { (4.0, 18000.0) } else { (2.0, 9000.0) };
                let amount = (ratio * atk.get()).min(cap);
                let l = s.log_new("pre_damage_mods", ae.info.actor_index as i32, "Xianyun A4 proc dmg add");
                s.log_w(l, "atk", atk.get());
                s.log_w(l, "ratio", ratio);
                s.log_w(l, "addition", amount);
                ae.info.flat_dmg += amount;
                if s.tracing {
                    ae.info.trace_flat.push(TraceSource::base("xianyun-starwicker-hook", "event", amount));
                }
                s.add_status(i, A4_ICD, 24, true);
            })));
        }
        if s.chars[i].cons >= 1 {
            s.set_num_charges(i, Action::Skill, 2);
        }
        let st = st.clone();
        s.on(EV_APPLY_ATTACK, "xianyun-starwicker-plunge-hook", move |s, ev| {
            let Event::ApplyAttack { actor, durability, plunge: true, .. } = ev else { return };
            if *durability != 0.0
                && *actor == s.active
                && on(s, s.active, AIRBORNE)
                && st.assist.get() > 0
                && !on(s, i, "xianyun-burst-loss-icd")
            {
                st.starwicker(s, i);
            }
        });
        Ok(())
    }
    fn action_ready(&self, s: &Sim, i: usize, a: Action, _: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        match a {
            Action::Skill if (on(s, i, STATE) || on(s, i, C6_KEY)) && self.st.leaps.get() < 3 => Some((true, Failure::NoFailure)),
            Action::Attack | Action::Charge if on(s, i, STATE) => Some((false, Failure::NoFailure)),
            _ => None,
        }
    }
    fn condition(&mut self, _: &Sim, _: usize, f: &[String]) -> Option<Result<f64, String>> {
        (f[0] == "adeptal-assistance").then(|| Ok(self.st.assist.get() as f64))
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &HashMap<String, i32>) -> Result<ActionInfo, String> {
        Ok(match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                let ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Anemo, T::ATTACK[n][char_talent(s, i, 0)]);
                let pat = s.pat_circle_player_to_primary([0.8, 0.8, 0.8, 1.0][n]);
                s.queue_attack(ai, pat, HITMARKS[n], HITMARKS[n] + arg(p, "travel", 10), Vec::new());
                let info = normal_attack_info(s, i, &ATTACK_FRAMES, n, HITMARKS[n]);
                advance_normal(s, i);
                info
            }
            Action::Charge => {
                let mut ai = attack_info(i, "Charge Attack", tag::EXTRA, Element::Anemo, T::CHARGED[char_talent(s, i, 0)]);
                ai.icd_tag = icd_tag::NONE;
                let windup = if s.anim_state == AnimState::NormalAttack { 14 } else { 0 };
                let pat = s.pat_circle_player_to_primary(3.0);
                s.queue_attack(ai, pat, 56 - windup, 56 - windup + arg(p, "travel", 10), Vec::new());
                ActionInfo::abil(CHARGE_FRAMES.map(|f| f - windup), 56 - windup, AnimState::ChargeAttack)
            }
            Action::Skill => self.st.skill(s, i),
            Action::Burst => self.st.burst(s, i),
            Action::LowPlunge | Action::HighPlunge if on(s, i, STATE) => self.st.driftcloud(s, i),
            other => return make_ability(other),
        })
    }
}
