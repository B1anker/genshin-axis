use crate::kit::*;
use axis_data::talents::yoimiya as T;

pub struct YoimiyaKit;
const FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(24, 35);
    t[1] = init_normal_cancel_slice(17, 26);
    t[2] = init_normal_cancel_slice(25, 39);
    t[3] = init_normal_cancel_slice(26, 44);
    t[4] = init_normal_cancel_slice(17, 52);
    t
};
const HITMARKS: [&[i32]; 5] = [&[15, 24], &[17], &[25], &[11, 26], &[17]];

fn c2_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons >= 2
            && cb.target_is_enemy
            && cb.is_crit
            && cb.element == Element::Pyro
        {
            add_stat(sim, idx, "yoimiya-c2", 360, PYRO_P, 0.25);
        }
    }))
}
fn a1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].ascension < 1
            || !cb.target_is_enemy
            || sim.active != idx
            || !sim.mod_active(idx, "yoimiyaskill")
        {
            return;
        }
        if !sim.mod_active(idx, "yoimiya-a1") {
            sim.set_var(idx, "a1_stacks", 0.0);
        }
        let stacks = (sim.ivar(idx, "a1_stacks") + 1).min(10);
        sim.set_var(idx, "a1_stacks", stacks as f64);
        let amount: StatFn = Box::new(move |sim, ci| {
            let mut st = new_stats();
            st[PYRO_P] = sim.ivar(ci, "a1_stacks") as f64 * 0.02;
            Some(st)
        });
        sim.add_stat_mod(idx, "yoimiya-a1", 180, false, PYRO_P, false, amount, None);
    }))
}
fn apply_mark_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.ivar(idx, "ab_applied") != 0 {
            return;
        }
        sim.set_var(idx, "ab_applied", 1.0);
        let e = (cb.target_key - 1).max(0) as usize;
        let duration = if sim.chars[idx].cons >= 1 { 840 } else { 600 };
        sim.add_enemy_status(e, "aurous-blaze", duration, true);
    }))
}

