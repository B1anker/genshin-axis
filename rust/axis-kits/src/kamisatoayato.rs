use axis_data::talents::kamisatoayato as T;

use crate::kit::*;

#[derive(Clone)]
struct State {
    /// Namisen stacks.
    stacks: Var,
    max: Var,
    c6_ready: Var<bool>,
}

pub struct KamisatoAyatoKit {
    st: State,
}

impl Default for KamisatoAyatoKit {
    fn default() -> Self {
        KamisatoAyatoKit { st: State { stacks: var(0), max: var(4), c6_ready: var(false) } }
    }
}

const SKILL_BUFF: &str = "soukaikanka";
const C6_ABIL: &str = "Boundless Origin (C6)";
const BURST_START: i32 = 101;
static FRAMES: [[i32; FRAMES_LEN]; 5] = [
    normal_frames(12, 21, [(ATTACK, 15)]),
    normal_frames(18, 27, []),
    normal_frames(20, 34, [(ATTACK, 30)]),
    normal_frames(25, 29, [(ATTACK, 27)]),
    normal_frames(41, 63, []),
];
static SHUNSUIKEN: [[i32; FRAMES_LEN]; 1] = [normal_frames(5, 23, [])];
const HITMARKS: [&[i32]; 5] = [&[12], &[18], &[20], &[22, 25], &[41]];
const HALT: [f64; 5] = [0.03, 0.03, 0.06, 0.0, 0.08];

fn a4(s: &mut Sim, i: usize) {
    if s.chars[i].ascension < 4 || s.active == i || s.chars[i].energy >= 40.0 {
        return;
    }
    s.add_energy(i, "ayato-a4", 2.0);
    core_later(s, 60, move |s| a4(s, i));
}

fn slash(i: usize, abil: impl Into<String>, mult: f64) -> AttackInfo {
    let mut ai = attack_info(i, abil, tag::NORMAL, Element::Physical, mult);
    ai.strike_type = StrikeType::Slash;
    hitlag(&mut ai, 0.03, 0.01, false);
    ai
}

fn c6_cb(i: usize, ready: Var<bool>) -> AttackCallback {
    on_enemy_cb(move |s| {
        if s.active != i || !ready.replace(false) {
            return;
        }
        for delay in [20, 22] {
            let mut ai = slash(i, C6_ABIL, 4.5);
            ai.element = Element::Hydro;
            ai.icd_tag = icd_tag::NONE;
            ai.is_deployable = true;
            let ap = s.pat_box_on_player(None, 8.0, 7.0);
            s.queue_attack(ai, ap, delay, delay, Vec::new());
        }
    })
}

fn bloom(s: &mut Sim, i: usize, center: Point, area: &AttackPattern, cast: &Rc<RefCell<Option<(AttackInfo, Snapshot)>>>) {
    const MARK: &str = "ayato-burst-mark";
    let near: Vec<usize> = s.enemies_within_area(area).into_iter().filter(|&e| !s.enemy_status_active(e, MARK)).collect();
    let pos = if near.is_empty() {
        s.calc_random_point_from_center(center, 1.5, 9.5)
    } else {
        let e = near[s.rng.intn(near.len() as i32) as usize];
        s.add_enemy_status(e, MARK, 87, true);
        s.enemies[e].pos
    };
    if let Some((ai, snap)) = cast.borrow().clone() {
        let ap = pat_circle_on_pos(pos, 2.5);
        s.queue_attack_with_snap(ai, snap, ap, 38, Vec::new());
    }
    if s.player_in_shape(area) {
        let (active, bonus) = (s.active, T::BURSTATKP[char_talent(s, i, 2)]);
        atk(s, active, "ayato-burst", 90, &[tag::NORMAL], &[(DMG_P, bonus)]);
    }
}

impl KamisatoAyatoKit {
    /// Normal attacks during Takimeguri Kanka.
    fn souka(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let n = s.chars[i].normal_counter as usize;
        let ai = slash(i, format!("Shunsuiken {n}"), T::SHUNSUIKEN[n][char_talent(s, i, 1)]);
        let st = self.st.clone();
        let particle = on_enemy_cb(move |s| {
            if icd(s, i, "ayato-particle-icd", 114) {
                let count = if s.rng.float64() < 0.5 { 2.0 } else { 1.0 };
                let delay = s.chars[i].particle_delay;
                s.queue_particle("kamisatoayato", count, Element::Hydro, delay);
            }
        });
        let stack: AttackCallback = Rc::new(RefCell::new(move |_: &mut Sim, _: &AttackCB| {
            st.stacks.set((st.stacks.get() + 1).min(st.max.get()));
        }));
        let mut cbs = vec![particle, stack];
        if self.st.c6_ready.get() {
            cbs.push(c6_cb(i, self.st.c6_ready.clone()));
        }
        let ap = s.pat_box_on_player(None, 8.0, 7.0);
        s.queue_attack(ai, ap, 0, 5, cbs);
        let info = normal_attack_info(s, i, &SHUNSUIKEN, 0, 5);
        s.chars[i].normal_counter = (n as i32 + 1) % 3;
        info
    }
}

