use axis_data::talents::sangonomiyakokomi as T;

use crate::kit::*;

#[derive(Default)]
pub struct SangonomiyaKokomiKit {
    /// Jellyfish flat damage stored when she casts or leaves the field.
    skill_flat: Rc<Cell<f64>>,
    skill_used: Var,
    swap_early: Var,
}

const GARMENT: &str = "kokomiburst";
const JELLYFISH: &str = "kokomiskill";
const HITMARKS: [i32; 3] = [2, 9, 26];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = [
    normal_frames(2, 30, [(ATTACK, 14), (CHARGE, 19)]),
    normal_frames(9, 34, [(ATTACK, 30)]),
    normal_frames(26, 65, [(CHARGE, 60), (WALK, 60)]),
];

fn in_garment(s: &Sim) -> bool {
    s.core_status_active(GARMENT)
}

fn burst_bonus(s: &Sim, i: usize, attack_tag: i32) -> f64 {
    if !in_garment(s) {
        return 0.0;
    }
    let t = char_talent(s, i, 2);
    let pct = match attack_tag {
        tag::NORMAL => T::BURSTBONUSNORMAL[t],
        tag::EXTRA => T::BURSTBONUSCHARGE[t],
        tag::ELEMENTAL_ART => T::BURSTBONUSSKILL[t],
        _ => return 0.0,
    };
    pct * s.char_max_hp(i)
}

/// Normal and charged attack callbacks: the garment's heal, C6 and C4.
fn attack_cbs(s: &Sim, i: usize) -> Vec<AttackCallback> {
    let done = var(false);
    let mut cbs = vec![on_enemy_cb(move |s| {
        if !in_garment(s) || done.replace(true) {
            return;
        }
        let t = char_talent(s, i, 2);
        let hp = s.char_max_hp(i);
        let base = T::BURSTHEALPCT[t] * hp + T::BURSTHEALFLAT[t];
        let cons = s.chars[i].cons;
        for c in all(s) {
            let c2 = if cons >= 2 && s.chars[c].hp_ratio <= 0.5 { 0.006 * s.char_max_hp(i) } else { 0.0 };
            let bonus = s.stat(i, HEAL);
            s.heal(i, c, "Ceremonial Garment", base + c2, bonus);
        }
        if cons >= 6 && s.chars.iter().any(|c| c.hp_ratio >= 0.8) {
            let buff: StatFn = Box::new(|_, _| Some(sv(&[(HYDRO_P, 0.4)])));
            s.add_stat_mod(i, "kokomi-c6", 480, false, HYDRO_P, true, buff, None);
        }
    })];
    if s.chars[i].cons >= 4 {
        cbs.push(on_enemy_cb(move |s| {
            if in_garment(s) && icd(s, i, "kokomi-c4-icd", 12) {
                energy(s, i, "kokomi-c4", 0.8);
            }
        }));
    }
    cbs
}

struct Kurage {
    ai: AttackInfo,
    snap: Snapshot,
    ap: AttackPattern,
    src: i32,
}

impl SangonomiyaKokomiKit {
    fn tick(&self) -> impl Fn(&mut Sim, usize, &Kurage) + 'static {
        let (flat, used, early) = (self.skill_flat.clone(), self.skill_used.clone(), self.swap_early.clone());
        move |s, i, k| {
            let mut ai = k.ai.clone();
            // The bonus is stored if she left between the first two ticks.
            ai.flat_dmg = if early.get() > used.get() && early.get() < used.get() + 100 {
                flat.get()
            } else {
                burst_bonus(s, i, tag::ELEMENTAL_ART)
            };
            let cb = on_enemy_cb(move |s| {
                if on(s, i, "kokomi-particle-icd") {
                    return;
                }
                s.add_status(i, "kokomi-particle-icd", 60, false);
                if s.rng.float64() < 0.67 {
                    let delay = s.chars[i].particle_delay;
                    s.queue_particle("sangonomiyakokomi", 1.0, Element::Hydro, delay);
                }
            });
            s.queue_attack_with_snap_source(ai, k.snap.clone(), k.ap.clone(), 0, vec![cb], k.src);
            if !s.player_in_shape(&k.ap) {
                return;
            }
            let t = char_talent(s, i, 1);
            let st = &k.snap.stats;
            let hp = st[BASE_HP] * (1.0 + st[HPP]) + st[HP];
            let mut heal = T::SKILLHEALPCT[t] * hp + T::SKILLHEALFLAT[t];
            if s.chars[i].cons >= 2 && s.chars[s.active].hp_ratio <= 0.5 {
                heal += 0.045 * hp;
            }
            s.heal(i, s.active, "Bake-Kurage", heal, st[HEAL]);
        }
    }

    fn skill(&self, s: &mut Sim, i: usize) -> ActionInfo {
        s.add_core_status(JELLYFISH, 751);
        let mut ai = attack_info(i, "Bake-Kurage", tag::ELEMENTAL_ART, Element::Hydro, T::SKILLDMG[char_talent(s, i, 1)]);
        ai.icd_tag = icd_tag::NONE;
        let snap = s.make_snapshot(i, &mut ai);
        let ap = s.pat_circle_on_player(Some(Point::new(0.0, 3.0)), 6.0);
        let k = Rc::new(Kurage { ai, snap, ap, src: s.f });
        self.swap_early.set(-1);
        self.skill_used.set(s.f);
        self.skill_flat.set(burst_bonus(s, i, tag::ELEMENTAL_ART));
        let (tick, k1) = (self.tick(), k.clone());
        core_later(s, 24, move |s| tick(s, i, &k1));
        type Tick = Rc<dyn Fn(&mut Sim, usize, &Kurage)>;
        fn next(s: &mut Sim, i: usize, k: Rc<Kurage>, used: Var, tick: Tick) {
            if s.core_status_active(JELLYFISH) && used.get() <= k.src {
                tick(s, i, &k);
                core_later(s, 120, move |s| next(s, i, k, used, tick));
            }
        }
        let (tick, used): (Tick, _) = (Rc::new(self.tick()), self.skill_used.clone());
        core_later(s, 150, move |s| next(s, i, k, used, tick));
        s.set_cd_with_delay(i, Action::Skill, 1200, 20);
        ActionInfo::abil(abil_frames(61, [(DASH, 29), (JUMP, 29)]), 24, AnimState::Skill)
    }
}

