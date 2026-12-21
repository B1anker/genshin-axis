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
    t[1] = init_normal_cancel_slice(18, 35);
    t[2] = init_normal_cancel_slice(39, 61);
    t[3] = init_normal_cancel_slice(39, 63);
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
            Action::Attack => normal_action(
                sim,
                idx,
                &FRAMES,
                &HITMARKS,
                &[1.5, 1.5, 1.8, 2.0],
                Element::Physical,
                StrikeType::Slash,
                |n, i, t| T::ATTACK[n][i][t],
            ),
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
                        "Meow-teor Kick",
                        tag::ELEMENTAL_ART,
                        Element::Dendro,
                        T::SKILLPRESS[t],
                    );
                    ai.strike_type = StrikeType::Blunt;
                    let ap = sim.pat_circle_on_player(None, 3.0);
                    sim.queue_attack(
                        ai,
                        ap,
                        14,
                        14,
                        vec![particle_cb(idx, "kirara", Element::Dendro, 3.0, 18)],
                    );
                    sim.queue_char_task(idx, Box::new(move |sim| shield(sim, idx)), 14);
                    sim.set_cd_with_delay(idx, Action::Skill, 480, 12);
                    Ok(ActionInfo::abil(init_abil_slice(38), 14, AnimState::Skill))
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
                let ai = attack_info(
                    idx,
                    "Secret Art: Surprise Dispatch",
                    tag::ELEMENTAL_BURST,
                    Element::Dendro,
                    T::BURST[t],
                );
                let ap = sim.pat_circle_on_player(None, 6.0);
                sim.queue_attack(ai, ap, 38, 38, Vec::new());
                let mut mine = attack_info(
                    idx,
                    "Cat Grass Cardamom",
                    tag::ELEMENTAL_BURST,
                    Element::Dendro,
                    T::CARDAMOM[t],
                );
                mine.strike_type = StrikeType::Blunt;
                let snap = snap_for(sim, idx, &mut mine);
                let delay = params.get("mine_delay").copied().unwrap_or(180);
                for i in 0..6 {
                    let ap = sim.pat_circle_player_to_primary(2.0);
                    sim.queue_attack_with_snap(
                        mine.clone(),
                        snap.clone(),
                        ap,
                        delay + i * 18,
                        Vec::new(),
                    );
                }
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 7);
                Ok(ActionInfo::abil(init_abil_slice(58), 38, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
