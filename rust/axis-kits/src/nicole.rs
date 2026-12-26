use crate::kit::*;
use axis_data::talents::nicole as t;

const A1: &str = "guidance-of-theosis";
const BUFF: &str = "grace-of-kenosis";
const BURST_KEY: &str = "silent-contemplation";
const C2: &str = "nicole-c2";
const C4: &str = "nicole-c4";
const SKILL_DUR: i32 = 1200;
const PROJECTION_DELAY: i32 = 30;
const HITMARKS: [i32; 3] = [10, 8, 38];
static FRAMES: [[i32; FRAMES_LEN]; 3] = [
    normal_frames(10, 26, [(ATTACK, 18), (CHARGE, 19)]),
    normal_frames(8, 34, [(ATTACK, 22), (CHARGE, 17)]),
    normal_frames(38, 67, [(ATTACK, 52), (CHARGE, 52)]),
];

#[derive(Default)]
pub struct NicoleKit {
    projections: Var,
}

/// Hexerei: her projections also scale on her ATK for other Hexerei characters.
fn projection_bonus(s: &Sim, i: usize, c: usize) -> f64 {
    if s.chars[i].is_hexerei && s.get_hexerei_count() >= 2 && s.chars[c].is_hexerei {
        total_atk(s, i) * 3.0
    } else {
        0.0
    }
}

/// An attack of Nicole's that counts as `c`'s, in their element.
fn projection(s: &mut Sim, i: usize, c: usize, abil: &str, mult: f64, ap: AttackPattern) {
    let ele = s.chars[c].element;
    let mut ai = attack_info(c, abil, tag::NONE, ele, mult);
    ai.durability = 0.0;
    ai.flat_dmg = projection_bonus(s, i, c);
    s.queue_attack(ai, ap, 0, 0, Vec::new());
}

/// Where the burst's projection of the on-field character strikes.
fn projection_area(s: &Sim, c: usize, e: usize) -> AttackPattern {
    let at = |x: f64, y: f64| calc_offset_point(s.enemies[e].pos, Point::new(x, y), default_direction());
    let (x, y) = (-1.5, 2.5);
    match s.chars[c].key.as_str() {
        "albedo" => AttackPattern::new_box(at(x, y), 3.0, 8.0, default_direction()),
        "razor" | "sucrose" => pat_circle_on_pos(at(x, y), 4.5),
        "klee" => {
            let d = (x * x + y * y).sqrt();
            let (nx, ny) = (x / d, y / d);
            pat_circle_on_pos(at(x - nx * 1.5 - ny * 0.5, y - ny * 1.5 + nx * 0.5), 4.5)
        }
        _ => pat_circle_on_pos(at(-2.5, 2.5), 4.5),
    }
}

fn c2_tick(s: &mut Sim, i: usize, c: usize, src: i32) {
    if !on(s, c, A1) || s.chars[c].tags.get(C2) != Some(&src) {
        return;
    }
    let ele = s.chars[c].element;
    let area = s.pat_circle_on_player(None, 10.0);
    for e in s.enemies_within_area(&area) {
        s.add_enemy_resist_mod(e, &format!("nicole-c2-{}", ele.name()), ele, -0.25, 60, true);
    }
    core_later(s, 18, move |s| c2_tick(s, i, c, src));
}

/// Upgrade `c`'s skill buff for up to `dur` frames, or for as long as the buff lasts.
fn upgrade(s: &mut Sim, i: usize, c: usize, dur: Option<i32>) {
    let left = s.mod_duration(c, BUFF);
    let dur = dur.map_or(left, |d| d.min(left));
    if dur == 0 {
        return;
    }
    s.add_stat_mod(c, A1, dur, false, ATK, false, Box::new(|_, _| Some(sv(&[(ATK, 300.0)]))), None);
    let cons = s.chars[i].cons;
    if cons >= 2 && on(s, c, A1) {
        let src = s.f;
        s.chars[c].tags.insert(C2.into(), src);
        c2_tick(s, i, c, src);
    }
    if cons >= 4 && icd(s, c, "nicole-c4-icd", 960) {
        st(s, c, C4, SKILL_DUR);
        s.chars[c].tags.insert(C4.into(), 8);
    }
    if cons >= 6 && c == i {
        for other in all(s).filter(|&o| o != i) {
            upgrade(s, i, other, None);
        }
    }
}

