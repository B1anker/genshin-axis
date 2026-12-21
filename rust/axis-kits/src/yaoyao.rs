use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::yaoyao as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct YaoyaoKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(13, 28);
    t[0][ATTACK] = 22;
    t[0][CHARGE] = 22;
    t[1] = init_normal_cancel_slice(16, 31);
    t[1][ATTACK] = 22;
    t[1][CHARGE] = 25;
    t[2] = init_normal_cancel_slice(31, 51);
    t[2][ATTACK] = 41;
    t[2][CHARGE] = 37;
    t[3] = init_normal_cancel_slice(21, 59);
    t[3][WALK] = 54;
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[13], &[16], &[12, 31], &[21]];
const ATTACK_HALT: [&[f64]; 4] = [&[0.06], &[0.06], &[0.0, 0.01], &[0.09]];
const ATTACK_DEF_HALT: [&[bool]; 4] = [&[true], &[true], &[false, true], &[true]];
const ATTACK_OFFSETS: [f64; 4] = [0.0, 0.5, 0.5, 0.5];
const ATTACK_FAN: [f64; 4] = [360.0, 270.0, 270.0, 360.0];

const SKILL_CD_START: i32 = 15;
const YUEGUI_THROW_SPAWN: i32 = 48;
const BURST_KEY: &str = "yaoyaoburst";
const BURST_INITIAL_HITMARK: i32 = 16;
const BURST_DUR: i32 = 360;
const PARTICLE_ICD_KEY: &str = "skill-particle-icd";

fn skill_radish_tick(sim: &mut Sim, idx: usize, src: i32, ticks_left: i32, snap: Snapshot) {
    if ticks_left <= 0 || sim.ivar(idx, "yuegui_src") != src {
        return;
    }
    let in_burst = sim.mod_active(idx, BURST_KEY);
    // Match Go yuegui.throw(): target selection (and RNG draw) runs before the 12f travel delay.
    let cands: Vec<usize> = (0..sim.enemies.len()).collect();
    let primary = if cands.is_empty() {
        sim.primary_enemy_idx()
    } else {
        cands[sim.rng.intn(cands.len() as i32) as usize]
    };
    let snap_c = snap.clone();
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let in_b = in_burst || sim.mod_active(idx, BURST_KEY);
            let talent = char_talent(sim, idx, if in_b { 2 } else { 1 });
            let mut ai = if in_b {
                let mut a = AttackInfo::new(idx, "Radish (Burst)", tag::ELEMENTAL_BURST, Element::Dendro);
                a.icd_tag = icd_tag::ELEMENTAL_BURST;
                a.icd_group = icd_group::YAOYAO_RADISH_BURST;
                a.mult = T::BURSTRADISHDMG[talent];
                a
            } else {
                let mut a = AttackInfo::new(idx, "Radish (Skill)", tag::ELEMENTAL_ART, Element::Dendro);
                a.icd_tag = icd_tag::ELEMENTAL_ART;
                a.icd_group = icd_group::YAOYAO_RADISH_SKILL;
                a.mult = T::SKILLRADISHDMG[talent];
                a
            };
            ai.strike_type = StrikeType::Default;
            ai.durability = 25.0;
            ai.can_be_defense_halted = true;
            ai.is_deployable = true;
            let ap = sim.pat_circle_on_enemy(primary, 2.0);
            let pcb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
                    return;
                }
                sim.add_status(idx, PARTICLE_ICD_KEY, 90, true);
                let delay = sim.chars[idx].particle_delay;
                sim.queue_particle("yaoyao", 1.0, Element::Dendro, delay);
            }));
            sim.queue_attack_with_snap(ai, snap_c.clone(), ap, 1, vec![pcb]);
            let heal_src = if in_b {
                T::BURSTRADISHHEALING[0][talent] * stats_max_hp(&snap_c.stats) + T::BURSTRADISHHEALING[1][talent]
            } else {
                T::SKILLRADISHHEALING[0][talent] * stats_max_hp(&snap_c.stats) + T::SKILLRADISHHEALING[1][talent]
            };
            let bonus = snap_c.stats[HEAL];
            if in_b {
                let n = sim.chars.len();
                for ch in 0..n {
                    sim.heal(idx, ch, "Yuegui Burst Heal", heal_src, bonus);
                }
            } else {
                let active = sim.active;
                sim.heal(idx, active, "Yuegui Skill", heal_src, bonus);
            }
        }),
        12,
    );
    sim.add_task(Box::new(move |sim| skill_radish_tick(sim, idx, src, ticks_left - 1, snap)), 60);
}

