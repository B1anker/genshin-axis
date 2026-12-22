use axis_data::talents::yumemizukimizuki as T;

use crate::kit::*;

#[derive(Default)]
pub struct YumemizukiMizukiKit {
    st: State,
}

#[derive(Clone, Default)]
struct State {
    revelation: Var<bool>,
    particles_left: Var,
    extensions: Var,
    /// Start frame of the current Dreamdrifter state, -1 once cancelled.
    cloud_src: Var,
    cloud_travel: Var,
    cloud_skip: Var,
    shred_src: Var,
    c1_em: Var<f64>,
    c2_bonus: Var<f64>,
    c4_left: Var,
    c6_excess: Var<f64>,
    shared_em: Var<f64>,
}

const DREAM: &str = "dreamdrifter-state";
const DREAM_BUFF: &str = "dreamdrifter-buff";
const CLOUD: &str = "Dreamdrifter Continuous Attack";
const C1: &str = "mizuki-c1";
const SNACK_SIZE: f64 = 2.5;

const HITMARKS: [i32; 3] = [7, 19, 37];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = [
    normal_frames(7, 34, [(ATTACK, 18), (CHARGE, 20), (SKILL, 10), (BURST, 9), (DASH, 10), (SWAP, 13)]),
    normal_frames(19, 38, [(ATTACK, 37), (CHARGE, 36), (SKILL, 21), (BURST, 20), (DASH, 21), (JUMP, 21), (SWAP, 21)]),
    normal_frames(37, 98, [(ATTACK, 73), (SKILL, 41), (BURST, 40), (DASH, 41), (JUMP, 41), (WALK, 72), (SWAP, 41)]),
];

/// Mizuki's own attacks all carry this hitlag factor without any halt.
fn mizuki_attack(i: usize, name: impl Into<String>, tag: i32, mult: f64) -> AttackInfo {
    let mut ai = attack_info(i, name, tag, Element::Anemo, mult);
    ai.hitlag_factor = 0.05;
    ai
}
fn em_attack(i: usize, name: &str, tag: i32, mult: f64) -> AttackInfo {
    let mut ai = attack_info(i, name, tag, Element::Anemo, mult);
    ai.icd_tag = icd_tag::NONE;
    ai.use_em = true;
    if tag == tag::DIRECT_STELLAR_SWIRL {
        ai.durability = 0.0;
        ai.ignore_def_percent = 1.0;
    }
    ai
}

impl State {
    fn particles(&self, i: usize) -> AttackCallback {
        let left = self.particles_left.clone();
        on_enemy_cb(move |s| {
            if !on(s, i, "mizuki-particle-icd") && left.get() > 0 {
                s.add_status(i, "mizuki-particle-icd", 30, false);
                left.set(left.get() - 1);
                let delay = s.chars[i].particle_delay;
                s.queue_particle("yumemizukimizuki", 1.0, Element::Anemo, delay);
            }
        })
    }

    fn cancel(&self, s: &mut Sim, i: usize) {
        s.delete_mod(i, DREAM);
        self.cloud_src.set(-1);
        self.shred_src.set(-1);
        s.delete_mod(i, DREAM_BUFF);
    }

    // ---- clouds ----
    fn cloud_task(&self, s: &mut Sim, i: usize, src: i32, delay: i32, ai: AttackInfo, snap: Snapshot) {
        let st = self.clone();
        later(s, i, delay, move |s| {
            if st.cloud_src.get() != src || !on(s, i, DREAM) {
                return;
            }
            let skip = st.cloud_skip.replace(0);
            if skip > 0 {
                return st.cloud_task(s, i, src, 15 * skip, ai, snap);
            }
            let ap = pat_circle_on_primary(s, None, 4.0);
            s.queue_attack_with_snap(ai.clone(), snap.clone(), ap, st.cloud_travel.get(), vec![st.particles(i)]);
            st.cloud_task(s, i, src, 44, ai, snap);
        });
    }
    fn share_em(&self, s: &mut Sim, i: usize, src: i32) {
        if !self.revelation.get() || self.cloud_src.get() != src || !on(s, i, DREAM) {
            return;
        }
        self.shared_em.set(s.non_extra_stat(i, EM) * 0.1);
        let st = self.clone();
        later(s, i, 30, move |s| st.share_em(s, i, src));
    }

