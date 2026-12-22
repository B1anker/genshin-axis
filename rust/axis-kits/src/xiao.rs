use crate::kit::*;
use axis_data::talents::xiao as T;

#[derive(Default)]
pub struct XiaoKit {
    c6_hits: Var,
}

const AIRBORNE: &str = "xianyun-airborne-buff";
const C6_KEY: &str = "xiao-c6";


const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 6] = {
    let mut t = [[0; FRAMES_LEN]; 6];
    t[0] = init_normal_cancel_slice(17, 26);
    t[0][ATTACK] = 25;
    t[1] = init_normal_cancel_slice(15, 27);
    t[1][ATTACK] = 22;
    t[2] = init_normal_cancel_slice(15, 38);
    t[2][ATTACK] = 26;
    t[3] = init_normal_cancel_slice(31, 42);
    t[3][ATTACK] = 39;
    t[4] = init_normal_cancel_slice(16, 30);
    t[4][ATTACK] = 24;
    t[5] = init_normal_cancel_slice(39, 79);
    t
};
const ATTACK_HITMARKS: [&[i32]; 6] = [&[4, 17], &[15], &[15], &[14, 31], &[16], &[39]];
const ATTACK_HALT: [&[f64]; 6] = [&[0.0, 0.01], &[0.01], &[0.01], &[0.02, 0.02], &[0.02], &[0.04]];
const ATTACK_DEF_HALT: [&[bool]; 6] = [&[false, true], &[true], &[true], &[false, true], &[true], &[true]];
const ATTACK_STRIKE: [&[StrikeType]; 6] = [
    &[StrikeType::Slash, StrikeType::Spear],
    &[StrikeType::Slash],
    &[StrikeType::Slash],
    &[StrikeType::Slash, StrikeType::Slash],
    &[StrikeType::Spear],
    &[StrikeType::Slash],
];
const ATTACK_OFF_X: [&[f64]; 6] = [&[0.0, 0.0], &[0.0], &[0.0], &[-0.1, 0.0], &[0.0], &[0.0]];
const ATTACK_OFF_Y: [&[f64]; 6] = [&[-0.1, 0.0], &[1.0], &[1.1], &[0.9, 0.8], &[0.0], &[1.1]];
const ATTACK_FAN: [&[f64]; 6] = [&[150.0, 360.0], &[300.0], &[300.0], &[320.0, 320.0], &[360.0], &[360.0]];

const SKILL_HITMARK: i32 = 4;
const BURST_START: i32 = 57;
const BURST_BUFF_KEY: &str = "xiaoburst";
const A1_KEY: &str = "xiao-a1";
const A4_KEY: &str = "xiao-a4";

fn a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension >= 1 {
        stat_fn(sim, idx, A1_KEY, 900 + BURST_START, DMG_P, move |sim| {
            let stacks = (1 + (sim.f - sim.ivar(idx, "q_started")) / 180).min(5);
            Some(sv(&[(DMG_P, stacks as f64 * 0.05)]))
        });
    }
}

fn a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    if !sim.mod_active(idx, A4_KEY) {
        sim.set_var(idx, "a4_stacks", 0.0);
    }
    let s = (sim.ivar(idx, "a4_stacks") + 1).min(3);
    sim.set_var(idx, "a4_stacks", s as f64);
    let bonus = s as f64 * 0.15;
    let f: AttackFn = Box::new(move |_, _, ai, _, _| {
        if ai.attack_tag == tag::ELEMENTAL_ART {
            let mut st = new_stats();
            st[DMG_P] = bonus;
            Some(st)
        } else {
            None
        }
    });
    sim.add_attack_mod(idx, A4_KEY, 420, true, f);
}

fn particle_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("xiao", 3.0, Element::Anemo, delay);
    }))
}

// Low and high plunges under his own burst, under Xianyun's, and under both.
struct PlungeKind {
    low: ([i32; FRAMES_LEN], i32),
    high: ([i32; FRAMES_LEN], i32),
    collision: [i32; 2],
}
const PLUNGE_OWN: PlungeKind = PlungeKind {
    low: (abil_frames(62, [(ATTACK, 60), (SKILL, 59), (DASH, 60), (JUMP, 61)]), 46),
    high: (abil_frames(66, [(ATTACK, 61), (JUMP, 65), (SWAP, 64)]), 46),
    collision: [38, 38],
};
const PLUNGE_XIANYUN: PlungeKind = PlungeKind {
    low: (abil_frames(73, [(ATTACK, 59), (SKILL, 58), (BURST, 58), (DASH, 58), (JUMP, 58), (SWAP, 62)]), 45),
    high: (abil_frames(75, [(ATTACK, 60), (SKILL, 60), (BURST, 61), (DASH, 62), (JUMP, 60), (SWAP, 63)]), 46),
    collision: [39, 39],
};
const PLUNGE_BOTH: PlungeKind = PlungeKind {
    low: (abil_frames(73, [(ATTACK, 59), (SKILL, 58), (BURST, 58), (DASH, 59), (JUMP, 60), (SWAP, 62)]), 46),
    high: (abil_frames(75, [(ATTACK, 61), (SKILL, 62), (BURST, 62), (DASH, 62), (JUMP, 62), (SWAP, 64)]), 47),
    collision: [40, 40],
};

