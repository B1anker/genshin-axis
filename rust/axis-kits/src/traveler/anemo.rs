use super::*;
use axis_data::talents::traveleranemo as t;

const ABSORB: [Element; 4] = [Element::Cryo, Element::Pyro, Element::Hydro, Element::Electro];

/// What a vortex has absorbed so far; a new cast starts over.
#[derive(Default)]
pub struct Kit {
    skill: Rc<Cell<Option<Element>>>,
    burst: Rc<Cell<Option<Element>>>,
}

/// Look for an element every 18 frames until one is found or `left` tries are used up.
fn absorb(s: &mut Sim, i: usize, got: Rc<Cell<Option<Element>>>, area: AttackPattern, left: i32) {
    if left == 0 {
        return;
    }
    got.set(s.absorb_check(i, &area, &ABSORB));
    if got.get().is_none() {
        core_later(s, 18, move |s| absorb(s, i, got, area, left - 1));
    }
}

fn a1(s: &mut Sim, i: usize) {
    if s.chars[i].ascension < 1 || !last_normal(s, i) {
        return;
    }
    let mut ai = attack_info(i, "Slitting Wind (A1)", tag::NORMAL, Element::Anemo, 0.6);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
    ai.strike_type = StrikeType::Slash;
    let delay = [19, 21][gender(s, i)];
    later(s, i, delay, move |s| {
        let ap = s.pat_circle_player_to_primary(1.0);
        s.queue_attack(ai, ap, 0, 0, Vec::new());
    });
}

fn a4(s: &mut Sim, i: usize) {
    const ICD: &str = "traveleranemo-a4-icd";
    if s.chars[i].ascension < 4 {
        return;
    }
    on_kill(s, "traveleranemo-a4", move |s, actor, by| {
        if actor != i || !ART.contains(&by) || !icd(s, i, ICD, 300) {
            return;
        }
        for n in 1..=5 {
            later(s, i, n * 60, move |s| {
                let hp = 0.02 * s.char_max_hp(i);
                s.heal(i, i, "Second Wind", hp, 0.0);
            });
        }
    });
}

fn c6(s: &Sim, i: usize, ele: Element) -> Vec<AttackCallback> {
    if s.chars[i].cons < 6 {
        return Vec::new();
    }
    vec![on_land(move |s, e, _| s.add_enemy_resist_mod(e, &format!("amc-c6-{}", ele.name()), ele, -0.2, 600, true))]
}

fn press(s: &mut Sim, i: usize) -> ActionInfo {
    const FRAMES: [[i32; FRAMES_LEN]; 2] = [
        abil_frames(76, [(ATTACK, 74), (DASH, 30), (JUMP, 31), (SWAP, 66)]),
        abil_frames(62, [(ATTACK, 61), (DASH, 31), (JUMP, 31), (SWAP, 60)]),
    ];
    let ai = attack_info(i, "Palm Vortex (Tap)", tag::ELEMENTAL_ART, Element::Anemo, t::SKILLINITIALSTORM[char_talent(s, i, 1)]);
    let ap = s.pat_circle_fan_on_player(None, 6.0, 100.0);
    s.queue_attack(ai, ap, 34, 34, vec![press_particles(i)]);
    s.set_cd_with_delay(i, Action::Skill, 300, 29);
    let f = FRAMES[gender(s, i)];
    ActionInfo::abil(f, f[DASH], AnimState::Skill)
}
fn press_particles(i: usize) -> AttackCallback {
    on_enemy_cb(move |s| {
        if icd(s, i, "traveleranemo-press-particle-icd", 36) {
            particle(s, i, 2.0, Element::Anemo);
        }
    })
}

/// Hit with the absorbed element, if there is one by then.
fn absorbed_hit(
    s: &mut Sim,
    delay: i32,
    got: &Rc<Cell<Option<Element>>>,
    mut ai: AttackInfo,
    area: impl Fn(&Sim) -> AttackPattern + 'static,
) {
    let got = got.clone();
    core_later(s, delay, move |s| {
        let Some(ele) = got.get() else { return };
        ai.element = ele;
        ai.icd_tag = match ele {
            Element::Cryo => icd_tag::ELEMENTAL_ART_CRYO,
            Element::Pyro => icd_tag::ELEMENTAL_ART_PYRO,
            Element::Electro => icd_tag::ELEMENTAL_ART_ELECTRO,
            _ => icd_tag::ELEMENTAL_ART_HYDRO,
        };
        let ap = area(s);
        s.queue_attack(ai, ap, 0, 0, Vec::new());
    });
}

