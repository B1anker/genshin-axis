use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::collei as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ColleiKit;

// Custom ICD tag ("ColleiSprout") not present in the shared core tag list.
const ICD_TAG_COLLEI_SPROUT: u32 = 100;
// Go's custom ICDGroupColleiBurst is a 180-frame timer whose element application
// sequence is {1, 0, ...} (first hit in each window applies, the rest don't). The core
// has no custom groups, so use DEFAULT (same damage sequence: every hit deals damage)
// and seed its ICD state before each burst hit to emulate the ColleiBurst window.
const BURST_ICD_WINDOW: i32 = 180;

fn seed_burst_icd(sim: &mut Sim, idx: usize, pat: &AttackPattern) {
    let key = (idx, icd_tag::ELEMENTAL_BURST, icd_group::DEFAULT);
    let f = sim.f;
    for e in 0..sim.enemies.len() {
        if !sim.attack_will_land_enemy(e, pat) {
            continue;
        }
        let apply = match sim.enemies[e].tags.get("collei-burst-apply") {
            None => true,
            Some(last) => f >= *last + BURST_ICD_WINDOW,
        };
        let en = &mut sim.enemies[e];
        if apply {
            en.tags.insert("collei-burst-apply".to_string(), f);
            en.icd_tag_until.remove(&key);
            en.icd_tag_counter.insert(key, 0);
        } else {
            // Keep the group timer active and pick DEFAULT sequence index 1 (=> 0).
            en.icd_tag_until.insert(key, f + 1);
            en.icd_tag_counter.insert(key, 1);
        }
    }
}

fn a1_attack_info(idx: usize) -> AttackInfo {
    let mut ai = AttackInfo::new(idx, "Floral Sidewinder (A1)", tag::ELEMENTAL_ART, Element::Dendro);
    ai.icd_tag = ICD_TAG_COLLEI_SPROUT;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = 0.4;
    ai
}

fn skill_particle_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if done.get() {
            return;
        }
        done.set(true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("collei", 3.0, Element::Dendro, delay);
    }))
}

fn c6_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if done.get() {
            return;
        }
        done.set(true);
        if !cb.target_is_enemy {
            return;
        }
        let Some(e) = sim.enemies.iter().position(|en| en.key == cb.target_key) else {
            return;
        };
        let mut ai = AttackInfo::new(idx, "Forest of Falling Arrows (C6)", tag::NONE, Element::Dendro);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = 2.0;
        let pat = sim.pat_circle_on_enemy(e, 4.0);
        sim.queue_attack(ai, pat, 0, 22, Vec::new());
    }))
}

fn extend_status(sim: &mut Sim, idx: usize, key: &str, ext: i32) -> bool {
    let f = sim.f;
    let mut found = None;
    if let Some(m) = sim.chars[idx].mods.iter_mut().find(|m| m.key == key && m.active(f)) {
        m.extension += ext;
        if m.extension < 0 {
            m.extension = 0;
        }
        found = Some((m.event_idx, m.exp(), m.extension));
    }
    if let Some((event_idx, exp, total_ext)) = found {
        sim.log_set_ended(event_idx, exp);
        let eidx = sim.log_new("status", idx as i32, "mod extended");
        sim.log_w(eidx, "key", key);
        sim.log_w(eidx, "amt", ext);
        sim.log_w(eidx, "expiry", exp);
        sim.log_w(eidx, "ext", total_ext);
        true
    } else {
        false
    }
}

fn a1_tick(sim: &mut Sim, idx: usize, start_frame: i32, snap: Snapshot) {
    if !sim.mod_active(idx, "collei-a1") {
        return;
    }
    if sim.ivar(idx, "collei_sprout_src") != start_frame {
        return;
    }
    let ai = a1_attack_info(idx);
    let ap = sim.pat_circle_on_player(None, 2.0);
    sim.queue_attack_with_snap(ai, snap.clone(), ap, 0, Vec::new());
    sim.add_task(Box::new(move |sim| a1_tick(sim, idx, start_frame, snap)), 89);
}