fn plunge_attack(
    sim: &mut Sim,
    idx: usize,
    high: bool,
    params: &HashMap<String, i32>,
    c6_hits: &Var,
) -> Result<ActionInfo, String> {
    if sim.anim_state != AnimState::Jump {
        return Err("only plunge after using jump".into());
    }
    let talent = char_talent(sim, idx, 0);
    let (kind, small) = match (sim.mod_active(idx, AIRBORNE), sim.mod_active(idx, BURST_BUFF_KEY)) {
        (true, true) => (PLUNGE_BOTH, false),
        (true, false) => (PLUNGE_XIANYUN, true),
        _ => (PLUNGE_OWN, false),
    };
    if arg(params, "collision", 0) > 0 {
        let mut ai = attack_info(idx, "Plunge Collision", tag::PLUNGE, Element::Physical, T::PLUNGE[talent]);
        ai.strike_type = StrikeType::Slash;
        ai.durability = 0.0;
        let ap = sim.pat_circle_on_player(None, 1.0);
        let delay = kind.collision[high as usize];
        sim.queue_attack(ai, ap, delay, delay, Vec::new());
    }
    let (name, mult, (frames, hitmark), cancel) = if high {
        ("High Plunge", T::HIGHPLUNGE[talent], kind.high, ATTACK)
    } else {
        ("Low Plunge", T::LOWPLUNGE[talent], kind.low, SKILL)
    };
    let mut ai = attack_info(idx, name, tag::PLUNGE, Element::Physical, mult);
    ai.strike_type = StrikeType::Blunt;
    let (poise, radius) = match (high, small) {
        (false, true) => (100.0, 3.0),
        (false, false) => (150.0, 4.0),
        (true, true) => (150.0, 5.0),
        (true, false) => (225.0, 6.0),
    };
    ai.poise_dmg = poise;
    let ap = sim.pat_circle_on_player(None, radius);
    let mut cbs = Vec::new();
    if sim.chars[idx].cons >= 6 {
        c6_hits.set(0);
        let hits = c6_hits.clone();
        cbs.push(on_enemy_cb(move |sim| {
            if !sim.mod_active(idx, BURST_BUFF_KEY) || sim.mod_active(idx, C6_KEY) {
                return;
            }
            hits.set(hits.get() + 1);
            if hits.get() == 2 {
                sim.reset_action_cooldown(idx, Action::Skill);
                sim.add_status(idx, C6_KEY, 72, true);
                sim.log_new("character", idx as i32, "Xiao C6 activated");
                hits.set(0);
            }
        }));
    }
    sim.queue_attack(ai, ap, hitmark, hitmark, cbs);
    Ok(ActionInfo::abil(frames, frames[cancel], AnimState::PlungeAttack))
}

