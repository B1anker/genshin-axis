use super::*;
use axis_data::talents::travelerpyro as t;

const SCORCHING: &str = "travelerpyro-e";
const C2: &str = "travelerpyro-c2";
const PYRO_REACTIONS: &[&str] = &["burning", "vaporize", "melt", "overload", "burgeon", "swirl-pyro", "crystallize-pyro"];

#[derive(Default)]
pub struct Kit {
    /// Frame the running Nightsoul's Blessing belongs to.
    src: Var,
    c2_used: Var,
}

fn nightsoul(mut ai: AttackInfo) -> AttackInfo {
    ai.additional_tags = vec![tag::NIGHTSOUL];
    ai
}

fn particles(i: usize) -> AttackCallback {
    on_enemy_cb(move |s| {
        if icd(s, i, "travelerpyro-particle-icd", 174) {
            particle(s, i, 1.0, Element::Pyro);
        }
    })
}

fn enter(s: &mut Sim, i: usize, at: i32, src: &Var) {
    let points = 42.0 + if s.ns_has_blessing(i) { 0.0 } else { s.ns_points(i) };
    src.set(at);
    let exit_src = src.clone();
    s.ns_enter_timed(i, points, 720, Some(Box::new(move |s| exit(s, i, &exit_src))));
    let src = src.clone();
    later(s, i, 6, move |s| drain(s, i, at, src));
}
fn exit(s: &mut Sim, i: usize, src: &Var) {
    s.delete_mod(i, SCORCHING);
    s.ns_exit_blessing(i);
    s.ns_clear(i);
    src.set(-1);
}
/// Seven points a second.
fn drain(s: &mut Sim, i: usize, at: i32, src: Var) {
    if src.get() != at || !s.ns_has_blessing(i) {
        return;
    }
    s.ns_consume(i, 0.7);
    if s.ns_points(i) <= 0.00001 && s.ns_has_blessing(i) {
        exit(s, i, &src);
    }
    later(s, i, 6, move |s| drain(s, i, at, src));
}

/// A1: with 20 points or more the thresholds reach further.
fn radius(s: &Sim, i: usize, small: f64, large: f64) -> f64 {
    if s.chars[i].ascension >= 1 && s.ns_points(i) >= 20.0 {
        large
    } else {
        small
    }
}

fn blazing(s: &mut Sim, i: usize, at: i32, src: Var) {
    if src.get() != at || !s.ns_has_blessing(i) {
        return;
    }
    let mult = t::BLAZINGTHRESHOLD[char_talent(s, i, 1)];
    let mut ai = nightsoul(attack_info(i, "Blazing Threshold DMG", tag::ELEMENTAL_ART, Element::Pyro, mult));
    ai.icd_tag = icd_tag::TRAVELER_BLAZING_THRESHOLD;
    let ap = s.pat_circle_on_player(None, radius(s, i, 0.5, 3.0));
    s.queue_attack(ai, ap, 0, 0, vec![particles(i)]);
    later(s, i, 66, move |s| blazing(s, i, at, src));
}

fn scorching(s: &mut Sim, i: usize) {
    const ICD: &str = "travelerpyro-scorching-threshold-icd";
    on_any_dmg(s, "travelerpyro-scorching-threshold", move |s, h| {
        if on(s, i, ICD) || !on(s, i, SCORCHING) || h.is(&[tag::BURNING_DAMAGE, tag::SWIRL_HYDRO]) || h.dmg == 0.0 {
            return;
        }
        let mult = t::SCORCHINGTHRESHOLD[char_talent(s, i, 1)];
        let mut ai = nightsoul(attack_info(i, "Scorching Threshold", tag::ELEMENTAL_ART, Element::Pyro, mult));
        ai.icd_tag = icd_tag::TRAVELER_SCORCHING_THRESHOLD;
        let ap = s.pat_circle_on_player(None, radius(s, i, 1.5, 4.0));
        s.queue_attack(ai, ap, 12, 12, vec![particles(i)]);
        st(s, i, ICD, 180);
    });
}

fn skill(s: &mut Sim, i: usize, hold: bool, src: &Var) -> ActionInfo {
    let src = src.clone();
    if !hold {
        let at = s.f + 19;
        let cell = src.clone();
        later(s, i, 19, move |s| enter(s, i, at, &cell));
        s.set_cd_with_delay(i, Action::Skill, 1080, 19);
        later(s, i, 24, move |s| blazing(s, i, at, src));
        s.delete_mod(i, SCORCHING);
        return ActionInfo::abil(abil_frames(49, [(DASH, 31), (JUMP, 31), (SWAP, 48)]), 31, AnimState::Skill);
    }
    later(s, i, 48, move |s| enter(s, i, s.f, &src));
    s.set_cd_with_delay(i, Action::Skill, 1080, 48);
    let mult = t::HOLDDMG[char_talent(s, i, 1)];
    let mut ai = nightsoul(attack_info(i, "Flowfire Blade (Hold DMG)", tag::ELEMENTAL_ART, Element::Pyro, mult));
    ai.icd_tag = icd_tag::TRAVELER_HOLD_DMG;
    let ap = s.pat_circle_on_primary(3.0);
    s.queue_attack(ai, ap, 50, 50, Vec::new());
    s.add_status(i, SCORCHING, -1, false);
    let f = abil_frames(81, [(ATTACK, 61), (BURST, 59), (SKILL, 77), (DASH, 60), (JUMP, 61), (SWAP, 59)]);
    ActionInfo::abil(f, 59, AnimState::Skill)
}

