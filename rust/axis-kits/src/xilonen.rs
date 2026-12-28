use axis_data::talents::xilonen as T;

use crate::kit::*;

pub struct XilonenKit;

const ATTACK_HITMARKS: [i32; 3] = [18, 32, 22];
const ROLLER_HITMARKS: [i32; 4] = [17, 17, 22, 32];
const SKILL_HITMARK: i32 = 6;
const SAMPLER_INTERVAL: i32 = 18;
const SKILL_RECAST_CD: &str = "xilonen-e-recast-cd";
const PARTICLE_ICD_KEY: &str = "xilonen-particle-icd";
const SAMPLER_SHRED_KEY: &str = "xilonen-e-shred";
const ACTIVE_SAMPLER_KEY: &str = "xilonen-samplers-activated";
const A1_ICD_KEY: &str = "xilonen-a1-icd";
const A4_ICD_KEY: &str = "xilonen-a4-icd";
const A4_KEY: &str = "xilonen-a4";
const C2_KEY: &str = "xilonen-c2";
const C2_BUFF_KEY: &str = "xilonen-c2-buff";
const C4_KEY: &str = "xilonen-c4";
const C6_KEY: &str = "xilonen-c6";
const BURST_DMG_HITMARKS: [i32; 3] = [96, 128, 164];
const BURST_HEAL_HITMARKS: [i32; 8] = [185, 274, 362, 450, 539, 627, 716, 805];

fn attack_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 3] = {
        let mut t = [
            init_normal_cancel_slice(ATTACK_HITMARKS[0], 34),
            init_normal_cancel_slice(ATTACK_HITMARKS[1], 57),
            init_normal_cancel_slice(ATTACK_HITMARKS[2], 70),
        ];
        t[0][ATTACK] = 20;
        t[0][CHARGE] = 26;
        t[1][ATTACK] = 46;
        t[1][CHARGE] = 39;
        t[2][ATTACK] = 57;
        t
    };
    &TABLE
}

fn roller_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 4] = {
        let mut t = [
            init_normal_cancel_slice(ROLLER_HITMARKS[0], 44),
            init_normal_cancel_slice(ROLLER_HITMARKS[1], 48),
            init_normal_cancel_slice(ROLLER_HITMARKS[2], 50),
            init_normal_cancel_slice(ROLLER_HITMARKS[3], 69),
        ];
        t[0][ATTACK] = 20;
        t[1][ATTACK] = 28;
        t[2][ATTACK] = 30;
        t[3][ATTACK] = 68;
        t
    };
    &TABLE
}

fn can_use_nightsoul(sim: &Sim, idx: usize) -> bool {
    sim.ns_points(idx) >= 0.001 || sim.mod_active(idx, C6_KEY)
}

fn ns_dur_mul(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons >= 1 { 1.45 } else { 1.0 }
}

fn ns_cons_mul(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons >= 1 { 0.7 } else { 1.0 }
}

fn shred_elements(sim: &Sim, idx: usize) -> (usize, Vec<Element>) {
    let mut converted = 0usize;
    let mut eles = Vec::new();
    for (i, other) in sim.chars.iter().enumerate() {
        if i == idx {
            continue;
        }
        match other.element {
            Element::Pyro | Element::Hydro | Element::Cryo | Element::Electro => {
                converted += 1;
                if !eles.contains(&other.element) {
                    eles.push(other.element);
                }
            }
            _ => {
                if !eles.contains(&Element::Geo) {
                    eles.push(Element::Geo);
                }
            }
        }
    }
    if sim.chars.len() < 4 && !eles.contains(&Element::Geo) {
        eles.push(Element::Geo);
    }
    (converted, eles)
}

fn apply_sampler_shred(sim: &mut Sim, idx: usize, ele: Element) {
    let t = char_talent(sim, idx, 1);
    let shred = -T::SKILLSHRED[t];
    let key = format!("{SAMPLER_SHRED_KEY}-{}", ele.name());
    let mut targets = Vec::new();
    for (ei, en) in sim.enemies.iter().enumerate() {
        if en.alive && sim.player_pos.distance(en.pos) <= 10.0 + en.radius {
            targets.push(ei);
        }
    }
    for ei in targets {
        sim.add_enemy_resist_mod(ei, &key, ele, shred, 60, true);
    }
}