impl CharacterKit for YoimiyaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.chars[idx].on_snapshot = Some(Rc::new(move |sim, ai, _| {
            if sim.mod_active(idx, "yoimiyaskill") && ai.attack_tag == tag::NORMAL {
                ai.element = Element::Pyro;
                ai.mult *= T::SKILL[char_talent(sim, idx, 1)];
            }
        }));
        if sim.chars[idx].cons >= 1 {
            on_enemy_death(sim, "yoimiya-c1", move |sim, e| {
                if sim.enemy_status_active(e, "aurous-blaze") {
                    stat_nh(sim, idx, "yoimiya-c1", 1200, &[(ATKP, 0.2)]);
                }
            });
        }
        sim.subscribe(EV_CHARACTER_SWAP, "yoimiya-exit", move |sim, ev| {
            if let Event::CharacterSwap { prev, next } = ev {
                if *prev == idx && *next != idx {
                    sim.delete_mod(idx, "yoimiyaskill");
                }
            }
        });
        sim.subscribe(EV_ENEMY_DAMAGE, "yoimiya-burst-check", move |sim, ev| {
            let Event::EnemyDamage {
                enemy,
                actor,
                attack_tag,
                ..
            } = ev
            else {
                return;
            };
            if *actor == idx
                || !matches!(
                    *attack_tag,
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
            let marked = sim.enemy_status_active(*enemy, "aurous-blaze");
            let icd = sim.enemy_status_active(*enemy, "aurous-blaze-icd");
            if !marked || icd {
                return;
            }
            let talent = char_talent(sim, idx, 2);
            let mut ai = attack_info(
                idx,
                "Aurous Blaze (Explode)",
                tag::ELEMENTAL_BURST,
                Element::Pyro,
                T::BURSTEXPLODE[talent],
            );
            ai.strike_type = StrikeType::Blunt;
            ai.poise_dmg = 60.0;
            let ap = sim.pat_circle_on_enemy(*enemy, 3.0);
            sim.queue_attack(ai, ap, 0, 1, vec![c2_cb(idx)]);
            sim.add_enemy_status(*enemy, "aurous-blaze-icd", 120, true);
            if sim.chars[idx].cons >= 4 {
                sim.reduce_action_cooldown(idx, Action::Skill, 72);
            }
        });
        if sim.flags.damage_mode {
            sim.subscribe(EV_HP_DRAIN, "yoimiya-died", move |sim, _ev| {
                if sim.chars[idx].hp_ratio <= 0.0 {
                    for e in 0..sim.enemies.len() {
                        if sim.enemy_status_active(e, "aurous-blaze") {
                            sim.delete_enemy_status(e, "aurous-blaze");
                        }
                    }
                }
            });
        }
        Ok(())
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
                let talent = char_talent(sim, idx, 0);
                let travel = params.get("travel").copied().unwrap_or(10);
                let skill = sim.mod_active(idx, "yoimiyaskill");
                let mut total = 0.0;
                for i in 0..T::ATTACK[n].len() {
                    let base = T::ATTACK[n][i][talent];
                    total += base;
                    let mut ai = attack_info(
                        idx,
                        format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                        base,
                    );
                    ai.strike_type = StrikeType::Pierce;
                    if !skill {
                        ai.icd_tag = icd_tag::NONE;
                    }
                    let ap = sim.pat_box_on_player(
                        Some(axis_core::geometry::Point::new(0.0, -0.5)),
                        0.1,
                        1.0,
                    );
                    let hm = HITMARKS[n][i];
                    let mut cbs = vec![a1_cb(idx), c2_cb(idx)];
                    if skill {
                        cbs.push(particle_cb(idx, "yoimiya", Element::Pyro, 1.0, 120));
                    }
                    sim.queue_attack(ai, ap, hm, hm + travel, cbs);
                }
                if sim.chars[idx].cons >= 6 && skill && sim.rng.float64() < 0.5 {
                    let mut ai = attack_info(
                        idx,
                        format!("Kindling (C6) - N{n}"),
                        tag::NORMAL,
                        Element::Pyro,
                        total * 0.6,
                    );
                    ai.strike_type = StrikeType::Pierce;
                    let ap = sim.pat_box_on_player(None, 0.1, 1.0);
                    sim.queue_attack(
                        ai,
                        ap,
                        0,
                        HITMARKS[n][0] + travel + 5,
                        vec![a1_cb(idx), c2_cb(idx)],
                    );
                }
                let info = normal_attack_info(sim, idx, &FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                sim.add_status(idx, "yoimiyaskill", 611, true);
                if !sim.mod_active(idx, "yoimiya-a1") {
                    sim.set_var(idx, "a1_stacks", 0.0);
                }
                sim.set_cd_with_delay(idx, Action::Skill, 1080, 11);
                let mut fr = init_abil_slice(34);
                fr[ATTACK] = 22;
                fr[AIM] = 22;
                fr[BURST] = 23;
                fr[JUMP] = 32;
                fr[SWAP] = 31;
                Ok(ActionInfo::abil(fr, 22, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = attack_info(
                    idx,
                    "Aurous Blaze (Initial)",
                    tag::ELEMENTAL_BURST,
                    Element::Pyro,
                    T::BURST[talent],
                );
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 220.0;
                ai.durability = 50.0;
                if sim.chars[idx].ascension >= 4 {
                    sim.add_task(
                        Box::new(move |sim| {
                            let stacks = sim.ivar(idx, "a1_stacks");
                            add_team_stat(
                                sim,
                                idx,
                                "yoimiya-a4",
                                900,
                                ATKP,
                                0.1 + stacks as f64 * 0.01,
                                false,
                            )
                        }),
                        75,
                    );
                }
                let ap = sim.pat_circle_on_player(None, 6.0);
                sim.queue_attack(ai, ap, 0, 75, vec![apply_mark_cb(idx), c2_cb(idx)]);
                sim.set_var(idx, "ab_applied", 0.0);
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 5);
                let mut fr = init_abil_slice(113);
                fr[SKILL] = 112;
                fr[DASH] = 111;
                fr[JUMP] = 112;
                fr[SWAP] = 109;
                Ok(ActionInfo::abil(fr, 109, AnimState::Burst))
            }
            Action::Aim => {
                let shots = [(15, 26), (86, 97), (103, 114), (121, 132), (139, 150)];
                let mut aim = Aim::new(sim, idx, params, Element::Pyro, [T::AIM, T::FULLAIM], &shots)?;
                aim.ai.hitlag_factor = 0.01;
                if aim.hold > 0 {
                    aim.cbs.push(c2_cb(idx));
                }
                let (hold, hitmark, mut ai) = (aim.hold, aim.hitmark, aim.ai.clone());
                let info = aim.shoot(sim, params);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.mult = T::AIMEXTRA[char_talent(sim, idx, 0)];
                ai.hit_weak_point = false;
                ai.hitlag_halt_frames = 0.0;
                ai.hitlag_on_headshot_only = false;
                ai.is_deployable = false;
                for n in 1..hold {
                    ai.abil = format!("Kindling Arrow {n}");
                    let ap = pat_circle_on_primary(sim, None, 0.6);
                    let land = hitmark + arg(params, "kindling_travel", 30);
                    sim.queue_attack(ai.clone(), ap, hitmark, land, vec![c2_cb(idx)]);
                }
                Ok(info)
            }
            other => make_ability(other),
        }
    }
}
