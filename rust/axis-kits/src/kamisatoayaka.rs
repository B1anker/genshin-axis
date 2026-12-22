use axis_data::talents::kamisatoayaka as T;

use crate::kit::*;

pub struct KamisatoAyakaKit;

const HITMARKS: [&[i32]; 5] = [&[8], &[10], &[16], &[8, 15, 22], &[27]];
const HITLAG: [&[f64]; 5] = [&[0.03], &[0.03], &[0.06], &[0.0, 0.0, 0.03], &[0.0]];
const FACTOR: [&[f64]; 5] = [&[0.01], &[0.01], &[0.01], &[0.0, 0.0, 0.05], &[0.01]];
/// Radius, forward offset and fan angle.
const HITBOX: [(f64, f64, f64); 5] = [(1.6, 0.8, 360.0), (1.2, 0.8, 360.0), (2.8, -0.5, 60.0), (1.6, 0.6, 360.0), (0.8, 0.0, 360.0)];
const CHARGE_HITMARKS: [i32; 3] = [27, 33, 39];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = [
    normal_frames(8, 22, [(ATTACK, 9)]),
    normal_frames(10, 20, [(ATTACK, 19)]),
    normal_frames(16, 32, [(CHARGE, 31)]),
    normal_frames(22, 23, [(ATTACK, 22)]),
    normal_frames(27, 66, []),
];

fn c1_cb(i: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if s.chars[i].cons < 1 || cb.element != Element::Cryo || !cb.target_is_enemy || on(s, i, "ayaka-c1-icd") {
            return;
        }
        if s.rng.float64() >= 0.5 {
            s.reduce_action_cooldown(i, Action::Skill, 18);
            st(s, i, "ayaka-c1-icd", 6);
        }
    }))
}

fn c4_cb(s: &Sim, i: usize) -> Vec<AttackCallback> {
    if s.chars[i].cons < 4 {
        return Vec::new();
    }
    vec![on_land(|s, e, dmg| {
        if dmg != 0.0 {
            s.add_enemy_def_mod(e, "ayaka-c4", -0.3, 360, true);
        }
    })]
}

fn c6_cb(i: usize) -> AttackCallback {
    on_enemy_cb(move |s| {
        if s.chars[i].cons < 6 || s.ivar(i, "c6_ready") == 0 {
            return;
        }
        s.set_var(i, "c6_ready", 0.0);
        later(s, i, 30, move |s| {
            s.delete_mod(i, "ayaka-c6");
            later(s, i, 600, move |s| {
                s.set_var(i, "c6_ready", 1.0);
                c6_buff(s, i);
            });
        });
    })
}

fn c6_buff(s: &mut Sim, i: usize) {
    atk(s, i, "ayaka-c6", -1, CA, &[(DMG_P, 2.98)]);
}

/// What a charged attack cuts: the first enemy near her, then up to four more targets around it.
enum Cut {
    Enemy(usize),
    Gadget(Point),
}

fn charge(s: &mut Sim, i: usize, ai: AttackInfo, start: i32) {
    let near = s.pat_circle_on_player(None, 5.0);
    let Some(&anchor) = s.enemies_within_area(&near).first() else { return };
    let area = s.pat_circle_on_enemy(anchor, 4.0);
    let mut cuts = vec![Cut::Enemy(anchor)];
    cuts.extend(s.enemies_within_area(&area).into_iter().filter(|&e| e != anchor).map(Cut::Enemy));
    let gadgets = (0..s.gadgets.len())
        .filter(|&g| s.gadgets[g].alive && (s.gadgets[g].kind == 1 || matches!(s.gadgets[g].typ, 3 | 4)) && s.point_in_area(s.gadgets[g].pos, &area));
    cuts.extend(gadgets.map(|g| Cut::Gadget(s.gadgets[g].pos)));
    for cut in cuts.into_iter().take(5) {
        let cut = Rc::new(cut);
        for hm in CHARGE_HITMARKS {
            let (ai, cut) = (ai.clone(), cut.clone());
            core_later(s, hm - start, move |s| {
                let pos = match *cut {
                    Cut::Enemy(e) => s.enemies[e].pos,
                    Cut::Gadget(pos) => pos,
                };
                s.queue_attack(ai, pat_circle_on_pos(pos, 1.0), 0, 0, vec![c1_cb(i), c6_cb(i)]);
            });
        }
    }
}

