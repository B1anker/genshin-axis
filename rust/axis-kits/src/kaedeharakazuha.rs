use axis_data::talents::kaedeharakazuha as T;

use crate::kit::*;

#[derive(Default)]
pub struct KaedeharaKazuhaKit {
    a1_absorb: Absorb,
    q_absorb: Absorb,
    /// `hold` and `glide_cancel` of the last skill.
    last_skill: (bool, bool),
}
type Absorb = Rc<Cell<Option<Element>>>;

const FIELD: &str = "kazuha-q";
const HITMARKS: [&[i32]; 5] = [&[13], &[11], &[16, 25], &[15], &[15, 19, 27]];
const HITLAG: [&[f64]; 5] = [&[0.03], &[0.03], &[0.01, 0.05], &[0.06], &[0.0; 3]];
const FACTOR: [f64; 5] = [0.01, 0.01, 0.01, 0.01, 0.05];
const DEF_HALT: [&[bool]; 5] = [&[true], &[true], &[false, true], &[true], &[true, false, true]];
const RADII: [f64; 5] = [1.5, 1.5, 1.5, 1.5, 2.2];
const OFFSETS: [&[f64]; 5] = [&[1.0], &[0.7], &[0.8, 0.7], &[1.0], &[0.0; 3]];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = [
    normal_frames(13, 21, []),
    normal_frames(11, 20, []),
    normal_frames(25, 33, [(CHARGE, 31)]),
    normal_frames(15, 38, [(CHARGE, 35)]),
    normal_frames(27, 72, []),
];

fn at_y(y: f64) -> Option<Point> {
    Some(Point::new(0.0, y))
}

fn absorb_check(s: &mut Sim, i: usize, absorb: Absorb, area: AttackPattern, left: i32, gap: i32) {
    if left == 0 {
        return;
    }
    let ele = s.absorb_check(i, &area, &[Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo]);
    absorb.set(ele);
    if ele.is_none() {
        core_later(s, gap, move |s| absorb_check(s, i, absorb, area, left - 1, gap));
    }
}

fn c2(s: &mut Sim, i: usize, src: i32, area: AttackPattern) {
    if s.ivar(i, "q_field_src") != src || !s.core_status_active(FIELD) {
        return;
    }
    if s.player_in_shape(&area) {
        let active = s.active;
        stat(s, active, "kazuha-c2", 60, &[(EM, 200.0)]);
        if active != i {
            stat(s, i, "kazuha-c2", 60, &[(EM, 200.0)]);
        }
    }
    core_later(s, 30, move |s| c2(s, i, src, area));
}

fn c6(s: &mut Sim, i: usize) {
    infuse(s, i, "kazuha-c6-infusion", Element::Anemo, 300, true);
    atk_fn(s, i, "kazuha-c6-dmgup", 300, move |s, ai, _| {
        NACAPL.contains(&ai.attack_tag).then(|| sv(&[(DMG_P, 0.002 * s.stat(i, EM))]))
    });
}

impl KaedeharaKazuhaKit {
    fn skill(&mut self, s: &mut Sim, i: usize, hold: bool, glide: bool) -> ActionInfo {
        self.a1_absorb.set(None);
        self.last_skill = (hold, glide);
        let t = char_talent(s, i, 1);
        let (name, mult, radius, hitmark, count, cd, cd_start) = if hold {
            ("Chihayaburu (Hold)", T::SKILLHOLD[t], 9.0, 33, 4.0, [540, 486], 31)
        } else {
            ("Chihayaburu (Press)", T::SKILL[t], 5.0, 10, 3.0, [360, 324], 8)
        };
        let mut ai = attack_info(i, name, tag::ELEMENTAL_ART, Element::Anemo, mult);
        ai.icd_tag = icd_tag::NONE;
        ai.durability = if hold { 50.0 } else { 25.0 };
        let ap = s.pat_circle_on_player(None, radius);
        let cb = particles(i, "kaedeharakazuha", Element::Anemo, "kazuha-particle-icd", 12, true, count);
        s.queue_attack(ai, ap.clone(), 0, hitmark, vec![cb]);
        if s.chars[i].ascension >= 1 {
            let absorb = self.a1_absorb.clone();
            core_later(s, 1, move |s| absorb_check(s, i, absorb, ap, hitmark / 6, 6));
        }
        if s.chars[i].cons >= 6 {
            core_later(s, hitmark, move |s| c6(s, i));
        }
        s.set_cd_with_delay(i, Action::Skill, cd[(s.chars[i].cons >= 1) as usize], cd_start);
        let (fr, cancel) = match (hold, glide) {
            (false, false) => (abil_frames(77, [(HIGH_PLUNGE, 24)]), HIGH_PLUNGE),
            (false, true) => (abil_frames(69, [(BURST, 61), (DASH, 61), (JUMP, 59), (SWAP, 60)]), JUMP),
            (true, false) => (abil_frames(175, [(HIGH_PLUNGE, 58)]), HIGH_PLUNGE),
            (true, true) => (abil_frames(160, [(ATTACK, 158), (BURST, 159), (SWAP, 155)]), SWAP),
        };
        ActionInfo::abil(fr, fr[cancel], AnimState::Skill)
    }

