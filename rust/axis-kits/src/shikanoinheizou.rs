use axis_data::talents::shikanoinheizou as T;

use crate::kit::*;

#[derive(Default)]
pub struct ShikanoinHeizouKit {
    /// Declension stacks, up to four.
    stacks: Var,
}

const HITMARKS: [&[i32]; 5] = [&[12], &[13], &[21], &[13, 19, 27], &[31]];
const HALT: [&[f64]; 5] = [&[0.03], &[0.03], &[0.06], &[0.0, 0.0, 0.09], &[0.12]];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = [
    normal_frames(12, 21, [(ATTACK, 20)]),
    normal_frames(13, 21, [(ATTACK, 17)]),
    normal_frames(21, 46, [(ATTACK, 45)]),
    normal_frames(27, 38, [(ATTACK, 36)]),
    normal_frames(31, 66, []),
];
const SKILL_HITMARK: i32 = 20;
const SKILL_CD_START: i32 = 18;

fn add_stack(stacks: &Var) {
    stacks.set((stacks.get() + 1).min(4));
}

fn iris(s: &mut Sim, i: usize, e: usize) {
    let ele = [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo].into_iter().find(|&ele| s.enemies[e].has_aura(ele));
    if let Some(ele) = ele {
        let mut ai = attack_info(i, "Windmuster Iris", tag::ELEMENTAL_BURST, ele, T::BURSTIRIS[char_talent(s, i, 2)]);
        ai.icd_tag = icd_tag::NONE;
        hit_enemy(s, ai, e, 2.5, 40);
    }
}

impl ShikanoinHeizouKit {
    fn release(&self, s: &mut Sim, i: usize, delay: i32) -> ActionInfo {
        let stacks = self.stacks.clone();
        core_later(s, SKILL_CD_START + delay, move |s| {
            let (n, t) = (stacks.get(), char_talent(s, i, 1));
            let mult = T::SKILL[t] + n as f64 * T::DECBONUS[t];
            let mut ai = attack_info(i, "Heartstopper Strike", tag::ELEMENTAL_ART, Element::Anemo, mult);
            ai.icd_tag = icd_tag::NONE;
            ai.durability = 50.0;
            hitlag(&mut ai, 0.09, 0.01, false);
            let (mut w, mut h) = (3.0, 5.0);
            if n == 4 {
                ai.abil += " (Max Stacks)";
                ai.mult += T::CONVICBONUS[t];
                ai.hitlag_halt_frames = 0.12 * 60.0;
                (w, h) = (w + 1.0, h + 1.0);
            }
            let mut snap = snap_for(s, i, &mut ai);
            if s.chars[i].cons >= 6 {
                snap.stats[CR] += 0.04 * n as f64;
                snap.stats[CD] += if n == 4 { 0.32 } else { 0.0 };
            }
            let (spent, done) = (stacks.clone(), var(false));
            let consume: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, a: &AttackCB| {
                spent.set(0);
                if a.target_is_enemy && !done.replace(true) && s.chars[i].ascension >= 4 {
                    for c in all(s).filter(|&c| c != i) {
                        stat(s, c, "heizou-a4", 600, &[(EM, 80.0)]);
                    }
                }
            }));
            let particle = on_enemy_cb(move |s| {
                if !icd(s, i, "heizou-particle-icd", 12) {
                    return;
                }
                let count = match stacks.get() {
                    2 | 3 if s.rng.float64() < 0.5 => 3.0,
                    4 => 3.0,
                    _ => 2.0,
                };
                let delay = s.chars[i].particle_delay;
                s.queue_particle("shikanoinheizou", count, Element::Anemo, delay);
            });
            let ap = s.pat_box_on_player(Some(Point::new(0.0, if n == 0 { -0.4 } else { -0.3 })), w, h);
            s.queue_attack_with_snap(ai, snap, ap, SKILL_HITMARK - SKILL_CD_START, vec![consume, particle]);
            s.set_cd(i, Action::Skill, 600);
        });
        let frames = abil_frames(19, [(DASH, 10), (JUMP, 10), (SWAP, 10)]).map(|f| f + delay + SKILL_HITMARK);
        ActionInfo::abil(frames, frames[DASH], AnimState::Skill)
    }
}

