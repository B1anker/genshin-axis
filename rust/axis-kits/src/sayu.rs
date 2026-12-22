use axis_data::talents::sayu as T;

use crate::kit::*;

/// The element the current roll absorbed and the frame the roll ends.
#[derive(Default)]
pub struct SayuKit {
    absorb: Rc<Cell<Option<Element>>>,
    roll_end: Var,
}

const C2: &str = "sayu_c2";
const HITMARKS: [&[i32]; 4] = [&[23], &[29], &[14, 26], &[35]];
const HITLAG: [&[f64]; 4] = [&[6.0], &[6.0], &[0.0, 4.8], &[4.8]];
const POISE: [f64; 4] = [80.5, 79.35, 48.3, 109.71];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] =
    [normal_frames(23, 36, []), normal_frames(29, 48, []), normal_frames(26, 52, []), normal_frames(35, 71, [])];

fn at_y(y: f64) -> Option<Point> {
    Some(Point::new(0.0, y))
}

fn absorb_check(s: &mut Sim, i: usize, absorb: Rc<Cell<Option<Element>>>, area: AttackPattern, left: i32) {
    if left == 0 {
        return;
    }
    let ele = s.absorb_check(i, &area, &[Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo]);
    absorb.set(ele);
    if ele.is_none() {
        core_later(s, 12, move |s| absorb_check(s, i, absorb, area, left - 1));
    }
}

/// The Whirlwind kick that ends every version of the skill.
fn kick(s: &mut Sim, i: usize, hold: bool, hitmark: i32) {
    let t = char_talent(s, i, 1);
    let (name, mult, radius) = if hold {
        ("Fuufuu Whirlwind (Kick Hold)", T::SKILLHOLDEND[t], 3.0)
    } else {
        ("Fuufuu Whirlwind (Kick Press)", T::SKILLPRESSEND[t], 2.5)
    };
    let mut ai = attack_info(i, name, tag::ELEMENTAL_ART, Element::Anemo, mult);
    ai.icd_tag = icd_tag::NONE;
    ai.hitlag_halt_frames = 0.02 * 60.0;
    ai.hitlag_factor = 0.05;
    let snap = s.make_snapshot(i, &mut ai);
    let ap = s.pat_circle_on_player(at_y(0.5), radius);
    let cb = particles(i, "sayu-kick", Element::Anemo, "sayu-kick-particle-icd", 30, true, 2.0);
    s.queue_attack_with_snap(ai, snap, ap, hitmark, vec![cb]);
}

fn dot(s: &mut Sim, i: usize, name: &str) -> AttackInfo {
    let mut ai = attack_info(i, name, tag::ELEMENTAL_ART_HOLD, Element::Anemo, T::SKILLPRESS[char_talent(s, i, 1)]);
    ai.icd_tag = icd_tag::ELEMENTAL_ART_ANEMO;
    ai
}

impl SayuKit {
    fn press(&self, s: &mut Sim, i: usize) -> ActionInfo {
        s.set_var(i, C2, 0.033);
        let mut ai = dot(s, i, "Fuufuu Windwheel (DoT Press)");
        let snap = s.make_snapshot(i, &mut ai);
        let ap = s.pat_circle_on_player(None, 3.0);
        s.queue_attack_with_snap(ai, snap, ap, 7, Vec::new());
        kick(s, i, false, 25);
        s.set_cd_with_delay(i, Action::Skill, 360, 14);
        ActionInfo::abil(abil_frames(45, [(ATTACK, 44), (BURST, 43), (DASH, 44), (SWAP, 42)]), 42, AnimState::Skill)
    }