    /// The plunge out of an uncancelled skill.
    fn skill_plunge(&mut self, s: &mut Sim, i: usize, p: &Params) -> Acted {
        let (hold, glide) = self.last_skill;
        if glide {
            return Err("only plunge after skill without glide cancel".into());
        }
        let (hitmark, fr) = if hold {
            (41, abil_frames(61, [(SKILL, 60), (BURST, 60), (DASH, 48), (JUMP, 55), (SWAP, 54)]))
        } else {
            (36, abil_frames(55, [(DASH, 43), (JUMP, 50), (SWAP, 50)]))
        };
        let t = char_talent(s, i, 0);
        if arg(p, "collision", 0) > 0 {
            let mut ai = attack_info(i, "Plunge Collision", tag::PLUNGE, Element::Anemo, T::COLLISION[t]);
            ai.strike_type = StrikeType::Slash;
            ai.durability = 0.0;
            ai.ignore_infusion = true;
            let ap = s.pat_circle_on_player(at_y(1.0), 1.0);
            s.queue_attack(ai, ap, hitmark - 6, hitmark - 6, Vec::new());
        }
        let mut ai = attack_info(i, "High Plunge", tag::PLUNGE, Element::Anemo, T::HIGHPLUNGE[t]);
        ai.strike_type = StrikeType::Blunt;
        ai.poise_dmg = 150.0;
        ai.ignore_infusion = true;
        let ap = s.pat_circle_on_player(at_y(0.5), 4.5);
        s.queue_attack(ai.clone(), ap.clone(), hitmark, hitmark, Vec::new());
        if let Some(ele) = self.a1_absorb.take() {
            ai.abil = "Soumon Swordsmanship (A1)".into();
            ai.element = ele;
            ai.poise_dmg = 20.0;
            ai.mult = 2.0;
            s.queue_attack(ai, ap, hitmark - 1, hitmark - 1, Vec::new());
        }
        Ok(ActionInfo::abil(fr, fr[DASH], AnimState::PlungeAttack))
    }

    fn burst(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let t = char_talent(s, i, 2);
        self.q_absorb.set(None);
        let area = s.pat_circle_on_player(at_y(1.0), 8.0);
        let ap = s.pat_circle_on_player(at_y(1.0), 9.0);
        let mut ai = attack_info(i, "Kazuha Slash", tag::ELEMENTAL_BURST, Element::Anemo, T::BURSTSLASH[t]);
        ai.icd_tag = icd_tag::NONE;
        ai.strike_type = StrikeType::Slash;
        ai.durability = 50.0;
        hitlag(&mut ai, 0.05, 0.05, false);
        s.queue_attack(ai.clone(), ap.clone(), 82, 82, Vec::new());

        ai.abil = "Kazuha Slash (DoT)".into();
        ai.strike_type = StrikeType::Default;
        ai.mult = T::BURSTDOT[t];
        ai.durability = 25.0;
        ai.hitlag_halt_frames = 0.0;
        let mut absorbed = ai.clone();
        absorbed.abil = "Kazuha Slash (Absorb DoT)".into();
        absorbed.mult = T::BURSTELEDOT[t];
        absorbed.element = Element::NoElement;

        let absorb = self.q_absorb.clone();
        core_later(s, 81, move |s| absorb_check(s, i, absorb, area, 17, 18));
        type Tick = Option<(AttackInfo, Snapshot)>;
        let ticks: Rc<RefCell<[Tick; 2]>> = Rc::default();
        // Ticks snapshot right before the slash; the field runs from there.
        let (snaps, field) = (ticks.clone(), ap.clone());
        later(s, i, 81, move |s| {
            *snaps.borrow_mut() = [ai, absorbed].map(|mut ai| {
                let snap = s.make_snapshot(i, &mut ai);
                Some((ai, snap))
            });
            s.add_core_status(FIELD, 140 - 81 + 117 * 4);
            if s.chars[i].cons >= 2 {
                let src = s.f;
                s.set_var(i, "q_field_src", src as f64);
                c2(s, i, src, field);
            }
        });
        // Inside the slash's hitlag, before any later one.
        let absorb = self.q_absorb.clone();
        later(s, i, 83, move |s| {
            let [dot, eledot] = ticks.take();
            let (Some((dot, dot_snap)), Some((eledot, ele_snap))) = (dot, eledot) else { return };
            for n in 0..5 {
                let (dot, dot_snap, mut eledot, ele_snap) = (dot.clone(), dot_snap.clone(), eledot.clone(), ele_snap.clone());
                let (absorb, ap) = (absorb.clone(), ap.clone());
                core_later(s, 140 - 83 + 117 * n, move |s| {
                    if let Some(ele) = absorb.get() {
                        eledot.element = ele;
                        s.queue_attack_with_snap(eledot, ele_snap, ap.clone(), 0, Vec::new());
                    }
                    s.queue_attack_with_snap(dot, dot_snap, ap, 0, Vec::new());
                });
            }
            if s.chars[i].cons >= 6 {
                c6(s, i);
            }
        });
        if s.chars[i].cons >= 1 {
            s.reset_action_cooldown(i, Action::Skill);
        }
        s.set_cd(i, Action::Burst, 900);
        s.consume_energy(i, 4);
        ActionInfo::abil(abil_frames(93, [(ATTACK, 92), (SKILL, 92), (DASH, 92), (SWAP, 90)]), 90, AnimState::Burst)
    }
}