impl NicoleKit {
    fn passives(&self, s: &mut Sim, i: usize) {
        let (asc, cons) = (s.chars[i].ascension, s.chars[i].cons);
        if asc >= 1 {
            let src = var(0);
            on_swap(s, "nicole-a1", move |s, prev, next| {
                if prev != i && cons < 6 {
                    s.delete_mod(prev, A1);
                }
                let now = s.f;
                src.set(now);
                if next == i {
                    return;
                }
                let src = src.clone();
                let delay = if s.chars[next].is_hexerei { 0 } else { 180 };
                later(s, i, delay, move |s| {
                    if src.get() == now {
                        upgrade(s, i, next, None);
                    }
                });
            });
        }
        if asc >= 4 {
            let proc_seq = var(0);
            s.subscribe_enemy_hit("nicole-a4", move |s, _, ae| {
                if ae.info.actor_index != s.active || !SEVEN.contains(&ae.info.element) {
                    return;
                }
                if proc_seq.get() != 0 && ae.attack_sequence == proc_seq.get() {
                    ae.snapshot.stats[ATK] += 300.0;
                    return;
                }
                let had_a1 = on(s, i, A1);
                upgrade(s, i, i, (cons < 6).then_some(480));
                if !had_a1 && on(s, i, A1) {
                    proc_seq.set(ae.attack_sequence);
                    ae.snapshot.stats[ATK] += 300.0;
                }
            });
        }
        if cons >= 1 {
            s.subscribe_enemy_hit("nicole-c1", move |s, e, ae| {
                let c = ae.info.actor_index;
                if c == s.active && icd(s, i, "nicole-c1-icd", 360) {
                    core_later(s, PROJECTION_DELAY, move |s| {
                        let ap = s.pat_circle_on_enemy(e, 4.5);
                        projection(s, i, c, "Arcane Projection: Unity", 6.0, ap);
                    });
                }
            });
        }
        if cons >= 4 {
            s.subscribe_enemy_hit("nicole-c4-hook", move |s, _, ae| {
                if !BOOSTED.contains(&ae.info.attack_tag) {
                    return;
                }
                let c = ae.info.actor_index;
                let left = s.chars[c].tags.get(C4).copied().unwrap_or(0);
                if on(s, c, C4) && left > 0 {
                    s.chars[c].tags.insert(C4.into(), left - 1);
                    ae.info.flat_dmg += 0.7 * total_atk(s, i);
                }
            });
        }
        if cons >= 6 {
            s.subscribe_enemy_hit("nicole-c6-hook", move |s, _, ae| {
                if on(s, ae.info.actor_index, A1) {
                    ae.info.ignore_def_percent += 0.4;
                }
            });
        }
    }