fn burst_radish_tick(sim: &mut Sim, idx: usize, src: i32, ticks_left: i32, snap: Snapshot) {
    if ticks_left <= 0 || !sim.mod_active(idx, BURST_KEY) || sim.ivar(idx, "burst_src") != src {
        return;
    }
    // Match Go yuegui.throw(): target selection (and RNG draw) runs before the 12f travel delay.
    let cands: Vec<usize> = (0..sim.enemies.len()).collect();
    let primary = if cands.is_empty() {
        sim.primary_enemy_idx()
    } else {
        cands[sim.rng.intn(cands.len() as i32) as usize]
    };
    let snap_c = snap.clone();
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let talent = char_talent(sim, idx, 2);
            let mut ai = AttackInfo::new(idx, "Radish (Burst)", tag::ELEMENTAL_BURST, Element::Dendro);
            ai.icd_tag = icd_tag::ELEMENTAL_BURST;
            ai.icd_group = icd_group::YAOYAO_RADISH_BURST;
            ai.strike_type = StrikeType::Default;
            ai.durability = 25.0;
            ai.mult = T::BURSTRADISHDMG[talent];
            ai.can_be_defense_halted = true;
            ai.is_deployable = true;
            let ap = sim.pat_circle_on_enemy(primary, 2.0);
            sim.queue_attack_with_snap(ai, snap_c.clone(), ap, 1, Vec::new());
            let heal_src = T::BURSTRADISHHEALING[0][talent] * stats_max_hp(&snap_c.stats) + T::BURSTRADISHHEALING[1][talent];
            let bonus = snap_c.stats[HEAL];
            let n = sim.chars.len();
            for ch in 0..n {
                sim.heal(idx, ch, "Yuegui Burst Heal", heal_src, bonus);
            }
        }),
        12,
    );
    sim.add_task(Box::new(move |sim| burst_radish_tick(sim, idx, src, ticks_left - 1, snap)), 60);
}

impl CharacterKit for YaoyaoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "yuegui_src", -1.0);
        sim.set_var(idx, "burst_src", -1.0);
        sim.subscribe(EV_CHARACTER_SWAP, &format!("yaoyao-exit-{idx}"), move |sim, _| {
            if sim.mod_active(idx, BURST_KEY) {
                sim.delete_mod(idx, BURST_KEY);
                sim.set_var(idx, "burst_src", -1.0);
            }
        });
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
            Action::Attack => {
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hms = ATTACK_HITMARKS[nc];
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let ap = if nc == 0 {
                        sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 1.2, 3.0)
                    } else {
                        let r = if nc == 3 { 2.2 } else { 2.0 };
                        sim.pat_circle_fan_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), r, ATTACK_FAN[nc])
                    };
                    sim.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                sim.add_core_status("yuegui", 600 + YUEGUI_THROW_SPAWN);
                let src = sim.f;
                sim.set_var(idx, "yuegui_src", src as f64);
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Radish (Skill)", tag::ELEMENTAL_ART, Element::Dendro);
                ai.mult = T::SKILLRADISHDMG[talent];
                let snap = snap_for(sim, idx, &mut ai);
                sim.add_task(
                    Box::new(move |sim| skill_radish_tick(sim, idx, src, 10, snap)),
                    SKILL_CD_START + YUEGUI_THROW_SPAWN + 29,
                );
                if sim.chars[idx].cons >= 4 {
                    let hp = sim.char_max_hp(idx);
                    let em = (hp * 0.003).min(120.0);
                    let f: StatFn = Box::new(move |_, _| {
                        let mut st = new_stats();
                        st[EM] = em;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "yaoyao-c4", 480, true, EM, false, f, None);
                }
                sim.set_cd_with_delay(idx, Action::Skill, 900, SKILL_CD_START);
                let mut fr = init_abil_slice(52);
                fr[DASH] = 49;
                fr[JUMP] = 48;
                fr[SWAP] = 50;
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Moonjade Descent", tag::ELEMENTAL_BURST, Element::Dendro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURSTDMG[talent];
                ai.hitlag_halt_frames = 0.02 * 60.0;
                ai.hitlag_factor = 0.05;
                let ap = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai.clone(), ap, BURST_INITIAL_HITMARK, BURST_INITIAL_HITMARK, Vec::new());

                let src = sim.f;
                sim.set_var(idx, "burst_src", src as f64);
                sim.add_status(idx, BURST_KEY, BURST_DUR, false);
                let snap = snap_for(sim, idx, &mut ai);
                for &delay in &[104, 162, 221] {
                    let s = snap.clone();
                    let ticks = ((BURST_DUR - delay - 29) / 60).max(0) + 1;
                    sim.add_task(Box::new(move |sim| burst_radish_tick(sim, idx, src, ticks, s)), delay + 29);
                }
                sim.set_cd(idx, Action::Burst, 1200);
                sim.consume_energy(idx, 7);
                let mut fr = init_abil_slice(63);
                fr[ATTACK] = 58;
                fr[SKILL] = 57;
                fr[DASH] = 58;
                fr[JUMP] = 57;
                fr[SWAP] = 56;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