impl CharacterKit for ShikanoinHeizouKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        utility_dash(s, i);
        if s.chars[i].ascension >= 1 {
            let stacks = self.stacks.clone();
            on_any_dmg(s, "heizou-a1", move |s, h| {
                let swirl = h.is(&[
                    tag::SWIRL_PYRO,
                    tag::SWIRL_HYDRO,
                    tag::SWIRL_ELECTRO,
                    tag::SWIRL_CRYO,
                    tag::DIRECT_STELLAR_SWIRL,
                    tag::REACTION_STELLAR_SWIRL,
                ]);
                if swirl && h.actor == i && s.active == i && icd(s, i, "heizou-a1-icd", 6) {
                    add_stack(&stacks);
                }
            });
        }
        if s.chars[i].cons >= 1 {
            let stacks = self.stacks.clone();
            on_swap(s, "heizou enter", move |s, _, next| {
                if next == i && icd(s, i, "heizou-c1-icd", 600) {
                    stat(s, i, "heizou-c1", 300, &[(ATK_SPD, 0.15)]);
                    add_stack(&stacks);
                }
            });
        }
        Ok(())
    }

    fn condition(&mut self, _s: &Sim, _i: usize, fields: &[String]) -> Option<Result<f64, String>> {
        (fields.first()? == "declension").then(|| Ok(self.stacks.get() as f64))
    }

    fn next_queue_item_is_valid(&self, s: &Sim, i: usize, action: Action) -> Option<Result<(), String>> {
        (action == Action::Charge && s.chars[i].normal_counter == 0).then(|| Err(NEEDS_ATTACK.into()))
    }

    fn action_stam(&self, _s: &Sim, _i: usize, action: Action, _p: &Params) -> Option<f64> {
        (action == Action::Charge).then_some(25.0)
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        Ok(match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                for (h, &hm) in HITMARKS[n].iter().enumerate() {
                    let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Anemo, T::ATTACK[n][h][char_talent(s, i, 0)]);
                    hitlag(&mut ai, HALT[n][h], 0.01, HALT[n][h] > 0.0);
                    let ap = match n {
                        2 => s.pat_circle_on_player(Some(Point::new(0.0, 1.1)), 2.2),
                        4 => s.pat_circle_on_player(Some(Point::new(0.0, 1.1)), 2.4),
                        _ => s.pat_box_on_player(Some(Point::new(0.0, -0.2)), 2.0, 3.0),
                    };
                    s.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let info = normal_attack_info(s, i, &ATTACK_FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(s, i);
                info
            }
            Action::Charge => {
                let mut ai = attack_info(i, "Charge Attack", tag::EXTRA, Element::Anemo, T::CHARGE[char_talent(s, i, 0)]);
                ai.icd_tag = icd_tag::NONE;
                hitlag(&mut ai, 0.09, 0.01, false);
                let ap = s.pat_box_on_player(Some(Point::new(0.0, -1.2)), 2.8, 3.6);
                s.queue_attack(ai, ap, 24, 24, Vec::new());
                let frames = abil_frames(46, [(DASH, 24), (JUMP, 24), (ATTACK, 38), (SKILL, 38), (BURST, 38)]);
                ActionInfo::abil(frames, 24, AnimState::ChargeAttack)
            }
            Action::Skill if arg(p, "hold", 0) == 0 => self.release(s, i, 0),
            // Holding at full stacks still takes 17 extra frames to release.
            Action::Skill if self.stacks.get() == 4 => self.release(s, i, 17),
            Action::Skill => {
                let missing = 4 - self.stacks.get();
                for n in 1..=missing {
                    let stacks = self.stacks.clone();
                    // Counted from the stacks held when the hold began.
                    core_later(s, 45 * n, move |_| add_stack(&stacks));
                }
                self.release(s, i, 45 * missing)
            }
            Action::Burst => {
                let mut check = attack_info(i, "Windmuster Iris (Aura check)", tag::NONE, Element::Physical, 0.0);
                check.durability = 0.0;
                check.no_impulse = true;
                let tagged = var(0);
                let cb = on_land(move |s, e, _| {
                    if tagged.get() == 4 {
                        return;
                    }
                    tagged.set(tagged.get() + 1);
                    if s.chars[i].cons >= 4 {
                        s.add_energy(i, "heizou c4", if tagged.get() == 1 { 9.0 } else { 1.5 });
                    }
                    iris(s, i, e);
                });
                let ap = s.pat_circle_player_to_primary(6.0);
                let mut enemies_only = ap.clone();
                enemies_only.skip_gadget = true;
                s.queue_attack(check, enemies_only, 34, 34, vec![cb]);
                let mut ai = attack_info(i, "Fudou Style Vacuum Slugger", tag::ELEMENTAL_BURST, Element::Anemo, T::BURST[char_talent(s, i, 2)]);
                ai.icd_tag = icd_tag::NONE;
                s.queue_attack(ai, ap, 34, 34, Vec::new());
                s.set_cd(i, Action::Burst, 720);
                s.consume_energy(i, 3);
                ActionInfo::abil(abil_frames(72, [(ATTACK, 71), (SKILL, 71), (JUMP, 70), (SWAP, 69)]), 69, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