fn burst(s: &mut Sim, i: usize) -> ActionInfo {
    fn gain(s: &mut Sim, i: usize, n: usize) {
        const DELAYS: [i32; 4] = [42, 52, 59, 59];
        if n < 4 {
            later(s, i, DELAYS[n], move |s| {
                s.ns_generate(i, 7.0);
                gain(s, i, n + 1);
            });
        }
    }
    s.set_cd(i, Action::Burst, 1080);
    s.consume_energy(i, 19);
    if s.chars[i].cons >= 4 {
        stat(s, i, "travelerpyro-c4", 540, &[(PYRO_P, 0.2)]);
    }
    let mut ai = nightsoul(attack_info(i, "Plains Scorcher", tag::ELEMENTAL_BURST, Element::Pyro, t::BURST[char_talent(s, i, 2)]));
    ai.icd_tag = icd_tag::NONE;
    let ap = s.pat_circle_on_primary(4.5);
    s.queue_attack(ai, ap, 40, 40, Vec::new());
    gain(s, i, 0);
    ActionInfo::abil(abil_frames(49, [(SKILL, 48), (SWAP, 47)]), 47, AnimState::Burst)
}

/// C6: normal, charged and plunging attacks turn into Nightsoul-aligned Pyro DMG.
fn c6(s: &Sim, i: usize, ai: &mut AttackInfo) -> bool {
    let on = s.chars[i].cons >= 6 && s.ns_has_blessing(i);
    if on {
        ai.element = Element::Pyro;
        ai.ignore_infusion = true;
        ai.additional_tags = vec![tag::NIGHTSOUL];
    }
    on
}

impl CharacterKit for Kit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        s.chars[i].nightsoul_max = 80.0;
        scorching(s, i);
        if s.chars[i].ascension >= 4 {
            for ev_id in [EV_BURNING, EV_VAPORIZE, EV_MELT, EV_OVERLOAD, EV_CRYSTALLIZE_PYRO] {
                s.subscribe(ev_id, "travelerpyro-a4", move |s, ev| {
                    let actor = match ev {
                        Event::Burning { actor, .. }
                        | Event::Vaporize { actor, .. }
                        | Event::Melt { actor, .. }
                        | Event::Overload { actor, .. }
                        | Event::CrystallizePyro { actor, .. } => *actor,
                        _ => return,
                    };
                    if actor == s.active && s.ns_has_blessing(i) && icd(s, i, "travelerpyro-a4-icd", 720) {
                        s.add_energy(i, "travelerpyro-a4-energy", 5.0);
                    }
                });
            }
            on_react(s, &["burgeon", "swirl-pyro"], "travelerpyro-a4-extra", move |s, r| {
                if r.actor == s.active && s.ns_has_blessing(i) && icd(s, i, "travelerpyro-a4-icd", 720) {
                    s.add_energy(i, "travelerpyro-a4-energy", 5.0);
                }
            });
            on_ev(s, EV_NIGHTSOUL_BURST, "travelerpyro-a4-onnsburst", move |s| s.add_energy(i, "travelerpyro-a4-energy", 4.0));
        }
        let cons = s.chars[i].cons;
        if cons >= 1 {
            for c in all(s) {
                atk_fn(s, c, "travelerpyro-c1", -1, move |s, _, _| {
                    let own = if s.ns_has_blessing(c) { 0.09 } else { 0.0 };
                    (s.active == c && s.ns_has_blessing(i)).then(|| sv(&[(DMG_P, 0.06 + own)]))
                });
            }
        }
        if cons >= 2 {
            let used = self.c2_used.clone();
            on_react(s, PYRO_REACTIONS, C2, move |s, _| {
                if on(s, i, C2) && used.get() < 2 {
                    used.set(used.get() + 1);
                    s.ns_generate(i, 14.0);
                }
            });
        }
        if cons >= 6 {
            atk_fn(s, i, "travelerpyro-c6", -1, |_, ai, _| {
                (NACAPL.contains(&ai.attack_tag) && ai.is_nightsoul()).then(|| sv(&[(CD, 0.4)]))
            });
        }
        Ok(())
    }
    fn condition(&mut self, s: &Sim, i: usize, fields: &[String]) -> Option<Result<f64, String>> {
        s.ns_condition(i, fields)
    }
    fn action(&mut self, s: &mut Sim, i: usize, a: Action, p: &Params) -> Acted {
        Ok(match a {
            Action::Attack => attack(s, i, |s, ai| { let _ = c6(s, i, ai); }, Vec::new()),
            Action::Charge => {
                let lumine = gender(s, i) == 1;
                let tweak = |s: &Sim, ai: &mut AttackInfo, _: &mut AttackPattern| {
                    if c6(s, i, ai) && lumine {
                        ai.icd_tag = icd_tag::TRAVELER_ENHANCED_CA;
                    }
                };
                charge(s, i, tweak, Vec::new())
            }
            Action::Skill => {
                let hold = arg(p, "hold", 0);
                if !(0..=1).contains(&hold) {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                if s.chars[i].cons >= 2 {
                    st(s, i, C2, 720);
                    self.c2_used.set(0);
                }
                skill(s, i, hold == 1, &self.src)
            }
            Action::Burst => burst(s, i),
            Action::LowPlunge | Action::HighPlunge => {
                let tweak = |s: &Sim, ai: &mut AttackInfo| {
                    // The collision hit stays as it is.
                    if ai.durability > 0.0 {
                        c6(s, i, ai);
                    }
                };
                return plunge(s, i, a, p, tweak, Vec::new());
            }
            other => return make_ability(other),
        })
    }
}
