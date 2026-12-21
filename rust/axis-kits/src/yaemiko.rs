use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::sim::*;
use axis_data::talents::yaemiko as T;
use axis_gcsl::attr::*;
use std::collections::HashMap;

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
    let ap = sim.pat_circle_player_to_primary(0.5);
    sim.queue_attack(
        ai,
        ap,
        1,
        1,
        vec![particle_cb(idx, "yaemiko", Element::Electro, 1.0, 150)],
    );
    if sim.chars[idx].cons >= 4 {
        add_team_stat(sim, idx, "yae-c4", 300, ELECTRO_P, 0.2, true);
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
        1466,
    );
}
impl CharacterKit for YaeMikoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let cd = &mut sim.chars[idx].cooldowns[Action::Skill.index()];
        cd.additional = 2;
        cd.max_charges = 3;
        cd.charges = 3;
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
                let ai = attack_info(
                    idx,
                    "Great Secret Art: Tenko Kenshin",
                    tag::ELEMENTAL_BURST,
                    Element::Electro,
                    T::BURST[0][talent],
                );
                let ap = sim.pat_circle_on_player(None, 6.0);
                sim.queue_attack(ai, ap.clone(), 100, 100, Vec::new());
                let count = totem_count(sim, idx);
                for i in 0..count {
                    let bolt = attack_info(
                        idx,
                        "Tenko Thunderbolt",
                        tag::ELEMENTAL_BURST,
                        Element::Electro,
                        T::BURST[1][talent],
                    );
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