    /// Roll for `last + 1` frames of ticks, then kick at `hitmark`.
    fn roll(&self, s: &mut Sim, i: usize, last: i32, checks: i32, hitmark: i32) {
        self.roll_end.set(s.f + hitmark);
        self.absorb.set(None);
        s.set_var(i, C2, 0.0);
        let mut ai = dot(s, i, "Fuufuu Windwheel (DoT Hold)");
        ai.hitlag_halt_frames = 0.01 * 60.0;
        ai.hitlag_factor = 0.05;
        ai.is_deployable = true;
        let snap = s.make_snapshot(i, &mut ai);
        let src = s.f;
        let area = s.pat_circle_on_player(None, 1.2);
        let absorb = self.absorb.clone();
        core_later(s, 30, move |s| absorb_check(s, i, absorb, area, checks));
        for t in (0..=last).step_by(30) {
            let (ai, snap) = (ai.clone(), snap.clone());
            core_later(s, 18 + t, move |s| {
                let ap = s.pat_circle_on_player(None, 3.0);
                let cb = particles(i, "sayu-roll", Element::Anemo, "sayu-roll-particle-icd", 180, true, 1.0);
                s.queue_attack_with_snap_source(ai, snap, ap, 0, vec![cb], src);
                if s.chars[i].cons >= 2 && s.var(i, C2) < 0.66 {
                    s.add_var(i, C2, 0.033);
                }
            });
        }
        kick(s, i, true, hitmark);
    }

    fn burst(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let t = char_talent(s, i, 2);
        let mut ai = attack_info(i, "Yoohoo Art: Mujina Flurry", tag::ELEMENTAL_BURST, Element::Anemo, T::BURST[t]);
        ai.icd_tag = icd_tag::NONE;
        ai.hitlag_factor = 0.05;
        ai.hitlag_halt_frames = 0.02 * 60.0;
        let snap = s.make_snapshot(i, &mut ai);
        let center = calc_offset_point(s.player_pos, Point::new(0.0, 1.5), s.player_dir);
        s.queue_attack_with_snap(ai, snap.clone(), pat_circle_on_pos(center, 4.5), 12, Vec::new());
        let heal = T::INITHEALFLAT[t] + stats_total_atk(&snap.stats) * T::INITHEALPP[t];
        s.heal_party(i, "Yoohoo Art: Mujina Flurry", heal, snap.stats[HEAL]);

        let mut ai = attack_info(i, "Muji-Muji Daruma", tag::ELEMENTAL_BURST, Element::Anemo, T::BURSTSKILL[t]);
        let snap = s.make_snapshot(i, &mut ai);
        let atk = stats_total_atk(&snap.stats);
        let mut heal = T::BURSTHEALFLAT[t] + atk * T::BURSTHEALPP[t];
        if s.chars[i].cons >= 6 {
            ai.flat_dmg += atk * (snap.stats[EM] * 0.002).min(4.0);
            heal += (snap.stats[EM] * 3.0).min(6000.0);
        }
        let radius = if s.chars[i].ascension >= 4 { 3.5 } else { 1.0 };
        let src = s.f;
        // The ticks start after the first hit's hitlag, and no later hitlag moves them.
        later(s, i, 20, move |s| {
            for at in (125..665).step_by(90) {
                let (ai, snap) = (ai.clone(), snap.clone());
                core_later(s, at, move |s| {
                    let c1 = s.chars[i].cons >= 1;
                    let active = s.active;
                    let need_heal = s.player_in_shape(&pat_circle_on_pos(center, 10.0)) && (s.chars[active].hp_ratio <= 0.7 || c1);
                    let bonus = snap.stats[HEAL];
                    if let Some(e) = s.closest_enemy_within(center, 10.0).filter(|_| !need_heal || c1) {
                        let ap = s.pat_circle_on_enemy(e, radius);
                        s.queue_attack_with_snap_source(ai, snap, ap, 0, Vec::new(), src);
                    }
                    if need_heal {
                        s.heal(i, active, "Muji-Muji Daruma", heal, bonus);
                    }
                });
            }
        });
        s.set_cd(i, Action::Burst, 1200);
        s.consume_energy(i, 7);
        ActionInfo::abil(abil_frames(65, [(DASH, 64), (SWAP, 64)]), 64, AnimState::Burst)
    }
}

