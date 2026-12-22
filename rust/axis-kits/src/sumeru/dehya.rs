use std::cell::RefCell;
use std::collections::HashMap;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::dehya as T;
use axis_gcsl::attr::*;

use crate::kit::*;

const FIELD_STATUS: &str = "dehya-field-status";
const SKILL_ICD: &str = "dehya-skill-icd";
const BURST_STATUS: &str = "dehya-burst";
const KICK_STATUS: &str = "dehya-burst-kick";
const SKILL_HITMARK: i32 = 20;
const SKILL_RECAST_HITMARK: i32 = 40;
const BURST_PUNCH1_HITMARK: i32 = 105;
const BURST_PUNCH_SLOW_HITMARK: i32 = 50;
const BURST_KICK_HITMARK: i32 = 46;
const BURST_DURATION: i32 = 246;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(22, 31);
    t[1] = init_normal_cancel_slice(26, 34);
    t[2] = init_normal_cancel_slice(26, 43);
    t[3] = init_normal_cancel_slice(41, 85);
    t
};
const ATTACK_HITMARKS: [i32; 4] = [22, 26, 26, 41];
const ATTACK_POISE: [f64; 4] = [93.33, 92.72, 115.14, 143.17];
const ATTACK_HITLAG: [f64; 4] = [0.09, 0.10, 0.08, 0.12];
const ATTACK_HITBOXES: [[f64; 2]; 4] = [[2.2, 0.0], [2.3, 4.3], [1.8, 0.0], [3.0, 4.3]];
const ATTACK_OFFSETS: [f64; 4] = [0.5, -1.3, 0.5, -0.8];
const PUNCH_HITMARKS: [i32; 16] = [
    30, 30, 28, 27, 27, 27, 27, 27, 27, 27, 27, 27, 27, 27, 27, 27,
];

#[derive(Clone)]
struct DehyaState {
    has_recast_skill: bool,
    has_c2_damage_buff: bool,
    skill_area_x: f64,
    skill_area_y: f64,
    skill_attack_info: Option<AttackInfo>,
    skill_snapshot: Option<Snapshot>,
    sanctum_saved_dur: i32,
    sanctum_icd: i32,
    burst_counter: i32,
    burst_hit_src: i32,
    blood: f64,
    dot_queued: bool,
    c6_count: i32,
}

impl DehyaState {
    fn new() -> Self {
        DehyaState {
            has_recast_skill: false,
            has_c2_damage_buff: false,
            skill_area_x: 0.0,
            skill_area_y: 0.0,
            skill_attack_info: None,
            skill_snapshot: None,
            sanctum_saved_dur: 0,
            sanctum_icd: 0,
            burst_counter: 0,
            burst_hit_src: 0,
            blood: 0.0,
            dot_queued: false,
            c6_count: 0,
        }
    }
}

thread_local! {
    static STATES: RefCell<HashMap<usize, DehyaState>> = RefCell::new(HashMap::new());
}

fn ensure_state(idx: usize) {
    STATES.with(|s| {
        let mut m = s.borrow_mut();
        if !m.contains_key(&idx) {
            m.insert(idx, DehyaState::new());
        }
    });
}

fn read_state<T>(idx: usize, f: impl FnOnce(&DehyaState) -> T) -> T {
    ensure_state(idx);
    STATES.with(|s| f(s.borrow().get(&idx).unwrap()))
}

fn update_state<T>(idx: usize, f: impl FnOnce(&mut DehyaState) -> T) -> T {
    ensure_state(idx);
    STATES.with(|s| f(s.borrow_mut().get_mut(&idx).unwrap()))
}

fn a1_reduction(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    if sim.mod_active(idx, "dehya-a1-icd") {
        return;
    }
    sim.add_status(idx, "dehya-a1-icd", 2 * 60, true);
    sim.add_status(idx, "dehya-a1-reduction", 6 * 60, true);
}

fn pick_up_field(sim: &mut Sim, idx: usize) {
    a1_reduction(sim, idx);
    let icd = sim.mod_duration(idx, SKILL_ICD);
    let dur = sim.mod_duration(idx, FIELD_STATUS) + 24;
    update_state(idx, |st| {
        st.sanctum_icd = icd;
        st.sanctum_saved_dur = dur;
    });
    sim.add_task(
        Box::new(move |sim| {
            sim.delete_mod(idx, FIELD_STATUS);
        }),
        1,
    );
}

