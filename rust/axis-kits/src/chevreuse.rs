use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::chevreuse as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub struct ChevreuseKit;
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut f = [[0; FRAMES_LEN]; 4];
    f[0] = init_normal_cancel_slice(11, 33);
    f[0][ATTACK] = 23;
    f[0][CHARGE] = 27;
    f[1] = init_normal_cancel_slice(12, 33);
    f[1][ATTACK] = 26;
    f[1][CHARGE] = 28;
    f[2] = init_normal_cancel_slice(25, 46);
    f[2][ATTACK] = 33;
    f[2][CHARGE] = 36;
    f[3] = init_normal_cancel_slice(33, 67);
    f[3][ATTACK] = 64;
    f
};
fn c6_buff(sim: &mut Sim, idx: usize, target: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    let key = format!("chev-c6-{target}");
    let n = sim.ivar(idx, &key) % 3 + 1;
    sim.set_var(idx, &key, n as f64);
    let stat: StatFn = Box::new(|_, _| {
        let mut s = new_stats();
        s[PYRO_P] = 0.2;
        s[ELECTRO_P] = 0.2;
        Some(s)
    });
    sim.add_stat_mod(
        target,
        &format!("chev-c6-{n}-stack"),
        480,
        true,
        NO_STAT,
        false,
        stat,
        None,
    )
}
fn heal_tick(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, "chev-skill-heal") {
        return;
    }
    let level = char_talent(sim, idx, 1);
    let amount = t::SKILLHPREGEN[level] * sim.char_max_hp(idx) + t::SKILLHPFLAT[level];
    let active = sim.active;
    sim.heal(
        idx,
        active,
        "Short-Range Rapid Interdiction Fire Healing",
        amount,
        sim.stat(idx, HEAL),
    );
    c6_buff(sim, idx, active);
    sim.add_task(Box::new(move |sim| heal_tick(sim, idx)), 120)
}
fn start_heal(sim: &mut Sim, idx: usize) {
    if sim.mod_active(idx, "chev-skill-heal") {
        sim.add_status(idx, "chev-skill-heal", 721, false);
        return;
    }
    sim.add_status(idx, "chev-skill-heal", 721, false);
    sim.add_task(Box::new(move |sim| heal_tick(sim, idx)), 120);
    if sim.ivar(idx, "chev-c6-queued") != 0 {
        return;
    }
    sim.set_var(idx, "chev-c6-queued", 1.0);
    sim.add_task(
        Box::new(move |sim| {
            if sim.chars[idx].cons < 6 {
                return;
            }
            sim.set_var(idx, "chev-c6-queued", 0.0);
            for target in 0..sim.chars.len() {
                c6_buff(sim, idx, target)
            }
            let amount = 0.1 * sim.char_max_hp(idx);
            let bonus = sim.stat(idx, HEAL);
            for target in 0..sim.chars.len() {
                sim.heal(idx, target, "In Pursuit of Ending Evil (C6)", amount, bonus)
            }
        }),
        720,
    )
}
fn skill_cb(idx: usize, holding: bool, arkhe_delay: i32) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        let Some(e) = sim.enemies.iter().position(|en| en.key == cb.target_key) else {
            return;
        };
        if cb.target_is_enemy && !sim.mod_active(idx, "chev-particle-icd") {
            sim.add_status(idx, "chev-particle-icd", 600, false);
            sim.queue_particle(
                "chevreuse",
                4.0,
                Element::Pyro,
                sim.chars[idx].particle_delay,
            )
        }
        if holding && sim.chars[idx].cons >= 2 && !sim.mod_active(idx, "chev-c2-icd") {
            sim.add_status(idx, "chev-c2-icd", 600, true);
            let pos = sim.enemies[e].pos;
            let dir = sim.player_dir;
            for offset in [-1.5, 1.5] {
                let d = (60.0 * (0.6 + sim.rng.float64() * 0.4)) as i32;
                let p = calc_offset_point(pos, Point::new(offset, 0.0), dir);
                let mut ai = AttackInfo::new(
                    idx,
                    "Sniper Induced Explosion (C2)",
                    tag::ELEMENTAL_ART,
                    Element::Pyro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 25.0;
                ai.durability = 25.0;
                ai.mult = 1.2;
                sim.queue_attack(
                    ai,
                    AttackPattern::new_circle(p, 3.0, default_direction(), 360.0),
                    d,
                    d,
                    Vec::new(),
                )
            }
        }
        if !sim.mod_active(idx, "chev-arkhe-icd") {
            sim.add_status(idx, "chev-arkhe-icd", 600, true);
            let mut ai = AttackInfo::new(
                idx,
                "Surging Blade (chevreuse)",
                tag::ELEMENTAL_ART,
                Element::Pyro,
            );
            ai.mult = t::ARKHE[char_talent(sim, idx, 1)];
            let pat = sim.pat_circle_on_enemy(e, 2.0);
            sim.queue_attack(ai, pat, arkhe_delay, arkhe_delay, Vec::new())
        }
    }))
}
impl CharacterKit for ChevreuseKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let has_pyro = sim.chars.iter().any(|c| c.element == Element::Pyro);
        let has_electro = sim.chars.iter().any(|c| c.element == Element::Electro);
        let only = sim.chars[idx].ascension >= 1
            && has_pyro
            && has_electro
            && sim
                .chars
                .iter()
                .all(|c| matches!(c.element, Element::Pyro | Element::Electro));
        sim.subscribe(EV_OVERLOAD, "chev-overcharged-ball", move |sim, ev| {
            if let Event::Overload { actor, .. } = ev {
                sim.set_var(idx, "chev-ball", 1.0);
                if sim.chars[idx].cons >= 1
                    && only
                    && *actor != idx
                    && *actor == sim.active
                    && !sim.mod_active(idx, "chev-c1-icd")
                {
                    sim.add_status(idx, "chev-c1-icd", 600, true);
                    sim.add_energy(*actor, "chev-c1", 6.0)
                }
            }
        });
        if sim.chars[idx].ascension >= 1 && only {
            sim.subscribe(EV_ENEMY_DAMAGE, "chev-a1", move |sim, ev| {
                if let Event::EnemyDamage {
                    enemy, attack_tag, ..
                } = ev
                {
                    if *attack_tag == tag::OVERLOAD_DAMAGE {
                        sim.add_enemy_resist_mod(
                            *enemy,
                            "chev-a1-pyro",
                            Element::Pyro,
                            -0.4,
                            360,
                            true,
                        );
                        sim.add_enemy_resist_mod(
                            *enemy,
                            "chev-a1-electro",
                            Element::Electro,
                            -0.4,
                            360,
                            true,
                        )
                    }
                }
            });
        }
        Ok(())
    }
    fn condition(
        &mut self,
        sim: &Sim,
        idx: usize,
        fields: &[String],
    ) -> Option<Result<f64, String>> {
        if fields.first().map(|s| s.as_str()) == Some("overcharged-ball") {
            Some(Ok(sim.var(idx, "chev-ball")))
        } else {
            None
        }
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let hm: &[i32] = match n {
                    0 => &[11],
                    1 => &[12],
                    2 => &[15, 25],
                    _ => &[33],
                };
                let talent = char_talent(sim, idx, 0);
                for (i, &hit) in hm.iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = if n == 3 {
                        StrikeType::Spear
                    } else {
                        StrikeType::Slash
                    };
                    ai.durability = 25.0;
                    ai.mult = t::ATTACK[n][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = if n == 2 && i == 0 {
                        0.0
                    } else if n == 3 {
                        6.0
                    } else {
                        3.6
                    };
                    ai.can_be_defense_halted = !(n == 2 && i == 0);
                    let pat = if n == 1 || (n == 2 && i == 1) {
                        sim.pat_circle_on_player(Some(Point::new(0.0, 0.4)), 1.6)
                    } else {
                        sim.pat_box_on_player(
                            Some(Point::new(0.0, if n == 3 { 1.0 } else { 0.0 })),
                            if n == 3 { 1.5 } else { 1.6 },
                            if n == 3 { 4.0 } else { 2.0 },
                        )
                    };
                    sim.queue_attack(ai, pat, hit, hit, Vec::new())
                }
                let info = normal_attack_info(sim, idx, &FRAMES, n, *hm.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Spear;
                ai.durability = 25.0;
                ai.mult = t::CHARGE[char_talent(sim, idx, 0)];
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                let pat = sim.pat_circle_player_to_primary(0.8);
                sim.queue_attack(ai, pat, 27, 27, Vec::new());
                let mut f = init_abil_slice(65);
                f[ATTACK] = 58;
                f[SKILL] = 58;
                f[BURST] = 58;
                f[DASH] = 27;
                f[JUMP] = 27;
                f[SWAP] = 57;
                Ok(ActionInfo::abil(f, 27, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let requested = *params.get("hold").unwrap_or(&0);
                let hold = requested > 0;
                let holdframes = if hold { requested.clamp(1, 301) - 1 } else { 0 };
                let over = hold && sim.ivar(idx, "chev-ball") != 0;
                let hm = if hold { holdframes + 19 } else { 25 };
                let cd = if hold { holdframes + 13 } else { 18 };
                let mut ai = AttackInfo::new(
                    idx,
                    if over {
                        "Short-Range Rapid Interdiction Fire [Overcharged]"
                    } else if hold {
                        "Short-Range Rapid Interdiction Fire [Hold]"
                    } else {
                        "Short-Range Rapid Interdiction Fire"
                    },
                    tag::ELEMENTAL_ART,
                    Element::Pyro,
                );
                ai.strike_type = if over {
                    StrikeType::Blunt
                } else {
                    StrikeType::Default
                };
                ai.poise_dmg = if over { 125.0 } else { 0.0 };
                ai.durability = 25.0;
                ai.mult = if over {
                    t::SKILLOVERCHARGED[char_talent(sim, idx, 1)]
                } else if hold {
                    t::SKILLHOLD[char_talent(sim, idx, 1)]
                } else {
                    t::SKILLPRESS[char_talent(sim, idx, 1)]
                };
                let e = sim.primary_enemy_idx();
                let pos = sim.enemies[e].pos;
                let pat = if over {
                    sim.pat_circle_on_enemy(e, 5.0)
                } else {
                    AttackPattern::new_box(
                        calc_offset_point(pos, Point::new(0.0, -0.5), default_direction()),
                        if hold { 3.0 } else { 2.0 },
                        if hold { 7.0 } else { 6.0 },
                        default_direction(),
                    )
                };
                if over {
                    sim.set_var(idx, "chev-ball", 0.0);
                    sim.add_task(
                        Box::new(move |sim| {
                            if sim.chars[idx].ascension >= 4 {
                                let value = (sim.char_max_hp(idx) / 100000.0).min(0.4);
                                for c in 0..sim.chars.len() {
                                    if matches!(
                                        sim.chars[c].element,
                                        Element::Pyro | Element::Electro
                                    ) {
                                        let stat: StatFn = Box::new(move |_, _| {
                                            let mut s = new_stats();
                                            s[ATKP] = value;
                                            Some(s)
                                        });
                                        sim.add_stat_mod(
                                            c, "chev-a4", 1800, true, ATKP, false, stat, None,
                                        )
                                    }
                                }
                            }
                        }),
                        cd,
                    )
                }
                if hold && sim.mod_active(idx, "chev-c4") {
                    let n = sim.ivar(idx, "chev-c4-shots") - 1;
                    sim.set_var(idx, "chev-c4-shots", n as f64);
                    if n == 0 {
                        sim.delete_mod(idx, "chev-c4")
                    }
                } else {
                    sim.set_cd_with_delay(idx, Action::Skill, 900, cd)
                }
                sim.queue_attack(
                    ai,
                    pat,
                    hm,
                    hm,
                    vec![skill_cb(idx, hold, if hold { 36 } else { 34 })],
                );
                sim.add_task(Box::new(move |sim| start_heal(sim, idx)), cd);
                let mut f = init_abil_slice(if hold { 26 + holdframes } else { 31 });
                if hold {
                    f[ATTACK] = 25 + holdframes;
                    f[DASH] = 21 + holdframes;
                    f[JUMP] = 23 + holdframes;
                    f[WALK] = 24 + holdframes;
                    f[SWAP] = 23 + holdframes
                } else {
                    f[DASH] = 23;
                    f[JUMP] = 25;
                    f[WALK] = 24;
                    f[SWAP] = 24
                }
                Ok(ActionInfo::abil(f, f[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let level = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "Explosive Grenade",
                    tag::ELEMENTAL_BURST,
                    Element::Pyro,
                );
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0;
                ai.durability = 50.0;
                ai.mult = t::BURST[level];
                let e = sim.primary_enemy_idx();
                let pos = sim.enemies[e].pos;
                let dir = sim.player_dir;
                let pat = sim.pat_circle_player_to_primary(6.0);
                sim.queue_attack(ai, pat, 43, 59, Vec::new());
                let mut mine = AttackInfo::new(
                    idx,
                    "Secondary Explosive Shell",
                    tag::ELEMENTAL_BURST,
                    Element::Pyro,
                );
                mine.icd_tag = icd_tag::ELEMENTAL_BURST;
                mine.icd_group = icd_group::CHEVREUSE_BURST_MINES;
                mine.strike_type = StrikeType::Blunt;
                mine.poise_dmg = 25.0;
                mine.durability = 25.0;
                mine.mult = t::BURSTSECONDARY[level];
                for (angle, delay) in [
                    (0.0, 24),
                    (45.0, 33),
                    (315.0, 33),
                    (90.0, 42),
                    (270.0, 42),
                    (135.0, 51),
                    (225.0, 51),
                    (180.0, 60),
                ] {
                    let pat = AttackPattern::new_circle(
                        pos,
                        6.0,
                        degrees_to_direction(angle).rotate(dir),
                        60.0,
                    );
                    sim.queue_attack(mine.clone(), pat, 43, 59 + delay, Vec::new())
                }
                if sim.chars[idx].cons >= 4 {
                    sim.add_status(idx, "chev-c4", 360, true);
                    sim.set_var(idx, "chev-c4-shots", 2.0)
                }
                sim.consume_energy(idx, 4);
                sim.set_cd(idx, Action::Burst, 900);
                let mut f = init_abil_slice(61);
                f[ATTACK] = 57;
                f[SKILL] = 59;
                f[DASH] = 57;
                f[JUMP] = 57;
                f[SWAP] = 56;
                Ok(ActionInfo::abil(f, 56, AnimState::Burst))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
