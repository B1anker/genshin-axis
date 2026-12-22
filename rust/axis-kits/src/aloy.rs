use crate::kit::*;
use axis_data::talents::aloy as t;

const RUSHING_ICE: &str = "rushingice";
const ICE_DUR: i32 = 600;
const HITMARKS: [&[i32]; 4] = [&[11, 24], &[16], &[23], &[30]];
static FRAMES: [[i32; FRAMES_LEN]; 4] =
    [normal_frames(24, 31, []), normal_frames(16, 28, []), normal_frames(23, 38, []), normal_frames(30, 61, [])];

#[derive(Default)]
pub struct AloyKit {
    coils: Var,
    coil_icd: Var,
    left_field: Var,
}

fn a4(s: &mut Sim, i: usize) {
    if s.chars[i].ascension < 4 {
        return;
    }
    let stacks = var(1);
    let n = stacks.clone();
    stat_fn(s, i, "aloy-strong-strike", ICE_DUR, CRYO_P, move |_| Some(sv(&[(CRYO_P, n.get().min(10) as f64 * 0.035)])));
    for sec in 1..=10 {
        let stacks = stacks.clone();
        core_later(s, 60 * sec, move |_| stacks.set(stacks.get() + 1));
    }
}

fn rushing_ice(s: &mut Sim, i: usize) {
    st(s, i, RUSHING_ICE, ICE_DUR);
    s.add_char_infusion(i, "aloy-rushing-ice", Element::Cryo, vec![tag::NORMAL], ICE_DUR, true);
    let bonus = t::SKILLRUSHINGICENABONUS[char_talent(s, i, 1)];
    atk(s, i, "aloy-rushing-ice", ICE_DUR, &[tag::NORMAL], &[(DMG_P, bonus)]);
    a4(s, i);
}

impl CharacterKit for AloyKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let coils = self.coils.clone();
        atk_fn(s, i, "aloy-coil-stacks", -1, move |s, ai, _| {
            let n = coils.get();
            (ai.attack_tag == tag::NORMAL && n > 0)
                .then(|| sv(&[(DMG_P, t::SKILLCOILNABONUS[n as usize - 1][char_talent(s, i, 1)])]))
        });
        let (coils, left) = (self.coils.clone(), self.left_field.clone());
        on_swap(s, "aloy-exit", move |s, prev, _| {
            if prev != i {
                return;
            }
            left.set(s.f);
            let (coils, left) = (coils.clone(), left.clone());
            core_later(s, 1800, move |s| {
                if left.get() == s.f - 1800 {
                    coils.set(0);
                }
            });
        });
        Ok(())
    }

    fn condition(&mut self, _: &Sim, _: usize, fields: &[String]) -> Option<Result<f64, String>> {
        (fields.first()? == "coil").then(|| Ok(self.coils.get() as f64))
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        Ok(match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                let travel = arg(p, "travel", 10);
                let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, 0.0);
                ai.strike_type = StrikeType::Pierce;
                if !on(s, i, RUSHING_ICE) {
                    ai.icd_tag = icd_tag::NONE;
                }
                for (hit, &hm) in HITMARKS[n].iter().enumerate() {
                    ai.mult = t::ATTACK[n][hit][char_talent(s, i, 0)];
                    let ap = pat_box_player_to_primary(s, None, 0.1, 1.0);
                    s.queue_attack(ai.clone(), ap, hm, hm + travel, Vec::new());
                }
                let info = normal_attack_info(s, i, &FRAMES, n, HITMARKS[n][HITMARKS[n].len() - 1]);
                advance_normal(s, i);
                info
            }
            Action::Aim => Aim::new(s, i, p, Element::Cryo, [&t::AIM, &t::FULLAIM], &[(15, 25), (86, 96)])?.shoot(s, p),
            Action::Skill => {
                const RELEASE: i32 = 20;
                let travel = arg(p, "travel", 5);
                let lvl = char_talent(s, i, 1);
                let mut ai = attack_info(i, "Freeze Bomb", tag::ELEMENTAL_ART, Element::Cryo, t::SKILLMAIN[lvl]);
                ai.icd_tag = icd_tag::NONE;
                let ap = s.pat_circle_player_to_primary(4.0);
                let done = var(false);
                let cb = on_enemy_cb(move |s| {
                    if !done.replace(true) {
                        let delay = s.chars[i].particle_delay;
                        s.queue_particle("aloy", 5.0, Element::Cryo, delay);
                    }
                });
                s.queue_attack(ai, ap, RELEASE, RELEASE + travel, vec![cb]);

                let mut ai = attack_info(i, "Chillwater Bomblets", tag::ELEMENTAL_ART, Element::Cryo, t::SKILLBOMBLETS[lvl]);
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                for n in 1..=arg(p, "bomblets", 2) {
                    let (coils, ready) = (self.coils.clone(), self.coil_icd.clone());
                    let cb = on_enemy_cb(move |s| {
                        // No coils while in Rushing Ice.
                        if ready.get() > s.f || on(s, i, RUSHING_ICE) {
                            return;
                        }
                        coils.set(coils.get() + 1);
                        ready.set(s.f + 6);
                        if s.chars[i].ascension >= 1 {
                            for c in all(s) {
                                stat(s, c, "aloy-a1", ICE_DUR, &[(ATKP, if c == i { 0.16 } else { 0.08 })]);
                            }
                        }
                        if coils.get() == 4 {
                            coils.set(0);
                            rushing_ice(s, i);
                        }
                    });
                    let ap = pat_circle_on_primary(s, None, 2.0);
                    s.queue_attack(ai.clone(), ap, RELEASE + travel, RELEASE + travel + arg(p, "bomb_delay", 0) + n * 6, vec![cb]);
                }
                s.set_cd_with_delay(i, Action::Skill, 1200, 19);
                ActionInfo::abil(abil_frames(66, [(ATTACK, 47), (BURST, 48), (JUMP, 47), (DASH, 49)]), RELEASE, AnimState::Skill)
            }
            Action::Burst => {
                let mut ai = attack_info(i, "Prophecies of Dawn", tag::ELEMENTAL_BURST, Element::Cryo, t::BURST[char_talent(s, i, 2)]);
                ai.durability = 50.0;
                let snap = snap_for(s, i, &mut ai);
                let ap = s.pat_circle_on_player(Some(Point::new(0.0, 6.5)), 6.5);
                s.queue_attack_with_snap(ai, snap, ap, 100, Vec::new());
                s.set_cd(i, Action::Burst, 720);
                s.consume_energy(i, 2);
                let frames = abil_frames(117, [(ATTACK, 101), (AIM, 101), (SKILL, 101), (DASH, 101), (JUMP, 100)]);
                ActionInfo::abil(frames, 100, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
