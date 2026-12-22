use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::AttackPattern;
use axis_core::sim::*;
use axis_core::stellar::POLESTAR_FIELD_KEY;
use axis_data::talents::yaemiko as T;
use axis_gcsl::attr::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

fn attack_info(idx: usize, name: impl Into<String>, attack_tag: i32, element: Element, mult: f64) -> AttackInfo {
    let name = name.into();
    let mut ai = AttackInfo::new(idx, &name, attack_tag, element);
    ai.icd_tag = match attack_tag {
        tag::NORMAL => icd_tag::NORMAL_ATTACK,
        tag::EXTRA => icd_tag::EXTRA_ATTACK,
        tag::ELEMENTAL_ART => icd_tag::ELEMENTAL_ART,
        tag::ELEMENTAL_BURST => icd_tag::ELEMENTAL_BURST,
        _ => icd_tag::NONE,
    };
    ai.durability = 25.0;
    ai.mult = mult;
    ai
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, "yaemiko-particle-icd") {
            return;
        }
        sim.add_status(idx, "yaemiko-particle-icd", 150, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("yaemiko", 1.0, Element::Electro, delay);
    }))
}

fn add_stat(sim: &mut Sim, idx: usize, key: &str, duration: i32, stat: usize, value: f64) {
    let amount: StatFn = Box::new(move |_, _| {
        let mut stats = new_stats();
        stats[stat] = value;
        Some(stats)
    });
    sim.add_stat_mod(idx, key, duration, true, stat, false, amount, None);
}

fn add_team_stat(sim: &mut Sim, key: &str, duration: i32, stat: usize, value: f64) {
    for ci in 0..sim.chars.len() {
        add_stat(sim, ci, key, duration, stat, value);
    }
}

pub struct YaeMikoKit;
const FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(14, 28);
    t[0][ATTACK] = 16;
    t[1] = init_normal_cancel_slice(22, 40);
    t[1][ATTACK] = 36;
    t[2] = init_normal_cancel_slice(33, 79);
    t[2][CHARGE] = 74;
    t
};
const HITMARKS: [&[i32]; 3] = [&[14], &[22], &[33]];
const RADII: [f64; 3] = [0.5, 0.5, 1.0];
fn totem_count(sim: &Sim, idx: usize) -> usize {
    (0..3)
        .filter(|i| sim.ivar(idx, &format!("totem_{i}")) > 0)
        .count()
}
fn revelation(sim: &Sim, idx: usize) -> bool {
    *sim.chars[idx].params.get("revelation").unwrap_or(&1) > 0
}

fn radiance_conduct(sim: &Sim, idx: usize) -> bool {
    revelation(sim, idx) && sim.mod_active(idx, POLESTAR_FIELD_KEY)
}

fn revelation_enhance(sim: &mut Sim, idx: usize, ai: &mut AttackInfo) -> Option<AttackCallback> {
    if !revelation(sim, idx)
        || !sim.mod_active(idx, "yae-revelation")
        || sim.mod_active(idx, "yae-revelation-icd")
    {
        return None;
    }
    sim.add_status(idx, "yae-revelation-icd", 150, true);
    sim.delete_mod(idx, "yae-revelation");
    let flat = 0.8 * total_atk(sim, idx);
    ai.flat_dmg += flat;
    if sim.tracing {
        let mut src = TraceSource::base("skill-flat", "skill", flat);
        src.source = Some(idx);
        ai.trace_flat.push(src);
    }
    if !radiance_conduct(sim, idx) {
        return None;
    }
    let done = Rc::new(RefCell::new(false));
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || *done.borrow() {
            return;
        }
        *done.borrow_mut() = true;
        let mut extra = AttackInfo::new(idx, "Sesshou Sakura (Stellar-Conduct)", tag::DIRECT_STELLAR_CONDUCT, Element::Electro);
        extra.strike_type = StrikeType::Pierce;
        extra.mult = 2.0;
        extra.ignore_def_percent = 1.0;
        sim.queue_attack(extra, AttackPattern::single_target(cb.target_key), 12, 12, Vec::new());
    })))
}

