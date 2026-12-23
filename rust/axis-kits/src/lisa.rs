use axis_data::talents::lisa as T;

use crate::kit::*;

#[derive(Default)]
pub struct LisaKit {
    previous_discharges: Var<usize>,
    /// The last skill was a hold.
    held: bool,
}

const CONDUCTIVE: &str = "lisa-conductive-stacks";
const HOLD_ABIL: &str = "Violet Arc (Hold)";
const HITMARKS: [i32; 4] = [26, 18, 17, 31];
static FRAMES: [[i32; FRAMES_LEN]; 4] = [
    normal_frames(26, 30, []),
    normal_frames(18, 24, [(ATTACK, 20)]),
    normal_frames(17, 40, [(CHARGE, 34)]),
    normal_frames(31, 57, []),
];
const CHARGE_HITMARK: i32 = 70;
const FIRST_DISCHARGE: i32 = 119;

fn stacks(s: &Sim, e: usize) -> i32 {
    s.enemies[e].tags.get(CONDUCTIVE).copied().unwrap_or(0)
}

fn set_stacks(s: &mut Sim, e: usize, n: i32) {
    s.enemies[e].tags.insert(CONDUCTIVE.into(), n.min(3));
}

fn add_stack(s: &mut Sim, e: usize) {
    let n = stacks(s, e) + 1;
    set_stacks(s, e, n);
}

type Cast = Rc<RefCell<Option<(AttackInfo, Snapshot)>>>;

fn discharge(s: &mut Sim, i: usize, cast: &Cast, pos: Point) {
    let Some((ai, snap)) = cast.borrow().clone() else { return };
    let mut cbs = Vec::new();
    if s.chars[i].ascension >= 4 {
        cbs.push(on_land(|s, e, _| s.add_enemy_def_mod(e, "lisa-a4", -0.15, 600, true)));
    }
    s.queue_attack_with_snap(ai, snap, pat_circle_on_pos(pos, 1.0), 0, cbs);
}

/// C4: how many arcs this tick releases, out of up to three targets.
fn arcs(s: &mut Sim, targets: usize, previous: usize, first: bool) -> usize {
    match targets {
        0 | 1 => targets,
        2 => 1 + usize::from(s.rng.float64() >= if first { 0.6 } else { 0.15 }),
        _ if first => 1 + usize::from(s.rng.float64() >= 0.55),
        _ => {
            let roll = s.rng.float64();
            let (one, two) = match previous {
                1 => (0.2, 0.7),
                2 => (0.25, 0.75),
                3 => (0.5, f64::INFINITY),
                _ => return 0,
            };
            1 + usize::from(roll >= one) + usize::from(roll >= two)
        }
    }
}

fn rose_tick(s: &mut Sim, i: usize, area: &AttackPattern, cast: &Cast, previous: &Var<usize>, first: bool) {
    if s.chars[i].cons < 4 {
        if let Some(e) = s.random_enemy_within_area(area) {
            let pos = s.enemies[e].pos;
            discharge(s, i, cast, pos);
        }
        return;
    }
    let enemies = random_enemies(s, area, 3);
    let mut targets: Vec<Point> = enemies.iter().map(|&e| s.enemies[e].pos).collect();
    if targets.len() < 3 {
        targets.extend(random_gadgets(s, area, 3 - targets.len()));
    }
    let n = arcs(s, targets.len(), previous.get(), first);
    previous.set(n);
    // Go returns before the first tick's arcs when there are three or more targets.
    if first && targets.len() >= 3 {
        return;
    }
    for &pos in targets.iter().take(n) {
        discharge(s, i, cast, pos);
    }
}

