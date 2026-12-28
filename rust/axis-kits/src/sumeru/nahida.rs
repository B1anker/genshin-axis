use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_data::talents::nahida as T;

use crate::kit::*;

const SKILL_MARK: &str = "nahida-e";
const SKILL_ICD: &str = "nahida-e-icd";
const TRI_KARMA_ABIL: &str = "Tri-Karma Purification";
const TRI_KARMA_INTERVAL: i32 = 150;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(23, 35);
    t[0][ATTACK] = 30;
    t[0][CHARGE] = 26;
    t[0][SKILL] = 21;
    t[0][BURST] = 21;
    t[0][DASH] = 21;
    t[0][JUMP] = 23;
    t[0][SWAP] = 21;
    t[1] = init_normal_cancel_slice(15, 31);
    t[1][ATTACK] = 22;
    t[1][CHARGE] = 23;
    t[1][SKILL] = 13;
    t[1][BURST] = 13;
    t[1][DASH] = 13;
    t[1][JUMP] = 13;
    t[1][SWAP] = 13;
    t[2] = init_normal_cancel_slice(26, 45);
    t[2][ATTACK] = 38;
    t[2][CHARGE] = 37;
    t[2][SKILL] = 24;
    t[2][BURST] = 24;
    t[2][DASH] = 26;
    t[2][JUMP] = 25;
    t[2][SWAP] = 24;
    t[3] = init_normal_cancel_slice(40, 71);
    t[3][ATTACK] = 71;
    t[3][CHARGE] = 69;
    t[3][SKILL] = 40;
    t[3][BURST] = 40;
    t[3][DASH] = 39;
    t[3][JUMP] = 39;
    t[3][WALK] = 68;
    t[3][SWAP] = 39;
    t
};
const ATTACK_HITMARKS: [i32; 4] = [23, 15, 26, 40];
const ATTACK_HITBOXES: [[f64; 2]; 4] = [[2.0, 8.0], [2.5, 8.0], [2.5, 8.0], [3.0, 10.0]];
const ATTACK_OFFSETS: [f64; 4] = [0.0, 0.0, 0.0, -1.5];

fn pat_box_player_to_primary(sim: &Sim, offset: Point, w: f64, h: f64) -> AttackPattern {
    let ei = sim.primary_enemy_idx();
    let ep = sim.enemies[ei].pos;
    let dir = calc_direction(sim.player_pos, ep);
    let spawn = calc_offset_point(ep, offset, dir);
    AttackPattern::new_box(spawn, w, h, dir)
}

fn a4_tick(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let em = sim.stat(idx, EM);
    let mut dmg_buff = 0.0;
    let mut cr_buff = 0.0;
    if em > 200.0 {
        let excess = em - 200.0;
        dmg_buff = (excess * 0.001).min(0.8);
        cr_buff = (excess * 0.0003).min(0.24);
    }
    sim.set_var(idx, "a4_dmg_p", dmg_buff);
    sim.set_var(idx, "a4_cr", cr_buff);
    // A4 samples EM every 30 world frames, even during character hitlag.
    sim.add_task(Box::new(move |sim| a4_tick(sim, idx)), 30);
}

fn update_tri_karma_interval(sim: &mut Sim, idx: usize) {
    let mut cd = TRI_KARMA_INTERVAL as f64;
    let ec = sim.ivar(idx, "electro_count");
    if ec > 0 && sim.mod_active(idx, "nahida-q-within") {
        let talent = char_talent(sim, idx, 2);
        let red = T::BURSTTRIKARMACDREDUCTION[(ec - 1).min(1) as usize][talent];
        cd -= (red * 60.0) as i32 as f64;
    }
    sim.set_var(idx, "tri_karma_interval", cd);
    sim.queue_char_task(
        idx,
        Box::new(move |sim| update_tri_karma_interval(sim, idx)),
        60,
    );
}