fn add_field(sim: &mut Sim, idx: usize, dur: i32) {
    sim.add_status(idx, FIELD_STATUS, dur, false);
    let talent = char_talent(sim, idx, 1);
    let max_hp = sim.char_max_hp(idx);
    let mut ai = AttackInfo::new(
        idx,
        "Molten Inferno (DoT)",
        tag::ELEMENTAL_ART,
        Element::Pyro,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLDOTATK[talent];
    ai.flat_dmg = (c1_flat(sim, idx, 0.036) + T::SKILLDOTHP[talent]) * max_hp;
    ai.hitlag_halt_frames = 0.02 * 60.0;
    ai.hitlag_factor = 0.01;
    ai.is_deployable = true;
    let snap = sim.make_snapshot(idx, &mut ai);
    update_state(idx, |st| {
        st.skill_attack_info = Some(ai);
        st.skill_snapshot = Some(snap);
    });
}

const SELF_DOT: &str = "Redmane's Blood";

fn a4_heal(sim: &mut Sim, idx: usize, ratio: f64) {
    let src = ratio * sim.char_max_hp(idx);
    let bonus = sim.stat(idx, HEAL);
    sim.heal(idx, idx, "Stalwart and True (A4)", src, bonus);
}
fn a4_dot(sim: &mut Sim, idx: usize, left: i32) {
    if left > 0 {
        later(sim, idx, 120, move |sim| {
            a4_heal(sim, idx, 0.06);
            a4_dot(sim, idx, left - 1);
        });
    }
}
fn in_field(sim: &Sim, idx: usize) -> bool {
    let (x, y) = read_state(idx, |st| (st.skill_area_x, st.skill_area_y));
    sim.mod_active(idx, FIELD_STATUS) && sim.player_in_shape(&pat_circle_on_pos(Point::new(x, y), 10.0))
}
fn mitigate(sim: &mut Sim, idx: usize, d: &mut Drain) {
    let blood = read_state(idx, |st| st.blood);
    if !d.external || d.amount <= 0.0 || !in_field(sim, idx) || d.ability == SELF_DOT || blood >= 2.0 * sim.char_max_hp(idx) {
        return;
    }
    let mitigation = d.amount * T::SKILLMITIGATION[char_talent(sim, idx, 1)];
    d.amount = (d.amount - mitigation).max(0.0);
    sim.add_status(idx, "dehya-redmanes-blood", 600, true);
    let queued = update_state(idx, |st| {
        st.blood += mitigation;
        std::mem::replace(&mut st.dot_queued, true)
    });
    if !queued {
        later(sim, idx, 6, move |sim| self_dot(sim, idx));
    }
}
fn self_dot(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, "dehya-redmanes-blood") {
        update_state(idx, |st| st.dot_queued = false);
        return;
    }
    later(sim, idx, 60, move |sim| self_dot(sim, idx));
    if sim.active == idx && sim.anim_state == AnimState::Burst {
        return;
    }
    let mut dmg = update_state(idx, |st| {
        let dmg = st.blood * 0.1;
        st.blood = (st.blood - dmg).max(0.0);
        dmg
    });
    if sim.mod_active(idx, "dehya-a1-reduction") {
        dmg *= 1.0 - 0.6;
    }
    let mut ai = attack_info(idx, SELF_DOT, tag::NONE, Element::Physical, 0.0);
    snap_for(sim, idx, &mut ai);
    let source_frame = sim.f;
    sim.emit(Event::PlayerHit { target: idx, actor: idx, attack_tag: tag::NONE, element: Element::Physical, abil: SELF_DOT.into(), source_frame });
    let left = sim.shields_on_damage(idx, dmg, Element::Physical);
    if left > 0.0 {
        sim.drain_hp_from(idx, SELF_DOT, left, true);
    }
}

