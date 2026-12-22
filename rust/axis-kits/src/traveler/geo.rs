use super::*;
use axis_data::talents::travelergeo as t;

/// Where the last burst was cast, for C1.
#[derive(Default)]
pub struct Kit {
    area: Rc<RefCell<Option<AttackPattern>>>,
}

fn a4(s: &mut Sim, i: usize) {
    if s.chars[i].ascension < 4 || !last_normal(s, i) {
        return;
    }
    let mut ai = attack_info(i, "Frenzied Rockslide (A4)", tag::NORMAL, Element::Geo, 0.6);
    ai.icd_tag = icd_tag::NONE;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 13.5;
    let delay = [18, 20][gender(s, i)];
    later(s, i, delay, move |s| {
        let ap = s.pat_circle_on_player(Some(Point::new(0.0, 1.2)), 2.4);
        s.queue_attack(ai, ap, 0, 0, Vec::new());
    });
}

fn meteorite(s: &Sim, i: usize, name: &str) -> AttackInfo {
    let mut ai = attack_info(i, name, tag::ELEMENTAL_ART, Element::Geo, t::SKILL[char_talent(s, i, 1)]);
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 133.2;
    ai.durability = 50.0;
    ai.is_deployable = true;
    hitlag(&mut ai, 0.05, 0.05, true);
    ai
}

fn skill(s: &mut Sim, i: usize, p: &Params) -> ActionInfo {
    const FRAMES: [[[i32; FRAMES_LEN]; 2]; 2] = [
        [
            abil_frames(81, [(DASH, 25), (JUMP, 24), (SWAP, 67)]),
            abil_frames(80, [(ATTACK, 79), (DASH, 23), (JUMP, 24), (SWAP, 65)]),
        ],
        [
            abil_frames(54, [(DASH, 31), (JUMP, 31), (SWAP, 39)]),
            abil_frames(54, [(DASH, 31), (JUMP, 32), (SWAP, 40)]),
        ],
    ];
    let short = arg(p, "short_hold", 0).clamp(0, 1) as usize;
    let hit = [62, 29][short];
    let (dir, pos) = (s.player_dir, s.enemies[s.primary_target()].pos);
    let ai = meteorite(s, i, "Starfell Sword");
    s.queue_attack(ai, pat_circle_on_pos(pos, 3.0), 24, hit, vec![particle_once(i, Element::Geo, |s| roll(s, 0.33, 3.0))]);
    if arg(p, "no_meteorite", 0) != 1 {
        core_later(s, hit, move |s| {
            let cons = s.chars[i].cons;
            let on_destruct: Option<Rc<dyn Fn(&mut Sim)>> = (cons >= 2).then(|| {
                Rc::new(move |s: &mut Sim| {
                    let ai = meteorite(s, i, "Rockcore Meltdown");
                    s.queue_attack(ai, pat_circle_on_pos(pos, 3.0), 0, 0, Vec::new());
                }) as _
            });
            let expiry = s.f + if cons >= 6 { 2400 } else { 1800 };
            s.new_construct(
                Construct { kind: CONSTRUCT_TRAVELLER_SKILL, pos, dir, expiry, src: s.f, limited: true, on_destruct },
                false,
            );
        });
    }
    let cd = if s.chars[i].ascension >= 1 { 360 } else { 480 };
    s.set_cd_with_delay(i, Action::Skill, cd, [23, 25][short]);
    let g = gender(s, i);
    ActionInfo::abil(FRAMES[short][g], [[24, 23], [31, 31]][short][g], AnimState::Skill)
}

/// C1: every second the walls stand, whoever is on field inside them gets CRIT Rate.
fn c1(s: &mut Sim, i: usize, tick: i32, area: Rc<RefCell<Option<AttackPattern>>>) {
    let max = if s.chars[i].cons >= 6 { 20 } else { 15 };
    if s.constructs_by_type(CONSTRUCT_TRAVELLER_BURST).is_empty() || tick > max {
        return;
    }
    let inside = area.borrow().as_ref().is_some_and(|a| s.player_in_shape(a));
    if inside {
        stat(s, s.active, "geo-traveler-c1", 120, &[(CR, 0.1)]);
    }
    core_later(s, 60, move |s| c1(s, i, tick + 1, area));
}

