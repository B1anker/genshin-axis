use axis_data::talents::chiori as T;

use crate::kit::*;

/// Go's gadget-less ticker: a flag that dies with its lifetime.
type Alive = Var<bool>;

#[derive(Clone, Default)]
struct Dolls {
    skill: Rc<RefCell<Alive>>,
    rock: Rc<RefCell<Alive>>,
    checker: Rc<RefCell<Alive>>,
    kinus: Rc<RefCell<Alive>>,
}

#[derive(Default)]
pub struct ChioriKit {
    dolls: Dolls,
    /// `hold` of the last skill.
    last_hold: i32,
}

const WINDOW: &str = "chiori-a1-window";
const SEIZE: &str = "chiori-seize-the-moment";
const C4: &str = "chiori-c4";
const HITMARKS: [&[i32]; 4] = [&[17], &[16], &[24, 32], &[37]];
const HITLAG: [&[f64]; 4] = [&[0.03], &[0.03], &[0.06, 0.0], &[0.0]];
const FACTOR: [f64; 4] = [0.01, 0.01, 0.01, 0.05];
const DEF_HALT: [&[bool]; 4] = [&[true], &[true], &[true, false], &[true]];
const RADII: [f64; 4] = [1.6, 1.8, 1.8, 2.8];
const OFFSETS: [f64; 4] = [0.5, 0.6, -0.6, 0.9];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = [
    normal_frames(17, 22, [(ATTACK, 19)]),
    normal_frames(16, 33, [(ATTACK, 22)]),
    normal_frames(32, 42, [(ATTACK, 41)]),
    normal_frames(37, 59, []),
];

fn at_y(y: f64) -> Option<Point> {
    Some(Point::new(0.0, y))
}

/// Queue on Chiori's own (hitlag affected) clock when `own`, else on the global one.
fn queue(s: &mut Sim, own: Option<usize>, delay: i32, f: impl FnOnce(&mut Sim) + 'static) {
    match own {
        Some(i) => later(s, i, delay, f),
        None => core_later(s, delay, f),
    }
}
/// Replace the ticker in `slot`, if any, with a new one living for `life`.
fn renew(s: &mut Sim, slot: &RefCell<Alive>, own: Option<usize>, life: i32) -> Alive {
    let alive = var(true);
    slot.replace(alive.clone()).set(false);
    let a = alive.clone();
    queue(s, own, life, move |_| a.set(false));
    alive
}
fn tick(s: &mut Sim, own: Option<usize>, alive: Alive, interval: i32, cb: Rc<dyn Fn(&mut Sim)>) {
    if alive.get() {
        cb(s);
    }
    if alive.get() {
        queue(s, own, interval, move |s| tick(s, own, alive, interval, cb));
    }
}

/// A Geo hit scaling on ATK and DEF, snapshot now.
fn hybrid(s: &mut Sim, i: usize, abil: &str, strike: StrikeType, atk: f64, def: f64) -> (AttackInfo, Snapshot) {
    let mut ai = attack_info(i, abil, tag::ELEMENTAL_ART, Element::Geo, atk);
    ai.icd_tag = icd_tag::CHIORI_SKILL;
    ai.icd_group = icd_group::CHIORI_SKILL;
    ai.strike_type = strike;
    let snap = s.make_snapshot(i, &mut ai);
    ai.flat_dmg = stats_total_def(&snap.stats) * def;
    (ai, snap)
}

/// Attack the primary target if it is near `pos`. Go scales the search radius with C1.
fn doll_attack(s: &mut Sim, i: usize, abil: &str, pos: Point, ratio: f64, cbs: Vec<AttackCallback>) -> bool {
    let t = char_talent(s, i, 1);
    let (ai, snap) = hybrid(s, i, abil, StrikeType::Blunt, T::TURRETATKSCALING[t] * ratio, T::TURRETDEFSCALING[t] * ratio);
    let search = pat_circle_on_pos(pos, if s.chars[i].cons >= 1 { 27.0 } else { 12.0 });
    let e = s.primary_enemy_idx();
    if !s.enemy_in_area(e, &search) {
        return false;
    }
    let ap = s.pat_circle_on_enemy(e, 1.2);
    s.queue_attack_with_snap(ai, snap, ap, 0, cbs);
    true
}

