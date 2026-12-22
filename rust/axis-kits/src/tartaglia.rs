use crate::kit::*;
use axis_data::talents::tartaglia as t;

const MELEE: &str = "tartagliamelee";
const RIPTIDE: &str = "riptide";
const SLASH_ICD: &str = "riptide-slash-icd";
const FLASH_ICD: &str = "riptide-flash-icd";
const HITMARKS: [i32; 6] = [17, 8, 15, 19, 11, 14];
static FRAMES: [[i32; FRAMES_LEN]; 6] = [
    normal_frames(17, 26, []),
    normal_frames(8, 27, []),
    normal_frames(15, 33, []),
    normal_frames(19, 32, []),
    normal_frames(11, 33, []),
    normal_frames(14, 66, []),
];
/// `(hitmark, hitlag, radius, offset)` of each melee hit.
const MELEE_HITS: [&[(i32, f64, f64, f64)]; 6] = [
    &[(8, 0.03, 1.8, 0.8)],
    &[(6, 0.03, 1.8, 0.8)],
    &[(16, 0.06, 2.0, 0.6)],
    &[(7, 0.06, 2.0, 0.9)],
    &[(7, 0.06, 2.2, 0.6)],
    &[(4, 0.03, 2.0, 0.3), (20, 0.12, 2.2, 1.5)],
];
const MELEE_ANGLES: [f64; 6] = [300.0, 270.0, 300.0, 300.0, 360.0, 360.0];
static MELEE_FRAMES: [[i32; FRAMES_LEN]; 6] = [
    normal_frames(8, 23, [(ATTACK, 10), (CHARGE, 23)]),
    normal_frames(6, 23, [(ATTACK, 11), (CHARGE, 23)]),
    normal_frames(16, 37, [(ATTACK, 32), (CHARGE, 37)]),
    normal_frames(7, 37, [(ATTACK, 33), (CHARGE, 37)]),
    normal_frames(7, 23, [(ATTACK, 22), (CHARGE, 23)]),
    normal_frames(20, 65, [(ATTACK, 65)]),
];

#[derive(Clone, Default)]
pub struct TartagliaKit {
    /// When he entered melee stance.
    cast: Var,
    c4_src: Var,
    /// C6: the next stance change resets the skill.
    burst_used: Var<bool>,
}

fn particle(i: usize) -> AttackCallback {
    particles(i, "tartaglia", Element::Hydro, "tartaglia-particle-icd", 180, true, 1.0)
}

fn flash(s: &mut Sim, i: usize, e: usize) {
    let mut ai = attack_info(i, "Riptide Flash", tag::NORMAL, Element::Hydro, t::RTFLASH[char_talent(s, i, 0)]);
    ai.icd_tag = icd_tag::TARTAGLIA_RIPTIDE_FLASH;
    ai.strike_type = StrikeType::Slash;
    for _ in 0..3 {
        let ap = s.pat_circle_on_enemy(e, 3.0);
        s.queue_attack(ai.clone(), ap, 1, 1, vec![particle(i)]);
    }
}

fn slash(s: &mut Sim, i: usize, e: usize) {
    let mut ai = attack_info(i, "Riptide Slash", tag::ELEMENTAL_ART, Element::Hydro, t::RTSLASH[char_talent(s, i, 1)]);
    ai.icd_tag = icd_tag::NONE;
    ai.strike_type = StrikeType::Slash;
    let ap = s.pat_circle_on_enemy(e, 3.0);
    s.queue_attack(ai, ap, 1, 1, vec![particle(i)]);
}

/// Start `key` on an enemy with Riptide unless it is still running.
fn riptide_ready(s: &mut Sim, e: usize, key: &str, dur: i32) -> bool {
    let ready = s.enemy_status_active(e, RIPTIDE) && !s.enemy_status_active(e, key);
    if ready {
        s.add_enemy_status(e, key, dur, true);
    }
    ready
}

fn slash_cb(i: usize) -> AttackCallback {
    on_land(move |s, e, _| {
        if on(s, i, MELEE) && riptide_ready(s, e, SLASH_ICD, 90) {
            slash(s, i, e);
        }
    })
}