    fn attack(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let n = s.chars[i].normal_counter as usize;
        let windup = match s.anim_state {
            AnimState::NormalAttack if n == 0 => 7,
            AnimState::ChargeAttack => 3,
            _ => 0,
        };
        let ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Pyro, t::ATTACK[n][char_talent(s, i, 0)]);
        let ap = match n {
            0 => pat_box_on_primary(s, Some(Point::new(0.0, -1.0)), 4.0, 2.0),
            _ => pat_circle_on_primary(s, None, [0.0, 2.0, 2.5][n]),
        };
        let hitmark = HITMARKS[n] + windup;
        s.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
        let mut info = normal_attack_info(s, i, &FRAMES, n, hitmark);
        info.frames = Frames::NormalWindup { table: &FRAMES, row: n, atk_spd: s.stat(i, ATK_SPD), windup };
        info.animation_length += windup;
        advance_normal(s, i);
        info
    }

    fn skill(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let mut ai = attack_info(i, "Revelation: Uncreated Light", tag::ELEMENTAL_ART, Element::Pyro, t::SKILL[char_talent(s, i, 1)]);
        ai.icd_tag = icd_tag::NONE;
        let ap = s.pat_circle_on_player(None, 5.0);
        let cb = particles(i, "nicole", Element::Pyro, "nicole-particle-icd", 30, true, 5.0);
        s.queue_attack(ai, ap, 9, 9, vec![cb]);
        // Her own buffs do not feed the new one.
        for key in [BUFF, A1, C2] {
            for c in all(s) {
                s.delete_mod(c, key);
            }
        }
        later(s, i, 8, move |s| {
            let lvl = char_talent(s, i, 1);
            let buff = (total_atk_non_extra(s, i) * t::SKILLBUFFRATIO[lvl]).min(t::SKILLBUFFMAX[lvl]);
            for c in all(s) {
                s.add_stat_mod(c, BUFF, SKILL_DUR, false, ATK, true, Box::new(move |_, _| Some(sv(&[(ATK, buff)]))), None);
                if s.chars[i].cons >= 2 {
                    s.add_stat_mod(c, C2, SKILL_DUR, false, ATK, false, Box::new(|_, _| Some(sv(&[(ATK, 300.0)]))), None);
                }
            }
        });
        later(s, i, 19, move |s| {
            let lvl = char_talent(s, i, 1);
            let hp = t::SKILLSHIELDATK[lvl] * total_atk(s, i) + t::SKILLSHIELDFLAT[lvl];
            s.add_shield(i, shield_type::NICOLE_SKILL, "Shield of Blazing Light (Shield)", -1, hp, SKILL_DUR, Element::Pyro);
        });
        s.set_cd(i, Action::Skill, 960);
        let frames = abil_frames(42, [(ATTACK, 40), (CHARGE, 40), (SKILL, 33), (BURST, 32), (DASH, 34), (JUMP, 32), (SWAP, 31)]);
        ActionInfo::abil(frames, 31, AnimState::Skill)
    }

    fn burst(&self, s: &mut Sim, i: usize) -> ActionInfo {
        s.delete_mod(i, BURST_KEY);
        let mult = t::BURSTINITIAL[char_talent(s, i, 2)];
        let mut ai = attack_info(i, "Revelation: Ladder of Divine Ascent", tag::ELEMENTAL_BURST, Element::Pyro, mult);
        ai.icd_tag = icd_tag::NONE;
        s.consume_energy(i, 12);
        s.set_cd(i, Action::Burst, 900);
        let ap = pat_circle_on_primary(s, None, 6.5);
        s.queue_attack(ai, ap, 108, 108, Vec::new());
        let projections = self.projections.clone();
        later(s, i, 109, move |s| {
            projections.set(0);
            st(s, i, BURST_KEY, 1200);
        });
        let frames = abil_frames(128, [(ATTACK, 117), (CHARGE, 120), (SKILL, 116), (DASH, 118), (JUMP, 117), (SWAP, 113)]);
        ActionInfo::abil(frames, 113, AnimState::Burst)
    }
}

const SEVEN: [Element; 7] =
    [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo, Element::Anemo, Element::Geo, Element::Dendro];
const BOOSTED: [i32; 6] =
    [tag::ELEMENTAL_BURST, tag::ELEMENTAL_ART, tag::ELEMENTAL_ART_HOLD, tag::NORMAL, tag::EXTRA, tag::PLUNGE];

impl CharacterKit for NicoleKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let projections = self.projections.clone();
        s.subscribe_enemy_hit("nicole-burst-hook", move |s, e, ae| {
            let c = ae.info.actor_index;
            if c != s.active || projections.get() >= 4 || !on(s, i, BURST_KEY) {
                return;
            }
            if !icd(s, i, "nicole-burst-projection-icd", 180) {
                return;
            }
            projections.set(projections.get() + 1);
            core_later(s, PROJECTION_DELAY, move |s| {
                let ap = projection_area(s, c, e);
                let mult = t::BURSTPROJECTION[char_talent(s, i, 2)];
                projection(s, i, c, "Arcane Projection", mult, ap);
            });
        });
        self.passives(s, i);
        Ok(())
    }

    fn condition(&mut self, s: &Sim, i: usize, fields: &[String]) -> Option<Result<f64, String>> {
        (fields.first()? == "projections").then(|| Ok(if on(s, i, BURST_KEY) { self.projections.get() as f64 } else { 0.0 }))
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, _: &Params) -> Acted {
        Ok(match action {
            Action::Attack => self.attack(s, i),
            Action::Charge => {
                const HITMARK: i32 = 66;
                let windup = if s.anim_state == AnimState::Idle { 2 } else { 0 };
                core_later(s, HITMARK, move |s| {
                    let mut ai = attack_info(i, "Charge", tag::EXTRA, Element::Pyro, t::CHARGE[char_talent(s, i, 0)]);
                    ai.icd_tag = icd_tag::NONE;
                    let ap = s.pat_circle_player_to_primary(3.0);
                    s.queue_attack(ai, ap, 0, 0, Vec::new());
                });
                let frames = abil_frames(99, [(SKILL, HITMARK), (BURST, HITMARK), (DASH, HITMARK), (JUMP, HITMARK), (SWAP, HITMARK)]);
                ActionInfo::abil(frames.map(|f| f - windup), HITMARK - windup, AnimState::ChargeAttack)
            }
            Action::Skill => self.skill(s, i),
            Action::Burst => self.burst(s, i),
            other => return make_ability(other),
        })
    }
}