fn active_geo_sampler(sim: &mut Sim, idx: usize, src: i32) {
    let (converted, _) = shred_elements(sim, idx);
    if converted >= 3 {
        return;
    }
    if sim.chars[idx].cons < 2 {
        if sim.ivar(idx, "xilonen_ns_src") != src {
            return;
        }
        if !sim.ns_has_blessing(idx) || sim.mod_active(idx, ACTIVE_SAMPLER_KEY) {
            return;
        }
    }
    apply_sampler_shred(sim, idx, Element::Geo);
    sim.queue_char_task(idx, Box::new(move |s| active_geo_sampler(s, idx, src)), SAMPLER_INTERVAL);
}

fn active_samplers(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "xilonen_sample_src") != src || !sim.mod_active(idx, ACTIVE_SAMPLER_KEY) {
        return;
    }
    let (_, eles) = shred_elements(sim, idx);
    for ele in eles {
        if ele == Element::Geo && sim.chars[idx].cons >= 2 {
            continue;
        }
        apply_sampler_shred(sim, idx, ele);
    }
    let act = sim.active;
    sim.queue_char_task(act, Box::new(move |s| active_samplers(s, idx, src)), SAMPLER_INTERVAL);
}

fn exit_nightsoul(sim: &mut Sim, idx: usize) {
    if !sim.ns_has_blessing(idx) {
        return;
    }
    sim.ns_exit_blessing(idx);
    sim.ns_clear(idx);
    sim.set_var(idx, "xilonen_ns_src", -1.0);
    sim.set_cd(idx, Action::Skill, 7 * 60);
    sim.chars[idx].normal_hit_num = 3;
    sim.chars[idx].normal_counter = 0;
    sim.last_stam_use = sim.ivar(idx, "xilonen_last_stam_f");
    sim.delete_mod(idx, C6_KEY);
}

fn reduce_ns_points(sim: &mut Sim, idx: usize, val: f64) {
    if sim.mod_active(idx, C6_KEY) {
        return;
    }
    let mul = ns_cons_mul(sim, idx);
    sim.ns_consume(idx, val * mul);
    if matches!(sim.anim_state, AnimState::NormalAttack | AnimState::PlungeAttack) {
        return;
    }
    if sim.ns_points(idx) < 0.001 {
        exit_nightsoul(sim, idx);
    }
}

fn ns_reduce_task(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, "xilonen_ns_src") != src {
                return;
            }
            reduce_ns_points(s, idx, 0.5);
            ns_reduce_task(s, idx, src);
        }),
        6,
    );
}

fn c2_buff_for(ele: Element) -> Option<Stats> {
    let mut st = new_stats();
    match ele {
        Element::Geo => st[DMG_P] = 0.5,
        Element::Pyro => st[ATKP] = 0.45,
        Element::Hydro => st[HPP] = 0.45,
        Element::Cryo => st[CD] = 0.60,
        _ => return None,
    }
    Some(st)
}

fn apply_c2_buff(sim: &mut Sim, idx: usize, other: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, "xilonen_c2_src") != src || !s.mod_active(idx, C2_KEY) {
                return;
            }
            let ele = s.chars[other].element;
            let amt: StatFn = Box::new(move |_, _| c2_buff_for(ele));
            s.add_stat_mod(other, C2_BUFF_KEY, 60, true, NO_STAT, false, amt, None);
            apply_c2_buff(s, idx, other, src);
        }),
        18,
    );
}

fn c2_activate(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    let src = sim.f;
    sim.set_var(idx, "xilonen_c2_src", src as f64);
    for other in 0..sim.chars.len() {
        match sim.chars[other].element {
            Element::Pyro | Element::Hydro | Element::Cryo => {
                apply_c2_buff(sim, idx, other, src);
            }
            Element::Electro => {
                sim.add_energy(other, C2_KEY, 25.0);
                sim.reduce_action_cooldown(other, Action::Burst, 6 * 60);
            }
            _ => {}
        }
    }
}