fn a1_on_skill_pop(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 || !revelation(sim, idx) {
        return;
    }
    let radiance = radiance_conduct(sim, idx);
    let mut ai = attack_info(
        idx,
        if radiance { "Yae A1 (Stellar-Conduct)" } else { "Yae A1" },
        if radiance { tag::DIRECT_STELLAR_CONDUCT } else { tag::NONE },
        Element::Electro,
        if radiance { 0.5 } else { 0.4 },
    );
    ai.durability = 0.0;
    if radiance {
        ai.ignore_def_percent = 1.0;
    }
    let ap = sim.pat_circle_player_to_primary(0.5);
    sim.queue_attack(ai, ap, 64, 64, Vec::new());
}

fn totem_tick(sim: &mut Sim, idx: usize, src: i32) {
    if !(0..3).any(|i| sim.ivar(idx, &format!("totem_{i}")) == src) {
        return;
    }
    let enemy_count = sim.enemies.len() as i32;
    sim.rng.intn(enemy_count);
    let count = totem_count(sim, idx);
    let level = (count + if sim.chars[idx].cons >= 2 { 1 } else { 0 }).clamp(1, 4) - 1;
    let mut ai = attack_info(
        idx,
        "Sesshou Sakura Tick",
        tag::ELEMENTAL_ART,
        Element::Electro,
        T::SKILL[level][char_talent(sim, idx, 1)],
    );
    if sim.chars[idx].cons >= 6 {
        ai.ignore_def_percent = 0.45;
    }
    let enhance = revelation_enhance(sim, idx, &mut ai);
    let ap = sim.pat_circle_player_to_primary(0.5);
    let mut callbacks = vec![particle_cb(idx)];
    if let Some(cb) = enhance {
        callbacks.push(cb);
    }
    sim.queue_attack(ai, ap, 1, 1, callbacks);
    if sim.chars[idx].cons >= 4 {
        add_team_stat(sim, "yae-c4", 300, ELECTRO_P, 0.2);
    }
    sim.add_task(Box::new(move |sim| totem_tick(sim, idx, src)), 176);
}
fn make_totem(sim: &mut Sim, idx: usize) {
    let count = totem_count(sim, idx);
    if count == 3 {
        for i in 0..2 {
            let next = sim.var(idx, &format!("totem_{}", i + 1));
            sim.set_var(idx, &format!("totem_{i}"), next);
        }
        sim.set_var(idx, "totem_2", 0.0);
        a1_on_skill_pop(sim, idx);
    }
    let slot = (0..3)
        .find(|i| sim.ivar(idx, &format!("totem_{i}")) == 0)
        .unwrap();
    let src = sim.f;
    sim.set_var(idx, &format!("totem_{slot}"), src as f64);
    sim.set_var(idx, "totems", totem_count(sim, idx) as f64);
    sim.add_task(Box::new(move |sim| totem_tick(sim, idx, src)), 86);
    sim.add_task(
        Box::new(move |sim| {
            if sim.ivar(idx, &format!("totem_{slot}")) == src {
                sim.set_var(idx, &format!("totem_{slot}"), 0.0);
                sim.set_var(idx, "totems", totem_count(sim, idx) as f64);
            }
        }),
        900 + if revelation(sim, idx) { 600 } else { 0 } - 34,
    );
}
impl CharacterKit for YaeMikoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let cd = &mut sim.chars[idx].cooldowns[Action::Skill.index()];
        cd.additional = 2;
        cd.max_charges = 3;
        cd.charges = 3;
        if revelation(sim, idx) {
            for event in [EV_SUPERCONDUCT, EV_STELLAR_CONDUCT] {
                sim.subscribe(event, "yae-revelation", move |sim, _| {
                    sim.add_status(idx, "yae-revelation", 480, true);
                });
            }
        }
        if sim.chars[idx].ascension >= 4 {
            sim.add_attack_mod(
                idx,
                "yaemiko-a4",
                -1,
                false,
                Box::new(|sim, ci, ai, _, _| {
                    if ai.attack_tag != tag::ELEMENTAL_ART {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = sim.stat(ci, EM) * 0.0015;
                    Some(st)
                }),
            );
        }
        Ok(())
    }
    fn condition(
        &mut self,
        sim: &Sim,
        idx: usize,
        fields: &[String],
    ) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("totems") => Some(Ok(totem_count(sim, idx) as f64)),
            _ => None,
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
                let travel = params.get("travel").copied().unwrap_or(10);
                let n = sim.chars[idx].normal_counter as usize;
                let ai = attack_info(
                    idx,
                    format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Electro,
                    T::ATTACK[n][char_talent(sim, idx, 0)],
                );
                let ap = sim.pat_circle_player_to_primary(RADII[n]);
                sim.queue_attack(ai, ap, 0, HITMARKS[n][0] + travel, Vec::new());
                let info = normal_attack_info(sim, idx, &FRAMES, n, HITMARKS[n][0]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let windup = if matches!(
                    sim.anim_state,
                    AnimState::NormalAttack | AnimState::ChargeAttack
                ) {
                    15
                } else {
                    0
                };
                let ai = attack_info(
                    idx,
                    "Charge",
                    tag::EXTRA,
                    Element::Electro,
                    T::CHARGE[char_talent(sim, idx, 0)],
                );
                for i in 0..5 {
                    let ap = sim.pat_circle_player_to_primary(0.5);
                    sim.queue_attack(
                        ai.clone(),
                        ap,
                        90 + i * 9 - windup,
                        90 + i * 9 - windup,
                        Vec::new(),
                    );
                }
                Ok(ActionInfo::abil(
                    init_abil_slice(96 - windup),
                    90 - windup,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                sim.add_task(Box::new(move |sim| make_totem(sim, idx)), 34);
                sim.set_cd_with_delay(idx, Action::Skill, 240, 16);
                let mut fr = init_abil_slice(37);
                fr[CHARGE] = 36;
                fr[BURST] = 36;
                fr[DASH] = 20;
                fr[JUMP] = 20;
                fr[SWAP] = 20;
                Ok(ActionInfo::abil(fr, 20, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = attack_info(
                    idx,
                    "Great Secret Art: Tenko Kenshin",
                    tag::ELEMENTAL_BURST,
                    Element::Electro,
                    T::BURST[0][talent],
                );
                ai.icd_tag = icd_tag::NONE;
                let ap = sim.pat_circle_on_player(None, 7.0);
                sim.queue_attack(ai, ap.clone(), 100, 100, Vec::new());
                let count = totem_count(sim, idx);
                for i in 0..count {
                    let mut bolt = attack_info(
                        idx,
                        "Tenko Thunderbolt",
                        tag::ELEMENTAL_BURST,
                        Element::Electro,
                        T::BURST[1][talent],
                    );
                    bolt.icd_tag = icd_tag::NONE;
                    sim.queue_attack(
                        bolt,
                        ap.clone(),
                        154 + i as i32 * 24,
                        154 + i as i32 * 24,
                        Vec::new(),
                    );
                    if sim.chars[idx].cons >= 1 {
                        sim.add_task(
                            Box::new(move |sim| sim.add_energy(idx, "yae-c1", 8.0)),
                            154 + i as i32 * 24,
                        );
                    }
                    if sim.chars[idx].ascension >= 1 {
                        sim.reset_action_cooldown(idx, Action::Skill);
                    }
                }
                // Revelation is enabled by default in Go and preserves the totems.
                sim.consume_energy(idx, 2);
                sim.set_cd(idx, Action::Burst, 1320);
                let mut fr = init_abil_slice(114);
                fr[ATTACK] = 112;
                fr[SKILL] = 113;
                fr[DASH] = 103;
                fr[JUMP] = 104;
                fr[SWAP] = 101;
                Ok(ActionInfo::abil(fr, 101, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
