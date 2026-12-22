use super::*;
use axis_core::stellar::{STELLAR_CONDUCT_ENABLE_KEY, STELLAR_SWIRL_ENABLE_KEY};
use axis_data::talents::travelercryo as t;

const SKILL_KEY: &str = "travelercryo-e";
const MAX_FROSTGLOW: i32 = 8;
const STELLAR_HITS: &[i32] = &[tag::DIRECT_STELLAR_CONDUCT, tag::DIRECT_STELLAR_SWIRL, tag::REACTION_STELLAR_SWIRL];

#[derive(Clone, Copy, PartialEq)]
enum Radiance {
    None,
    Conduct,
    Swirl,
}
fn radiance(s: &Sim, i: usize) -> Radiance {
    if on(s, i, POLESTAR_FIELD_KEY) {
        Radiance::Conduct
    } else if on(s, i, RADIANCE_SWIRL_KEY) {
        Radiance::Swirl
    } else {
        Radiance::None
    }
}
/// Under a radiance the hit is direct Stellar DMG instead.
fn stellar(ai: &mut AttackInfo, r: Radiance) {
    let (text, attack_tag) = match r {
        Radiance::None => return,
        Radiance::Conduct => (" (Stellar-Conduct)", tag::DIRECT_STELLAR_CONDUCT),
        Radiance::Swirl => (" (Stellar Swirl)", tag::DIRECT_STELLAR_SWIRL),
    };
    ai.abil += text;
    ai.attack_tag = attack_tag;
    ai.durability = 0.0;
    ai.ignore_def_percent = 1.0;
}

#[derive(Default)]
pub struct Kit {
    frostglow: Var,
    /// Icepoint, from the True Moon story buff.
    icepoint: Var,
    skill_src: Var,
    travel: Var,
}

fn base_dmg(s: &mut Sim, i: usize, ai: &mut AttackInfo) {
    let atk = total_atk(s, i);
    let val = ai.trace_base_stat(s.tracing, i, "atk", atk, 100.0, 0.0035, 0.07);
    let bonus = (val / 100.0 * 0.0035).min(0.07);
    if s.debug {
        let e = s.log_new("character", i as i32, "travelercryo adding stellar base damage");
        s.log_w(e, "bonus", bonus);
    }
    ai.base_dmg_bonus += bonus;
    if s.tracing {
        ai.trace_base_mods[i] += bonus;
    }
}

/// `hits`: snapshot delay of each Frostpierce Star.
fn crystals(s: &mut Sim, i: usize, hits: &[i32], frostglow: &Var, travel: i32) {
    let mut ai = attack_info(i, "Frostpierce Star", tag::ELEMENTAL_ART, Element::Cryo, t::CRYSTAL[char_talent(s, i, 1)]);
    ai.icd_tag = icd_tag::TRAVELER_CRYO_ICICLE;
    ai.icd_group = icd_group::TRAVELER_CRYO_ICICLE;
    let frostglow = frostglow.clone();
    let cb = on_enemy_cb(move |s| {
        frostglow.set((frostglow.get() + 1).min(MAX_FROSTGLOW));
        if s.chars[i].cons >= 2 {
            let c = s.active;
            stat_fn(s, c, "travelercryo-c2", 300, EM, move |s| {
                Some(sv(&[(EM, if on(s, c, "travelercryo-upgrade-c2") { 120.0 } else { 60.0 })]))
            });
        }
    });
    for &hit in hits {
        let ap = s.pat_circle_on_primary(1.2);
        s.queue_attack(ai.clone(), ap, hit, hit + travel, vec![cb.clone()]);
    }
}

impl Kit {
    fn ticker(s: &mut Sim, i: usize, at: i32, src: Var, frostglow: Var, travel: Var) {
        if src.get() != at || !on(s, i, SKILL_KEY) {
            return;
        }
        if radiance(s, i) != Radiance::Conduct {
            crystals(s, i, &[0, 13], &frostglow, travel.get());
        }
        later(s, i, 176, move |s| Kit::ticker(s, i, at, src, frostglow, travel));
    }
    /// Normal, charged and plunging hits call stars down themselves while in a Polestar Field.
    fn on_attack_hit(&self, i: usize) -> Vec<AttackCallback> {
        let (frostglow, travel) = (self.frostglow.clone(), self.travel.clone());
        vec![on_enemy_cb(move |s| {
            if radiance(s, i) == Radiance::Conduct && on(s, i, SKILL_KEY) && icd(s, i, "travelercryo-e-icd", 12) {
                crystals(s, i, &[3], &frostglow, travel.get());
            }
        })]
    }