fn trigger_tri_karma(sim: &mut Sim, idx: usize, enemy_idx: usize) {
    if sim.mod_active(idx, SKILL_ICD) {
        return;
    }
    if !sim.enemy_status_active(enemy_idx, SKILL_MARK) {
        return;
    }
    // The last Electro sample can outlive the shrine until the next poll.
    // Only a new cooldown needs to check whether the shrine is still active.
    let interval = if sim.mod_active(idx, "nahida-q-within") {
        sim.ivar(idx, "tri_karma_interval")
    } else {
        TRI_KARMA_INTERVAL
    };
    sim.add_status(idx, SKILL_ICD, interval, true);
    let talent = char_talent(sim, idx, 1);
    let mut done = false;
    let n_enemies = sim.enemies.len();
    for e in 0..n_enemies {
        if !sim.enemy_status_active(e, SKILL_MARK) {
            continue;
        }
        let cbs = if !done {
            done = true;
            vec![super::particle_cb(
                "nahida",
                Element::Dendro,
                "nahida-e-particle-icd",
                7 * 60,
                true,
                3.0,
                0.0,
                0.0,
            )]
        } else {
            Vec::new()
        };
        let mut ai = AttackInfo::new(idx, TRI_KARMA_ABIL, tag::ELEMENTAL_ART, Element::Dendro);
        ai.icd_tag = icd_tag::NAHIDA_SKILL;
        ai.icd_group = icd_group::NAHIDA_SKILL;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = T::TRIKARMAATK[talent];
        let snap = sim.make_snapshot(idx, &mut ai);
        let em = snap.stats[EM];
        ai.flat_dmg = em * T::TRIKARMAEM[talent];
        let key = sim.enemies[e].key;
        let pat = AttackPattern::single_target(key);
        sim.queue_attack_with_snap(ai, snap, pat, 3, cbs);
    }
}

fn subscribe_reactions(sim: &mut Sim, idx: usize) {
    let hook = move |sim: &mut Sim, ev: &Event| match ev {
        Event::Overload { enemy, .. }
        | Event::Superconduct { enemy, .. }
        | Event::Melt { enemy, .. }
        | Event::Vaporize { enemy, .. }
        | Event::Frozen { enemy, .. }
        | Event::ElectroCharged { enemy, .. }
        | Event::Quicken { enemy, .. }
        | Event::Bloom { enemy } => trigger_tri_karma(sim, idx, *enemy),
        Event::EnemyDamage {
            enemy, attack_tag, ..
        } => {
            let reaction_dmg = matches!(*attack_tag, tag::BLOOM | tag::HYPERBLOOM | tag::BURGEON);
            if reaction_dmg {
                trigger_tri_karma(sim, idx, *enemy);
            }
        }
        Event::Reaction { target_key, .. } => {
            if *target_key > 0 {
                if let Some(e) = sim.enemies.iter().position(|en| en.key == *target_key) {
                    trigger_tri_karma(sim, idx, e);
                }
            }
        }
        _ => {}
    };
    let sub = |sim: &mut Sim, ev: EventKind, key: &str| {
        let h = hook.clone();
        sim.subscribe(ev, key, move |sim, e| h(sim, e));
    };
    sub(
        sim,
        EV_OVERLOAD,
        &format!("nahida-tri-karma-overload-{idx}"),
    );
    sub(
        sim,
        EV_SUPERCONDUCT,
        &format!("nahida-tri-karma-superconduct-{idx}"),
    );
    sub(sim, EV_MELT, &format!("nahida-tri-karma-melt-{idx}"));
    sub(
        sim,
        EV_VAPORIZE,
        &format!("nahida-tri-karma-vaporize-{idx}"),
    );
    sub(sim, EV_FROZEN, &format!("nahida-tri-karma-frozen-{idx}"));
    sub(
        sim,
        EV_ELECTROCHARGED,
        &format!("nahida-tri-karma-ec-{idx}"),
    );
    sub(sim, EV_QUICKEN, &format!("nahida-tri-karma-quicken-{idx}"));
    sub(sim, EV_BLOOM, &format!("nahida-tri-karma-bloom-{idx}"));
    sub(sim, EV_ENEMY_DAMAGE, &format!("nahida-tri-karma-dmg-{idx}"));
    sub(
        sim,
        EV_REACTION,
        &format!("nahida-tri-karma-reaction-{idx}"),
    );
}

fn mark_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let count = sim.ivar(idx, "mark_count");
        if count >= 8 {
            return;
        }
        let Some(e) = sim.enemies.iter().position(|en| en.key == cb.target_key) else {
            return;
        };
        sim.add_enemy_status(e, SKILL_MARK, 1500, true);
        sim.set_var(idx, "mark_count", (count + 1) as f64);
    }))
}