fn hold(s: &mut Sim, i: usize, ticks: i32, got: &Rc<Cell<Option<Element>>>) -> ActionInfo {
    // On top of the last hitmark.
    const FRAMES: [[i32; FRAMES_LEN]; 2] = [
        abil_frames(44, [(DASH, 0), (JUMP, 0), (SWAP, 35)]),
        abil_frames(30, [(ATTACK, 29), (DASH, 0), (JUMP, 0), (SWAP, 29)]),
    ];
    const FIRST: i32 = 31;
    let at = Some(Point::new(0.0, 1.2));
    let lvl = char_talent(s, i, 1);
    got.set(None);
    let search = s.pat_circle_on_player(at, 3.0);
    let cut = |name: &str, mult: f64| {
        let mut ai = attack_info(i, name, tag::ELEMENTAL_ART_HOLD, Element::Anemo, mult);
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.strike_type = StrikeType::Slash;
        ai
    };
    let mut hit = FIRST;
    for n in 0..ticks {
        let max = n > 1;
        let (name, mult, r) = if max {
            ("Palm Vortex Max Cutting", [t::SKILLMAXCUTTING[lvl], t::SKILLMAXCUTTINGABSORB[lvl]], 3.6)
        } else {
            ("Palm Vortex Initial Cutting", [t::SKILLINITIALCUTTING[lvl], t::SKILLINITIALCUTTINGABSORB[lvl]], 1.7)
        };
        let ap = s.pat_circle_on_player(at, 1.7);
        s.queue_attack(cut(&format!("{name} (Hold)"), mult[0]), ap, hit, hit, Vec::new());
        let mut abs = cut(&format!("{name} Absorbed (Hold)"), mult[1]);
        abs.strike_type = StrikeType::Default;
        absorbed_hit(s, hit, got, abs, move |s| s.pat_circle_on_player(at, r));
        // The step up from the initial to the max cuts takes a little longer.
        hit += if n == 1 { 20 } else { 15 };
    }
    hit -= 10;

    let (name, mult, cd, particles) = if ticks >= 2 {
        let cb = on_enemy_cb(move |s| {
            if icd(s, i, "traveleranemo-hold-particle-icd", 36) {
                let n = roll(s, 0.33, 3.0);
                particle(s, i, n, Element::Anemo);
            }
        });
        ("Palm Vortex Max Storm", [t::SKILLMAXSTORM[lvl], t::SKILLMAXSTORMABSORB[lvl]], 480, cb)
    } else {
        ("Palm Vortex Initial Storm", [t::SKILLINITIALSTORM[lvl], t::SKILLINITIALSTORMABSORB[lvl]], 300, press_particles(i))
    };
    s.set_cd_with_delay(i, Action::Skill, cd, hit - 5);
    let storm = |name: String, mult| attack_info(i, name, tag::ELEMENTAL_ART, Element::Anemo, mult);
    let ap = s.pat_circle_fan_on_player(None, 6.0, 100.0);
    s.queue_attack(storm(format!("{name} (Hold)"), mult[0]), ap, hit, hit, vec![particles]);
    absorbed_hit(s, hit, got, storm(format!("{name} Absorbed (Hold)"), mult[1]), |s| s.pat_circle_fan_on_player(None, 6.0, 100.0));
    let got = got.clone();
    core_later(s, FIRST + 1, move |s| absorb(s, i, got, search, hit / 18));

    let f = FRAMES[gender(s, i)].map(|f| f + hit);
    ActionInfo::abil(f, hit, AnimState::Skill)
}

fn burst(s: &mut Sim, i: usize, got: &Rc<Cell<Option<Element>>>) -> ActionInfo {
    const FRAMES: [[i32; FRAMES_LEN]; 2] = [
        abil_frames(110, [(SKILL, 109), (DASH, 96), (JUMP, 96), (SWAP, 100)]),
        abil_frames(105, [(SKILL, 104), (DASH, 90), (JUMP, 90), (SWAP, 95)]),
    ];
    let g = gender(s, i);
    let lvl = char_talent(s, i, 2);
    let duration = [96, 94][g] + 240;
    s.add_core_status("amcburst", duration);
    got.set(None);
    let search = s.pat_box_on_player(Some(Point::new(0.0, -1.5)), 2.5, 2.5);
    let mut ai = attack_info(i, "Gust Surge", tag::ELEMENTAL_BURST, Element::Anemo, t::BURSTDOT[lvl]);
    ai.icd_tag = icd_tag::ELEMENTAL_ART_ANEMO;
    let ap = pat_box_player_to_primary(s, Some(Point::new(0.0, -1.5)), 3.0, 3.0);
    let snap = snap_for(s, i, &mut ai);
    let mut abs = attack_info(i, "Gust Surge (Absorbed)", tag::ELEMENTAL_BURST, Element::NoElement, t::BURSTABSORBDOT[lvl]);
    abs.icd_tag = icd_tag::NONE;
    abs.durability = 50.0;
    let abs_ap = pat_box_player_to_primary(s, Some(Point::new(0.0, -1.0)), 2.5, 2.5);
    let abs_snap = snap_for(s, i, &mut abs);
    for n in 0..9 {
        let cbs = c6(s, i, Element::Anemo);
        s.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), 94 + 30 * n, cbs);
        let (got, mut ai, snap, ap) = (got.clone(), abs.clone(), abs_snap.clone(), abs_ap.clone());
        core_later(s, 94 + 30 * n, move |s| {
            if let Some(ele) = got.get() {
                ai.element = ele;
                let cbs = c6(s, i, ele);
                s.queue_attack_with_snap(ai, snap, ap, 0, cbs);
            }
        });
    }
    let got = got.clone();
    core_later(s, 39, move |s| absorb(s, i, got, search, duration / 18));
    s.set_cd(i, Action::Burst, 900);
    s.consume_energy(i, 3);
    ActionInfo::abil(FRAMES[g], FRAMES[g][DASH], AnimState::Burst)
}

impl CharacterKit for Kit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        a4(s, i);
        if s.chars[i].cons >= 2 {
            stat(s, i, "amc-c2", -1, &[(ER, 0.16)]);
        }
        Ok(())
    }
    fn action(&mut self, s: &mut Sim, i: usize, a: Action, p: &Params) -> Acted {
        Ok(match a {
            Action::Attack => {
                a1(s, i);
                attack(s, i, |_, _| {}, Vec::new())
            }
            Action::Charge => charge(s, i, |_, _, _| {}, Vec::new()),
            Action::Skill => {
                let ticks = arg(p, "hold_ticks", 0);
                let ticks = if ticks > 0 { ticks.min(6) } else { 6 * (arg(p, "hold", 0) == 1) as i32 };
                if ticks == 0 {
                    press(s, i)
                } else {
                    hold(s, i, ticks, &self.skill)
                }
            }
            Action::Burst => burst(s, i, &self.burst),
            other => return make_ability(other),
        })
    }
}
