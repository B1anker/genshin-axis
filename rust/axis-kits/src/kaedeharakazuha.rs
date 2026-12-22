use crate::common::*;
use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::kaedeharakazuha as T;
use axis_gcsl::attr::*;
use std::collections::HashMap;

pub struct KaedeharaKazuhaKit;
const FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(13, 21);
    t[1] = init_normal_cancel_slice(11, 20);
    t[2] = init_normal_cancel_slice(25, 33);
    t[3] = init_normal_cancel_slice(15, 38);
    t[4] = init_normal_cancel_slice(27, 72);
    t
};
const HITMARKS: [&[i32]; 5] = [&[13], &[11], &[16, 25], &[15], &[15, 19, 27]];
const RADII: [f64; 5] = [1.5, 1.5, 1.5, 1.5, 2.2];
fn absorb(sim: &Sim) -> Element {
    for ele in [
        Element::Pyro,
        Element::Hydro,
        Element::Electro,
        Element::Cryo,
    ] {
        if sim.enemies.iter().any(|e| e.has_aura(ele)) {
            return ele;
        }
    }
    Element::NoElement
}
fn ele_code(ele: Element) -> f64 {
    match ele {
        Element::Pyro => 1.0,
        Element::Hydro => 2.0,
        Element::Electro => 3.0,
        Element::Cryo => 4.0,
        _ => 0.0,
    }
}
fn from_code(v: f64) -> Element {
    match v as i32 {
        1 => Element::Pyro,
        2 => Element::Hydro,
        3 => Element::Electro,
        4 => Element::Cryo,
        _ => Element::NoElement,
    }
}
impl CharacterKit for KaedeharaKazuhaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        crate::common::utility_dash(sim, idx);
        sim.subscribe(EV_ENEMY_DAMAGE, "kazuha-a4", move |sim, ev| {
            let Event::EnemyDamage {
                actor, attack_tag, ..
            } = ev
            else {
                return;
            };
            if *actor != idx || sim.chars[idx].ascension < 4 {
                return;
            }
            let ele = match *attack_tag {
                tag::SWIRL_PYRO => Element::Pyro,
                tag::SWIRL_HYDRO => Element::Hydro,
                tag::SWIRL_ELECTRO => Element::Electro,
                tag::SWIRL_CRYO => Element::Cryo,
                _ => return,
            };
            let value = sim.stat(idx, EM) * 0.0004;
            add_team_stat(sim, idx, "kazuha-a4", 480, ele.dmg_stat(), value, true);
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
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                const HITLAG: [&[f64]; 5] = [&[1.8], &[1.8], &[0.6, 3.0], &[3.6], &[0.0, 0.0, 0.0]];
                const FACTOR: [&[f64]; 5] = [&[0.01], &[0.01], &[0.01, 0.01], &[0.01], &[0.05, 0.05, 0.05]];
                const DEF_HALT: [&[bool]; 5] = [&[true], &[true], &[false, true], &[true], &[true, false, true]];
                for i in 0..HITMARKS[n].len() {
                    let mut ai = attack_info(
                        idx,
                        format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                        T::ATTACK[n][i][t],
                    );
                    ai.strike_type = StrikeType::Slash;
                    ai.hitlag_halt_frames = HITLAG[n][i];
                    ai.hitlag_factor = FACTOR[n][i];
                    ai.can_be_defense_halted = DEF_HALT[n][i];
                    let ap = sim.pat_circle_on_player(None, RADII[n]);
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
                for i in 0..2 {
                    let mut ai = attack_info(
                        idx,
                        "Charge",
                        tag::EXTRA,
                        Element::Physical,
                        T::CHARGE[i][t],
                    );
                    ai.strike_type = StrikeType::Slash;
                    let ap = sim.pat_circle_on_player(None, 2.2);
                    sim.queue_attack(ai, ap, 20, 20, Vec::new());
                }
                Ok(ActionInfo::abil(
                    init_abil_slice(55),
                    20,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                let hold = params.get("hold").copied().unwrap_or(0) != 0;
                let t = char_talent(sim, idx, 1);
                let mult = if hold { T::SKILLHOLD[t] } else { T::SKILL[t] };
                let mut ai = attack_info(
                    idx,
                    if hold {
                        "Chihayaburu (Hold)"
                    } else {
                        "Chihayaburu (Press)"
                    },
                    tag::ELEMENTAL_ART,
                    Element::Anemo,
                    mult,
                );
                ai.strike_type = StrikeType::Default;
                let ap = sim.pat_circle_on_player(None, if hold { 9.0 } else { 5.0 });
                let particles = if hold { 4.0 } else { 3.0 };
                sim.queue_attack(
                    ai,
                    ap,
                    0,
                    if hold { 33 } else { 10 },
                    vec![particle_cb(
                        idx,
                        "kaedeharakazuha",
                        Element::Anemo,
                        particles,
                        12,
                    )],
                );
                if sim.chars[idx].ascension >= 1 {
                    sim.add_task(
                        Box::new(move |sim| {
                            let ele = absorb(sim);
                            if ele != Element::NoElement {
                                let mut ai =
                                    attack_info(idx, "Chihayaburu (Absorb)", tag::PLUNGE, ele, 2.0);
                                ai.icd_tag = icd_tag::NONE;
                                let ap = sim.pat_circle_on_player(None, 5.0);
                                sim.queue_attack(ai, ap, 0, if hold { 41 } else { 36 }, Vec::new());
                            }
                        }),
                        1,
                    );
                }
                sim.set_cd_with_delay(
                    idx,
                    Action::Skill,
                    if hold { 540 } else { 360 },
                    if hold { 31 } else { 8 },
                );
                Ok(ActionInfo::abil(
                    simple_ability_frames(if hold { 175 } else { 77 }, if hold { 33 } else { 10 }),
                    if hold { 33 } else { 10 },
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut initial = attack_info(
                    idx,
                    "Kazuha Slash",
                    tag::ELEMENTAL_BURST,
                    Element::Anemo,
                    T::BURSTSLASH[t],
                );
                initial.icd_tag = icd_tag::NONE;
                initial.strike_type = StrikeType::Slash;
                initial.durability = 50.0;
                initial.hitlag_halt_frames = 3.0;
                initial.hitlag_factor = 0.05;
                let ap =
                    sim.pat_circle_on_player(Some(axis_core::geometry::Point::new(0.0, 1.0)), 9.0);
                sim.queue_attack(initial, ap.clone(), 82, 82, Vec::new());
                let mut dot = attack_info(
                    idx,
                    "Kazuha Slash (DoT)",
                    tag::ELEMENTAL_BURST,
                    Element::Anemo,
                    T::BURSTDOT[t],
                );
                dot.icd_tag = icd_tag::NONE;
                let snap = snap_for(sim, idx, &mut dot);
                let mut absorbed = attack_info(
                    idx,
                    "Kazuha Slash (Absorb DoT)",
                    tag::ELEMENTAL_BURST,
                    Element::NoElement,
                    T::BURSTELEDOT[t],
                );
                absorbed.icd_tag = icd_tag::NONE;
                let absorb_snap = snap_for(sim, idx, &mut absorbed);
                sim.add_task(
                    Box::new(move |sim| {
                        sim.set_var(idx, "q_absorb", ele_code(absorb(sim)));
                    }),
                    81,
                );
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        for i in 0..5 {
                            let dot = dot.clone();
                            let snap = snap.clone();
                            let absorbed = absorbed.clone();
                            let absorb_snap = absorb_snap.clone();
                            let ap = ap.clone();
                            sim.add_task(
                                Box::new(move |sim| {
                                    let ele = from_code(sim.var(idx, "q_absorb"));
                                    if ele != Element::NoElement {
                                        let mut ai = absorbed;
                                        ai.element = ele;
                                        sim.queue_attack_with_snap(
                                            ai,
                                            absorb_snap,
                                            ap.clone(),
                                            0,
                                            Vec::new(),
                                        );
                                    }
                                    sim.queue_attack_with_snap(dot, snap, ap, 0, Vec::new());
                                }),
                                57 + i * 117,
                            );
                        }
                    }),
                    83,
                );
                if sim.chars[idx].cons >= 1 {
                    sim.reset_action_cooldown(idx, Action::Skill);
                }
                if sim.chars[idx].cons >= 2 {
                    add_team_stat(sim, idx, "kazuha-c2", 527, EM, 200.0, true);
                }
                if sim.chars[idx].cons >= 6 {
                    sim.add_task(
                        Box::new(move |sim| {
                            set_infusion(sim, idx, "kazuha-c6", Element::Anemo, 300);
                            sim.add_attack_mod(
                                idx,
                                "kazuha-c6-dmg",
                                300,
                                true,
                                Box::new(|sim, ci, ai, _, _| {
                                    if !matches!(
                                        ai.attack_tag,
                                        tag::NORMAL | tag::EXTRA | tag::PLUNGE
                                    ) {
                                        return None;
                                    }
                                    let mut st = new_stats();
                                    st[DMG_P] = sim.stat(ci, EM) * 0.002;
                                    Some(st)
                                }),
                            );
                        }),
                        83,
                    );
                }
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 4);
                let mut fr = init_abil_slice(93);
                fr[ATTACK] = 92;
                fr[SKILL] = 92;
                fr[DASH] = 92;
                fr[SWAP] = 90;
                Ok(ActionInfo::abil(fr, 90, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