fn a1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].ascension < 1 {
            return;
        }
        let (converted, _) = shred_elements(sim, idx);
        if converted < 2 || sim.ns_points(idx) < 0.001 || sim.mod_active(idx, A1_ICD_KEY) {
            return;
        }
        sim.add_status(idx, A1_ICD_KEY, 6, true);
        sim.ns_generate(idx, 35.0);
        if sim.ns_points(idx) >= sim.chars[idx].nightsoul_max {
            if sim.chars[idx].ascension >= 4 && !sim.mod_active(idx, A4_ICD_KEY) {
                sim.add_status(idx, A4_ICD_KEY, 14 * 60, true);
                let e = (cb.target_key - 1).max(0) as usize;
                sim.emit(Event::NightsoulBurst { enemy: e });
            }
            let pts = sim.ns_points(idx);
            sim.ns_consume(idx, pts);
            sim.add_status(idx, ACTIVE_SAMPLER_KEY, 15 * 60, false);
            if sim.chars[idx].cons >= 2 {
                sim.add_status(idx, C2_KEY, 15 * 60, true);
            }
            let src = sim.f;
            sim.set_var(idx, "xilonen_sample_src", src as f64);
            active_samplers(sim, idx, src);
            c2_activate(sim, idx);
        }
    }))
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 30, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("xilonen", 4.0, Element::Geo, delay);
    }))
}

/// "Imperishable Night Carnival": free movement in the blessing, whose timer stands still meanwhile.
fn c6(sim: &mut Sim, idx: usize) {
    if !icd(sim, idx, "xilonen-c6-icd", 15 * 60) {
        return;
    }
    sim.add_attack_mod(idx, C6_KEY, 5 * 60, true, Box::new(|_, _, _, _, _| None));
    // Adds 300% DEF to her blade rolls.
    let roll = |s: &Sim, ai: &mut AttackInfo| {
        if matches!(ai.attack_tag, tag::NORMAL | tag::PLUNGE) && ai.is_nightsoul() {
            let actor = ai.actor_index;
            let def = s.char_total_def(actor);
            ai.flat_dmg += ai.trace_scale(s.tracing, C6_KEY, "attack", actor, "def", def, 3.0, None);
        }
    };
    sim.set_mod_hooks(idx, C6_KEY, ModHooks { on_attack: Some(Rc::new(roll)), ..Default::default() });
    let dur = sim.ns_duration(idx) + 5 * 60;
    sim.ns_set_exit_timer(idx, dur, Box::new(move |s| exit_nightsoul(s, idx)));
    for n in 1..=3 {
        core_later(sim, n * 90, move |s| {
            if on(s, idx, C6_KEY) {
                let bonus = s.stat(idx, HEAL);
                let src = s.char_total_def(idx) * 1.2;
                s.heal_party(idx, "Imperishable Night Carnival", src, bonus);
            }
        });
    }
}