fn burst(s: &mut Sim, i: usize, p: &Params, area: &Rc<RefCell<Option<AttackPattern>>>) -> ActionInfo {
    const FRAMES: [[i32; FRAMES_LEN]; 2] = [
        abil_frames(67, [(DASH, 42), (JUMP, 42), (SWAP, 51)]),
        abil_frames(64, [(ATTACK, 62), (DASH, 42), (JUMP, 42), (SWAP, 49)]),
    ];
    let walls = arg(p, "construct_limit", 4).max(0) as usize;
    let mut ai = attack_info(i, "Wake of Earth", tag::ELEMENTAL_BURST, Element::Geo, t::BURST[char_talent(s, i, 2)]);
    ai.icd_tag = icd_tag::TRAVELER_WAKE_OF_EARTH;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 100.0;
    ai.durability = 50.0;
    let snap = snap_for(s, i, &mut ai);
    // C4: 5 energy per opponent, five times a cast. A cast on frame 0 does not remember who it hit.
    let mut cbs = Vec::new();
    if s.chars[i].cons >= 4 {
        let (src, count, seen) = (s.f, var(0), RefCell::new(Vec::new()));
        cbs.push(on_land(move |s, e, _| {
            if src > 0 && seen.borrow().contains(&e) || count.get() >= 5 {
                return;
            }
            seen.borrow_mut().push(e);
            s.add_energy(i, "geo-traveler-c4", 5.0);
            count.set(count.get() + 1);
        }));
    }
    *area.borrow_mut() = Some(s.pat_circle_on_player(None, 7.0));
    let center = s.player_pos;
    for n in 1..=arg(p, "hits", 4) {
        s.queue_attack_with_snap(ai.clone(), snap.clone(), pat_circle_on_pos(center, 6.0), 51 + n * 15, cbs.clone());
    }
    let area = area.clone();
    core_later(s, 35, move |s| {
        let cons = s.chars[i].cons;
        if cons >= 1 {
            s.chars[i].tags.insert("wall".into(), 1);
            core_later(s, 60, move |s| c1(s, i, 1, area));
        }
        let expiry = s.f + if cons >= 6 { 1200 } else { 900 };
        // Clockwise from the top right.
        for (angle, x, y) in [(22.5, 2.75, 6.67), (112.5, 2.75, -6.67), (202.5, -2.75, -6.67), (292.5, -2.75, 6.67)].into_iter().take(walls) {
            let dir = degrees_to_direction(angle).rotate(s.player_dir);
            let pos = calc_offset_point(s.player_pos, Point::new(x, y), s.player_dir);
            let on_destruct: Option<Rc<dyn Fn(&mut Sim)>> = (cons >= 1).then(|| {
                Rc::new(move |s: &mut Sim| {
                    s.chars[i].tags.insert("wall".into(), 0);
                }) as _
            });
            s.new_construct(
                Construct { kind: CONSTRUCT_TRAVELLER_BURST, pos, dir, expiry, src: s.f, limited: false, on_destruct },
                false,
            );
        }
    });
    s.set_cd_with_delay(i, Action::Burst, 900, 35);
    s.consume_energy(i, 37);
    let f = FRAMES[gender(s, i)];
    ActionInfo::abil(f, f[DASH], AnimState::Burst)
}

impl CharacterKit for Kit {
    as_any!();
    fn init(&mut self, _: &mut Sim, _: usize) -> Result<(), String> {
        Ok(())
    }
    fn action(&mut self, s: &mut Sim, i: usize, a: Action, p: &Params) -> Acted {
        Ok(match a {
            Action::Attack => {
                a4(s, i);
                attack(s, i, |_, _| {}, Vec::new())
            }
            Action::Charge => charge(s, i, |_, _, _| {}, Vec::new()),
            Action::Skill => skill(s, i, p),
            Action::Burst => burst(s, i, p, &self.area),
            other => return make_ability(other),
        })
    }
}