fn c1_flat(sim: &Sim, idx: usize, ratio: f64) -> f64 {
    if sim.chars[idx].cons >= 1 { ratio } else { 0.0 }
}
fn c4_cb(sim: &Sim, idx: usize) -> Vec<AttackCallback> {
    if sim.chars[idx].cons < 4 {
        return Vec::new();
    }
    vec![on_enemy_cb(move |sim| {
        if icd(sim, idx, "dehya-c4-icd", 12) {
            sim.add_energy(idx, "dehya-c4", 1.5);
            let src = 0.025 * sim.char_max_hp(idx);
            let bonus = sim.stat(idx, HEAL);
            sim.heal(idx, idx, "An Oath Abiding (C4)", src, bonus);
        }
    })]
}
fn cons_init(sim: &mut Sim, idx: usize) {
    let cons = sim.chars[idx].cons;
    if cons >= 1 {
        stat(sim, idx, "dehya-c1", -1, &[(HPP, 0.2)]);
    }
    if cons >= 2 {
        atk_fn(sim, idx, "dehya-sanctum-dot-c2", -1, move |_, ai, _| {
            (ai.abil == "Molten Inferno (DoT)" && read_state(idx, |st| st.has_c2_damage_buff)).then(|| sv(&[(DMG_P, 0.5)]))
        });
        on_player_hit(sim, "dehya-c2", move |sim, target| {
            if target == sim.active && in_field(sim, idx) {
                update_state(idx, |st| st.has_c2_damage_buff = true);
            }
        });
    }
    if cons >= 6 {
        atk_fn(sim, idx, "dehya-c6", -1, move |_, ai, _| {
            (ai.attack_tag == tag::ELEMENTAL_BURST).then(|| sv(&[(CR, 0.1), (CD, 0.15 * read_state(idx, |st| st.c6_count) as f64)]))
        });
    }
}