impl CharacterKit for XilonenKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.chars[idx].nightsoul_max = 90.0;
        sim.chars[idx].nightsoul_extend_states = vec![AnimState::NormalAttack, AnimState::PlungeAttack];

        let (converted, _) = shred_elements(sim, idx);

        if sim.chars[idx].ascension >= 1 {
            if converted >= 2 {
                sim.subscribe(EV_CHARACTER_SWAP, "xilonen-a1-swap", move |s, _ev| {
                    if s.mod_active(idx, ACTIVE_SAMPLER_KEY) {
                        let src = s.f;
                        s.set_var(idx, "xilonen_sample_src", src as f64);
                        active_samplers(s, idx, src);
                    }
                });
            } else {
                let amt: AttackFn = Box::new(|_, _, info, _, _| {
                    if (info.attack_tag == tag::PLUNGE || info.attack_tag == tag::NORMAL) && info.is_nightsoul() {
                        let mut st = new_stats();
                        st[DMG_P] = 0.30;
                        Some(st)
                    } else {
                        None
                    }
                });
                sim.add_attack_mod(idx, "xilonen-a1", -1, false, amt);
            }
        }

        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_NIGHTSOUL_BURST, A4_KEY, move |s, _ev| {
                let amt: StatFn = Box::new(|_, _| {
                    let mut st = new_stats();
                    st[DEFP] = 0.20;
                    Some(st)
                });
                s.add_stat_mod(idx, A4_KEY, 15 * 60, true, DEFP, false, amt, None);
            });
        }

        if sim.chars[idx].cons >= 6 {
            for ev in [EV_ATTACK, EV_DASH, EV_PLUNGE] {
                on_ev(sim, ev, "xilonen-c6", move |s| {
                    if s.active == idx && s.ns_has_blessing(idx) {
                        c6(s, idx);
                    }
                });
            }
        }

        if sim.chars[idx].cons >= 2 && converted < 3 {
            active_geo_sampler(sim, idx, -1);
            for ch in 0..sim.chars.len() {
                if sim.chars[ch].element == Element::Geo {
                    let amt: AttackFn = Box::new(|_, _, _, _, _| c2_buff_for(Element::Geo));
                    sim.add_attack_mod(ch, C2_BUFF_KEY, -1, false, amt);
                }
            }
        }

        sim.subscribe(EV_CHARACTER_SWAP, "xilonen-exit", move |s, ev| {
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx {
                    exit_nightsoul(s, idx);
                }
            }
        });

        sim.subscribe(EV_STATE_CHANGE, "xilonen-state-exit", move |s, ev| {
            if let Event::StateChange { prev, .. } = ev {
                if *prev == AnimState::NormalAttack && s.active == idx && s.ns_has_blessing(idx) && !can_use_nightsoul(s, idx) {
                    exit_nightsoul(s, idx);
                }
            }
        });

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
    fn on_team_enemy_hit(&mut self, sim: &mut Sim, owner: usize, actor: usize, atk: &mut AttackInfo, _enemy: usize) {
        if sim.chars[owner].cons < 4 {
            return;
        }
        if !matches!(atk.attack_tag, tag::NORMAL | tag::EXTRA | tag::PLUNGE) {
            return;
        }
        if !sim.mod_active(actor, C4_KEY) {
            return;
        }
        let stacks = *sim.chars[actor].tags.get(C4_KEY).unwrap_or(&0);
        if stacks <= 0 {
            return;
        }
        atk.flat_dmg += atk.trace_scale(sim.tracing, "xilonen-c4", "event", owner, "def", sim.char_total_def(owner), 0.65, None);
        sim.chars[actor].tags.insert(C4_KEY.to_string(), stacks - 1);
    }

    fn next_queue_item_is_valid(&self, sim: &Sim, idx: usize, action: Action) -> Option<Result<(), String>> {
        (action == Action::Charge && can_use_nightsoul(sim, idx)).then(|| Err("xilonen cannot charge in nightsoul blessing".into()))
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, SKILL_RECAST_CD) {
            return Some((false, Failure::NoFailure));
        }
        None
    }

    fn action_stam(&self, sim: &Sim, idx: usize, _action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if can_use_nightsoul(sim, idx) {
            return Some(0.0);
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        sim.ns_condition(idx, fields)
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
                if can_use_nightsoul(sim, idx) {
                    const ROLLER_OFFSETS: [f64; 4] = [0.7, -0.5, -0.5, 0.6];
                    const ROLLER_POISE: [f64; 4] = [52.8, 51.9, 62.1, 81.1];
                    let nc = sim.chars[idx].normal_counter as usize;
                    let t = char_talent(sim, idx, 0);
                    let mut ai = AttackInfo::new(idx, &format!("Blade Roller {nc}"), tag::NORMAL, Element::Geo).with_nightsoul();
                    ai.icd_tag = icd_tag::XILONEN_SKATE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = ROLLER_POISE[nc];
                    ai.durability = 25.0;
                    ai.mult = T::ATTACKE[nc][t];
                    ai.hitlag_halt_frames = [0.03, 0.03, 0.03, 0.06][nc] * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = nc == 0;
                    ai.use_def = true;
                    ai.ignore_infusion = true;
                    let off = Some(Point::new(0.0, ROLLER_OFFSETS[nc]));
                    let pat = match nc {
                        0 => sim.pat_circle_fan_on_player(off, 2.7, 270.0),
                        1 => sim.pat_box_on_player(off, 5.0, 3.7),
                        2 => sim.pat_box_on_player(off, 3.5, 4.5),
                        _ => sim.pat_circle_fan_on_player(off, 3.5, 270.0),
                    };
                    let hm = ROLLER_HITMARKS[nc];
                    sim.queue_attack(ai, pat, hm, hm, vec![a1_cb(idx)]);
                    let info = normal_attack_info(sim, idx, roller_table(), nc, hm);
                    advance_normal(sim, idx);
                    return Ok(info);
                } else if sim.ns_has_blessing(idx) {
                    exit_nightsoul(sim, idx);
                }

                let nc = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.hitlag_halt_frames = [0.03, 0.03, 0.06][nc] * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let hms: &[&[i32]] = &[&[18], &[16, 32], &[22]];
                let radii: &[&[f64]] = &[&[2.1], &[2.5, 2.7], &[3.2]];
                let fans: &[&[f64]] = &[&[360.0], &[150.0, 150.0], &[160.0]];
                let offs: &[&[f64]] = &[&[1.0], &[-0.5, -0.5], &[-0.5]];
                for (i, mult) in T::ATTACK[nc].iter().enumerate() {
                    let mut ax = ai.clone();
                    ax.mult = mult[t];
                    let pat = sim.pat_circle_fan_on_player(Some(Point::new(0.0, offs[nc][i])), radii[nc][i], fans[nc][i]);
                    sim.queue_attack(ax, pat, hms[nc][i], hms[nc][i], Vec::new());
                }
                let info = normal_attack_info(sim, idx, attack_table(), nc, ATTACK_HITMARKS[nc]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 120.0;
                ai.durability = 25.0;
                ai.mult = T::CA[t];
                let pat = sim.pat_box_on_player(Some(Point::new(0.0, -1.8)), 2.0, 4.5);
                sim.queue_attack(ai, pat, 23, 23, Vec::new());
                let mut fr = init_abil_slice(42);
                fr[BURST] = 40;
                fr[DASH] = 23;
                fr[JUMP] = 23;
                fr[SWAP] = 27;
                fr[WALK] = 42;
                Ok(ActionInfo::abil(fr, 23, AnimState::ChargeAttack))
            }
            Action::Skill => {
                if sim.ns_has_blessing(idx) {
                    exit_nightsoul(sim, idx);
                    return Ok(ActionInfo::abil(init_abil_slice(1), 1, AnimState::Skill));
                }
                let t = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Yohual's Scratch", tag::ELEMENTAL_ART, Element::Geo).with_nightsoul();
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.hitlag_factor = 0.01;
                ai.mult = T::SKILLDMG[t];
                ai.use_def = true;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 0.8);
                sim.queue_attack(ai, pat, SKILL_HITMARK, SKILL_HITMARK, vec![particle_cb(idx)]);
                sim.add_status(idx, SKILL_RECAST_CD, 60, true);

                if sim.stam >= 15.0 {
                    sim.stam = (sim.stam + 5.0).min(240.0);
                } else {
                    sim.stam = 15.0;
                }

                let src = sim.f;
                sim.set_var(idx, "xilonen_ns_src", src as f64);
                sim.chars[idx].normal_hit_num = 4;
                sim.chars[idx].normal_counter = 0;
                let dur = (9.0 * 60.0 * ns_dur_mul(sim, idx)) as i32;
                sim.ns_enter_timed(idx, 45.0, dur, Some(Box::new(move |s| exit_nightsoul(s, idx))));
                sim.set_var(idx, "xilonen_last_stam_f", sim.last_stam_use as f64);
                sim.last_stam_use = i32::MAX;
                ns_reduce_task(sim, idx, src);
                let (converted, _) = shred_elements(sim, idx);
                if sim.chars[idx].cons < 2 && converted < 3 {
                    active_geo_sampler(sim, idx, src);
                }
                if sim.chars[idx].cons >= 4 {
                    for c in 0..sim.chars.len() {
                        sim.add_status(c, C4_KEY, 15 * 60, true);
                        sim.chars[c].tags.insert(C4_KEY.to_string(), 6);
                    }
                }

                let mut fr = init_abil_slice(20);
                fr[ATTACK] = 19;
                fr[DASH] = 15;
                fr[JUMP] = 15;
                fr[SWAP] = 19;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let (converted, _) = shred_elements(sim, idx);
                let mut ai = AttackInfo::new(idx, "Ocelotlicue Point!", tag::ELEMENTAL_BURST, Element::Geo).with_nightsoul();
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 75.0;
                ai.durability = 25.0;
                ai.mult = T::BURSTDMG[t];
                ai.use_def = true;
                ai.hitlag_factor = 0.05;
                let pat = sim.pat_circle_on_player(None, 7.0);
                if converted < 2 {
                    for (i, hm) in BURST_DMG_HITMARKS.iter().enumerate() {
                        let mut ax = ai.clone();
                        if i > 0 {
                            ax.abil = "Follow-Up Beat".into();
                            ax.mult = T::BURSTFOLLOWDMG[t];
                        }
                        sim.queue_attack(ax, pat.clone(), *hm, *hm, Vec::new());
                    }
                } else {
                    sim.queue_attack(ai, pat, BURST_DMG_HITMARKS[0], BURST_DMG_HITMARKS[0], Vec::new());
                    for hm in BURST_HEAL_HITMARKS {
                        sim.add_task(
                            Box::new(move |s| {
                                let tgt = s.active;
                                let def = s.char_total_def(idx);
                                let src = T::BURSTHEALBASE[t] + def * T::BURSTHEALPER[t];
                                let bonus = s.stat(idx, HEAL);
                                s.heal(idx, tgt, "Ebullient Rhythm", src, bonus);
                            }),
                            hm,
                        );
                    }
                }
                sim.consume_energy(idx, 16);
                sim.set_cd(idx, Action::Burst, 15 * 60);

                let mut fr = init_abil_slice(101);
                fr[ATTACK] = 95;
                fr[SKILL] = 93;
                fr[DASH] = 95;
                fr[JUMP] = 94;
                fr[SWAP] = 92;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            Action::Dash => {
                if can_use_nightsoul(sim, idx) {
                    reduce_ns_points(sim, idx, 5.0);
                }
                Ok(sim.default_dash(idx, params))
            }
            Action::Jump => {
                if sim.anim_state == AnimState::Dash && can_use_nightsoul(sim, idx) {
                    reduce_ns_points(sim, idx, 20.0);
                }
                Ok(sim.default_jump(idx))
            }
            Action::LowPlunge | Action::HighPlunge => {
                let skating = can_use_nightsoul(sim, idx);
                let low = action == Action::LowPlunge;
                if low && skating && sim.airborne == AirborneSource::Xianyun {
                    return Err("xilonen cannot low_plunge while in nightsoul blessing".into());
                }
                let cbs = if skating { vec![a1_cb(idx)] } else { Vec::new() };
                let mut info = sim.plunge_with(
                    idx,
                    "xilonen",
                    action,
                    params,
                    |ai, _| {
                        ai.use_def = true;
                        if skating {
                            ai.element = Element::Geo;
                            ai.ignore_infusion = true;
                            ai.additional_tags = vec![tag::NIGHTSOUL];
                        }
                    },
                    cbs,
                )?;
                if skating {
                    let f = abil_frames(77, [(ATTACK, 55), (SKILL, 56), (BURST, 55), (DASH, 39), (SWAP, 57), (WALK, 66)]);
                    info = ActionInfo::abil(f, 39, AnimState::PlungeAttack);
                }
                core_later(sim, if low { 47 } else { 50 }, move |s| {
                    if !can_use_nightsoul(s, idx) {
                        exit_nightsoul(s, idx);
                    }
                });
                Ok(info)
            }
            other => make_ability(other),
        }
    }
}
