use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::escoffier as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
pub struct EscoffierKit;
const SKILL_INITIAL: &str = "Low-Temperature Cooking";
const SKILL_HIT: i32 = 23;
// Recorded Surging Blade impacts were 65–70 frames after the initial hit.
const ARKHE_DELAY: i32 = 70;
const SKILL_TICKS: i32 = 20;

fn skill_tick_frame(n: i32) -> i32 {
    // Estimated first launch: initial hit at 23f + 77f to impact - 5f default travel.
    // Alternate 58f and 59f. The twentieth impact is 1111f after the first.
    95 + (117 * n) / 2
}

const NORMAL: [[i32; FRAMES_LEN]; 3] = {
    let mut f = [[0; FRAMES_LEN]; 3];
    f[0] = init_normal_cancel_slice(7, 22);
    f[0][ATTACK] = 17;
    f[0][CHARGE] = 20;
    f[1] = init_normal_cancel_slice(16, 30);
    f[1][ATTACK] = 29;
    f[1][CHARGE] = 21;
    f[2] = init_normal_cancel_slice(40, 62);
    f[2][WALK] = 61;
    f
};
fn apply_a4(s: &mut Sim, idx: usize, enemy: usize) {
    if s.chars[idx].ascension < 4 {
        return;
    }
    let n = s
        .chars
        .iter()
        .filter(|c| matches!(c.element, Element::Cryo | Element::Hydro))
        .count()
        .min(4);
    let shred = [0.0, 0.05, 0.1, 0.15, 0.55][n];
    s.add_enemy_resist_mod(
        enemy,
        "escoffier-a4-shred-cryo",
        Element::Cryo,
        -shred,
        720,
        true,
    );
    s.add_enemy_resist_mod(
        enemy,
        "escoffier-a4-shred-hydro",
        Element::Hydro,
        -shred,
        720,
        true,
    );
}
fn a4(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let Some(e) = s.enemies.iter().position(|e| e.key == cb.target_key) else {
            return;
        };
        apply_a4(s, idx, e);
    }))
}
fn particle(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if cb.target_is_enemy && !s.mod_active(idx, "escoffier-particle-icd") {
            s.add_status(idx, "escoffier-particle-icd", 12, false);
            s.queue_particle("escoffier", 4.0, Element::Cryo, s.chars[idx].particle_delay);
        }
    }))
}
fn c1(s: &mut Sim, idx: usize) {
    if s.chars[idx].cons < 1
        || s.chars[idx].ascension < 4
        || s.chars
            .iter()
            .any(|c| !matches!(c.element, Element::Cryo | Element::Hydro))
    {
        return;
    }
    for i in 0..s.chars.len() {
        let m: AttackFn = Box::new(|_, _, ai, _, _| {
            if ai.element != Element::Cryo {
                return None;
            }
            let mut v = new_stats();
            v[CD] = 0.6;
            Some(v)
        });
        s.add_attack_mod(i, "escoffier-c1", 900, true, m);
    }
}
fn heal_tick(s: &mut Sim, idx: usize, src: i32) {
    if s.ivar(idx, "escoffier-a1-src") != src {
        return;
    }
    let mut scale = 1.3824;
    if s.chars[idx].cons >= 4
        && s.ivar(idx, "escoffier-c4-count") > 0
        && s.rng.float64() <= s.stat(idx, CR)
    {
        s.add_energy(idx, "escoffier-c4", 2.0);
        s.set_var(
            idx,
            "escoffier-c4-count",
            (s.ivar(idx, "escoffier-c4-count") - 1) as f64,
        );
        scale += 1.0;
    }
    let amount = scale * total_atk(s, idx);
    s.heal(idx, s.active, "Rehab Diet", amount, s.stat(idx, HEAL));
}
fn tick(s: &mut Sim, idx: usize, src: i32) {
    if s.ivar(idx, "escoffier-skill-src") != src {
        return;
    }
    let mut ai = AttackInfo::new(idx, "Frosty Parfait", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::ESCOFFIER_SKILL;
    ai.durability = 25.0;
    ai.mult = t::SKILLDOT[char_talent(s, idx, 1)];
    let pat = pat_circle_on_primary(s, None, 1.5);
    s.queue_attack(ai, pat, 0, s.ivar(idx, "escoffier-travel"), vec![a4(idx)]);
}
impl CharacterKit for EscoffierKit {
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        if s.chars[idx].cons >= 2 {
            s.enemy_hit_hooks.push(Rc::new(RefCell::new(
                move |s: &mut Sim, ae: &mut AttackEvent, _| {
                    if ae.info.actor_index == idx
                        || s.active != ae.info.actor_index
                        || !s.mod_active(idx, "escoffier-c2")
                        || s.ivar(idx, "escoffier-c2-count") <= 0
                        || ae.info.element != Element::Cryo
                        || !matches!(
                            ae.info.attack_tag,
                            tag::NORMAL
                                | tag::EXTRA
                                | tag::PLUNGE
                                | tag::ELEMENTAL_ART
                                | tag::ELEMENTAL_ART_HOLD
                                | tag::ELEMENTAL_BURST
                        )
                    {
                        return;
                    }
                    let amt = total_atk(s, idx) * 2.4;
                    s.set_var(
                        idx,
                        "escoffier-c2-count",
                        (s.ivar(idx, "escoffier-c2-count") - 1) as f64,
                    );
                    ae.info.flat_dmg += amt;
                    if s.tracing {
                        ae.info.trace_flat.push(TraceSource::base(
                            "escoffier-c2-on-dmg",
                            "event",
                            amt,
                        ));
                    }
                },
            )));
        }
        Ok(())
    }
    fn on_enemy_hit_event(
        &mut self,
        s: &mut Sim,
        idx: usize,
        attack: &mut AttackEvent,
        enemy: usize,
    ) {
        // The initial hit already uses the reduced resistance of each enemy it hits.
        if attack.info.abil == SKILL_INITIAL {
            apply_a4(s, idx, enemy);
        }
    }
    fn on_team_enemy_hit(
        &mut self,
        s: &mut Sim,
        idx: usize,
        actor: usize,
        ai: &mut AttackInfo,
        _: usize,
    ) {
        if s.chars[idx].cons < 6
            || s.active != actor
            || !matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA | tag::PLUNGE)
            || !s.mod_active(idx, "escoffier-skill")
            || s.ivar(idx, "escoffier-c6-count") <= 0
            || s.mod_active(idx, "escoffier-c6-icd")
        {
            return;
        }
        s.add_status(idx, "escoffier-c6-icd", 30, true);
        let mut extra = AttackInfo::new(
            idx,
            "Special-Grade Frozen Parfait (C6)",
            tag::ELEMENTAL_ART,
            Element::Cryo,
        );
        extra.icd_tag = icd_tag::ELEMENTAL_ART;
        extra.icd_group = icd_group::ESCOFFIER_SKILL;
        extra.durability = 25.0;
        extra.mult = 5.0;
        let pat = pat_circle_on_primary(s, None, 4.0);
        let travel = s.ivar(idx, "escoffier-travel");
        s.queue_attack(extra, pat, 0, travel, vec![a4(idx)]);
        s.set_var(
            idx,
            "escoffier-c6-count",
            (s.ivar(idx, "escoffier-c6-count") - 1) as f64,
        );
    }
    fn condition(&mut self, s: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(String::as_str) {
            Some("c2-count") => Some(Ok(s.var(idx, "escoffier-c2-count"))),
            Some("c4-count") => Some(Ok(s.var(idx, "escoffier-c4-count"))),
            Some("c6-count") => Some(Ok(s.var(idx, "escoffier-c6-count"))),
            _ => None,
        }
    }
    fn action(
        &mut self,
        s: &mut Sim,
        idx: usize,
        a: Action,
        p: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match a {
            Action::Attack => {
                let n = s.chars[idx].normal_counter as usize;
                let hits: &[i32] = match n {
                    0 => &[7],
                    1 => &[16],
                    _ => &[27, 40],
                };
                for (i, &h) in hits.iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = if n == 1 {
                        StrikeType::Spear
                    } else {
                        StrikeType::Slash
                    };
                    ai.durability = 25.0;
                    ai.mult = t::ATTACK[n][i][char_talent(s, idx, 0)];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = 3.6;
                    ai.can_be_defense_halted = true;
                    let off = Some(Point::new(
                        0.0,
                        if n == 0 {
                            0.0
                        } else if n == 1 {
                            0.7
                        } else if i == 0 {
                            0.8
                        } else {
                            0.4
                        },
                    ));
                    let pat = if n == 0 {
                        s.pat_box_on_player(off, 1.6, 3.0)
                    } else {
                        s.pat_circle_on_player(off, if n == 1 { 2.0 } else { 2.5 })
                    };
                    s.queue_char_task(
                        idx,
                        Box::new(move |s| s.queue_attack(ai, pat, 0, 0, Vec::new())),
                        h,
                    );
                }
                let info = normal_attack_info(s, idx, &NORMAL, n, *hits.last().unwrap());
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Charge => {
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = t::CHARGE[char_talent(s, idx, 0)];
                ai.hitlag_halt_frames = 0.1;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let pat = pat_box_player_to_primary(s, Some(Point::new(0.0, -1.2)), 3.3, 3.5);
                s.queue_attack(ai, pat, 20, 20, Vec::new());
                let mut f = init_abil_slice(65);
                f[ATTACK] = 53;
                f[SKILL] = 52;
                f[BURST] = 52;
                f[DASH] = 20;
                f[JUMP] = 20;
                f[SWAP] = 52;
                Ok(ActionInfo::abil(f, 20, AnimState::ChargeAttack))
            }
            Action::Skill => {
                s.set_var(
                    idx,
                    "escoffier-travel",
                    *p.get("travel").unwrap_or(&5) as f64,
                );
                let mut ai = AttackInfo::new(idx, SKILL_INITIAL, tag::ELEMENTAL_ART, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::ESCOFFIER_SKILL;
                ai.durability = 25.0;
                ai.mult = t::SKILLINITAL[char_talent(s, idx, 1)];
                let pos = s.player_pos;
                let pat = AttackPattern::new_circle(pos, 5.0, default_direction(), 360.0);
                s.queue_attack(ai, pat, SKILL_HIT, SKILL_HIT, vec![particle(idx)]);
                let src = s.f;
                s.set_var(idx, "escoffier-skill-src", src as f64);
                for i in 0..SKILL_TICKS {
                    s.add_task(Box::new(move |s| tick(s, idx, src)), skill_tick_frame(i));
                }
                // The C6 window ends at the last launch, independent of projectile travel.
                s.add_status(
                    idx,
                    "escoffier-skill",
                    skill_tick_frame(SKILL_TICKS - 1),
                    false,
                );
                // Take the blade's snapshot just after the initial reaction.
                // It includes Scroll from that hit, but subsequent swaps and
                // party ATK changes do not alter the blade in flight.
                s.add_task(
                    Box::new(move |s| {
                        if s.mod_active(idx, "escoffier-aligned-icd") {
                            return;
                        }
                        s.add_status(idx, "escoffier-aligned-icd", 600, true);
                        let mut ai = AttackInfo::new(
                            idx,
                            "Surging Blade (escoffier)",
                            tag::ELEMENTAL_ART,
                            Element::Cryo,
                        );
                        ai.strike_type = StrikeType::Spear;
                        ai.mult = t::ARKHE[char_talent(s, idx, 1)];
                        let pat = s.pat_circle_on_player(None, 5.0);
                        s.queue_attack(ai, pat, 0, ARKHE_DELAY, vec![a4(idx)]);
                    }),
                    SKILL_HIT,
                );
                s.set_cd_with_delay(idx, Action::Skill, 900, 22);
                c1(s, idx);
                if s.chars[idx].cons >= 2 {
                    s.add_status(idx, "escoffier-c2", 900, true);
                    s.set_var(idx, "escoffier-c2-count", 5.0);
                }
                if s.chars[idx].cons >= 6 {
                    s.set_var(idx, "escoffier-c6-count", 6.0);
                }
                let mut f = init_abil_slice(35);
                f[ATTACK] = 32;
                f[BURST] = 32;
                f[WALK] = 32;
                f[SWAP] = 31;
                Ok(ActionInfo::abil(f, 31, AnimState::Skill))
            }
            Action::Burst => {
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let mut ai = AttackInfo::new(
                            idx,
                            "Scoring Cuts",
                            tag::ELEMENTAL_BURST,
                            Element::Cryo,
                        );
                        ai.durability = 50.0;
                        ai.mult = t::BURST[char_talent(s, idx, 2)];
                        let pat = s.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 7.0);
                        s.queue_attack(ai, pat, 0, 0, vec![a4(idx)]);
                    }),
                    92,
                );
                s.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let l = char_talent(s, idx, 2);
                        let heal = t::BURSTHEALFLAT[l] + t::BURSTHEALPER[l] * total_atk(s, idx);
                        s.heal_party(idx, "Scoring Cuts (Healing)", heal, s.stat(idx, HEAL));
                    }),
                    97,
                );
                if s.chars[idx].ascension >= 1 {
                    let src = s.f;
                    s.set_var(idx, "escoffier-a1-src", src as f64);
                    let count = if s.chars[idx].cons >= 4 {
                        s.set_var(idx, "escoffier-c4-count", 7.0);
                        15
                    } else {
                        9
                    };
                    for i in 0..count {
                        let d = 157 + ((117 * i + 1) / 2);
                        s.queue_char_task(idx, Box::new(move |s| heal_tick(s, idx, src)), d);
                    }
                    s.add_status(
                        idx,
                        "escoffier-a1",
                        157 + ((117 * (count - 1) + 1) / 2),
                        true,
                    );
                }
                s.set_cd(idx, Action::Burst, 900);
                s.consume_energy(idx, 5);
                c1(s, idx);
                let mut f = init_abil_slice(110);
                f[SKILL] = 109;
                f[SWAP] = 108;
                Ok(ActionInfo::abil(f, 108, AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge => {
                if s.airborne != AirborneSource::Xianyun {
                    return Err(format!("{} can only be used while airborne", a.name()));
                }
                let high = a == Action::HighPlunge;
                let l = char_talent(s, idx, 0);
                if *p.get("collision").unwrap_or(&0) > 0 {
                    let mut ai =
                        AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
                    ai.strike_type = StrikeType::Slash;
                    ai.mult = t::COLLISION[l];
                    let pat = s.pat_circle_on_player(None, 1.0);
                    s.queue_attack(ai, pat, 35, 35, Vec::new());
                }
                let mut ai = AttackInfo::new(
                    idx,
                    if high { "High Plunge" } else { "Low Plunge" },
                    tag::PLUNGE,
                    Element::Physical,
                );
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = if high { 150.0 } else { 100.0 };
                ai.durability = 25.0;
                ai.mult = if high {
                    t::HIGHPLUNGE[l]
                } else {
                    t::LOWPLUNGE[l]
                };
                let h = if high { 43 } else { 41 };
                let pat = s
                    .pat_circle_on_player(Some(Point::new(0.0, 1.0)), if high { 5.0 } else { 3.0 });
                s.queue_attack(ai, pat, h, h, Vec::new());
                let mut f = init_abil_slice(if high { 77 } else { 76 });
                f[ATTACK] = if high { 60 } else { 59 };
                f[SKILL] = if high { 61 } else { 58 };
                f[BURST] = if high { 60 } else { 58 };
                if high {
                    f[JUMP] = 76;
                    f[WALK] = 76;
                } else {
                    f[DASH] = 75;
                    f[WALK] = 74;
                }
                f[SWAP] = if high { 63 } else { 61 };
                let q = f[DASH];
                Ok(ActionInfo::abil(f, q, AnimState::PlungeAttack))
            }
            Action::Dash => Ok(s.default_dash(idx, p)),
            Action::Jump => Ok(s.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