impl CharacterKit for SayuKit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        const KINDS: &[&str] = &["swirl-hydro", "swirl-cryo", "swirl-electro", "swirl-pyro", "stellar-swirl"];
        if s.chars[i].ascension >= 1 {
            on_react(s, KINDS, "sayu-a1", move |s, r| {
                if r.enemy.is_none() || r.actor != i || s.active != i || !icd(s, i, "sayu-a1-icd", 120) {
                    return;
                }
                if s.chars[i].cons >= 4 {
                    energy(s, i, "sayu-c4", 1.2);
                }
                let (heal, bonus) = (300.0 + s.stat(i, EM) * 1.2, s.stat(i, HEAL));
                s.heal_party(i, "Someone More Capable", heal, bonus);
            });
        }
        let (absorb, end) = (self.absorb.clone(), self.roll_end.clone());
        s.events.subscribe_enemy_hit(
            "sayu-absorb-check",
            Rc::new(move |s, e, ae| {
                let Some(ele) = absorb.get() else { return };
                if ae.info.actor_index != i || ae.info.element != Element::Anemo || s.f > end.get() {
                    return;
                }
                let t = char_talent(s, i, 1);
                let ai = match ae.info.attack_tag {
                    tag::ELEMENTAL_ART_HOLD => {
                        let name = "Fuufuu Windwheel Elemental (Elemental DoT Hold)";
                        let mut ai = attack_info(i, name, tag::ELEMENTAL_ART_HOLD, ele, T::SKILLABSORB[t]);
                        ai.icd_tag = match ele {
                            Element::Pyro => icd_tag::ELEMENTAL_ART_PYRO,
                            Element::Hydro => icd_tag::ELEMENTAL_ART_HYDRO,
                            Element::Electro => icd_tag::ELEMENTAL_ART_ELECTRO,
                            _ => icd_tag::ELEMENTAL_ART_CRYO,
                        };
                        ai
                    }
                    tag::ELEMENTAL_ART => {
                        let name = "Fuufuu Whirlwind Elemental (Elemental Kick Hold)";
                        let mut ai = attack_info(i, name, tag::ELEMENTAL_ART, ele, T::SKILLABSORBEND[t]);
                        ai.icd_tag = icd_tag::NONE;
                        ai
                    }
                    _ => return,
                };
                let ap = AttackPattern::single_target(s.enemies[e].key);
                s.queue_attack(ai, ap, 1, 1, Vec::new());
            }),
        );
        if s.chars[i].cons >= 2 {
            atk_fn(s, i, "sayu-c2", -1, move |s, ai, _| {
                (ai.attack_tag == tag::ELEMENTAL_ART).then(|| sv(&[(DMG_P, s.var(i, C2))]))
            });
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
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = POISE[n];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = HITLAG[n][h];
                    ai.can_be_defense_halted = HITLAG[n][h] > 0.0;
                    let ap = match (n, h) {
                        (0, _) => s.pat_box_on_player(at_y(-0.7), 2.5, 3.2),
                        (1, _) => s.pat_circle_on_player(at_y(0.5), 2.0),
                        (2, 0) => s.pat_box_on_player(at_y(-1.0), 2.5, 3.5),
                        (2, _) => s.pat_circle_on_player(at_y(0.5), 2.0),
                        _ => s.pat_box_on_player(at_y(-2.0), 2.8, 4.5),
                    };
                    later(s, i, hm, move |s| s.queue_attack(ai, ap, 0, 0, Vec::new()));
                }
                let info = normal_attack_info(s, i, &ATTACK_FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(s, i);
                Ok(info)
            }
            Action::Skill if arg(p, "short_hold", 0) != 0 => {
                self.roll(s, i, 0, 1, 48);
                s.set_cd_with_delay(i, Action::Skill, 372, 30);
                Ok(ActionInfo::abil(abil_frames(89, [(SWAP, 87)]), 87, AnimState::Skill))
            }
            Action::Skill if arg(p, "hold", 0) > 0 => {
                let hold = arg(p, "hold", 0).min(600);
                self.roll(s, i, hold, hold / 12, 67 + hold);
                s.set_cd_with_delay(i, Action::Skill, (360.0 + hold as f64 * 0.5) as i32, 50 + hold);
                let fr = abil_frames(109, [(DASH, 108), (JUMP, 108), (SWAP, 106)]).map(|f| f + hold);
                Ok(ActionInfo::abil(fr, 106 + hold, AnimState::Skill))
            }
            Action::Skill => Ok(self.press(s, i)),
            Action::Burst => Ok(self.burst(s, i)),
            other => make_ability(other),
        }
    }
}