fn particle_cb(i: usize) -> AttackCallback {
    on_enemy_cb(move |s| {
        if icd(s, i, "chiori-particle-icd", 180) {
            let count = if s.rng.float64() < 0.2 { 2.0 } else { 1.0 };
            let delay = s.chars[i].particle_delay;
            s.queue_particle("chiori", count, Element::Geo, delay);
        }
    })
}

fn create_doll(s: &mut Sim, i: usize, slot: &RefCell<Alive>, abil: &'static str, start: i32) {
    let alive = renew(s, slot, None, 1050);
    let pos = calc_offset_point(s.player_pos, Point::new(1.2, -0.3), s.player_dir);
    let attack = Rc::new(move |s: &mut Sim| {
        core_later(s, 5, move |s| {
            doll_attack(s, i, abil, pos, 1.0, vec![particle_cb(i)]);
        })
    });
    core_later(s, start, move |s| tick(s, None, alive, 216, attack));
}
fn create_rock_doll(s: &mut Sim, i: usize, dolls: &Dolls) {
    create_doll(s, i, &dolls.rock, "Fluttering Hasode (Tamato - Construct)", 72);
}

/// Kinu appear at random around the player, attack once and vanish.
fn create_kinu(s: &mut Sim, i: usize, center: f64, min: f64, max: f64) {
    let center = calc_offset_point(s.player_pos, Point::new(0.0, center), s.player_dir);
    let pos = s.calc_random_point_from_center(center, min, max);
    let alive = renew(s, &RefCell::default(), None, 180);
    let a = alive.clone();
    let attack = Rc::new(move |s: &mut Sim| {
        let a = a.clone();
        core_later(s, 5, move |s| {
            if doll_attack(s, i, "Fluttering Hasode (Kinu)", pos, 1.7, Vec::new()) {
                a.set(false);
            }
        })
    });
    core_later(s, 36, move |s| tick(s, None, alive, 30, attack));
}

fn a1_trigger(s: &mut Sim, i: usize) {
    s.set_var(i, "a1_triggered", 1.0);
    s.delete_mod(i, WINDOW);
    let cons = s.chars[i].cons;
    if cons >= 4 && icd(s, i, "chiori-c4-lockout", 900) {
        s.set_var(i, "c4_attacks", 0.0);
        s.delete_mod(i, "chiori-c4-icd");
        s.add_status(i, C4, 480, false);
    }
    if cons >= 6 {
        s.reduce_action_cooldown(i, Action::Skill, 720);
    }
}
fn a1_tailoring(s: &mut Sim, i: usize) {
    a1_trigger(s, i);
    infuse(s, i, "chiori-tailoring", Element::Geo, 300, true);
}
fn a1_on_normal(s: &mut Sim, i: usize) {
    if on(s, i, WINDOW) {
        a1_tailoring(s, i);
    }
}
fn a1_window(s: &mut Sim, i: usize, start: i32, dur: i32) {
    if s.chars[i].ascension < 1 {
        return;
    }
    later(s, i, start, move |s| {
        st(s, i, WINDOW, dur);
        s.set_var(i, "a1_triggered", 0.0);
        later(s, i, dur, move |s| {
            if s.ivar(i, "a1_triggered") == 0 {
                a1_tailoring(s, i);
            }
        });
    });
}
fn a4_buff(s: &mut Sim, i: usize) {
    if s.chars[i].ascension >= 4 {
        stat(s, i, "chiori-a4", 1200, &[(GEO_P, 0.2)]);
    }
}