impl CharacterKit for SangonomiyaKokomiKit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        stat(s, i, "kokomi-passive", -1, &[(HEAL, 0.25), (CR, -1.0)]);
        let (flat, early) = (self.skill_flat.clone(), self.swap_early.clone());
        on_swap(s, "kokomi-exit", move |s, prev, _| {
            if prev == i {
                early.set(s.f);
                flat.set(burst_bonus(s, i, tag::ELEMENTAL_ART));
            }
            s.delete_core_status(GARMENT);
        });
        Ok(())
    }

    fn on_enemy_hit(&mut self, s: &Sim, i: usize, ai: &mut AttackInfo, _enemy: usize) {
        if s.chars[i].ascension >= 4 && ai.actor_index == i && matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA) && in_garment(s) {
            let bonus = s.stat(i, HEAL) * 0.15 * s.char_max_hp(i);
            ai.trace_flat.push(TraceSource::base("kokomi-a4", "event", bonus));
            ai.flat_dmg += bonus;
        }
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                let (hm, travel) = (HITMARKS[n], arg(p, "travel", 10));
                let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Hydro, T::ATTACK[n][char_talent(s, i, 0)]);
                ai.flat_dmg = burst_bonus(s, i, tag::NORMAL);
                let ap = s.pat_circle_player_to_primary(if in_garment(s) { 1.2 } else { 0.7 });
                s.queue_attack(ai, ap, hm, hm + travel, attack_cbs(s, i));
                if n == 2 && s.chars[i].cons >= 1 && in_garment(s) {
                    let mut ai = attack_info(i, "At Water's Edge (C1)", tag::NONE, Element::Hydro, 0.0);
                    ai.flat_dmg = 0.3 * s.char_max_hp(i);
                    let ap = s.pat_circle_player_to_primary(1.2);
                    s.queue_attack(ai, ap, hm, hm + travel, Vec::new());
                }
                let info = normal_attack_info(s, i, &ATTACK_FRAMES, n, hm);
                advance_normal(s, i);
                Ok(info)
            }
            Action::Charge => {
                let windup = if s.anim_state == AnimState::NormalAttack { 14 } else { 0 };
                let mut ai = attack_info(i, "Charge", tag::EXTRA, Element::Hydro, T::CHARGE[char_talent(s, i, 0)]);
                ai.icd_tag = icd_tag::NONE;
                ai.flat_dmg = burst_bonus(s, i, tag::EXTRA);
                let ap = s.pat_circle_on_primary(if in_garment(s) { 4.0 } else { 3.5 });
                s.queue_attack(ai, ap, 48 - windup, 48 - windup, attack_cbs(s, i));
                let set = [(ATTACK, 62), (CHARGE, 62), (SKILL, 62), (BURST, 62), (DASH, 48), (JUMP, 48), (SWAP, 62)];
                Ok(ActionInfo::abil(abil_frames(76, set).map(|f| f - windup), 48 - windup, AnimState::ChargeAttack))
            }
            Action::Skill => Ok(self.skill(s, i)),
            Action::Burst => {
                let mut ai = attack_info(i, "Nereid's Ascension", tag::ELEMENTAL_BURST, Element::Hydro, 0.0);
                ai.durability = 50.0;
                ai.flat_dmg = T::BURSTDMG[char_talent(s, i, 2)] * s.char_max_hp(i);
                let ap = s.pat_circle_on_player(None, 5.0);
                s.queue_attack(ai, ap, 49, 49, Vec::new());
                s.add_core_status(GARMENT, 600);
                self.skill_flat.set(burst_bonus(s, i, tag::ELEMENTAL_ART));
                if s.chars[i].ascension >= 1 {
                    core_later(s, 46, |s| {
                        if s.core_status_active(JELLYFISH) {
                            s.add_core_status(JELLYFISH, 721);
                        }
                    });
                }
                if s.chars[i].cons >= 4 {
                    stat_nh(s, i, "kokomi-c4", 600, &[(ATK_SPD, 0.1)]);
                }
                s.consume_energy(i, 57);
                s.set_cd_with_delay(i, Action::Burst, 1080, 46);
                let fr = abil_frames(78, [(ATTACK, 77), (CHARGE, 77), (SKILL, 77), (WALK, 77), (SWAP, 76)]);
                Ok(ActionInfo::abil(fr, 76, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