fn c4_tick(s: &mut Sim, i: usize, e: usize, src: i32, c4: Var) {
    if c4.get() != src || !s.enemy_status_active(e, RIPTIDE) {
        return;
    }
    if on(s, i, MELEE) {
        slash(s, i, e);
    } else {
        flash(s, i, e);
    }
    s.queue_enemy_task(e, Box::new(move |s| c4_tick(s, i, e, src, c4)), 234);
}

fn riptide(s: &mut Sim, i: usize, e: usize, c4: &Var) {
    if s.chars[i].cons >= 4 && !s.enemy_status_active(e, RIPTIDE) {
        let (src, c4) = (s.f, c4.clone());
        c4.set(src);
        s.queue_enemy_task(e, Box::new(move |s| c4_tick(s, i, e, src, c4)), 234);
    }
    let dur = if s.chars[i].ascension >= 1 { 1080 } else { 600 };
    s.add_enemy_status(e, RIPTIDE, dur, true);
}

impl TartagliaKit {
    /// A melee hit: a crit applies Riptide (A4), which the same hit can already trigger.
    fn melee_cbs(&self, s: &Sim, i: usize) -> Vec<AttackCallback> {
        let mut cbs = Vec::new();
        if s.chars[i].ascension >= 4 {
            let c4 = self.c4_src.clone();
            cbs.push(on_crit(move |s, e| riptide(s, i, e, &c4)));
        }
        cbs.push(slash_cb(i));
        cbs
    }

    fn exit_melee(&self, s: &mut Sim, i: usize, delay: i32) {
        let mut cd = match s.f - self.cast.get() {
            ..=119 => 420,
            120..=239 => 480,
            240..=299 => 540,
            stay @ 300..=479 => 300 + stay,
            stay @ 480..=1799 => 360 + stay,
            _ => 2700,
        };
        if s.chars[i].cons >= 1 {
            cd = (cd as f64 * 0.8) as i32;
        }
        if self.burst_used.replace(false) {
            s.reset_action_cooldown(i, Action::Skill);
        } else {
            s.set_cd_with_delay(i, Action::Skill, cd, delay);
        }
        s.delete_mod(i, MELEE);
    }