const C6: &str = "nahida-c6";
const C6_ICD: &str = "nahida-c6-icd";

fn c2(sim: &mut Sim) {
    sim.events.enemy_hit.subscribe(
        "nahida-c2-reaction-dmg-buff",
        Rc::new(|s, e, ae| {
            let tags = [tag::BURNING_DAMAGE, tag::BLOOM, tag::HYPERBLOOM, tag::BURGEON, tag::BOUNTIFUL_CORE];
            if s.enemy_status_active(e, SKILL_MARK) && tags.contains(&ae.info.attack_tag) {
                ae.snapshot.stats[CR] += 0.2;
                ae.snapshot.stats[CD] = 1.0;
            }
        }),
    );
    on_react(sim, &["quicken", "aggravate", "spread"], "nahida-c2-def-shred", |s, r| {
        if let Some(e) = r.enemy.filter(|e| s.enemy_status_active(*e, SKILL_MARK)) {
            s.add_enemy_def_mod(e, "nahida-c2", -0.3, 480, true);
        }
    });
    for c in all(sim) {
        atk_fn(sim, c, "nahida-c2-lunarbloom", -1, |s, ai, e| {
            (ai.attack_tag == tag::DIRECT_LUNAR_BLOOM && e.is_some_and(|e| s.enemy_status_active(e, SKILL_MARK)))
                .then(|| sv(&[(CR, 0.1), (CD, 0.2)]))
        });
    }
}

fn c6_cb(sim: &Sim, idx: usize) -> Vec<AttackCallback> {
    if sim.chars[idx].cons < 6 {
        return Vec::new();
    }
    vec![on_land(move |s, e, _| {
        if !s.enemy_status_active(e, SKILL_MARK) || s.ivar(idx, "c6_count") >= 6 || !on(s, idx, C6) || !icd(s, idx, C6_ICD, 12) {
            return;
        }
        let mut ai = attack_info(idx, "Tri-Karma Purification: Karmic Oblivion", tag::ELEMENTAL_ART, Element::Dendro, 2.0);
        ai.icd_tag = icd_tag::NAHIDA_C6;
        let snap = s.make_snapshot(idx, &mut ai);
        ai.flat_dmg = snap.stats[EM] * 4.0;
        for e in 0..s.enemies.len() {
            if s.enemy_status_active(e, SKILL_MARK) {
                let ap = AttackPattern::single_target(s.enemies[e].key);
                s.queue_attack_with_snap(ai.clone(), snap.clone(), ap, 1, Vec::new());
            }
        }
        s.add_var(idx, "c6_count", 1.0);
    })]
}

pub fn init(sim: &mut Sim, idx: usize) {
    subscribe_reactions(sim, idx);
    if sim.chars[idx].cons >= 2 {
        c2(sim);
    }
    if sim.chars[idx].cons >= 4 {
        stat_fn(sim, idx, "nahida-c4", -1, EM, |s| {
            let area = s.pat_circle_on_player(None, 30.0);
            let n = s.enemies_within_area(&area).into_iter().filter(|e| s.enemy_status_active(*e, SKILL_MARK)).count().min(4);
            (n > 0).then(|| sv(&[(EM, 80.0 + n as f64 * 20.0)]))
        });
    }

    // Element counts for burst.
    let mut pyro = 0;
    let mut hydro = 0;
    let mut electro = 0;
    for c in sim.chars.iter() {
        match c.element {
            Element::Pyro => pyro += 1,
            Element::Hydro => hydro += 1,
            Element::Electro => electro += 1,
            _ => {}
        }
    }
    if sim.chars[idx].cons >= 1 {
        pyro += 1;
        hydro += 1;
        electro += 1;
    }
    pyro = pyro.min(2);
    hydro = hydro.min(2);
    electro = electro.min(2);
    sim.set_var(idx, "pyro_count", pyro as f64);
    sim.set_var(idx, "hydro_count", hydro as f64);
    sim.set_var(idx, "electro_count", electro as f64);
    sim.set_var(idx, "a1_em", 0.0);
    sim.set_var(idx, "a4_dmg_p", 0.0);
    sim.set_var(idx, "a4_cr", 0.0);
    sim.set_var(idx, "mark_count", 0.0);

    update_tri_karma_interval(sim, idx);

    if sim.chars[idx].ascension >= 4 {
        let amount: AttackFn = Box::new(move |sim, ci, ai, _, _| {
            if ai.attack_tag != tag::ELEMENTAL_ART || !ai.abil.starts_with("Tri-Karma") {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = sim.var(ci, "a4_dmg_p");
            st[CR] = sim.var(ci, "a4_cr");
            Some(st)
        });
        sim.add_attack_mod(idx, "nahida-a4", -1, false, amount);
        a4_tick(sim, idx);
    }
}

fn normal(sim: &mut Sim, idx: usize) -> ActionInfo {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Dendro);
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::ATTACK[n][talent];
    let off = Point::new(0.0, ATTACK_OFFSETS[n]);
    let ap = pat_box_player_to_primary(sim, off, ATTACK_HITBOXES[n][0], ATTACK_HITBOXES[n][1]);
    let hm = ATTACK_HITMARKS[n];
    let cbs = c6_cb(sim, idx);
    sim.queue_attack(ai, ap, hm, hm, cbs);
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, ATTACK_FRAMES[n][SWAP]);
    advance_normal(sim, idx);
    info
}

