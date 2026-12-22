use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::sigewinne as t;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub struct SigewinneKit;
const NORMAL: [[i32; FRAMES_LEN]; 3] = {
    let mut f = [[0; FRAMES_LEN]; 3];
    f[0] = init_normal_cancel_slice(12, 33);
    f[0][ATTACK] = 20;
    f[1] = init_normal_cancel_slice(14, 40);
    f[1][ATTACK] = 36;
    f[2] = init_normal_cancel_slice(38, 82);
    f[2][WALK] = 67;
    f
};
fn c2(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if s.chars[idx].cons >= 2 && cb.target_is_enemy && cb.damage != 0.0 {
            if let Some(e) = s.enemies.iter().position(|e| e.key == cb.target_key) {
                s.add_enemy_resist_mod(e, "sigewinne-c2", Element::Hydro, -0.35, 480, true);
            }
        }
    }))
}
fn c6(s: &mut Sim, idx: usize) {
    if s.chars[idx].cons < 6 {
        return;
    }
    let m: AttackFn = Box::new(move |s, _, ai, _, _| {
        if ai.attack_tag != tag::ELEMENTAL_BURST {
            return None;
        }
        let mut v = new_stats();
        let hp = s.char_max_hp(idx);
        v[CD] = (hp * 0.000022).min(1.1);
        v[CR] = (hp * 0.000004).min(0.2);
        Some(v)
    });
    s.add_attack_mod(idx, "sigewinne-c6", 900, true, m);
}
fn spawn_drops(s: &mut Sim, idx: usize) {
    for _ in 0..2 {
        let center = calc_offset_point(s.player_pos, Point::new(0.0, 1.5), s.player_dir);
        let pos = s.calc_random_point_from_center(center, 0.3, 1.0);
        crate::neuvillette::add_drop_kind(s, idx, pos, 6);
    }
}
fn collect_drops(s: &mut Sim, idx: usize, limit: Option<usize>) {
    let fan = s.pat_circle_fan_on_player(None, 14.0, 80.0);
    let rect = s.pat_box_on_player(Some(Point::new(0.0, -7.0)), 8.0, 18.0);
    let drops: Vec<usize> = s
        .gadgets
        .iter()
        .enumerate()
        .filter(|(_, g)| {
            g.alive
                && matches!(g.kind, 5 | 6 | 7)
                && (rect.shape.point_in_shape(g.pos) || fan.shape.point_in_shape(g.pos))
        })
        .map(|(i, _)| i)
        .collect();
    let count = limit.unwrap_or(drops.len()).min(drops.len());
    for i in s.rng.perm(count) {
        let key = s.gadgets[drops[i]].key;
        for drop in &mut s.gadgets {
            if drop.key == key {
                drop.alive = false;
            }
        }
        s.modify_hp_debt(idx, 0.1 * s.char_max_hp(idx));
    }
}
fn bubble(s: &mut Sim, idx: usize, src: i32, tick: i32, ai: AttackInfo, snap: Snapshot) {
    if s.ivar(idx, "sigewinne-skill-src") != src || !s.mod_active(idx, "sigewinne-skill") {
        return;
    }
    let particle: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
        if cb.target_is_enemy && s.ivar(idx, "sigewinne-particles") == 0 {
            s.set_var(idx, "sigewinne-particles", 1.0);
            s.queue_particle(
                "sigewinne",
                4.0,
                Element::Hydro,
                s.chars[idx].particle_delay,
            );
        }
    }));
    let pat = pat_circle_on_primary(s, None, 1.0);
    s.queue_attack_with_snap(ai.clone(), snap.clone(), pat, 0, vec![particle, c2(idx)]);
    if !s.mod_active(idx, "sigewinne-aligned-icd") {
        s.add_status(idx, "sigewinne-aligned-icd", 600, true);
        let mut thorn = AttackInfo::new(
            idx,
            "Spiritbreath Thorn (sigewinne)",
            tag::ELEMENTAL_ART,
            Element::Hydro,
        );
        thorn.strike_type = StrikeType::Pierce;
        thorn.flat_dmg = t::SURGINGBLADEDMG[char_talent(s, idx, 1)] * s.char_max_hp(idx);
        thorn.hitlag_factor = 0.01;
        let pat = pat_circle_on_primary(s, None, 3.0);
        s.queue_attack(thorn, pat, 40, 40, Vec::new());
    }
    let tier = s.ivar(idx, "sigewinne-tier") as f64;
    let heal = t::BOLSTERINGBUBBLEBALMHEALINGPCT[char_talent(s, idx, 1)] * s.char_max_hp(idx)
        + t::BOLSTERINGBUBBLEBALMHEALINGFLAT[char_talent(s, idx, 1)];
    for other in 0..s.chars.len() {
        if other != idx {
            s.heal(
                idx,
                other,
                "Bolstering Bubblebalm Healing",
                heal,
                s.stat(idx, HEAL) + tier * 0.05,
            );
            c6(s, idx);
        }
    }
    if s.chars[idx].cons >= 1 {
        s.set_var(
            idx,
            "sigewinne-quills",
            (s.ivar(idx, "sigewinne-quills") + 1) as f64,
        );
    }
    let max = if s.chars[idx].cons >= 1 { 8 } else { 5 };
    if tick == max - 1 {
        s.heal(
            idx,
            idx,
            "Bolstering Bubblebalm Healing",
            0.5 * s.char_max_hp(idx),
            s.stat(idx, HEAL) + tier * 0.05,
        );
        c6(s, idx);
        s.delete_mod(idx, "sigewinne-skill");
        return;
    }
    if s.chars[idx].cons < 1 || tick > 2 {
        s.set_var(
            idx,
            "sigewinne-tier",
            (s.ivar(idx, "sigewinne-tier") - 1).max(0) as f64,
        );
    }
    s.add_task(
        Box::new(move |s| bubble(s, idx, src, tick + 1, ai, snap)),
        107,
    );
}
fn burst_tick(s: &mut Sim, idx: usize, src: i32, tick: i32, max: i32) {
    if s.ivar(idx, "sigewinne-burst-src") != src {
        return;
    }
    let duration = if s.chars[idx].cons >= 4 { 326 } else { 142 };
    if s.f > src + duration {
        return;
    }
    if tick == max {
        s.set_var(idx, "sigewinne-early", 1.0);
        s.swap_cd = 4;
    }
    let mut ai = AttackInfo::new(
        idx,
        "Super Saturated Syringing",
        tag::ELEMENTAL_BURST,
        Element::Hydro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::SIGEWINNE_BURST;
    ai.durability = 25.0;
    ai.flat_dmg = t::BURSTDMG[char_talent(s, idx, 0)] * s.char_max_hp(idx);
    ai.hitlag_factor = 0.01;
    let pat = s.pat_box_on_player(None, 4.0, 10.0);
    s.queue_attack(ai, pat, 0, 0, vec![c2(idx)]);
    if tick == max {
        return;
    }
    let next = s.f - src + 25;
    if next > duration {
        s.set_var(idx, "sigewinne-tick-length", duration as f64);
        s.add_task(
            Box::new(move |s| {
                if s.ivar(idx, "sigewinne-burst-src") == src {
                    s.swap_cd = 4;
                }
            }),
            duration - (s.f - src),
        );
    } else {
        s.set_var(idx, "sigewinne-tick-length", next as f64);
        s.add_task(
            Box::new(move |s| burst_tick(s, idx, src, tick + 1, max)),
            25,
        );
    }
}
impl CharacterKit for SigewinneKit {
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {
        s.subscribe(EV_CHARACTER_SWAP, "sigewinne-swap", move |s, e| {
            if let Event::CharacterSwap { next, .. } = e {
                if *next == idx {
                    s.set_var(idx, "sigewinne-last-swap", s.f as f64);
                }
            }
        });
        s.subscribe(EV_STATE_CHANGE, "sigewinne-end-shield", move |s, e| {
            if let Event::StateChange { prev, next, .. } = e {
                if s.anim_state_char != idx as i32
                    || !matches!(prev, AnimState::Skill | AnimState::Burst)
                {
                    return;
                }
                if *prev == AnimState::Burst && matches!(next, AnimState::Dash | AnimState::Jump) {
                    s.swap_cd = (s.swap_icd - (s.f - s.ivar(idx, "sigewinne-last-swap"))).max(0);
                }
                if s.chars[idx].cons >= 2 {
                    for shield in &mut s.shields {
                        if shield.key == "sigewinne-c2" {
                            shield.expiry = s.f + 1;
                        }
                    }
                }
            }
        });
        let m: AttackFn = Box::new(move |s, _, ai, _, _| {
            if !matches!(ai.attack_tag, tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD)
                || ai.abil != "Rebound Hydrotherapy"
                || s.ivar(idx, "sigewinne-tier") == 0
            {
                return None;
            }
            let mut v = new_stats();
            v[DMG_P] = s.ivar(idx, "sigewinne-tier") as f64 * 0.05;
            Some(v)
        });
        s.add_attack_mod(idx, "sigewinne-bubble-tier", -1, false, m);
        if s.chars[idx].ascension >= 4 {
            let m: StatFn = Box::new(|s, _| {
                let mut v = new_stats();
                v[HEAL] = (s.chars.iter().map(|c| c.hp_debt).sum::<f64>() * 0.00003).min(0.3);
                Some(v)
            });
            s.add_stat_mod(idx, "sigewinne-a4", -1, false, HEAL, false, m, None);
        }
        if s.chars[idx].ascension >= 1 {
            s.enemy_hit_hooks.push(Rc::new(RefCell::new(
                move |s: &mut Sim, ae: &mut AttackEvent, _| {
                    if !matches!(
                        ae.info.attack_tag,
                        tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD
                    ) || ae.info.actor_index == idx
                        || ae.info.actor_index == s.active
                        || !s.mod_active(idx, "sigewinne-convalescence")
                        || s.ivar(idx, "sigewinne-quills") == 0
                    {
                        return;
                    }
                    s.set_var(
                        idx,
                        "sigewinne-quills",
                        (s.ivar(idx, "sigewinne-quills") - 1) as f64,
                    );
                    let hp = (s.char_max_hp(idx) - 30000.0).max(0.0);
                    let (p, cap) = if s.chars[idx].cons >= 1 {
                        (0.1, 3500.0)
                    } else {
                        (0.08, 2800.0)
                    };
                    let amt = (hp * p).min(cap);
                    ae.info.flat_dmg += amt;
                    if s.tracing && amt != 0.0 {
                        ae.info.trace_flat.push(TraceSource::base(
                            "sigewinne-convalescence-hook",
                            "event",
                            amt,
                        ));
                    }
                },
            )));
        }
        s.subscribe(EV_HP_DEBT, "sigewinne-hpdebt-hook", move |s, e| {
            if let Event::HpDebt { target, change } = e {
                if *target != idx {
                    return;
                }
                if *change < 0.0 {
                    let v = (s.var(idx, "sigewinne-collected") as f32 + (-*change) as f32) as f64;
                    s.set_var(idx, "sigewinne-collected", v);
                }
                if s.chars[idx].hp_debt == 0.0 && s.var(idx, "sigewinne-collected") >= 0.0001 {
                    let amt = ((s.var(idx, "sigewinne-collected") as f32 / 2000.0).min(5.0)) as f64;
                    s.set_var(idx, "sigewinne-collected", 0.0);
                    s.add_energy(idx, "sigewinne-skill", amt);
                }
            }
        });
        Ok(())
    }
    fn action(
        &mut self,
        s: &mut Sim,
        idx: usize,
        a: Action,
        p: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        if s.ivar(idx, "sigewinne-early") != 0
            && matches!(
                a,
                Action::Attack | Action::Aim | Action::Skill | Action::Burst | Action::Walk
            )
        {
            return Err(format!(
                "sigewinne: Cannot early cancel Super Saturated Syringing with {}",
                a.name()
            ));
        }
        match a {
            Action::Attack => {
                let n = s.chars[idx].normal_counter as usize;
                let h = [12, 14, 38][n];
                let mut ai =
                    AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = t::ATTACK[n][char_talent(s, idx, 0)];
                let pat = if n == 0 {
                    pat_box_player_to_primary(s, Some(Point::new(0.0, -0.5)), 0.1, 1.0)
                } else {
                    pat_circle_on_primary(s, None, 1.0)
                };
                let travel = *p.get("travel").unwrap_or(&10);
                s.queue_attack(ai, pat, h, h + travel, Vec::new());
                let info = normal_attack_info(s, idx, &NORMAL, n, h);
                advance_normal(s, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = *p.get("hold").unwrap_or(&1);
                if !(0..=2).contains(&hold) {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                let travel = *p.get("travel").unwrap_or(&10);
                let h = [14, 86, 103][hold as usize];
                let mut ai = AttackInfo::new(
                    idx,
                    if hold == 0 {
                        "Aimed Shot"
                    } else {
                        "Fully-Charged Aimed Shot"
                    },
                    tag::EXTRA,
                    if hold == 0 {
                        Element::Physical
                    } else {
                        Element::Hydro
                    },
                );
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::SIGEWINNE;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = if hold == 0 {
                    t::AIM[char_talent(s, idx, 0)]
                } else {
                    t::FULLAIM[char_talent(s, idx, 0)]
                };
                ai.hit_weak_point = *p.get("weakspot").unwrap_or(&0) == 1;
                ai.hitlag_halt_frames = 7.2;
                ai.hitlag_factor = 0.01;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;
                let pat = pat_box_player_to_primary(s, Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                s.queue_attack(ai, pat, h, h + travel, Vec::new());
                if hold == 2 {
                    let mut ai =
                        AttackInfo::new(idx, "Mini-Stration Bubble", tag::EXTRA, Element::Hydro);
                    ai.icd_tag = icd_tag::EXTRA_ATTACK;
                    ai.icd_group = icd_group::SIGEWINNE;
                    ai.durability = 25.0;
                    ai.mult = t::MINISTRATIONBUBBLEDMG[char_talent(s, idx, 0)];
                    ai.hitlag_factor = 0.01;
                    let pat = pat_box_player_to_primary(s, None, 0.3, 0.3);
                    s.queue_attack(ai, pat, h + 1, h + 1 + 7 * travel, Vec::new());
                }
                let mut f = init_abil_slice([23, 94, 112][hold as usize]);
                f[DASH] = h;
                f[JUMP] = h;
                Ok(ActionInfo::abil(f, h, AnimState::Aim))
            }
            Action::Skill => {
                let hold = *p.get("hold").unwrap_or(&0);
                if !(0..=2).contains(&hold) {
                    return Err("sigewinne: invalid hold".into());
                }
                let hit = [35, 66, 90][hold as usize];
                let cd = [16, 40, 66][hold as usize];
                s.set_var(idx, "sigewinne-tier", hold as f64);
                let mut ai = AttackInfo::new(
                    idx,
                    "Rebound Hydrotherapy",
                    tag::ELEMENTAL_ART,
                    Element::Hydro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::SIGEWINNE;
                ai.durability = 25.0;
                ai.flat_dmg =
                    t::BOLSTERINGBUBBLEBALMDMG[char_talent(s, idx, 1)] * s.char_max_hp(idx);
                ai.hitlag_factor = 0.02;
                let snap = snap_for(s, idx, &mut ai);
                s.add_status(idx, "sigewinne-skill", -1, false);
                s.set_var(idx, "sigewinne-particles", 0.0);
                let src = s.f;
                s.set_var(idx, "sigewinne-skill-src", src as f64);
                s.set_cd_with_delay(idx, Action::Skill, 1080, cd);
                s.add_task(Box::new(move |s| spawn_drops(s, idx)), cd + 4);
                s.add_task(Box::new(move |s| bubble(s, idx, src, 0, ai, snap)), hit);
                if s.chars[idx].ascension >= 1 {
                    s.add_status(idx, "sigewinne-convalescence", 1080, true);
                    s.set_var(idx, "sigewinne-quills", 10.0);
                    let m: AttackFn = Box::new(|_, _, _, _, _| {
                        let mut v = new_stats();
                        v[HYDRO_P] = 0.08;
                        Some(v)
                    });
                    s.add_attack_mod(idx, "sigewinne-a1", 1080, true, m);
                }
                if s.chars[idx].cons >= 2 {
                    s.add_shield(idx, shield_type::SIGEWINNE_C2, "sigewinne-c2",
                        idx as i32,
                        0.3 * s.char_max_hp(idx),
                        900,
                        Element::Hydro,
                    );
                }
                let mut f = init_abil_slice([41, 56, 89][hold as usize]);
                if hold == 0 {
                    f[ATTACK] = 39;
                    f[CHARGE] = 40;
                    f[WALK] = 40;
                }
                if hold == 2 {
                    f[WALK] = 86;
                }
                Ok(ActionInfo::abil(f, f[ATTACK], AnimState::Skill))
            }
            Action::Burst => {
                let max = (*p.get("ticks").unwrap_or(&-1)).max(-1);
                let max = if max < 0 { -1 } else { max.max(2) };
                s.swap_cd = 32767;
                s.set_var(idx, "sigewinne-tick-length", 0.0);
                s.add_task(
                    Box::new(move |s| {
                        collect_drops(s, idx, None);
                        let src = s.f;
                        s.set_var(idx, "sigewinne-burst-src", src as f64);
                        burst_tick(s, idx, src, 1, max);
                    }),
                    99,
                );
                s.set_cd_with_delay(idx, Action::Burst, 1080, 1);
                s.consume_energy(idx, 5);
                if s.chars[idx].cons >= 2 {
                    s.add_shield(idx, shield_type::SIGEWINNE_C2, "sigewinne-c2",
                        idx as i32,
                        0.3 * s.char_max_hp(idx),
                        900,
                        Element::Hydro,
                    );
                }
                let frames = Frames::Dynamic(Rc::new(move |s: &Sim, next: Action| {
                    99 + s.ivar(idx, "sigewinne-tick-length")
                        + match next {
                            Action::Attack => 28,
                            Action::Swap => 4,
                            Action::Walk => 17,
                            Action::Dash | Action::Jump => 0,
                            _ => 30,
                        }
                }));
                Ok(ActionInfo {
                    frames,
                    animation_length: if s.chars[idx].cons >= 4 { 425 } else { 241 },
                    can_queue_after: 99,
                    state: AnimState::Burst,
                    queued: Vec::new(),
                    paused_char: None,
                })
            }
            Action::Dash => {
                s.set_var(idx, "sigewinne-early", 0.0);
                if let Some(n) = p.get("pickup_droplets") {
                    if *n > 0 {
                        collect_drops(s, idx, Some(*n as usize));
                    }
                }
                Ok(s.default_dash(idx, p))
            }
            Action::Jump => {
                s.set_var(idx, "sigewinne-early", 0.0);
                Ok(s.default_jump(idx))
            }
            other => make_ability(other),
        }
    }
}