fn burst_punch_func(sim: &mut Sim, idx: usize, src: i32) {
    if read_state(idx, |st| st.burst_hit_src) != src {
        return;
    }
    if sim.active != idx {
        return;
    }
    let talent = char_talent(sim, idx, 2);
    let max_hp = sim.char_max_hp(idx);
    let mut ai = AttackInfo::new(
        idx,
        "Flame-Mane's Fist",
        tag::ELEMENTAL_BURST,
        Element::Pyro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 50.0;
    ai.durability = 25.0;
    ai.mult = T::BURSTPUNCHATK[talent];
    ai.flat_dmg = (c1_flat(sim, idx, 0.06) + T::BURSTPUNCHHP[talent]) * max_hp;
    let ap = sim.pat_box_on_player(Some(Point::new(0.0, -2.8)), 5.0, 7.8);
    let mut cbs = c4_cb(sim, idx);
    if sim.chars[idx].cons >= 6 {
        cbs.push(Rc::new(RefCell::new(move |sim: &mut Sim, a: &AttackCB| {
            if a.target_is_enemy && a.is_crit && read_state(idx, |st| st.c6_count) != 4 && icd(sim, idx, "dehya-c6-icd", 12) {
                update_state(idx, |st| st.c6_count += 1);
                sim.extend_status(idx, BURST_STATUS, 30);
            }
        })));
    }
    sim.queue_attack(ai, ap, 0, 0, cbs);
    if !sim.mod_active(idx, BURST_STATUS) {
        let new_src = update_state(idx, |st| {
            st.burst_hit_src += 1;
            st.burst_hit_src
        });
        sim.add_status(idx, KICK_STATUS, BURST_KICK_HITMARK, true);
        sim.add_task(
            Box::new(move |sim| burst_kick_func(sim, idx, new_src)),
            BURST_KICK_HITMARK,
        );
        return;
    }
    let new_src = update_state(idx, |st| {
        st.burst_counter += 1;
        st.burst_hit_src += 1;
        st.burst_hit_src
    });
    sim.add_task(
        Box::new(move |sim| burst_punch_func(sim, idx, new_src)),
        BURST_PUNCH_SLOW_HITMARK,
    );
}

fn burst_kick_func(sim: &mut Sim, idx: usize, src: i32) {
    if read_state(idx, |st| st.burst_hit_src) != src {
        return;
    }
    if sim.active != idx {
        return;
    }
    let talent = char_talent(sim, idx, 2);
    let max_hp = sim.char_max_hp(idx);
    let mut ai = AttackInfo::new(
        idx,
        "Incineration Drive",
        tag::ELEMENTAL_BURST,
        Element::Pyro,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 100.0;
    ai.durability = 25.0;
    ai.mult = T::BURSTKICKATK[talent];
    ai.flat_dmg = (c1_flat(sim, idx, 0.06) + T::BURSTKICKHP[talent]) * max_hp;
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 6.5);
    let cbs = c4_cb(sim, idx);
    sim.queue_attack(ai, ap, 0, 0, cbs);
    let saved = read_state(idx, |st| st.sanctum_saved_dur);
    if saved > 0 {
        update_state(idx, |st| st.sanctum_saved_dur = 0);
        sim.add_task(
            Box::new(move |sim| {
                let icd = read_state(idx, |st| st.sanctum_icd);
                sim.add_status(idx, SKILL_ICD, icd, false);
                add_field(sim, idx, saved);
            }),
            1,
        );
    }
}

fn burst_kick(sim: &mut Sim, idx: usize, src: i32) -> ActionInfo {
    core_later(sim, BURST_KICK_HITMARK, move |sim| burst_kick_func(sim, idx, src));
    let frames = abil_frames(76, [(SKILL, 71), (DASH, 73), (JUMP, 73), (SWAP, BURST_KICK_HITMARK)]);
    ActionInfo::abil(frames, BURST_KICK_HITMARK, AnimState::Idle)
}

fn use_burst_action(sim: &mut Sim, idx: usize) -> Option<ActionInfo> {
    let src = update_state(idx, |st| {
        st.burst_hit_src += 1;
        st.burst_hit_src
    });
    if sim.mod_active(idx, KICK_STATUS) {
        return Some(burst_kick(sim, idx, src));
    }
    if sim.mod_active(idx, BURST_STATUS) {
        let counter = read_state(idx, |st| st.burst_counter);
        let hm = PUNCH_HITMARKS[counter.clamp(0, 15) as usize];
        sim.add_task(Box::new(move |sim| burst_punch_func(sim, idx, src)), hm);
        return Some(ActionInfo {
            frames: Frames::Constant(hm),
            animation_length: hm,
            can_queue_after: hm,
            state: AnimState::Idle,
            queued: Vec::new(),
            paused_char: None,
        });
    }
    None
}

fn skill_recast(sim: &mut Sim, idx: usize) -> ActionInfo {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Ranging Flame", tag::ELEMENTAL_ART, Element::Pyro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 50.0;
    ai.durability = 25.0;
    ai.mult = T::SKILLREPOSITION[talent];
    ai.flat_dmg = c1_flat(sim, idx, 0.036) * sim.char_max_hp(idx);
    ai.hitlag_halt_frames = 0.02 * 60.0;
    ai.hitlag_factor = 0.01;

    pick_up_field(sim, idx);
    let saved_icd = read_state(idx, |st| st.sanctum_icd);
    sim.add_status(idx, SKILL_ICD, SKILL_RECAST_HITMARK + saved_icd, false);

    let skill_pos = calc_offset_point(sim.player_pos, Point::new(0.0, 0.5), sim.player_dir);
    update_state(idx, |st| {
        st.skill_area_x = skill_pos.x;
        st.skill_area_y = skill_pos.y;
    });
    let snap = read_state(idx, |st| st.skill_snapshot.clone()).unwrap_or_else(Snapshot::empty);
    let pat = AttackPattern::new_circle(skill_pos, 6.0, default_direction(), 360.0);
    sim.queue_attack_with_snap(ai, snap, pat, SKILL_RECAST_HITMARK, Vec::new());
    sim.add_task(
        Box::new(move |sim| {
            if sim.chars[idx].cons >= 2 {
                update_state(idx, |st| st.sanctum_saved_dur += 360);
            }
            let dur = read_state(idx, |st| st.sanctum_saved_dur);
            add_field(sim, idx, dur);
        }),
        SKILL_RECAST_HITMARK + 1,
    );
    let mut fr = init_abil_slice(74);
    fr[SKILL] = 45;
    fr[BURST] = 45;
    fr[DASH] = 45;
    fr[JUMP] = 49;
    fr[SWAP] = 44;
    ActionInfo::abil(fr, fr[SWAP], AnimState::Skill)
}

fn normal(sim: &mut Sim, idx: usize) -> ActionInfo {
    let n = sim.chars[idx].normal_counter as usize;
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
    ai.icd_tag = icd_tag::NORMAL_ATTACK;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = ATTACK_POISE[n];
    ai.durability = 25.0;
    ai.mult = T::ATTACK[n][talent];
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
    ai.can_be_defense_halted = true;
    let off = Point::new(0.0, ATTACK_OFFSETS[n]);
    let ap = if n == 1 || n == 3 {
        sim.pat_box_on_player(Some(off), ATTACK_HITBOXES[n][0], ATTACK_HITBOXES[n][1])
    } else {
        sim.pat_circle_on_player(Some(off), ATTACK_HITBOXES[n][0])
    };
    let hm = ATTACK_HITMARKS[n];
    sim.queue_attack(ai, ap, hm, hm, Vec::new());
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
    advance_normal(sim, idx);
    info
}

pub fn init(sim: &mut Sim, idx: usize) {
    STATES.with(|s| {
        s.borrow_mut().insert(idx, DehyaState::new());
    });
    sim.pre_drain.push(Rc::new(move |sim, d| mitigate(sim, idx, d)));
    if sim.chars[idx].ascension >= 4 {
        on_drain(sim, "dehya-a4", move |sim, _, amount| {
            if amount > 0.0 && sim.chars[idx].hp_ratio < 0.4 && icd(sim, idx, "dehya-a4-icd", 1200) {
                a4_heal(sim, idx, 0.2);
                a4_dot(sim, idx, 5);
            }
        });
    }
    cons_init(sim, idx);
    sim.subscribe(EV_CHARACTER_SWAP, "dehya-exit", move |sim, _ev| {
        let burst_or_kick = sim.mod_active(idx, BURST_STATUS) || sim.mod_active(idx, KICK_STATUS);
        if !burst_or_kick {
            return;
        }
        sim.delete_mod(idx, BURST_STATUS);
        let saved = read_state(idx, |st| st.sanctum_saved_dur);
        if saved > 0 {
            update_state(idx, |st| st.sanctum_saved_dur = 0);
            sim.queue_char_task(
                idx,
                Box::new(move |sim| add_field(sim, idx, saved)),
                BURST_KICK_HITMARK,
            );
        }
    });
    sim.subscribe(EV_ENEMY_DAMAGE, "dehya-skill", move |sim, ev| {
        let Event::EnemyDamage { enemy, dmg, .. } = ev else {
            return;
        };
        if !sim.mod_active(idx, FIELD_STATUS) {
            return;
        }
        if sim.mod_active(idx, SKILL_ICD) {
            return;
        }
        if *dmg == 0.0 {
            return;
        }
        let (ax, ay) = read_state(idx, |st| (st.skill_area_x, st.skill_area_y));
        let ep = sim.enemies[*enemy].pos;
        let dx = ep.x - ax;
        let dy = ep.y - ay;
        if dx * dx + dy * dy > 10.0 * 10.0 {
            return;
        }
        sim.add_status(idx, SKILL_ICD, 150, false);
        let (ai_opt, snap_opt) = read_state(idx, |st| {
            (st.skill_attack_info.clone(), st.skill_snapshot.clone())
        });
        let (Some(ai), Some(snap)) = (ai_opt, snap_opt) else {
            return;
        };
        let pat = sim.pat_circle_on_enemy(*enemy, 4.5);
        sim.queue_attack_with_snap(ai, snap, pat, 2, Vec::new());
        if read_state(idx, |st| st.has_c2_damage_buff) {
            sim.add_task(
                Box::new(move |_sim| {
                    update_state(idx, |st| st.has_c2_damage_buff = false);
                }),
                3,
            );
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("dehya", 1.0, Element::Pyro, delay);
    });
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => {
            if let Some(info) = use_burst_action(sim, idx) {
                return Ok(info);
            }
            Ok(normal(sim, idx))
        }
        Action::Skill => {
            if let Some(info) = use_burst_action(sim, idx) {
                return Ok(info);
            }
            let field_active = sim.mod_active(idx, FIELD_STATUS);
            let has_recast = read_state(idx, |st| st.has_recast_skill);
            let mut need_pickup = false;
            if field_active {
                if has_recast {
                    need_pickup = true;
                } else {
                    update_state(idx, |st| st.has_recast_skill = true);
                    let info = skill_recast(sim, idx);
                    return Ok(info);
                }
            }
            update_state(idx, |st| {
                st.has_recast_skill = false;
                st.has_c2_damage_buff = false;
            });
            let talent = char_talent(sim, idx, 1);
            let mut ai = AttackInfo::new(idx, "Molten Inferno", tag::ELEMENTAL_ART, Element::Pyro);
            ai.icd_tag = icd_tag::NONE;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Blunt;
            ai.poise_dmg = 50.0;
            ai.durability = 25.0;
            ai.mult = T::SKILL[talent];
            ai.flat_dmg = c1_flat(sim, idx, 0.036) * sim.char_max_hp(idx);
            let snap = sim.make_snapshot(idx, &mut ai);
            update_state(idx, |st| st.skill_snapshot = Some(snap.clone()));
            let skill_pos = calc_offset_point(sim.player_pos, Point::new(0.0, 0.8), sim.player_dir);
            update_state(idx, |st| {
                st.skill_area_x = skill_pos.x;
                st.skill_area_y = skill_pos.y;
            });
            let pat = AttackPattern::new_circle(skill_pos, 5.0, default_direction(), 360.0);
            sim.queue_attack_with_snap(ai, snap, pat, SKILL_HITMARK, Vec::new());
            sim.add_status(idx, SKILL_ICD, SKILL_HITMARK + 1, false);
            if need_pickup {
                sim.add_task(
                    Box::new(move |sim| pick_up_field(sim, idx)),
                    SKILL_HITMARK - 1,
                );
            }
            sim.add_task(
                Box::new(move |sim| add_field(sim, idx, 12 * 60)),
                SKILL_HITMARK + 1,
            );
            sim.set_cd_with_delay(idx, Action::Skill, 20 * 60, 18);
            let mut fr = init_abil_slice(39);
            fr[SKILL] = 30;
            fr[BURST] = 29;
            fr[DASH] = 26;
            fr[JUMP] = 28;
            fr[SWAP] = 25;
            Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Skill))
        }
        Action::Burst => {
            update_state(idx, |st| {
                st.sanctum_saved_dur = 0;
                st.c6_count = 0;
            });
            if sim.mod_active(idx, FIELD_STATUS) {
                pick_up_field(sim, idx);
            }
            sim.add_task(
                Box::new(move |sim| {
                    update_state(idx, |st| {
                        st.burst_hit_src = 0;
                        st.burst_counter = 0;
                    });
                    sim.add_status(idx, BURST_STATUS, BURST_DURATION, true);
                    burst_punch_func(sim, idx, 0);
                }),
                BURST_PUNCH1_HITMARK,
            );
            sim.consume_energy(idx, 15);
            sim.set_cd_with_delay(idx, Action::Burst, 18 * 60, 1);
            Ok(ActionInfo {
                frames: Frames::Constant(BURST_PUNCH1_HITMARK),
                animation_length: BURST_PUNCH1_HITMARK,
                can_queue_after: BURST_PUNCH1_HITMARK,
                state: AnimState::Burst,
                queued: Vec::new(),
                paused_char: None,
            })
        }
        Action::Dash => {
            let burst = sim.mod_active(idx, BURST_STATUS);
            if burst {
                sim.add_status(idx, "dehya-jump-kick-window", 17, false);
            }
            let mut info = sim.default_dash(idx, params);
            let length = sim.dash_length(idx);
            let queue = if burst { 7 } else { length };
            info.frames = Frames::Dynamic(Rc::new(move |sim, next| {
                if next == Action::Jump && sim.mod_active(idx, BURST_STATUS) { queue } else { length }
            }));
            info.animation_length = length;
            info.can_queue_after = queue;
            Ok(info)
        }
        Action::Jump if sim.mod_active(idx, BURST_STATUS) && sim.mod_active(idx, "dehya-jump-kick-window") => {
            let src = update_state(idx, |st| {
                st.burst_hit_src += 1;
                st.burst_hit_src
            });
            sim.delete_mod(idx, "dehya-jump-kick-window");
            Ok(burst_kick(sim, idx, src))
        }
        Action::Jump if sim.mod_active(idx, KICK_STATUS) => Err("can't jump cancel burst kick".into()),
        Action::Jump if sim.mod_active(idx, BURST_STATUS) => {
            let dur = update_state(idx, |st| {
                st.burst_hit_src = -1;
                std::mem::take(&mut st.sanctum_saved_dur)
            });
            sim.delete_mod(idx, BURST_STATUS);
            if dur > 0 {
                add_field(sim, idx, dur);
            }
            make_ability(action)
        }
        other => make_ability(other),
    }
}

pub fn action_ready(
    sim: &Sim,
    idx: usize,
    action: Action,
    _params: &HashMap<String, i32>,
) -> Option<(bool, Failure)> {
    let burst_like = sim.mod_active(idx, BURST_STATUS) || sim.mod_active(idx, KICK_STATUS);
    if action == Action::Skill {
        let has_recast = read_state(idx, |st| st.has_recast_skill);
        if (sim.mod_active(idx, FIELD_STATUS) && !has_recast) || burst_like {
            return Some((true, Failure::NoFailure));
        }
    } else if action == Action::Attack && burst_like {
        return Some((true, Failure::NoFailure));
    }
    None
}