fn collei_on_reaction(sim: &mut Sim, idx: usize, actor: Option<usize>) {
    let asc = sim.chars[idx].ascension;
    if asc >= 1 {
        // A1: first Dendro reaction while Floral Ring is active arms Sprout on return.
        if sim.ivar(idx, "collei_sprout_proc") == 0 && sim.mod_active(idx, "collei-skill") {
            sim.set_var(idx, "collei_sprout_proc", 1.0);
        }
        // C2: extend Sprout once per Skill cast (or arm it before return).
        if sim.chars[idx].cons >= 2
            && sim.ivar(idx, "collei_sprout_extend") == 0
            && (sim.mod_active(idx, "collei-a1") || sim.mod_active(idx, "collei-skill"))
        {
            sim.set_var(idx, "collei_sprout_extend", 1.0);
            if sim.mod_active(idx, "collei-a1") {
                extend_status(sim, idx, "collei-a1", 180);
            }
        }
    }
    // A4: a reaction by a character inside the Cuilein-Anbar Zone extends the burst.
    if asc >= 4 {
        if let Some(actor) = actor {
            if sim.mod_active(idx, "collei-burst")
                && sim.mod_active(actor, "collei-a4-modcheck")
                && sim.ivar(idx, "collei_burst_extend") < 3
            {
                let count = sim.ivar(idx, "collei_burst_extend");
                extend_status(sim, idx, "collei-burst", 60);
                sim.set_var(idx, "collei_burst_extend", (count + 1) as f64);
            }
        }
    }
}

fn last_applier(sim: &Sim, idx: usize, enemy: usize) -> Option<usize> {
    let key = format!("collei_react_actor_{enemy}");
    let v = sim.var(idx, &key);
    if v > 0.0 {
        Some(v as usize - 1)
    } else {
        None
    }
}

fn burst_leap_ticks(sim: &mut Sim, idx: usize, burst_pos: Point, snap: Snapshot) {
    if !sim.mod_active(idx, "collei-burst") {
        return;
    }
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Trump-Card Kitty (Leap)", tag::ELEMENTAL_BURST, Element::Dendro);
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BURSTLEAP[talent];
    let ap = AttackPattern::new_circle(burst_pos, 4.0, default_direction(), 360.0);
    seed_burst_icd(sim, idx, &ap);
    sim.queue_attack_with_snap(ai, snap.clone(), ap, 0, Vec::new());
    sim.add_task(Box::new(move |sim| burst_leap_ticks(sim, idx, burst_pos, snap)), 30);
}

fn burst_a4_ticks(sim: &mut Sim, idx: usize, burst_pos: Point) {
    if !sim.mod_active(idx, "collei-burst") {
        return;
    }
    let area = AttackPattern::new_circle(burst_pos, 6.0, default_direction(), 360.0);
    if !sim.player_in_shape(&area) {
        return;
    }
    let active = sim.active;
    sim.add_status(active, "collei-a4-modcheck", 60, true);
    sim.add_task(Box::new(move |sim| burst_a4_ticks(sim, idx, burst_pos)), 30);
}

fn collei_c4(sim: &mut Sim, idx: usize) {
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[EM] = 60.0;
            Some(st)
        });
        sim.add_stat_mod(ci, "collei-c4", 720, true, EM, false, amount, None);
    }
}

fn subscribe_passives(sim: &mut Sim, idx: usize) {
    let asc = sim.chars[idx].ascension;
    if asc < 1 {
        return;
    }
    if asc >= 4 {
        // Track the most recent elemental applier per enemy so Quicken/Bloom/Burning
        // events (which carry no actor in the shared core) can attribute A4.
        sim.subscribe(EV_ELEMENT_APPLIED, &format!("collei-applier-{idx}"), move |sim, ev| {
            if let Event::ElementApplied { enemy, actor, .. } = ev {
                let key = format!("collei_react_actor_{enemy}");
                sim.set_var(idx, &key, (*actor + 1) as f64);
            }
        });
    }
    sim.subscribe(EV_QUICKEN, &format!("collei-quicken-{idx}"), move |sim, ev| {
        if let Event::Quicken { enemy, .. } = ev {
            let actor = if sim.chars[idx].ascension >= 4 {
                last_applier(sim, idx, *enemy)
            } else {
                None
            };
            collei_on_reaction(sim, idx, actor);
        }
    });
    sim.subscribe(EV_BLOOM, &format!("collei-bloom-{idx}"), move |sim, ev| {
        if let Event::Bloom { enemy } = ev {
            let actor = if sim.chars[idx].ascension >= 4 {
                last_applier(sim, idx, *enemy)
            } else {
                None
            };
            collei_on_reaction(sim, idx, actor);
        }
    });
    // Burning start corresponds to Go's OnBurning (attach_burning sets the aura).
    sim.subscribe(EV_AURA_ADDED, &format!("collei-burning-{idx}"), move |sim, ev| {
        if let Event::AuraAdded { enemy, key } = ev {
            if *key == mod_key::BURNING {
                let actor = if sim.chars[idx].ascension >= 4 {
                    last_applier(sim, idx, *enemy)
                } else {
                    None
                };
                collei_on_reaction(sim, idx, actor);
            }
        }
    });
    sim.subscribe(EV_ENEMY_DAMAGE, &format!("collei-reaction-dmg-{idx}"), move |sim, ev| {
        if let Event::EnemyDamage { actor, attack_tag, catalyzed, catalyzed_type, .. } = ev {
            let dendro_reaction = (*catalyzed && matches!(*catalyzed_type, "aggravate" | "spread"))
                || matches!(*attack_tag, tag::HYPERBLOOM | tag::BURGEON);
            if dendro_reaction {
                collei_on_reaction(sim, idx, Some(*actor));
            }
        }
    });
}