    // ---- revelation ----
    fn revelation_init(&self, s: &mut Sim, i: usize) {
        if !self.revelation.get() {
            return;
        }
        let st = self.clone();
        on_react(s, &["swirl-hydro", "swirl-cryo", "swirl-electro", "swirl-pyro", "stellar-swirl"], "mizuki-swirl", move |s, r| {
            if r.enemy.is_none() || r.actor != i || !on(s, i, DREAM) || on(s, i, "dreamdrifter-buff-icd") || on(s, i, DREAM_BUFF) {
                return;
            }
            s.add_status(i, "dreamdrifter-buff-icd", 150, true);
            let (st, src) = (st.clone(), st.cloud_src.get());
            later(s, i, 15, move |s| {
                if src == st.cloud_src.get() && on(s, i, DREAM) {
                    s.add_status(i, DREAM_BUFF, -1, false);
                }
            });
        });
        s.events.subscribe_enemy_hit("mizuki-on-skill-hit", Rc::new(move |s, e, ae| {
            if ae.info.abil != CLOUD || ae.info.actor_index != i || !on(s, i, DREAM) || !on(s, i, DREAM_BUFF) {
                return;
            }
            later(s, i, 15, move |s| s.delete_mod(i, DREAM_BUFF));
            ae.info.flat_dmg += s.stat(i, EM) * 10.0;
            if on(s, i, RADIANCE_SWIRL_KEY) {
                let ai = em_attack(i, "Dreamdrifter (Stellar Swirl)", tag::DIRECT_STELLAR_SWIRL, 10.0);
                let ap = AttackPattern::single_target(s.enemies[e].key);
                s.queue_attack(ai, ap, 12, 12, Vec::new());
            }
        }));
        self.shared_em.set(s.non_extra_stat(i, EM) * 0.1);
        for c in all(s) {
            let em = self.shared_em.clone();
            stat_extra(s, c, "mizuki-revelation-share-em", -1, EM, move |s| if on(s, i, DREAM) { em.get() } else { 0.0 });
        }
    }

    // ---- ascensions ----
    fn a1(&self, s: &mut Sim, i: usize) {
        if s.chars[i].ascension < 1 {
            return;
        }
        let left = self.extensions.clone();
        on_react(s, &["swirl-pyro", "swirl-hydro", "swirl-electro", "swirl-cryo", "stellar-swirl"], "mizuki-a1-swirl", move |s, r| {
            if r.enemy.is_none() || r.actor != i || !on(s, i, DREAM) || left.get() <= 0 || !icd(s, i, "mizuki-a1-icd", 18) {
                return;
            }
            s.extend_status(i, DREAM, 150);
            left.set(left.get() - 1);
        });
    }
    fn a4(&self, s: &mut Sim, i: usize) {
        if s.chars[i].ascension < 4 {
            return;
        }
        s.events.subscribe_enemy_hit("mizuki-a4", Rc::new(move |s, _, ae| {
            if ae.info.actor_index == i || !on(s, i, DREAM) || !icd(s, i, "mizuki-a4-icd", 18) {
                return;
            }
            if matches!(ae.info.element, Element::Pyro | Element::Hydro | Element::Electro | Element::Cryo) {
                stat(s, i, "mizuki-a4", 240, &[(EM, 100.0)]);
            }
        }));
    }