    fn charge(&self, s: &mut Sim, i: usize) -> ActionInfo {
        const ICD: &str = "travelercryo-special-ca-icd";
        if self.icepoint.get() < 3 || !on(s, i, SKILL_KEY) || on(s, i, ICD) {
            return charge(s, i, |s, ai, _| a1(s, i, ai), self.on_attack_hit(i));
        }
        let hit = CHARGE_HITMARKS[gender(s, i)][0];
        st(s, i, ICD, 900 + hit);
        self.icepoint.set(0);
        self.frostglow.set((self.frostglow.get() + 2).min(MAX_FROSTGLOW));
        let freezing = |s: &Sim, ai: &mut AttackInfo, ap: &mut AttackPattern| {
            ai.element = Element::Cryo;
            ai.ignore_infusion = true;
            ai.icd_tag = icd_tag::TRAVELER_ENHANCED_CA;
            ai.mult += 1.4;
            hitlag(ai, 0.05, 0.05, true);
            *ap = s.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 3.2);
            let r = radiance(s, i);
            if r != Radiance::None {
                ai.icd_tag = icd_tag::NONE;
            }
            stellar(ai, r);
        };
        charge(s, i, freezing, self.on_attack_hit(i))
    }

    fn skill(&self, s: &mut Sim, i: usize, p: &Params) -> ActionInfo {
        self.travel.set(arg(p, "travel", 9));
        let ai = attack_info(i, "Ice Fog Piercer", tag::ELEMENTAL_ART, Element::Cryo, t::SKILL[char_talent(s, i, 1)]);
        let ap = s.pat_circle_fan_on_player(Some(Point::new(0.0, -0.3)), 8.0, 60.0);
        let particles = on_enemy_cb(move |s| {
            if icd(s, i, "travelercryo-particle-icd", 18) {
                particle(s, i, 3.0, Element::Cryo);
            }
        });
        s.queue_attack(ai, ap, 19, 19, vec![particles]);
        let at = s.f;
        self.skill_src.set(at);
        let (src, frostglow, travel) = (self.skill_src.clone(), self.frostglow.clone(), self.travel.clone());
        later(s, i, 178, move |s| Kit::ticker(s, i, at, src, frostglow, travel));
        st(s, i, SKILL_KEY, 739 + if s.chars[i].cons >= 4 { 180 } else { 0 });
        s.set_cd_with_delay(i, Action::Skill, 900, 17);
        let f = abil_frames(66, [(ATTACK, 32), (SKILL, 33), (BURST, 33), (DASH, 33), (JUMP, 33), (SWAP, 32)]);
        ActionInfo::abil(f, 32, AnimState::Skill)
    }

    fn burst(&self, s: &mut Sim, i: usize, p: &Params) -> ActionInfo {
        const HITS: [i32; 5] = [0, 33, 38, 35, 42];
        let travel = arg(p, "travel", 6);
        let frostglow = self.frostglow.clone();
        later(s, i, 36, move |s| {
            let lvl = char_talent(s, i, 2);
            let n = frostglow.replace(0);
            let r = radiance(s, i);
            let (base, per) = match r {
                Radiance::None => (t::BURST[lvl], t::FLOWGLOWBONUS[lvl]),
                Radiance::Conduct => (t::BURSTSSC[lvl], t::FLOWGLOWBONUSSSC[lvl]),
                Radiance::Swirl => (t::BURSTSSW[lvl], t::FROSTGLOWBONUSSSW[lvl]),
            };
            let mut ai = attack_info(i, "Frostbound Javelin", tag::ELEMENTAL_BURST, Element::Cryo, base + per * n as f64);
            stellar(&mut ai, r);
            for &delay in &HITS[..if n == MAX_FROSTGLOW { 5 } else { 3 }] {
                let ap = pat_circle_on_primary(s, Some(Point::new(0.0, -0.3)), 4.5);
                s.queue_attack(ai.clone(), ap, 0, travel + delay, Vec::new());
            }
            if s.chars[i].cons >= 6 {
                for c in all(s).filter(|&c| c != i) {
                    react(s, c, "travelercryo-c6", 900, move |_, ai| {
                        if STELLAR_HITS.contains(&ai.attack_tag) {
                            0.05 * n as f64
                        } else {
                            0.0
                        }
                    });
                }
            }
        });
        s.set_cd(i, Action::Burst, 900);
        s.consume_energy(i, 6);
        ActionInfo::abil(abil_frames(75, [(SKILL, 74), (JUMP, 74), (SWAP, 73)]), 73, AnimState::Burst)
    }
}