impl CharacterKit for ColleiKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 1 {
            let amount: StatFn = Box::new(|sim, ci| {
                if sim.active != ci {
                    let mut st = new_stats();
                    st[ER] = 0.2;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_stat_mod(idx, "collei-c1", -1, false, ER, false, amount, None);
        }
        subscribe_passives(sim, idx);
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
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Floral Brush", tag::ELEMENTAL_ART, Element::Dendro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                ai.mult = T::SKILL[talent];

                let particle_cb = skill_particle_cb(idx);
                let c6 = if sim.chars[idx].cons >= 6 {
                    Some(c6_cb(idx))
                } else {
                    None
                };
                for &hitmark in &[34, 138] {
                    let mut cbs = Vec::new();
                    if let Some(cb) = &c6 {
                        cbs.push(cb.clone());
                    }
                    cbs.push(particle_cb.clone());
                    let ap = sim.pat_circle_on_player(None, 2.0);
                    sim.queue_attack(ai.clone(), ap, 20, hitmark, cbs);
                }

                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_status(idx, "collei-skill", 137, false);
                    }),
                    20,
                );

                sim.set_var(idx, "collei_sprout_extend", 0.0);
                let should_proc = sim.chars[idx].cons >= 2 && sim.chars[idx].ascension >= 1;
                sim.set_var(idx, "collei_sprout_proc", if should_proc { 1.0 } else { 0.0 });
                sim.add_task(
                    Box::new(move |sim| {
                        if sim.ivar(idx, "collei_sprout_proc") == 0 {
                            return;
                        }
                        let src = sim.f;
                        sim.set_var(idx, "collei_sprout_src", src as f64);
                        let duration = if sim.ivar(idx, "collei_sprout_extend") != 0 {
                            360
                        } else {
                            180
                        };
                        sim.add_status(idx, "collei-a1", duration, true);
                        let mut a1 = a1_attack_info(idx);
                        let snap = snap_for(sim, idx, &mut a1);
                        sim.queue_char_task(
                            idx,
                            Box::new(move |sim| a1_tick(sim, idx, src, snap)),
                            86,
                        );
                    }),
                    157,
                );

                sim.set_cd_with_delay(idx, Action::Skill, 720, 20);

                let mut fr = init_abil_slice(68);
                fr[ATTACK] = 65;
                fr[AIM] = 65;
                fr[SKILL] = 67;
                fr[DASH] = 54;
                fr[JUMP] = 53;
                fr[SWAP] = 66;
                Ok(ActionInfo::abil(fr, 53, AnimState::Skill))
            }
            Action::Burst => {
                let burst_pos = sim.player_pos;
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "Trump-Card Kitty (Explosion)",
                    tag::ELEMENTAL_BURST,
                    Element::Dendro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURSTEXPLOSION[talent];
                let ap = AttackPattern::new_circle(burst_pos, 5.5, default_direction(), 360.0);
                let mut ae = AttackEvent::new_blank();
                ae.info = ai.clone();
                ae.pattern = ap;
                ae.source_frame = sim.f;
                let check_pat = ae.pattern.clone();
                sim.add_task(
                    Box::new(move |sim| {
                        sim.generate_snapshot(&mut ae);
                        seed_burst_icd(sim, idx, &check_pat);
                        sim.apply_attack(ae);
                    }),
                    25,
                );

                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_status(idx, "collei-burst", 378, false);
                        let mut snap_ai = ai;
                        let snap = snap_for(sim, idx, &mut snap_ai);
                        sim.add_task(
                            Box::new(move |sim| burst_leap_ticks(sim, idx, burst_pos, snap)),
                            43,
                        );
                        burst_a4_ticks(sim, idx, burst_pos);
                    }),
                    25,
                );

                if sim.chars[idx].cons >= 4 {
                    collei_c4(sim, idx);
                }
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 7);

                let mut fr = init_abil_slice(67);
                fr[ATTACK] = 65;
                fr[AIM] = 65;
                fr[SWAP] = 66;
                Ok(ActionInfo::abil(fr, 65, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
