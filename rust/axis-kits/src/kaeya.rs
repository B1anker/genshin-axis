use crate::kit::*;
use axis_data::talents::kaeya as T;

pub struct KaeyaKit;

const SKILL_HITMARK: i32 = 28;
const PARTICLE_ICD_KEY: &str = "kaeya-particle-icd";
const BURST_CD_START: i32 = 48;
const BURST_HITMARK: i32 = 53;
const BURST_DURATION: i32 = 480;
const BURST_KEY: &str = "kaeya-q";

const ATTACK_HITMARKS: [i32; 5] = [14, 9, 14, 23, 30];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = [
    normal_frames(14, 30, [(ATTACK, 21)]),
    normal_frames(9, 25, [(ATTACK, 21)]),
    normal_frames(14, 47, [(ATTACK, 39)]),
    normal_frames(23, 46, [(ATTACK, 38)]),
    normal_frames(30, 64, []),
];

fn passives(sim: &mut Sim, idx: usize) {
    let cons = sim.chars[idx].cons;
    if cons >= 1 {
        atk_fn(sim, idx, "kaeya-c1", -1, |s, ai, e| {
            let cold = NACA.contains(&ai.attack_tag) && aura(s, e?, &[Element::Cryo, Element::Frozen]);
            cold.then(|| sv(&[(CR, 0.15)]))
        });
    }
    if cons >= 2 {
        // Kills extend the burst by 2.5s, 2.5s and 2s.
        on_kill(sim, "kaeya-c2", move |sim, _, _| {
            let procs = sim.ivar(idx, "c2_procs");
            if sim.core_status_active(BURST_KEY) && procs <= 2 {
                sim.extend_core_status(BURST_KEY, if procs == 2 { 120 } else { 150 });
                sim.set_var(idx, "c2_procs", (procs + 1) as f64);
            }
        });
    }
    if cons >= 4 {
        let ready = var(0);
        on_drain(sim, "kaeya-c4", move |sim, _, amount| {
            if amount > 0.0 && sim.f >= ready.get() && sim.chars[idx].hp_ratio < 0.2 {
                ready.set(sim.f + 3600);
                let hp = 0.3 * sim.char_max_hp(idx);
                sim.add_shield(idx, shield_type::KAEYA_C4, "Frozen Kiss (Shield)", idx as i32, hp, 1200, Element::Cryo);
            }
        });
    }
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, (0.3 * 60.0) as i32, true);
        let mut count = 2.0;
        if sim.rng.float64() < 0.67 {
            count = 3.0;
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("kaeya", count, Element::Cryo, delay);
    }))
}

fn a4_particle_cb(idx: usize) -> AttackCallback {
    let a4_count = Rc::new(Cell::new(0));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        if a4_count.get() == 2 {
            return;
        }
        if !(sim.enemies[e].aura_dura(mod_key::FROZEN) > ZERO_DUR) {
            return;
        }
        a4_count.set(a4_count.get() + 1);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("kaeya", 1.0, Element::Cryo, delay);
    }))
}

fn burst_tick(sim: &mut Sim, idx: usize, ai: AttackInfo, snap: Snapshot, src: i32) {
    let active = sim.statuses.get(BURST_KEY).map(|s| s.expiry > sim.f).unwrap_or(false);
    if !active {
        return;
    }
    if sim.ivar(idx, "kaeya_burst_src") != src {
        return;
    }
    let pat = sim.pat_circle_on_player(None, 4.0);
    sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat, 0, Vec::new());
    sim.add_task(Box::new(move |sim| burst_tick(sim, idx, ai, snap, src)), 120);
}

impl CharacterKit for KaeyaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        crate::common::utility_dash(sim, idx);
        passives(sim, idx);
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
                let mut ai = AttackInfo::new(idx, "Frostgnaw", tag::ELEMENTAL_ART, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = T::SKILL[talent];
                let snap = snap_for(sim, idx, &mut ai);

                let total_atk = stats_total_atk(&snap.stats);
                let heal_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy {
                        return;
                    }
                    if sim.chars[idx].ascension < 1 {
                        return;
                    }
                    let target = sim.active;
                    let bonus = sim.stat(idx, HEAL);
                    sim.heal(idx, target, "Cold-Blooded Strike", total_atk * 0.15, bonus);
                }));
                let mut cbs = vec![heal_cb, particle_cb(idx)];
                if sim.chars[idx].ascension >= 4 {
                    cbs.push(a4_particle_cb(idx));
                }
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.2)), 4.0, 8.0);
                sim.queue_attack_with_snap(ai, snap, ap, SKILL_HITMARK, cbs);
                sim.set_cd_with_delay(idx, Action::Skill, 360, 25);

                let mut fr = init_abil_slice(53);
                fr[BURST] = 52;
                fr[DASH] = 25;
                fr[JUMP] = 26;
                fr[SWAP] = 49;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Glacial Waltz", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let snap = snap_for(sim, idx, &mut ai);

                sim.add_core_status(BURST_KEY, BURST_DURATION + BURST_HITMARK + 1);

                let count = if sim.chars[idx].cons == 6 { 4 } else { 3 };
                let offset = 120 / count;
                let src = sim.f;
                sim.set_var(idx, "kaeya_burst_src", src as f64);
                for i in 0..count {
                    let ai_c = ai.clone();
                    let snap_c = snap.clone();
                    sim.add_task(
                        Box::new(move |sim| burst_tick(sim, idx, ai_c, snap_c, src)),
                        BURST_HITMARK + offset * i,
                    );
                }

                sim.consume_energy(idx, 51);
                if sim.chars[idx].cons >= 6 {
                    core_later(sim, 52, move |sim| sim.add_energy(idx, "kaeya-c6", 15.0));
                }
                sim.set_var(idx, "c2_procs", 0.0);
                sim.set_cd_with_delay(idx, Action::Burst, 900, BURST_CD_START);

                let mut fr = init_abil_slice(78);
                fr[ATTACK] = 77;
                fr[DASH] = 62;
                fr[JUMP] = 61;
                fr[SWAP] = 77;
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Burst))
            }
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let mult = T::AUTO[n][char_talent(sim, idx, 0)];
                let mut ai = attack_info(idx, format!("Normal {n}"), tag::NORMAL, Element::Physical, mult);
                ai.strike_type = StrikeType::Slash;
                hitlag(&mut ai, [0.03, 0.03, 0.06, 0.06, 0.1][n], 0.01, true);
                let at = Some(Point::new(0.0, [0.8, 1.2, -0.2, 0.3, 0.5][n]));
                let ap = match n {
                    2 => sim.pat_box_on_player(at, 1.0, 2.6),
                    3 => sim.pat_box_on_player(at, 1.0, 3.5),
                    _ => sim.pat_circle_on_player(at, [1.7, 1.5, 0.0, 0.0, 1.8][n]),
                };
                let hm = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, ap, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                for (n, mult) in T::CHARGE.iter().enumerate() {
                    let mult = mult[char_talent(sim, idx, 0)];
                    let mut ai = attack_info(idx, format!("Charge {n}"), tag::EXTRA, Element::Physical, mult);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, [1.0, 1.3][n])), 2.2);
                    sim.queue_attack(ai, ap, 16, 16, Vec::new());
                }
                let frames = abil_frames(55, [(SKILL, 37), (BURST, 36), (DASH, 25), (JUMP, 24), (SWAP, 34)]);
                Ok(ActionInfo::abil(frames, 24, AnimState::ChargeAttack))
            }
            other => make_ability(other),
        }
    }
}
