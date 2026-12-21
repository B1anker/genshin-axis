use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_gcsl::attr::*;

pub fn init_set(sim: &mut Sim, idx: usize, key: &str, count: i32) {
    match key {
        "emblemofseveredfate" => {
            if count >= 2 {
                let amount: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[ER] = 0.20;
                    Some(st)
                });
                sim.add_stat_mod(idx, "emblem-2pc", -1, false, ER, false, amount, None);
            }
            if count >= 4 {
                let amount: AttackFn = Box::new(move |sim, ci, info, _key, _is_enemy| {
                    if info.attack_tag != tag::ELEMENTAL_BURST {
                        return None;
                    }
                    let er = sim.non_extra_stat(ci, ER);
                    let mut amt = 0.25 * er;
                    if amt > 0.75 {
                        amt = 0.75;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = amt;
                    Some(st)
                });
                sim.add_attack_mod(idx, "emblem-4pc", -1, false, amount);
            }
        }
        "noblesseoblige" => {
            if count >= 2 {
                let amount: AttackFn = Box::new(|_sim, _ci, info, _key, _is_enemy| {
                    if info.attack_tag != tag::ELEMENTAL_BURST {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = 0.20;
                    Some(st)
                });
                sim.add_attack_mod(idx, "nob-2pc", -1, false, amount);
            }
            if count >= 4 {
                let sub_key = format!("nob-4pc-{}", sim.chars[idx].key);
                sim.subscribe(EV_BURST, &sub_key, move |sim, _ev| {
                    if sim.active != idx {
                        return;
                    }
                    for x in 0..sim.chars.len() {
                        let amount: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[ATKP] = 0.2;
                            Some(st)
                        });
                        sim.add_stat_mod(x, "nob-4pc", 720, true, ATKP, false, amount, None);
                    }
                });
            }
        }
        _ => {}
    }
}