fn charge(sim: &mut Sim, idx: usize) -> ActionInfo {
    let windup = if sim.anim_state == AnimState::NormalAttack {
        10
    } else {
        0
    };
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Dendro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::CHARGE[talent];
    let ap = pat_box_player_to_primary(sim, Point::new(0.0, -3.0), 6.0, 6.0);
    let hm = 65 - windup;
    let cbs = c6_cb(sim, idx);
    sim.queue_attack(ai, ap, hm, hm, cbs);
    let mut base = init_abil_slice(69);
    base[ATTACK] = 65;
    base[CHARGE] = 65;
    base[SKILL] = 65;
    base[BURST] = 64;
    base[DASH] = 21;
    base[JUMP] = 21;
    base[SWAP] = 21;
    let mut fr = [0; FRAMES_LEN];
    for i in 0..FRAMES_LEN {
        fr[i] = base[i] - windup;
    }
    ActionInfo::abil(fr, 21 - windup, AnimState::ChargeAttack)
}

fn skill(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> ActionInfo {
    sim.set_var(idx, "mark_count", 0.0);
    let hold_param = params.get("hold").copied().unwrap_or(0);
    let talent = char_talent(sim, idx, 1);
    let cb = mark_cb(idx);
    if hold_param == 0 {
        let mut ai = AttackInfo::new(
            idx,
            "All Schemes to Know (Press)",
            tag::ELEMENTAL_ART,
            Element::Dendro,
        );
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = T::SKILLPRESS[talent];
        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.2)), 4.6);
        sim.queue_attack(ai, ap, 0, 13, vec![cb]);
        sim.set_cd_with_delay(idx, Action::Skill, 300, 11);
        let mut fr = init_abil_slice(32);
        fr[ATTACK] = 28;
        fr[CHARGE] = 28;
        fr[SKILL] = 32;
        fr[BURST] = 32;
        fr[DASH] = 27;
        fr[JUMP] = 26;
        fr[SWAP] = 25;
        ActionInfo::abil(fr, fr[SWAP], AnimState::Skill)
    } else {
        let hold = hold_param.clamp(1, 300) - 1;
        let mut ai = AttackInfo::new(
            idx,
            "All Schemes to Know (Hold)",
            tag::ELEMENTAL_ART,
            Element::Dendro,
        );
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = T::SKILLHOLD[talent];
        let ap = sim.pat_circle_on_player(None, 25.0);
        sim.queue_attack(ai, ap, 0, hold + 3 + 30, vec![cb]);
        sim.set_cd_with_delay(idx, Action::Skill, 360, hold + 30);
        let mut base = init_abil_slice(63);
        base[ATTACK] = 57;
        base[CHARGE] = 58;
        base[SKILL] = 62;
        base[BURST] = 62;
        base[DASH] = 59;
        base[JUMP] = 62;
        base[SWAP] = 57;
        let mut fr = [0; FRAMES_LEN];
        for i in 0..FRAMES_LEN {
            fr[i] = base[i] + hold;
        }
        ActionInfo::abil(fr, hold + 57, AnimState::Skill)
    }
}