impl CharacterKit for KamisatoAyakaKit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        if s.chars[i].cons >= 6 {
            c6_buff(s, i);
            s.set_var(i, "c6_ready", 1.0);
        }
        Ok(())
    }

    fn action_stam(&self, _s: &Sim, _i: usize, action: Action, p: &Params) -> Option<f64> {
        // 10 up front and 15 for every full second held.
        (action == Action::Dash).then(|| (10 + 15 * (arg(p, "f", 0) / 60)) as f64)
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                let (radius, y, fan) = HITBOX[n];
                for (h, &hm) in HITMARKS[n].iter().enumerate() {
                    let mult = T::ATTACK[n][h][char_talent(s, i, 0)];
                    let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, mult);
                    ai.strike_type = StrikeType::Slash;
                    hitlag(&mut ai, HITLAG[n][h], FACTOR[n][h], HITLAG[n][h] > 0.0);
                    let ap = if n == 4 {
                        ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                        s.pat_circle_player_to_primary(radius)
                    } else {
                        s.pat_circle_fan_on_player(Some(Point::new(0.0, y)), radius, fan)
                    };
                    later(s, i, hm, move |s| s.queue_attack(ai, ap, 0, 0, vec![c1_cb(i)]));
                }
                let info = normal_attack_info(s, i, &ATTACK_FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(s, i);
                Ok(info)
            }
            Action::Charge => {
                let mut ai = attack_info(i, "Charge", tag::EXTRA, Element::Physical, T::CA[char_talent(s, i, 0)]);
                ai.icd_group = icd_group::AYAKA_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Slash;
                let start = CHARGE_HITMARKS[0] - 1;
                core_later(s, start, move |s| charge(s, i, ai, start));
                let fr = abil_frames(71, [(SKILL, 62), (BURST, 63), (DASH, 39), (JUMP, 39), (SWAP, 39)]);
                Ok(ActionInfo::abil(fr, 39, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let mut ai = attack_info(i, "Hyouka", tag::ELEMENTAL_ART, Element::Cryo, T::SKILL[char_talent(s, i, 1)]);
                ai.durability = 50.0;
                if s.chars[i].ascension >= 1 {
                    atk(s, i, "ayaka-a1", 360, NACA, &[(DMG_P, 0.3)]);
                }
                let particle_cb = on_enemy_cb(move |s| {
                    if on(s, i, "ayaka-particle-icd") {
                        return;
                    }
                    s.add_status(i, "ayaka-particle-icd", 18, false);
                    let count = if s.rng.float64() < 0.5 { 5.0 } else { 4.0 };
                    let delay = s.chars[i].particle_delay;
                    s.queue_particle("kamisatoayaka", count, Element::Cryo, delay);
                });
                let ap = s.pat_circle_on_player(None, 4.5);
                s.queue_attack(ai, ap, 0, 33, vec![particle_cb]);
                s.set_cd(i, Action::Skill, 600);
                let fr = abil_frames(49, [(BURST, 48), (DASH, 30), (JUMP, 32), (SWAP, 48)]);
                Ok(ActionInfo::abil(fr, 30, AnimState::Skill))
            }
            Action::Dash => {
                let f = arg(p, "f", 0);
                let mut ai = attack_info(i, "Dash", tag::NONE, Element::Cryo, 0.0);
                ai.icd_tag = icd_tag::DASH;
                let mut cbs = Vec::new();
                if s.chars[i].ascension >= 4 {
                    let done = var(false);
                    cbs.push(on_enemy_cb(move |s| {
                        if !done.replace(true) {
                            s.restore_stam(10.0);
                            stat(s, i, "ayaka-a4", 600, &[(CRYO_P, 0.18)]);
                        }
                    }));
                }
                let ap = s.pat_circle_on_player(Some(Point::new(0.0, 0.1)), 2.0);
                s.queue_attack(ai, ap, 20 + f, 20 + f, cbs);
                core_later(s, 20 + f, move |s| infuse(s, i, "ayaka-dash", Element::Cryo, 300, true));
                s.queue_dash_stamina(i, p);
                let fr = abil_frames(35, [(DASH, 30), (SWAP, 34)]).map(|x| x + f);
                Ok(ActionInfo::abil(fr, 30 + f, AnimState::Dash))
            }
            Action::Burst => {
                let t = char_talent(s, i, 2);
                let cbs = c4_cb(s, i);
                // One hit with, from C2 on, its two smaller copies.
                let hit = |s: &mut Sim, kind: &str, mult: f64, at: i32, y: f64, radius: f64, mini: f64| {
                    let mut ai = attack_info(i, format!("Soumetsu ({kind})"), tag::ELEMENTAL_BURST, Element::Cryo, mult);
                    if kind == "Cutting" {
                        ai.strike_type = StrikeType::Slash;
                    }
                    let circle = |s: &Sim, r| s.pat_circle_player_to_primary_offset(Some(Point::new(0.0, y)), r);
                    let ap = circle(s, radius);
                    s.queue_attack(ai.clone(), ap, 104, at, cbs.clone());
                    if s.chars[i].cons >= 2 {
                        ai.abil = format!("Mini-Frostflake Seki no To ({kind}) (C2)");
                        ai.mult = mult * 0.2;
                        for _ in 0..2 {
                            let ap = circle(s, mini);
                            s.queue_attack(ai.clone(), ap, 104, at, cbs.clone());
                        }
                    }
                };
                hit(s, "Bloom", T::BURSTBLOOM[t], 404, 0.0, 5.0, 3.0);
                for n in 0..19 {
                    hit(s, "Cutting", T::BURSTCUT[t], 104 + n * 15, 0.3, 3.0, 1.5);
                }
                s.consume_energy(i, 8);
                s.set_cd(i, Action::Burst, 1200);
                let fr = abil_frames(125, [(ATTACK, 124), (SKILL, 124), (JUMP, 113), (SWAP, 123)]);
                Ok(ActionInfo::abil(fr, 113, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