impl CharacterKit for KaedeharaKazuhaKit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        utility_dash(s, i);
        const KINDS: [(&[&str], usize, &str); 5] = [
            (&["swirl-cryo"], CRYO_P, "kazuha-a4-cryo"),
            (&["stellar-swirl"], CRYO_P, "kazuha-a4-cryo"),
            (&["swirl-electro"], ELECTRO_P, "kazuha-a4-electro"),
            (&["swirl-hydro"], HYDRO_P, "kazuha-a4-hydro"),
            (&["swirl-pyro"], PYRO_P, "kazuha-a4-pyro"),
        ];
        if s.chars[i].ascension >= 4 {
            for (kind, bonus, key) in KINDS {
                let next = var(-1);
                on_react(s, kind, key, move |s, r| {
                    if r.enemy.is_none() || r.actor != i || s.f < next.get() {
                        return;
                    }
                    next.set(s.f + 1);
                    let dmg = 0.0004 * s.non_extra_stat(i, EM);
                    for c in all(s) {
                        stat_extra(s, c, key, 480, bonus, move |_| dmg);
                    }
                });
            }
        }
        Ok(())
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                for (h, &hm) in HITMARKS[n].iter().enumerate() {
                    let mult = T::ATTACK[n][h][char_talent(s, i, 0)];
                    let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, mult);
                    ai.strike_type = StrikeType::Slash;
                    hitlag(&mut ai, HITLAG[n][h], FACTOR[n], DEF_HALT[n][h]);
                    let ap = s.pat_circle_on_player(at_y(OFFSETS[n][h]), RADII[n]);
                    later(s, i, hm, move |s| s.queue_attack(ai, ap, 0, 0, Vec::new()));
                }
                let info = normal_attack_info(s, i, &ATTACK_FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(s, i);
                Ok(info)
            }
            Action::Charge => {
                for (n, mults) in T::CHARGE.iter().enumerate() {
                    let mult = mults[char_talent(s, i, 0)];
                    let mut ai = attack_info(i, format!("Charge {n}"), tag::EXTRA, Element::Physical, mult);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    let ap = s.pat_circle_on_player(at_y(1.0), 2.2);
                    s.queue_attack(ai, ap, 20, 20, Vec::new());
                }
                let fr = abil_frames(55, [(SKILL, 30), (BURST, 30), (DASH, 20), (JUMP, 20), (SWAP, 28)]);
                Ok(ActionInfo::abil(fr, 20, AnimState::ChargeAttack))
            }
            Action::Skill => Ok(self.skill(s, i, arg(p, "hold", 0) != 0, arg(p, "glide_cancel", 0) > 0)),
            Action::Burst => Ok(self.burst(s, i)),
            Action::HighPlunge if s.last_action.kind == Action::Skill => self.skill_plunge(s, i, p),
            Action::LowPlunge if s.last_action.kind == Action::Skill => Err("cannot low_plunge after skill".into()),
            other => make_ability(other),
        }
    }
}