    // ---- constellations ----
    fn c1(&self, s: &mut Sim, i: usize) {
        if s.chars[i].cons < 1 {
            return;
        }
        let st = self.clone();
        s.events.subscribe_enemy_hit(C1, Rc::new(move |s, e, ae| {
            if !s.enemy_status_active(e, C1) {
                return;
            }
            let mult = match ae.info.attack_tag {
                tag::SWIRL_CRYO | tag::SWIRL_ELECTRO | tag::SWIRL_HYDRO | tag::SWIRL_PYRO => 11.0,
                tag::REACTION_STELLAR_SWIRL if ae.info.element == Element::Anemo => 5.5,
                _ => return,
            };
            // Swirls without damage leave the mark alone.
            if ae.info.flat_dmg == 0.0 {
                return;
            }
            ae.info.flat_dmg += mult * st.c1_em.get();
            ae.info.abil += " (Mizuki C1)";
            s.delete_enemy_status(e, C1);
            if !st.revelation.get() {
                return;
            }
            let ai = if on(s, i, RADIANCE_SWIRL_KEY) {
                em_attack(i, "Mizuki C1 (Stellar Swirl)", tag::DIRECT_STELLAR_SWIRL, 4.0)
            } else {
                em_attack(i, "Mizuki C1 (Anemo)", tag::NONE, 10.0)
            };
            let ap = AttackPattern::single_target(s.enemies[e].key);
            s.queue_attack(ai, ap, 0, 0, Vec::new());
        }));
    }
    fn c1_task(&self, s: &mut Sim, i: usize, src: i32, delay: i32) {
        if s.chars[i].cons < 1 {
            return;
        }
        let st = self.clone();
        later(s, i, delay, move |s| {
            if st.cloud_src.get() != src || !on(s, i, DREAM) {
                return;
            }
            st.c1_em.set(s.stat(i, EM));
            let area = s.pat_circle_on_player(None, 12.0);
            for e in s.enemies_within_area(&area) {
                s.add_enemy_status(e, C1, 180, true);
            }
            st.c1_task(s, i, src, 210);
        });
    }
    fn c2(&self, s: &mut Sim, i: usize) {
        if s.chars[i].cons < 2 {
            return;
        }
        self.c2_update(s, i);
        for c in all(s).filter(|&c| c != i) {
            let bonus = self.c2_bonus.clone();
            stat_fn(s, c, "mizuki-c2", -1, NO_STAT, move |s| {
                let b = bonus.get();
                on(s, i, DREAM).then(|| sv(&[(PYRO_P, b), (HYDRO_P, b), (ELECTRO_P, b), (CRYO_P, b)]))
            });
        }
    }
    fn c2_update(&self, s: &mut Sim, i: usize) {
        let st = self.clone();
        later(s, i, 30, move |s| {
            st.c2_bonus.set(s.non_extra_stat(i, EM) * 0.0004);
            st.c2_update(s, i);
        });
    }
    fn c2_shred(&self, s: &mut Sim, i: usize, src: i32) {
        if s.chars[i].cons < 2 || !self.revelation.get() || self.shred_src.get() != src || !on(s, i, DREAM) {
            return;
        }
        let area = s.pat_circle_on_player(None, 20.0);
        for e in s.enemies_within_area(&area) {
            for ele in [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo, Element::Anemo] {
                s.add_enemy_resist_mod(e, &format!("mizuki-c2-{}", ele.name()), ele, -0.2, 60, true);
            }
        }
        let st = self.clone();
        later(s, i, 42, move |s| st.c2_shred(s, i, src));
    }
    fn c6(&self, s: &mut Sim, i: usize) {
        if s.chars[i].cons < 6 {
            return;
        }
        s.events.subscribe_enemy_hit("mizuki-c6", Rc::new(move |s, _, ae| {
            if on(s, i, DREAM)
                && matches!(ae.info.attack_tag, tag::SWIRL_PYRO | tag::SWIRL_CRYO | tag::SWIRL_HYDRO | tag::SWIRL_ELECTRO)
            {
                ae.snapshot.stats[CR] = 0.3;
                ae.snapshot.stats[CD] = 1.0;
            }
        }));
        s.events.subscribe_special_contrib("mizuki-c6-stellarswirl", Rc::new(move |s, _, ae| {
            if ae.info.attack_tag == tag::REACTION_STELLAR_SWIRL && on(s, i, DREAM) {
                ae.snapshot.stats[CR] += 0.1;
                ae.snapshot.stats[CD] += 0.2;
            }
        }));
        for c in all(s) {
            atk_fn(s, c, "mizuki-c6", -1, move |s, ai, _| {
                (on(s, i, DREAM) && ai.attack_tag == tag::DIRECT_STELLAR_SWIRL).then(|| sv(&[(CR, 0.1), (CD, 0.2)]))
            });
        }
        if self.revelation.get() {
            self.c6_update(s, i);
            let excess = self.c6_excess.clone();
            s.add_stat_mod(
                i,
                "mizuki-c6-revelation",
                -1,
                false,
                NO_STAT,
                true,
                Box::new(move |_, _| Some(sv(&[(CD, (excess.get() * 0.0016).min(0.8)), (CR, (excess.get() * 0.0004).min(0.2))]))),
                None,
            );
        }
    }
    fn c6_update(&self, s: &mut Sim, i: usize) {
        self.c6_excess.set((s.non_extra_stat(i, EM) - 500.0).max(0.0));
        let st = self.clone();
        later(s, i, 30, move |s| st.c6_update(s, i));
    }