/// A1: attacks become stronger Cryo DMG while in a Polestar Field.
fn a1(s: &Sim, i: usize, ai: &mut AttackInfo) {
    if s.chars[i].ascension >= 1 && radiance(s, i) == Radiance::Conduct && on(s, i, SKILL_KEY) {
        ai.element = Element::Cryo;
        ai.ignore_infusion = true;
        ai.mult += 0.8;
    }
}

impl CharacterKit for Kit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        s.set_custom(STELLAR_CONDUCT_ENABLE_KEY, 1.0);
        s.set_custom(STELLAR_SWIRL_ENABLE_KEY, 1.0);
        s.subscribe_enemy_hit("travelercryo-stellar-bonus", move |s, _, ae| {
            if tag::is_stellar_direct(ae.info.attack_tag) {
                base_dmg(s, i, &mut ae.info);
            }
        });
        s.subscribe_special_contrib("travelercryo-stellar-bonus-reaction", move |s, _, ae| {
            if tag::is_stellar_react(ae.info.attack_tag) {
                base_dmg(s, i, &mut ae.info);
            }
        });
        if char_param(s, i, "true_moon_story_buff").unwrap_or(1) > 0 {
            // Go never lets the stacks run out.
            let n = self.icepoint.clone();
            on_any_dmg(s, "cryo-mc-truemoon", move |s, h| {
                if tag::is_stellar(h.tag) && icd(s, i, "travelercryo-truemoon-icd", 120) {
                    n.set((n.get() + 1).min(3));
                }
            });
        }
        if s.chars[i].ascension >= 4 {
            stat_extra(s, i, "travelercryo-a4", -1, EM, move |s| (total_atk_non_extra(s, i) * 0.08).min(160.0));
        }
        if s.chars[i].cons >= 1 {
            on_any_dmg(s, "travelercryo-c1", move |s, h| {
                if h.is(STELLAR_HITS) && h.actor == i && icd(s, i, "travelercryo-c1-icd", 30) {
                    s.add_energy(i, "travelercryo-c1", 5.0);
                }
            });
        }
        if s.chars[i].cons >= 2 {
            on_react(s, STELLAR_KINDS, "travelercryo-c2", |s, r| {
                if r.enemy.is_some() && on(s, r.actor, "travelercryo-c2") {
                    st(s, r.actor, "travelercryo-upgrade-c2", 300);
                }
            });
            on_any_dmg(s, "travelercryo-c2", |s, h| {
                if h.is(STELLAR_HITS) && on(s, h.actor, "travelercryo-c2") {
                    let left = s.mod_duration(h.actor, "travelercryo-c2");
                    st(s, h.actor, "travelercryo-upgrade-c2", left);
                }
            });
        }
        Ok(())
    }
    fn condition(&mut self, _: &Sim, _: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first()?.as_str() {
            "frostglow" => Some(Ok(self.frostglow.get() as f64)),
            "icepoint" => Some(Ok(self.icepoint.get() as f64)),
            _ => None,
        }
    }
    fn action(&mut self, s: &mut Sim, i: usize, a: Action, p: &Params) -> Acted {
        Ok(match a {
            Action::Attack => attack(s, i, |s, ai| a1(s, i, ai), self.on_attack_hit(i)),
            Action::Charge => self.charge(s, i),
            Action::Skill => self.skill(s, i, p),
            Action::Burst => self.burst(s, i, p),
            Action::LowPlunge | Action::HighPlunge => return plunge(s, i, a, p, |s, ai| a1(s, i, ai), self.on_attack_hit(i)),
            other => return make_ability(other),
        })
    }
}
