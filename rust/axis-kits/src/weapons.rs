use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

pub fn init_weapon(sim: &mut Sim, idx: usize, key: &str, refine: i32) {
    let r = refine as f64;
    match key {
        "engulfinglightning" => {
            let atk = 0.21 + 0.07 * r;
            let max_bonus = 0.7 + 0.1 * r;
            let amount: StatFn = Box::new(move |sim, ci| {
                let er = (sim.non_extra_stat(ci, ER) - 1.0).max(0.0);
                let mut st = new_stats();
                st[ATKP] = (atk * er).min(max_bonus);
                Some(st)
            });
            let preview: StatFn = Box::new(move |sim, ci| {
                let er = (sim.non_extra_stat(ci, ER) - 1.0).max(0.0);
                let mut st = new_stats();
                st[ATKP] = (atk * er).min(max_bonus);
                Some(st)
            });
            sim.add_stat_mod(idx, "engulfing-lightning", -1, false, ATKP, false, amount, Some(preview));
            let er_val = 0.25 + 0.05 * r;
            let sub_key = format!("engulfing-{}", sim.chars[idx].key);
            sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[ER] = er_val;
                    Some(st)
                });
                sim.add_stat_mod(idx, "engulfing-er", 720, true, ER, false, amount, None);
            });
        }
        "sacrificialsword" => {
            let prob = 0.3 + r * 0.1;
            let cd = if refine >= 4 {
                (19 - (refine - 4) * 3) * 60
            } else {
                (34 - refine * 4) * 60
            };
            let sub_key = format!("sac-{}", sim.chars[idx].key);
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let (actor, attack_tag, dmg) = match ev {
                    Event::EnemyDamage { actor, attack_tag, dmg, .. } => (*actor, *attack_tag, *dmg),
                    _ => return,
                };
                if actor != idx {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                if attack_tag != tag::ELEMENTAL_ART {
                    return;
                }
                if sim.mod_active(idx, "sacrificial-cd") {
                    return;
                }
                if sim.cooldown(idx, Action::Skill) == 0 {
                    return;
                }
                if dmg == 0.0 {
                    return;
                }
                if sim.rng.float64() < prob {
                    sim.reset_action_cooldown(idx, Action::Skill);
                    sim.add_status(idx, "sacrificial-cd", cd, true);
                    if sim.debug {
                        sim.log_new("weapon", idx as i32, "sacrificial proc'd");
                    }
                }
            });
        }
        "skywardblade" => {
            let crit = 0.03 + r * 0.01;
            let amount: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[CR] = crit;
                Some(st)
            });
            sim.add_stat_mod(idx, "skyward-blade-crit", -1, false, NO_STAT, false, amount, None);
            let sub_key = format!("skyward-blade-{}", sim.chars[idx].key);
            sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ATK_SPD] = 0.1;
                    Some(st)
                });
                sim.add_stat_mod(idx, "skyward-blade", 720, true, NO_STAT, false, amount, None);
            });
            let dmgper = 0.15 + 0.05 * r;
            sim.subscribe(EV_ENEMY_DAMAGE, &sub_key, move |sim, ev| {
                let (enemy_key, actor, attack_tag, dmg) = match ev {
                    Event::EnemyDamage { enemy_key, actor, attack_tag, dmg, .. } => {
                        (*enemy_key, *actor, *attack_tag, *dmg)
                    }
                    _ => return,
                };
                if actor != idx {
                    return;
                }
                if attack_tag != tag::NORMAL && attack_tag != tag::EXTRA {
                    return;
                }
                if !sim.mod_active(idx, "skyward-blade") {
                    return;
                }
                if dmg == 0.0 {
                    return;
                }
                let mut ai = AttackInfo::new(idx, "Skyward Blade Proc", tag::WEAPON_SKILL, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 100.0;
                ai.mult = dmgper;
                let pat = AttackPattern::single_target(enemy_key);
                sim.queue_attack(ai, pat, 0, 1, Vec::new());
            });
        }
        "magicguide" => {
            let dmgp = 0.09 + 0.03 * r;
            let amount: AttackFn = Box::new(move |sim, _ci, _info, key, is_enemy| {
                if !is_enemy {
                    return None;
                }
                let affected = sim.enemies.iter().any(|enemy| {
                    enemy.key == key
                        && (enemy.has_aura(Element::Hydro)
                            || enemy.has_aura(Element::Electro)
                            || enemy.has_aura(Element::Cryo))
                });
                if affected {
                    let mut st = new_stats();
                    st[DMG_P] = dmgp;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "magic-guide", -1, false, amount);
        }
        "thecatch" => {
            let dmgp = 0.12 + 0.04 * r;
            let cr = 0.045 + 0.015 * r;
            let amount: AttackFn = Box::new(move |_sim, _ci, info, _key, _is_enemy| {
                if info.attack_tag == tag::ELEMENTAL_BURST {
                    let mut st = new_stats();
                    st[DMG_P] = dmgp;
                    st[CR] = cr;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "the-catch", -1, false, amount);
        }
        _ => {}
    }
}