    // ---- snacks ----
    fn spawn_snack(&self, s: &mut Sim, i: usize) {
        let player = s.player_pos;
        let mut pos = player;
        if let Some(e) = s.closest_enemy_within(player, 6.0) {
            pos = s.enemies[e].pos;
            if pos != player {
                let dir = player.sub(pos).normalize();
                pos = Point::new(pos.x + s.enemies[e].radius * dir.x, pos.y + s.enemies[e].radius * dir.y);
            }
        }
        let mut jitter = |s: &mut Sim| {
            let by = s.rng.float64();
            if s.rng.float64() > 0.5 { -by } else { by }
        };
        pos.y += jitter(s);
        pos.x += jitter(s);

        let mut ai = mizuki_attack(i, "Munen Shockwave", tag::ELEMENTAL_BURST, T::SNACKDMG[char_talent(s, i, 2)]);
        let snap = snap_for(s, i, &mut ai);
        let explode = move |s: &mut Sim| s.queue_attack_with_snap(ai.clone(), snap.clone(), pat_circle_on_pos(pos, 4.0), 0, Vec::new());
        // Drawn at Mizuki's larger pickup range; everyone else has to come closer.
        let mut g = Gadget::new(pos, SNACK_SIZE * 2.1, 15);
        g.src = s.f;
        g.duration = 240;
        g.kind = -1;
        let ready = s.f + 18;
        let (st, boom) = (self.clone(), explode.clone());
        g.on_player_touch = Some(Box::new(move |s, key| {
            if s.f < ready || !on(s, i, DREAM) && !s.player_in_shape(&pat_circle_on_pos(pos, SNACK_SIZE)) {
                return;
            }
            st.pick_up(s, i, &boom);
            if let Some(g) = s.gadget_index_by_key(key) {
                s.kill_gadget(g);
            }
        }));
        g.on_expiry = Some(Box::new(move |s, _| explode(s)));
        s.add_gadget(g);
    }
    fn pick_up(&self, s: &mut Sim, i: usize, explode: &dyn Fn(&mut Sim)) {
        let c4 = s.chars[i].cons >= 4;
        let active = s.active;
        let healthy = s.current_hp(active) > s.char_max_hp(active) * 0.7;
        if c4 && self.revelation.get() {
            let lowest = all(s).filter(|&c| c != i && s.current_hp(c) > 0.0).fold(None, |best: Option<usize>, c| match best {
                Some(b) if s.chars[b].hp_ratio <= s.chars[c].hp_ratio => Some(b),
                _ => Some(c),
            });
            if let Some(c) = lowest {
                let (src, bonus) = (s.stat(i, EM) * 2.66, s.stat(i, HEAL));
                s.heal(i, c, "Snack Pick-Up Lowest Heal (C4)", src, bonus);
            }
        }
        if healthy || c4 {
            explode(s);
        }
        if !healthy || c4 {
            let t = char_talent(s, i, 2);
            let bonus = s.stat(i, HEAL) + if active == i { 1.0 } else { 0.0 };
            let src = s.stat(i, EM) * T::SNACKHEALEM[t] + T::SNACKHEALFLAT[t];
            s.heal(i, active, "Snack Pick-Up", src, bonus);
        }
        if c4 && self.c4_left.get() > 0 {
            self.c4_left.set(self.c4_left.get() - 1);
            s.add_energy(i, "mizuki-c4", 5.0);
        }
    }

    // ---- actions ----
    fn skill(&self, s: &mut Sim, i: usize, p: &Params) -> ActionInfo {
        let frames = abil_frames(50, [(BURST, 34), (SWAP, 30)]);
        if on(s, i, DREAM) {
            self.cancel(s, i);
            return ActionInfo::abil(frames, 30, AnimState::Skill);
        }
        let t = char_talent(s, i, 1);
        let mut ai = mizuki_attack(i, "Aisa Utamakura Pilgrimage", tag::ELEMENTAL_ART, T::SKILL[t]);
        ai.icd_tag = icd_tag::NONE;
        let ap = s.pat_circle_on_player(None, 5.5);
        s.queue_attack(ai, ap, 0, 2, vec![self.particles(i)]);
        self.particles_left.set(4);
        if s.chars[i].ascension >= 1 {
            self.extensions.set(2);
        }
        self.cloud_travel.set(arg(p, "travel", 30).clamp(0, 120));
        self.cloud_skip.set(arg(p, "skip_ticks", 0).max(0));

        // A naturally expired state can leave an unconsumed enhanced cloud.
        s.delete_mod(i, DREAM_BUFF);
        s.add_status(i, DREAM, 300, true);
        let mut cloud = mizuki_attack(i, CLOUD, tag::ELEMENTAL_ART, T::CLOUDDMG[t]);
        cloud.icd_group = icd_group::MIZUKI_SKILL;
        let snap = snap_for(s, i, &mut cloud);
        let src = s.f;
        self.cloud_src.set(src);
        self.cloud_task(s, i, src, 18, cloud, snap);
        self.share_em(s, i, src);
        self.c1_task(s, i, src, 4);
        self.shred_src.set(src);
        self.c2_shred(s, i, src);
        s.set_cd_with_delay(i, Action::Skill, 900, 23);
        ActionInfo::abil(frames, 30, AnimState::Skill)
    }
}

