use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::sim::*;
use axis_data::talents::kirara as T;
use axis_gcsl::attr::*;
use std::collections::HashMap;
pub struct KiraraKit;
const FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(13, 33);
    t[0][ATTACK] = 20;
    t[0][CHARGE] = 24;
    t[1] = init_normal_cancel_slice(18, 35);
    t[1][ATTACK] = 28;
    t[1][CHARGE] = 28;
    t[2] = init_normal_cancel_slice(39, 61);
    t[2][ATTACK] = 54;
    t[2][CHARGE] = 40;
    t[3] = init_normal_cancel_slice(39, 63);
    t[3][ATTACK] = 60;
    t
};
const HITMARKS: [&[i32]; 4] = [&[13], &[18], &[17, 39], &[39]];
fn shield(sim: &mut Sim, idx: usize) {
    let t = char_talent(sim, idx, 1);
    let hp = sim.char_max_hp(idx);
    sim.set_var(idx, "shield_hp", T::SHIELDPP[t] * hp + T::SHIELDFLAT[t]);
    sim.add_status(idx, "kirara-shield", 720, true);
    if sim.chars[idx].cons >= 6 {
        add_team_stat(sim, idx, "kirara-c6", 720, DMG_P, 0.12, true);
    }
}
impl CharacterKit for KiraraKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].ascension >= 4 {
            for skill in [true, false] {
                sim.add_attack_mod(
                    idx,
                    if skill {
                        "kirara-a4-skill"
                    } else {
                        "kirara-a4-burst"
                    },
                    -1,
                    false,
                    Box::new(move |sim, ci, ai, _, _| {
                        if (skill
                            && !matches!(
                                ai.attack_tag,
                                tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD
                            ))
                            || (!skill && ai.attack_tag != tag::ELEMENTAL_BURST)
                        {
                            return None;
                        }
                        let mut st = new_stats();
                        st[DMG_P] = sim.char_max_hp(ci) * 0.001 * if skill { 0.004 } else { 0.003 };
                        Some(st)
                    }),
                );
            }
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
                let t = char_talent(sim, idx, 0);
                const HITLAG: [&[f64]; 4] = [&[1.8], &[1.8], &[0.6, 3.0], &[3.6]];
                const RADII: [f64; 4] = [2.0, 1.8, 2.0, 2.1];
                const OFFSETS: [&[f64]; 4] = [&[0.6], &[-0.3], &[0.4, 0.9], &[1.0]];
                for i in 0..HITMARKS[n].len() {
                    let mut ai = attack_info(
                        idx,
                        format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                        T::ATTACK[n][i][t],
                    );
                    ai.strike_type = StrikeType::Slash;
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = HITLAG[n][i];
                    ai.can_be_defense_halted = true;
                    let ap = if n == 1 {
                        sim.pat_box_on_player(
                            Some(axis_core::geometry::Point::new(0.0, OFFSETS[n][i])),
                            RADII[n],
                            3.8,
                        )
                    } else {
                        sim.pat_circle_on_player(
                            Some(axis_core::geometry::Point::new(0.0, OFFSETS[n][i])),
                            RADII[n],
                        )
                    };
                    let hm = HITMARKS[n][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, Vec::new())),
                        hm,
                    );
                }
                let last = *HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &FRAMES, n, last);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let t = char_talent(sim, idx, 0);
                for i in 0..3 {
                    let mut ai = attack_info(
                        idx,
                        "Charge",
                        tag::EXTRA,
                        Element::Physical,
                        T::CHARGE[i][t],
                    );
                    ai.strike_type = StrikeType::Slash;
                    let ap = sim.pat_circle_on_player(None, 2.0);
                    sim.queue_attack(ai, ap, [20, 27, 37][i], [20, 27, 37][i], Vec::new());
                }
                Ok(ActionInfo::abil(
                    init_abil_slice(52),
                    37,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                let hold = params.get("hold").copied().unwrap_or(0);
                let t = char_talent(sim, idx, 1);
                if hold == 0 {
                    let mut ai = attack_info(
                        idx,
                        "Tail-Flicking Flying Kick",
                        tag::ELEMENTAL_ART,
                        Element::Dendro,
                        T::SKILLPRESS[t],
                    );
                    ai.icd_tag = icd_tag::NONE;
                    ai.strike_type = StrikeType::Slash;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = true;
                    let ap = sim.pat_circle_on_player(None, 2.5);
                    sim.queue_attack(
                        ai,
                        ap,
                        14,
                        14,
                        vec![particle_cb(idx, "kirara-kick", Element::Dendro, 3.0, 18)],
                    );
                    sim.queue_char_task(idx, Box::new(move |sim| shield(sim, idx)), 14);
                    sim.set_cd_with_delay(idx, Action::Skill, 480, 12);
                    let mut frames = init_abil_slice(38);
                    frames[ATTACK] = 34;
                    frames[SKILL] = 34;
                    frames[BURST] = 34;
                    frames[DASH] = 35;
                    frames[JUMP] = 35;
                    frames[SWAP] = 33;
                    Ok(ActionInfo::abil(frames, 33, AnimState::Skill))
                } else {
                    let duration = (hold * 60).clamp(1, 600);
                    let ticks = (duration / 30).max(1);
                    for i in 0..ticks {
                        let ai = attack_info(
                            idx,
                            "Urgent Neko Parcel",
                            tag::ELEMENTAL_ART_HOLD,
                            Element::Dendro,
                            T::CATDMG[t],
                        );
                        let ap = sim.pat_circle_on_player(None, 2.0);
                        sim.queue_attack(
                            ai,
                            ap,
                            36 + i * 30,
                            36 + i * 30,
                            vec![particle_cb(idx, "kirara", Element::Dendro, 1.0, 240)],
                        );
                    }
                    let hm = 36 + duration;
                    let ai = attack_info(
                        idx,
                        "Flipclaw Strike",
                        tag::ELEMENTAL_ART_HOLD,
                        Element::Dendro,
                        T::FLIPCLAWDMG[t],
                    );
                    let ap = sim.pat_circle_on_player(None, 3.5);
                    sim.queue_attack(
                        ai,
                        ap,
                        hm,
                        hm,
                        vec![particle_cb(idx, "kirara", Element::Dendro, 3.0, 18)],
                    );
                    sim.add_task(Box::new(move |sim| shield(sim, idx)), hm);
                    sim.set_cd_with_delay(idx, Action::Skill, 492 + duration, hm);
                    Ok(ActionInfo::abil(
                        init_abil_slice(hm + 32),
                        hm,
                        AnimState::Skill,
                    ))
                }
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut ai = attack_info(
                    idx,
                    "Secret Art: Surprise Dispatch",
                    tag::ELEMENTAL_BURST,
                    Element::Dendro,
                    T::BURST[t],
                );
                ai.icd_tag = icd_tag::NONE;
                ai.durability = 50.0;
                let ap = sim.pat_circle_on_player(None, 6.0);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, Vec::new())),
                    38,
                );
                let mut mine = attack_info(
                    idx,
                    "Cat Grass Cardamom Explosion",
                    tag::ELEMENTAL_BURST,
                    Element::Dendro,
                    T::CARDAMOM[t],
                );
                mine.can_be_defense_halted = true;
                mine.is_deployable = true;
                let cardamoms = if sim.chars[idx].cons >= 1 {
                    6 + ((sim.char_max_hp(idx) / 8000.0) as i32).min(4)
                } else {
                    6
                };
                let hits = params
                    .get("hits")
                    .copied()
                    .unwrap_or(2)
                    .clamp(0, cardamoms);
                let delay = params.get("mine_delay").copied().unwrap_or(180);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let snap = snap_for(sim, idx, &mut mine);
                        let initial_mine = mine.clone();
                        let initial_snap = snap.clone();
                        sim.queue_char_task(
                            idx,
                            Box::new(move |sim| {
                                for _ in 0..hits {
                                    let ap = sim.pat_circle_player_to_primary(2.0);
                                    sim.queue_attack_with_snap(
                                        initial_mine.clone(),
                                        initial_snap.clone(),
                                        ap,
                                        0,
                                        Vec::new(),
                                    );
                                }
                            }),
                            (delay - 34).max(0),
                        );
                        sim.queue_char_task(
                            idx,
                            Box::new(move |sim| {
                                for i in 0..cardamoms - hits {
                                    let ap = sim.pat_circle_player_to_primary(2.0);
                                    sim.queue_attack_with_snap(
                                        mine.clone(),
                                        snap.clone(),
                                        ap,
                                        i * 18,
                                        Vec::new(),
                                    );
                                }
                            }),
                            800 - 34,
                        );
                    }),
                    34,
                );
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 7);
                let mut frames = init_abil_slice(58);
                frames[ATTACK] = 57;
                frames[SKILL] = 57;
                frames[DASH] = 52;
                frames[JUMP] = 52;
                frames[SWAP] = 57;
                Ok(ActionInfo::abil(frames, 52, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