impl CharacterKit for KamisatoAyatoKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let cons = s.chars[i].cons;
        if cons >= 2 {
            self.st.max.set(5);
        }
        let stacks = self.st.stacks.clone();
        s.chars[i].on_snapshot = Some(Rc::new(move |s, ai, _| {
            if !on(s, i, SKILL_BUFF) || !matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA) {
                return;
            }
            ai.element = Element::Hydro;
            if ai.abil != C6_ABIL {
                ai.flat_dmg += s.char_max_hp(i) * T::SKILLPP[char_talent(s, i, 1)] * stacks.get() as f64;
            }
        }));
        a4(s, i);
        let stacks = self.st.stacks.clone();
        on_swap(s, "ayato-exit", move |s, prev, _| {
            if prev == i {
                stacks.set(0);
                s.delete_mod(i, SKILL_BUFF);
                core_later(s, 60, move |s| a4(s, i));
            }
        });
        if cons >= 1 && s.cfg.settings.damage_mode {
            atk_fn(s, i, "ayato-c1", -1, |s, ai, e| {
                let en = &s.enemies[e?];
                (ai.attack_tag == tag::NORMAL && en.hp / en.max_hp <= 0.5).then(|| sv(&[(DMG_P, 0.4)]))
            });
        }
        if cons >= 2 {
            let stacks = self.st.stacks.clone();
            stat_fn(s, i, "ayato-c2", -1, HPP, move |_| (stacks.get() >= 3).then(|| sv(&[(HPP, 0.5)])));
        }
        Ok(())
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        Ok(match action {
            Action::Attack if on(s, i, SKILL_BUFF) => self.souka(s, i),
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                for (h, &hm) in HITMARKS[n].iter().enumerate() {
                    let mut ai = slash(i, format!("Normal {n}"), T::ATTACK[n][h][char_talent(s, i, 0)]);
                    hitlag(&mut ai, HALT[n], 0.01, n != 3);
                    let ap = match n {
                        0 => s.pat_circle_on_player(Some(Point::new(0.0, 0.6)), 1.7),
                        1 => s.pat_circle_on_player(Some(Point::new(0.0, 0.8)), 1.7),
                        2 => s.pat_box_on_player(Some(Point::new(0.0, 0.3)), 1.6, 2.8),
                        3 => s.pat_box_on_player(Some(Point::new(0.0, -0.2)), 2.0, 2.6),
                        _ => s.pat_box_on_player(Some(Point::new(0.0, 0.6)), 6.0, 2.0),
                    };
                    later(s, i, hm, move |s| s.queue_attack(ai, ap, 0, 0, Vec::new()));
                }
                let info = normal_attack_info(s, i, &FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(s, i);
                info
            }
            Action::Charge => {
                if on(s, i, SKILL_BUFF) {
                    return Err("charged attack called in skill state".into());
                }
                let mut ai = attack_info(i, "Charge", tag::EXTRA, Element::Physical, T::CA[char_talent(s, i, 0)]);
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Slash;
                let ap = s.pat_circle_player_to_primary(0.8);
                s.queue_attack(ai, ap, 24, 24, Vec::new());
                ActionInfo::abil(abil_frames(55, [(DASH, 24), (JUMP, 24), (SWAP, 53)]), 24, AnimState::ChargeAttack)
            }
            Action::Skill => {
                let ai = attack_info(i, "Kamisato Art: Kyouka", tag::ELEMENTAL_ART, Element::Hydro, T::SKILL[char_talent(s, i, 1)]);
                let ap = s.pat_circle_on_player(None, 3.5);
                let a1 = s.chars[i].ascension >= 1;
                if a1 {
                    self.st.stacks.set(2);
                }
                let st = self.st.clone();
                core_later(s, arg(p, "illusion_delay", 0).clamp(35, 360), move |s| {
                    s.queue_attack(ai, ap, 0, 0, Vec::new());
                    if a1 {
                        st.stacks.set(st.max.get());
                    }
                });
                s.add_status(i, SKILL_BUFF, 360, true);
                if s.chars[i].cons >= 6 {
                    self.st.c6_ready.set(true);
                }
                s.set_cd(i, Action::Skill, 720);
                ActionInfo::abil(abil_frames(21, []), 21, AnimState::Skill)
            }
            Action::Burst => {
                let mut ai = attack_info(i, "Kamisato Art: Suiyuu", tag::ELEMENTAL_BURST, Element::Hydro, T::BURST[char_talent(s, i, 2)]);
                let cast = Rc::new(RefCell::new(None));
                let formed = cast.clone();
                core_later(s, BURST_START, move |s| {
                    let snap = snap_for(s, i, &mut ai);
                    *formed.borrow_mut() = Some((ai, snap));
                });
                let (area, center) = (s.pat_circle_on_player(None, 10.0), s.player_pos);
                for n in 0..36 {
                    let (cast, area) = (cast.clone(), area.clone());
                    core_later(s, BURST_START + n * 30, move |s| bloom(s, i, center, &area, &cast));
                }
                if s.chars[i].cons >= 4 {
                    for c in all(s) {
                        stat(s, c, "ayato-c4", 900, &[(ATK_SPD, 0.15)]);
                    }
                }
                s.set_cd(i, Action::Burst, 1200);
                s.consume_energy(i, 5);
                ActionInfo::abil(abil_frames(123, [(SKILL, 122), (DASH, 122), (JUMP, 122), (SWAP, 120)]), 120, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