impl ChioriKit {
    fn skill(&self, s: &mut Sim, i: usize, hold: usize) -> ActionInfo {
        core_later(s, [21, 37][hold], move |s| {
            let t = char_talent(s, i, 1);
            let abil = "Fluttering Hasode (Upward Sweep)";
            let (mut ai, snap) = hybrid(s, i, abil, StrikeType::Blunt, T::THRUSTATKSCALING[t], T::THRUSTDEFSCALING[t]);
            ai.poise_dmg = 50.0;
            let ap = s.pat_box_on_player(None, 5.5, 3.5);
            s.queue_attack_with_snap(ai, snap, ap, 0, Vec::new());
        });
        let spawn = [19, 34][hold];
        s.set_cd_with_delay(i, Action::Skill, 960, spawn);
        a1_window(s, i, [26, 42][hold], [78, 77][hold]);
        let dolls = self.dolls.clone();
        core_later(s, spawn, move |s| {
            create_doll(s, i, &dolls.skill, "Fluttering Hasode (Tamato)", 36);
            if s.chars[i].cons >= 1 && s.chars.iter().filter(|c| c.element == Element::Geo).count() >= 2 {
                create_rock_doll(s, i, &dolls);
                a4_buff(s, i);
                return;
            }
            // Watch for a construct to spawn the second doll.
            let alive = renew(s, &dolls.checker, None, 1050);
            let a = alive.clone();
            let check = Rc::new(move |s: &mut Sim| {
                if !dolls.rock.borrow().get() && !s.constructs.is_empty() {
                    create_rock_doll(s, i, &dolls);
                    a.set(false);
                }
            });
            tick(s, None, alive, 30, check);
        });
        let fr = if hold == 1 {
            abil_frames(88, [(LOW_PLUNGE, 52), (SKILL, 44), (WALK, 86), (SWAP, 87)])
        } else {
            abil_frames(51, [(ATTACK, 42), (SKILL, 30), (BURST, 43), (DASH, 42), (JUMP, 42), (SWAP, 49)])
        };
        ActionInfo::abil(fr, fr[SKILL], AnimState::Skill)
    }

    /// The second press: Tapestry, and a swap to the next character.
    fn recast(&self, s: &mut Sim, i: usize) -> ActionInfo {
        a1_trigger(s, i);
        st(s, i, SEIZE, 480);
        s.set_var(i, "seize_attacks", 0.0);
        let next = s.chars[(i + 1) % s.chars.len()].key.clone();
        core_later(s, 1, move |s| {
            let _ = s.exec_action(Action::Swap, &next, &Params::new());
        });
        let delay = s.cfg.settings.delays.swap;
        ActionInfo::abil(abil_frames(delay, []), delay, AnimState::Skill)
    }
}