    fn melee_attack(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let n = s.chars[i].normal_counter as usize;
        let mut last = 0;
        for (hit, &(hitmark, halt, radius, y)) in MELEE_HITS[n].iter().enumerate() {
            let mult = t::ATTACKE[n][hit][char_talent(s, i, 1)];
            let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Hydro, mult);
            ai.strike_type = StrikeType::Slash;
            hitlag(&mut ai, halt, 0.01, true);
            let off = Some(Point::new(0.0, y));
            let ap = if n == 5 && hit == 0 {
                ai.strike_type = StrikeType::Spear;
                s.pat_box_on_player(off, radius, 3.2)
            } else {
                s.pat_circle_fan_on_player(off, radius, MELEE_ANGLES[n])
            };
            let cbs = self.melee_cbs(s, i);
            later(s, i, hitmark, move |s| s.queue_attack(ai, ap, 0, 0, cbs));
            last = hitmark;
        }
        let info = normal_attack_info(s, i, &MELEE_FRAMES, n, last);
        advance_normal(s, i);
        info
    }

    fn skill(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let from = match s.anim_state {
            AnimState::Walk => 1,
            AnimState::Dash => 2,
            _ => 0,
        };
        let frames = if on(s, i, MELEE) {
            self.exit_melee(s, i, if from == 0 { 11 } else { 0 });
            s.chars[i].normal_counter = 0;
            [
                abil_frames(18, [(ATTACK, 17), (DASH, 17), (JUMP, 17), (SWAP, 16)]),
                abil_frames(24, [(ATTACK, 5), (BURST, 5), (DASH, 6), (JUMP, 3)]),
                abil_frames(23, [(ATTACK, 13), (BURST, 16), (DASH, 22), (JUMP, 3)]),
            ][from]
        } else {
            let src = s.f;
            self.cast.set(src);
            st(s, i, MELEE, 1800);
            let mut ai = attack_info(i, "Foul Legacy: Raging Tide", tag::ELEMENTAL_ART, Element::Hydro, t::SKILL[char_talent(s, i, 1)]);
            ai.icd_tag = icd_tag::NONE;
            ai.strike_type = StrikeType::Blunt;
            ai.poise_dmg = 51.75;
            ai.durability = 50.0;
            let hitmark = if from == 0 { 16 } else { 3 };
            let ap = s.pat_circle_on_player(None, 3.0);
            s.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
            let kit = self.clone();
            later(s, i, 1800, move |s| {
                if src == kit.cast.get() && on(s, i, MELEE) {
                    kit.exit_melee(s, i, 0);
                    s.chars[i].normal_counter = 0;
                }
            });
            s.set_cd_with_delay(i, Action::Skill, 60, if from == 0 { 14 } else { 0 });
            [
                abil_frames(39, [(ATTACK, 19), (BURST, 19), (DASH, 19), (JUMP, 21)]),
                abil_frames(24, [(ATTACK, 5), (BURST, 4), (DASH, 5), (JUMP, 4)]),
                abil_frames(24, [(ATTACK, 17), (BURST, 17), (DASH, 22), (JUMP, 3)]),
            ][from]
        };
        let first = *frames.iter().min().unwrap();
        ActionInfo::abil(frames, first, AnimState::Skill)
    }

    fn burst(&self, s: &mut Sim, i: usize) -> ActionInfo {
        let lvl = char_talent(s, i, 2);
        let melee = on(s, i, MELEE);
        let (abil, mult, strike) = if melee {
            ("Melee Stance: Light of Obliteration", t::MELEEBURST[lvl], StrikeType::Slash)
        } else {
            ("Ranged Stance: Flash of Havoc", t::BURST[lvl], StrikeType::Pierce)
        };
        let mut ai = attack_info(i, abil, tag::ELEMENTAL_BURST, Element::Hydro, mult);
        ai.icd_tag = icd_tag::NONE;
        ai.strike_type = strike;
        ai.durability = 50.0;
        if melee {
            if s.chars[i].cons >= 6 {
                self.burst_used.set(true);
            }
            let blast = on_land(move |s, e, _| {
                // Shares its cooldown with the slash, but does not start it.
                if !s.enemy_status_active(e, RIPTIDE) || s.enemy_status_active(e, SLASH_ICD) {
                    return;
                }
                let mult = t::RTBLAST[char_talent(s, i, 2)];
                let mut ai = attack_info(i, "Riptide Blast", tag::ELEMENTAL_BURST, Element::Hydro, mult);
                ai.icd_tag = icd_tag::NONE;
                ai.durability = 50.0;
                let ap = s.pat_circle_on_enemy(e, 5.0);
                s.queue_attack(ai, ap, 1, 1, Vec::new());
                s.delete_enemy_mod(e, RIPTIDE);
            });
            let ap = s.pat_circle_on_player(None, 8.0);
            s.queue_attack(ai, ap, 69, 69, vec![blast]);
            s.consume_energy(i, 71);
            s.set_cd_with_delay(i, Action::Burst, 900, 66);
            ActionInfo::abil(abil_frames(103, [(ATTACK, 102), (SKILL, 102), (JUMP, 102), (SWAP, 101)]), 101, AnimState::Burst)
        } else {
            core_later(s, 4, move |s| energy(s, i, "tartaglia-ranged-burst-refund", 20.0));
            let c4 = self.c4_src.clone();
            let ap = pat_circle_on_primary(s, None, 6.0);
            s.queue_attack(ai, ap, 70, 70, vec![on_land(move |s, e, _| riptide(s, i, e, &c4))]);
            s.consume_energy(i, 3);
            s.set_cd_with_delay(i, Action::Burst, 900, 0);
            ActionInfo::abil(abil_frames(55, [(ATTACK, 54), (DASH, 54), (JUMP, 54), (SWAP, 53)]), 53, AnimState::Burst)
        }
    }
}