impl CharacterKit for YumemizukiMizukiKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let st = &self.st;
        st.revelation.set(char_param(s, i, "revelation").unwrap_or(1) > 0);
        st.revelation_init(s, i);
        for c in all(s) {
            react(s, c, "mizuki-swirl-buff", -1, move |s, ai| {
                // Amped or catalyzed swirls already counted this bonus.
                if !on(s, i, DREAM) || ai.amped || ai.catalyzed {
                    return 0.0;
                }
                let t = char_talent(s, i, 1);
                let mult = match ai.attack_tag {
                    tag::SWIRL_PYRO | tag::SWIRL_HYDRO | tag::SWIRL_ELECTRO | tag::SWIRL_CRYO => T::SWIRLDMG[t],
                    tag::DIRECT_STELLAR_SWIRL | tag::REACTION_STELLAR_SWIRL => T::STELLARSWIRLDMG[t],
                    _ => return 0.0,
                };
                mult * s.stat(i, EM) * 0.01
            });
        }
        let exit = st.clone();
        on_swap(s, "mizuki-exit", move |s, prev, _| {
            if prev == i && on(s, i, DREAM) {
                exit.cancel(s, i);
            }
        });
        st.a1(s, i);
        st.a4(s, i);
        st.c1(s, i);
        st.c2(s, i);
        st.c6(s, i);
        Ok(())
    }

    fn action_ready(&self, s: &Sim, i: usize, action: Action, _p: &Params) -> Option<(bool, Failure)> {
        if !on(s, i, DREAM) {
            return None;
        }
        match action {
            Action::Skill => Some((true, Failure::NoFailure)),
            Action::Dash | Action::Swap | Action::Burst | Action::Walk => None,
            _ => Some((false, Failure::NoFailure)),
        }
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        let st = &self.st;
        Ok(match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                let mut ai = mizuki_attack(i, format!("Normal {n}"), tag::NORMAL, T::ATTACK[n][char_talent(s, i, 0)]);
                ai.is_deployable = true;
                let ap = s.pat_circle_player_to_primary(0.7);
                s.queue_attack(ai, ap, HITMARKS[n], HITMARKS[n] + arg(p, "travel", 10), Vec::new());
                let info = normal_attack_info(s, i, &ATTACK_FRAMES, n, HITMARKS[n]);
                advance_normal(s, i);
                info
            }
            Action::Charge => {
                let mut ai = mizuki_attack(i, "Charge", tag::EXTRA, T::CHARGE[char_talent(s, i, 0)]);
                ai.icd_tag = icd_tag::NONE;
                let windup = if s.anim_state == AnimState::Idle { 0 } else { 14 };
                let ap = pat_circle_on_primary(s, None, 3.5);
                s.queue_attack(ai, ap, 39 - windup, 39 - windup, Vec::new());
                let frames = abil_frames(81, [(ATTACK, 62), (CHARGE, 62), (SKILL, 62), (BURST, 60), (DASH, 37), (JUMP, 37), (SWAP, 64)]);
                ActionInfo::abil(frames.map(|f| f - windup), 37 - windup, AnimState::ChargeAttack)
            }
            Action::Skill => st.skill(s, i, p),
            Action::Burst => {
                let mut ai = mizuki_attack(i, "Anraku Secret Spring Therapy", tag::ELEMENTAL_BURST, T::BURSTDMG[char_talent(s, i, 2)]);
                ai.icd_tag = icd_tag::NONE;
                ai.durability = 50.0;
                let ap = pat_circle_on_primary(s, None, 8.0);
                s.queue_attack(ai, ap, 93, 93, Vec::new());
                s.add_status(i, "mizuki-burst", 720, false);
                if s.chars[i].cons >= 4 {
                    st.c4_left.set(4);
                }
                for n in 1..=8 {
                    let st = st.clone();
                    core_later(s, 93 + 90 * n, move |s| st.spawn_snack(s, i));
                }
                s.consume_energy(i, 4);
                s.set_cd_with_delay(i, Action::Burst, 900, 1);
                let frames = abil_frames(94, [(ATTACK, 93), (CHARGE, 92), (SKILL, 93), (DASH, 91), (JUMP, 93), (WALK, 92)]);
                ActionInfo::abil(frames, 91, AnimState::Burst)
            }
            Action::Walk => {
                if on(s, i, DREAM) {
                    if let Some(&t) = p.get("travel") {
                        st.cloud_travel.set(t.clamp(0, 120));
                    }
                    if let Some(&n) = p.get("skip_ticks") {
                        st.cloud_skip.set(n.max(0));
                    }
                }
                return make_ability(action);
            }
            other => return make_ability(other),
        })
    }
}