impl CharacterKit for XiaoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let add_c = if sim.chars[idx].cons >= 1 { 2 } else { 1 };
        sim.set_num_charges(idx, Action::Skill, 1 + add_c);
        sim.set_var(idx, "q_started", 0.0);
        sim.set_var(idx, "a4_stacks", 0.0);
        sim.subscribe(EV_CHARACTER_SWAP, &format!("xiao-exit-{idx}"), move |sim, _| {
            sim.delete_mod(idx, BURST_BUFF_KEY);
            sim.delete_mod(idx, A1_KEY);
        });
        if sim.chars[idx].cons >= 2 {
            let f: StatFn = Box::new(move |sim, ch| {
                if sim.active != ch {
                    let mut st = new_stats();
                    st[ER] = 0.25;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_stat_mod(idx, "xiao-c2", -1, false, ER, false, f, None);
        }
        if sim.chars[idx].cons >= 4 {
            stat_fn(sim, idx, "xiao-c4", -1, DEFP, move |sim| {
                (sim.chars[idx].hp_ratio <= 0.5).then(|| sv(&[(DEFP, 1.0)]))
            });
        }
        // During the burst attacks turn into Anemo and deal more damage.
        sim.chars[idx].on_snapshot = Some(Rc::new(move |sim, ai, snap| {
            if !sim.mod_active(idx, BURST_BUFF_KEY) || !NACAPL.contains(&ai.attack_tag) {
                return;
            }
            if ai.attack_tag == tag::NORMAL && ai.abil == "Normal 0" {
                ai.hitlag_halt_frames = 0.01 * 60.0;
            } else if ai.attack_tag == tag::EXTRA {
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.hitlag_halt_frames = 0.04 * 60.0;
            }
            ai.element = Element::Anemo;
            let bonus = T::BURSTBONUS[char_talent(sim, idx, 2)];
            snap.stats[DMG_P] += bonus;
            snap.trace_stats("skill-snapshot", "skill", &sv(&[(DMG_P, bonus)]));
        }));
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
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hms = ATTACK_HITMARKS[nc];
                let q = sim.mod_active(idx, BURST_BUFF_KEY);
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = ATTACK_STRIKE[nc][i];
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let ap = if (nc == 0 && i == 1) || nc == 4 {
                        sim.pat_box_on_player(
                            Some(Point::new(ATTACK_OFF_X[nc][i], ATTACK_OFF_Y[nc][i])),
                            if q { 1.6 } else { 1.4 },
                            if q { 3.0 } else { 2.7 },
                        )
                    } else {
                        sim.pat_circle_fan_on_player(
                            Some(Point::new(ATTACK_OFF_X[nc][i], ATTACK_OFF_Y[nc][i])),
                            if q { 1.8 } else { 1.6 },
                            ATTACK_FAN[nc][i],
                        )
                    };
                    sim.queue_char_task(idx, Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, Vec::new())), hm);
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::LowPlunge => plunge_attack(sim, idx, false, params, &self.c6_hits),
            Action::HighPlunge => plunge_attack(sim, idx, true, params, &self.c6_hits),
            Action::Jump if sim.mod_active(idx, BURST_BUFF_KEY) && !sim.mod_active(idx, AIRBORNE) => {
                let frames = abil_frames(58, [(HIGH_PLUNGE, 6), (LOW_PLUNGE, 5)]);
                Ok(ActionInfo::abil(frames, 5, AnimState::Jump))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Lemniscatic Wind Cycling", tag::ELEMENTAL_ART, Element::Anemo);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::XIAO_DASH;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                let ap = sim.pat_circle_player_to_primary(0.8);
                let cbs = if !sim.mod_active(idx, BURST_BUFF_KEY) {
                    vec![particle_cb(idx)]
                } else {
                    Vec::new()
                };
                sim.queue_attack(ai, ap, 0, SKILL_HITMARK, cbs);
                if sim.chars[idx].ascension >= 4 {
                    sim.add_task(Box::new(move |sim| a4(sim, idx)), 15);
                }
                if !(sim.chars[idx].cons >= 6 && sim.mod_active(idx, C6_KEY)) {
                    sim.set_cd(idx, Action::Skill, 600);
                }
                let mut fr = init_abil_slice(37);
                fr[ATTACK] = 24;
                fr[SKILL] = 24;
                fr[BURST] = 24;
                fr[DASH] = 35;
                fr[SWAP] = 35;
                Ok(ActionInfo::abil(fr, fr[SKILL], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                sim.add_status(idx, BURST_BUFF_KEY, 900 + BURST_START, true);
                sim.set_var(idx, "q_started", sim.f as f64);
                a1(sim, idx);
                let pct = T::BURSTDRAIN[talent];
                let next = var(0);
                for delay in BURST_START + 60..900 + BURST_START {
                    let next = next.clone();
                    core_later(sim, delay, move |sim| {
                        if sim.mod_active(idx, BURST_BUFF_KEY) && sim.f >= next.get() {
                            next.set(sim.f + 60);
                            let amount = pct * sim.current_hp(idx);
                            sim.drain_hp(idx, "Bane of All Evil", amount);
                        }
                    });
                }
                sim.set_cd_with_delay(idx, Action::Burst, 1080, 29);
                sim.consume_energy(idx, 36);
                let mut fr = init_abil_slice(82);
                fr[DASH] = 59;
                fr[JUMP] = 60;
                fr[SWAP] = 66;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Burst))
            }
            Action::Charge => {
                let mut ai = attack_info(idx, "Charge", tag::EXTRA, Element::Physical, T::CHARGE[char_talent(sim, idx, 0)]);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.strike_type = StrikeType::Slash;
                hitlag(&mut ai, 0.02, 0.01, true);
                let radius = if sim.mod_active(idx, BURST_BUFF_KEY) { 3.2 } else { 3.0 };
                let ap = sim.pat_circle_fan_on_player(None, radius, 200.0);
                sim.queue_attack(ai, ap, 16, 16, Vec::new());
                Ok(ActionInfo::abil(abil_frames(45, [(SKILL, 38), (BURST, 37), (DASH, 16), (JUMP, 16), (SWAP, 43)]), 16, AnimState::ChargeAttack))
            }
            other => make_ability(other),
        }
    }
}