impl CharacterKit for TartagliaKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let kit = self.clone();
        on_swap(s, "tartaglia-exit", move |s, _, _| {
            if on(s, i, MELEE) {
                // The button may not be lit yet after the cast: clear that cooldown first.
                s.reset_action_cooldown(i, Action::Skill);
                kit.exit_melee(s, i, 0);
            }
        });
        on_enemy_death(s, "tartaglia-on-enemy-death", move |s, e| {
            if !s.enemy_status_active(e, RIPTIDE) {
                return;
            }
            core_later(s, 5, move |s| {
                let mut ai = attack_info(i, "Riptide Burst", tag::NORMAL, Element::Hydro, t::RTBURST[char_talent(s, i, 0)]);
                ai.icd_tag = icd_tag::NONE;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 50.0;
                let ap = s.pat_circle_on_enemy(e, 5.0);
                s.queue_attack(ai, ap, 0, 0, Vec::new());
            });
            if s.chars[i].cons >= 2 {
                energy(s, i, "tartaglia-c2", 4.0);
            }
        });
        // Master of Weaponry: the party's normal attack talents gain a level.
        for c in all(s) {
            s.chars[c].talent_add[0] = 1;
        }
        Ok(())
    }

    fn action_stam(&self, _: &Sim, _: usize, action: Action, _: &Params) -> Option<f64> {
        (action == Action::Charge).then_some(20.0)
    }

    fn next_queue_item_is_valid(&self, s: &Sim, _: usize, action: Action) -> Option<Result<(), String>> {
        (action == Action::Charge && s.last_action.kind != Action::Attack).then(|| Err(NEEDS_ATTACK.into()))
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        Ok(match action {
            Action::Attack if on(s, i, MELEE) => self.melee_attack(s, i),
            Action::Attack => {
                let mults: Vec<&[f64]> = t::ATTACK.iter().map(|m| &m[..]).collect();
                bow_normal(s, i, p, &mults, &HITMARKS, &FRAMES)
            }
            Action::Charge => {
                if !on(s, i, MELEE) {
                    return Err("charge called when not in melee stance".into());
                }
                for (n, hitmark) in [14, 27].into_iter().enumerate() {
                    let mult = t::ECHARGE[n][char_talent(s, i, 1)];
                    let mut ai = attack_info(i, format!("Charged Attack {n}"), tag::EXTRA, Element::Hydro, mult);
                    ai.strike_type = StrikeType::Slash;
                    ai.hit_weak_point = arg(p, "hitWeakPoint", 0) != 0;
                    let ap = s.pat_circle_on_player(None, 2.2);
                    let cbs = self.melee_cbs(s, i);
                    s.queue_attack(ai, ap, hitmark, hitmark, cbs);
                }
                let frames = abil_frames(55, [(SKILL, 29), (BURST, 29), (DASH, 14), (JUMP, 15), (SWAP, 52)]);
                ActionInfo::abil(frames, 14, AnimState::ChargeAttack)
            }
            Action::Aim => {
                if on(s, i, MELEE) {
                    return Err("aim called when not in ranged stance".into());
                }
                let mut aim = Aim::new(s, i, p, Element::Hydro, [&t::AIM, &t::FULLAIM], &[(15, 23), (86, 94)])?;
                let charged = aim.hold > 0;
                // Flash comes before Riptide is applied: one charged shot does not trigger its own.
                if charged {
                    aim.cbs.push(on_land(move |s, e, _| {
                        if riptide_ready(s, e, FLASH_ICD, 42) {
                            flash(s, i, e);
                        }
                    }));
                }
                let c4 = self.c4_src.clone();
                aim.cbs.push(on_land(move |s, e, _| {
                    if charged || on(s, i, MELEE) {
                        riptide(s, i, e, &c4);
                    }
                }));
                aim.cbs.push(slash_cb(i));
                aim.shoot(s, p)
            }
            Action::Skill => self.skill(s, i),
            Action::Burst => self.burst(s, i),
            Action::Dash => {
                s.default_dash(i, p);
                ActionInfo::abil(abil_frames(19, [(SKILL, 3)]), 3, AnimState::Dash)
            }
            Action::Walk => {
                let f = arg(p, "f", 1);
                let mut frames = abil_frames(f, [(SKILL, f.max(4))]);
                frames[INVALID] = f.max(4);
                for v in frames.iter_mut() {
                    *v = (*v).max(1);
                }
                ActionInfo::abil(frames, f, AnimState::Walk)
            }
            other => return make_ability(other),
        })
    }
}