impl CharacterKit for ChioriKit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let (asc, cons) = (s.chars[i].ascension, s.chars[i].cons);
        if asc >= 1 {
            on_any_dmg(s, SEIZE, move |s, h| {
                if !on(s, i, SEIZE) || on(s, i, "chiori-seize-the-moment-icd") || !h.is(NACAPL) || h.actor != s.active {
                    return;
                }
                if !s.enemy_in_area(h.enemy, &pat_circle_on_pos(s.player_pos, 30.0)) {
                    return;
                }
                st(s, i, "chiori-seize-the-moment-icd", 120);
                let t = char_talent(s, i, 1);
                let abil = "Fluttering Hasode (Seize the Moment)";
                let (ai, snap) = hybrid(s, i, abil, StrikeType::Slash, T::THRUSTATKSCALING[t], T::THRUSTDEFSCALING[t]);
                let ap = s.pat_circle_on_enemy(h.enemy, 2.5);
                s.queue_attack_with_snap(ai, snap, ap, 1, Vec::new());
                s.add_var(i, "seize_attacks", 1.0);
                if s.ivar(i, "seize_attacks") == 2 {
                    s.delete_mod(i, SEIZE);
                }
            });
        }
        if asc >= 4 {
            on_ev(s, EV_CONSTRUCT_SPAWNED, "chiori-a4", move |s| a4_buff(s, i));
        }
        if asc >= 1 && cons >= 4 {
            on_any_dmg(s, C4, move |s, h| {
                if !on(s, i, C4) || !h.is(NACAPL) || h.actor != s.active || !icd(s, i, "chiori-c4-icd", 60) {
                    return;
                }
                create_kinu(s, i, 0.0, 1.8, 2.8);
                s.add_var(i, "c4_attacks", 1.0);
                if s.ivar(i, "c4_attacks") == 3 {
                    s.delete_mod(i, C4);
                }
            });
        }
        Ok(())
    }

    fn action_ready(&self, s: &Sim, i: usize, action: Action, _p: &Params) -> Option<(bool, Failure)> {
        (action == Action::Skill && on(s, i, WINDOW)).then_some((true, Failure::NoFailure))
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
                    let ap = if n == 2 {
                        s.pat_box_on_player(at_y(OFFSETS[n]), 1.8, 3.6)
                    } else {
                        s.pat_circle_on_player(at_y(OFFSETS[n]), RADII[n])
                    };
                    core_later(s, hm, move |s| {
                        let snap = s.make_snapshot(i, &mut ai);
                        if s.chars[i].ascension >= 1 && s.chars[i].cons >= 6 {
                            ai.flat_dmg = stats_total_def(&snap.stats) * 2.35;
                        }
                        s.queue_attack_with_snap(ai, snap, ap, 0, Vec::new());
                    });
                }
                a1_on_normal(s, i);
                let info = normal_attack_info(s, i, &ATTACK_FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(s, i);
                Ok(info)
            }
            Action::Charge => {
                for n in 0..2 {
                    let mult = T::CHARGE[n][char_talent(s, i, 0)];
                    let mut ai = attack_info(i, format!("Charge {n}"), tag::EXTRA, Element::Physical, mult);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    hitlag(&mut ai, [0.0, 0.06][n], 0.01, n == 1);
                    let ap = s.pat_circle_on_player(at_y([1.4, 1.6][n]), [2.3, 2.4][n]);
                    let hm = 25 + n as i32;
                    s.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let fr = abil_frames(44, [(ATTACK, 39), (SKILL, 39), (BURST, 39), (DASH, 26), (JUMP, 26), (SWAP, 26)]);
                Ok(ActionInfo::abil(fr, 26, AnimState::ChargeAttack))
            }
            Action::Skill => {
                self.last_hold = arg(p, "hold", 0);
                if on(s, i, WINDOW) {
                    return Ok(self.recast(s, i));
                }
                Ok(self.skill(s, i, self.last_hold.clamp(0, 1) as usize))
            }
            Action::LowPlunge => {
                if s.last_action.kind != Action::Skill || self.last_hold < 1 {
                    return Err("low_plunge can only be used after hold skill".into());
                }
                a1_on_normal(s, i);
                let mult = T::LOWPLUNGE[char_talent(s, i, 0)];
                let mut ai = attack_info(i, "Low Plunge Attack", tag::PLUNGE, Element::Physical, mult);
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0;
                let ap = s.pat_circle_on_player(at_y(1.0), 3.0);
                s.queue_attack(ai, ap, 41, 41, Vec::new());
                let fr = abil_frames(69, [(ATTACK, 54), (SKILL, 53), (BURST, 54), (DASH, 44), (SWAP, 56)]);
                Ok(ActionInfo::abil(fr, 44, AnimState::PlungeAttack))
            }
            Action::Burst => {
                let t = char_talent(s, i, 2);
                let mut ai = attack_info(i, "Hiyoku: Twin Blades", tag::ELEMENTAL_BURST, Element::Geo, T::BURSTATKSCALING[t]);
                ai.icd_tag = icd_tag::NONE;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 200.0;
                ai.durability = 50.0;
                let kinus = self.dolls.kinus.clone();
                core_later(s, 91, move |s| {
                    let snap = s.make_snapshot(i, &mut ai);
                    ai.flat_dmg = stats_total_def(&snap.stats) * T::BURSTDEFSCALING[t];
                    if s.chars[i].cons >= 2 {
                        let alive = renew(s, &kinus, Some(i), 600);
                        let spawn = Rc::new(move |s: &mut Sim| create_kinu(s, i, 0.2, 0.8, 1.8));
                        later(s, i, 180, move |s| tick(s, Some(i), alive, 180, spawn));
                    }
                    let ap = pat_circle_on_pos(s.player_pos, 12.0);
                    s.queue_attack_with_snap(ai, snap, ap, 1, Vec::new());
                });
                s.consume_energy(i, 10);
                s.set_cd(i, Action::Burst, 810);
                Ok(ActionInfo::abil(abil_frames(101, [(SKILL, 100), (DASH, 100), (SWAP, 99)]), 99, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