impl CharacterKit for LisaKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        s.subscribe_enemy_hit("lisa-skill-hold-mul", move |s, e, ae| {
            if ae.info.abil == HOLD_ABIL {
                ae.info.mult = T::SKILLHOLD[stacks(s, e) as usize][char_talent(s, i, 1)];
                set_stacks(s, e, 0);
            }
        });
        if s.chars[i].cons >= 6 {
            let ready_at = var(0);
            on_swap(s, "lisa-c6", move |s, _, _| {
                if s.active != i || s.f < ready_at.get() {
                    return;
                }
                let area = s.pat_circle_on_player(None, 5.0);
                for e in s.enemies_within_area(&area) {
                    set_stacks(s, e, 3);
                }
                ready_at.set(s.f + 300);
            });
        }
        Ok(())
    }

    fn next_queue_item_is_valid(&self, s: &Sim, i: usize, action: Action) -> Option<Result<(), String>> {
        let after_n4 = s.last_action.kind == Action::Attack && s.chars[i].normal_counter == 0;
        (action == Action::Charge && after_n4).then(|| Err(NEEDS_ATTACK.into()))
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        Ok(match action {
            Action::Attack => {
                // Isolated shots 1.65s apart are both N1. Allow a full
                // second of idle after recovery before restarting the string.
                if s.anim_state == AnimState::Idle && s.f - s.current_state_start() >= 60 {
                    s.chars[i].normal_counter = 0;
                }
                let n = s.chars[i].normal_counter as usize;
                let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Electro, T::ATTACK[n][char_talent(s, i, 0)]);
                ai.icd_tag = icd_tag::LISA_ELECTRO;
                let ap = s.pat_circle_player_to_primary(1.0);
                s.queue_attack(ai, ap, HITMARKS[n], HITMARKS[n], Vec::new());
                let info = normal_attack_info(s, i, &FRAMES, n, HITMARKS[n]);
                advance_normal(s, i);
                info
            }
            Action::Charge => {
                let mut ai = attack_info(i, "Charge Attack", tag::EXTRA, Element::Electro, T::CHARGE[char_talent(s, i, 0)]);
                ai.icd_tag = icd_tag::NONE;
                let windup = match s.anim_state {
                    AnimState::NormalAttack => 14,
                    AnimState::Skill if self.held => 14,
                    _ => 0,
                };
                let hitmark = CHARGE_HITMARK - windup;
                let cbs = if s.chars[i].ascension >= 1 { vec![on_land(|s, e, _| add_stack(s, e))] } else { Vec::new() };
                let ap = s.pat_circle_fan_on_player(Some(Point::new(0.0, 1.0)), 10.0, 40.0);
                s.queue_attack(ai, ap, hitmark, hitmark, cbs);
                let frames = abil_frames(93, [(ATTACK, 91), (CHARGE, 90), (DASH, CHARGE_HITMARK), (JUMP, CHARGE_HITMARK), (SWAP, 90)]);
                ActionInfo::abil(frames.map(|f| f - windup), hitmark, AnimState::ChargeAttack)
            }
            Action::Skill if arg(p, "hold", 0) == 1 => {
                self.held = true;
                let mut ai = attack_info(i, HOLD_ABIL, tag::ELEMENTAL_ART, Element::Electro, 0.0);
                ai.icd_tag = icd_tag::NONE;
                ai.durability = 50.0;
                if s.chars[i].cons >= 2 {
                    stat_nh(s, i, "lisa-c2", 126, &[(DEFP, 0.25)]);
                }
                let mut cbs = Vec::new();
                if s.chars[i].cons >= 1 {
                    let count = var(0);
                    cbs.push(on_enemy_cb(move |s| {
                        if count.get() < 5 {
                            count.set(count.get() + 1);
                            later(s, i, 24, move |s| s.add_energy(i, "lisa-c1", 2.0));
                        }
                    }));
                }
                cbs.push(particles(i, "lisa", Element::Electro, "lisa-particle-icd", 12, true, 5.0));
                let area = s.pat_circle_on_player(None, 10.0);
                for e in s.enemies_within_area(&area) {
                    let ap = s.pat_circle_on_enemy(e, 0.2);
                    s.queue_attack(ai.clone(), ap, 0, 117, cbs.clone());
                }
                s.set_cd_with_delay(i, Action::Skill, 960, 114);
                let frames = abil_frames(143, [(CHARGE, 138), (BURST, 138), (DASH, 116), (JUMP, 117), (SWAP, 117)]);
                ActionInfo::abil(frames, 116, AnimState::Skill)
            }
            Action::Skill => {
                self.held = arg(p, "hold", 0) != 0;
                let mult = T::SKILLPRESS[char_talent(s, i, 1)];
                let mut ai = attack_info(i, "Violet Arc (Press)", tag::ELEMENTAL_ART, Element::Electro, mult);
                ai.icd_tag = icd_tag::LISA_ELECTRO;
                let cb = on_land(move |s, e, _| {
                    if s.active == i {
                        add_stack(s, e);
                    }
                });
                let ap = s.pat_circle_player_to_primary(1.0);
                s.queue_attack(ai, ap, 0, 22, vec![cb]);
                s.set_cd_with_delay(i, Action::Skill, 60, 17);
                ActionInfo::abil(abil_frames(40, [(ATTACK, 37), (CHARGE, 38), (DASH, 35), (JUMP, 20), (SWAP, 20)]), 20, AnimState::Skill)
            }
            Action::Burst => {
                let area = s.pat_circle_on_player(None, 7.0);
                let mut ai = attack_info(i, "Lightning Rose (Initial)", tag::ELEMENTAL_BURST, Element::Electro, 0.1);
                ai.icd_tag = icd_tag::NONE;
                ai.durability = 0.0;
                s.queue_attack(ai, area.clone(), 56, 56, Vec::new());

                let mult = T::BURST[char_talent(s, i, 2)];
                let mut tick = attack_info(i, "Lightning Rose (Tick)", tag::ELEMENTAL_BURST, Element::Electro, mult);
                let cast: Cast = Default::default();
                let formed = cast.clone();
                core_later(s, 55, move |s| {
                    let snap = snap_for(s, i, &mut tick);
                    *formed.borrow_mut() = Some((tick, snap));
                });
                for n in 0..30 {
                    let (area, cast, previous) = (area.clone(), cast.clone(), self.previous_discharges.clone());
                    core_later(s, FIRST_DISCHARGE + n * 30, move |s| rose_tick(s, i, &area, &cast, &previous, n == 0));
                }
                core_later(s, 56, |s| s.status_add("lisaburst", FIRST_DISCHARGE + 900));
                s.consume_energy(i, 63);
                s.set_cd_with_delay(i, Action::Burst, 1200, 53);
                let frames = abil_frames(88, [(ATTACK, 86), (CHARGE, 86), (SKILL, 87), (JUMP, 57), (SWAP, 56)]);
                ActionInfo::abil(frames, 56, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