fn burst(sim: &mut Sim, idx: usize) -> ActionInfo {
    let talent = char_talent(sim, idx, 2);
    let hydro = sim.ivar(idx, "hydro_count");
    let mut dur = 15.0;
    if hydro > 0 {
        dur += T::BURSTTRIKARMADURATIONEXTEND[(hydro - 1).min(1) as usize][talent];
    }
    let f = (dur * 60.0) as i32;
    let burst_area = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 20.0);
    let pyro = sim.ivar(idx, "pyro_count");
    let pyro_buff = if pyro > 0 {
        T::BURSTTRIKARMADMGBONUS[(pyro - 1).min(1) as usize][talent]
    } else {
        0.0
    };
    let asc = sim.chars[idx].ascension;
    sim.add_task(
        Box::new(move |sim| {
            let src = sim.f;
            sim.set_var(idx, "burst_src", src as f64);
            sim.add_core_status("nahida-q", f);
            if asc >= 1 {
                let mut max_em = 0.0f64;
                for ci in 0..sim.chars.len() {
                    let em = sim.non_extra_stat(ci, EM);
                    if em > max_em {
                        max_em = em;
                    }
                }
                let mut buff = 0.25 * max_em;
                if buff > 250.0 {
                    buff = 250.0;
                }
                sim.set_var(idx, "a1_em", buff);
            }
            let mut i = 30;
            while i < f {
                let area = burst_area.clone();
                // Periodic range checks must not extend the Shrine itself.
                // The field runs on world time, independently of hitlag.
                let remaining = (f - i).min(60);
                sim.add_task(
                    Box::new(move |sim| {
                        if sim.ivar(idx, "burst_src") != src {
                            return;
                        }
                        if !sim.player_in_shape(&area) {
                            return;
                        }
                        sim.add_status(idx, "nahida-q-within", remaining, false);
                        if pyro > 0 {
                            let amount: AttackFn = Box::new(move |_, _, ai, _, _| {
                                if ai.abil != TRI_KARMA_ABIL {
                                    return None;
                                }
                                let mut st = new_stats();
                                st[DMG_P] = pyro_buff;
                                Some(st)
                            });
                            sim.add_attack_mod(idx, "nahida-q", remaining, false, amount);
                        }
                        if asc >= 1 {
                            for ci in 0..sim.chars.len() {
                                let amount: StatFn = Box::new(move |sim, _| {
                                    if sim.active == ci {
                                        let mut st = new_stats();
                                        st[EM] = sim.var(idx, "a1_em");
                                        Some(st)
                                    } else {
                                        None
                                    }
                                });
                                sim.add_stat_mod(
                                    ci,
                                    "nahida-a1",
                                    remaining,
                                    false,
                                    EM,
                                    true,
                                    amount,
                                    None,
                                );
                            }
                        }
                    }),
                    i,
                );
                i += 30;
            }
            if sim.chars[idx].cons >= 6 {
                st(sim, idx, C6, 600);
                sim.set_var(idx, "c6_count", 0.0);
                sim.delete_mod(idx, C6_ICD);
            }
        }),
        66,
    );
    sim.consume_energy(idx, 5);
    sim.set_cd(idx, Action::Burst, 810);
    let mut fr = init_abil_slice(112);
    fr[SWAP] = 111;
    ActionInfo::abil(fr, fr[SWAP], AnimState::Burst)
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => Ok(normal(sim, idx)),
        Action::Charge => Ok(charge(sim, idx)),
        Action::Skill => Ok(skill(sim, idx, params)),
        Action::Burst => Ok(burst(sim, idx)),
        other => make_ability(other),
    }
}

#[test]
fn hitlag_does_not_delay_a4_em_refresh() {
    let cfg = axis_gcsl::parse("target lvl=90; nahida char lvl=90/90; active nahida;").unwrap();
    let mut sim = Sim::new(cfg, String::new(), 1, false).unwrap();
    sim.chars[0].ascension = 4;
    a4_tick(&mut sim, 0);
    sim.chars[0].base_stats[EM] = 700.0;
    sim.f = 29;
    sim.apply_hitlag_char(0, 0.0, 5.0);
    sim.core_tick();
    assert_eq!(sim.var(0, "a4_dmg_p"), 0.0);
    sim.f = 30;
    sim.core_tick();
    assert_eq!(sim.var(0, "a4_dmg_p"), 0.5);
    assert!((sim.var(0, "a4_cr") - 0.15).abs() < 1e-12);
}
