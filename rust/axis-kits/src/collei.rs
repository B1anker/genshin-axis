use crate::kit::*;
use axis_data::talents::collei as T;

#[derive(Default)]
pub struct ColleiKit {
    st: State,
}

#[derive(Default, Clone)]
struct State {
    burst_extends: Var,
    sprout_extend: Var<bool>,
    sprout_proc: Var<bool>,
    sprout_src: Var,
}

const SPROUT: &str = "collei-a1";
const SKILL_KEY: &str = "collei-skill";
const BURST_KEY: &str = "collei-burst";
const A4_KEY: &str = "collei-a4-modcheck";
const HITMARKS: [i32; 4] = [16, 14, 22, 32];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] =
    [normal_frames(16, 24, []), normal_frames(14, 25, []), normal_frames(22, 43, []), normal_frames(32, 65, [])];
const DENDRO_REACTIONS: &[&str] =
    &["burning", "quicken", "aggravate", "spread", "bloom", "hyperbloom", "burgeon", "lunarbloom"];

fn sprout_info(i: usize) -> AttackInfo {
    let mut ai = attack_info(i, "Floral Sidewinder (A1)", tag::ELEMENTAL_ART, Element::Dendro, 0.4);
    ai.icd_tag = icd_tag::COLLEI_SPROUT;
    ai
}

fn burst_info(s: &Sim, i: usize, name: &str, mults: &[f64]) -> AttackInfo {
    let mut ai = attack_info(i, name, tag::ELEMENTAL_BURST, Element::Dendro, mults[char_talent(s, i, 2)]);
    ai.icd_group = icd_group::COLLEI_BURST;
    ai
}

impl State {
    fn sprout_tick(self, s: &mut Sim, i: usize, src: i32, snap: Snapshot) {
        if !on(s, i, SPROUT) || self.sprout_src.get() != src {
            return;
        }
        let ap = s.pat_circle_on_player(None, 2.0);
        s.queue_attack_with_snap(sprout_info(i), snap.clone(), ap, 0, Vec::new());
        core_later(s, 89, move |s| self.sprout_tick(s, i, src, snap));
    }
}

fn leap(s: &mut Sim, i: usize, pos: Point, snap: Snapshot) {
    if on(s, i, BURST_KEY) {
        let ai = burst_info(s, i, "Trump-Card Kitty (Leap)", T::BURSTLEAP);
        s.queue_attack_with_snap(ai, snap.clone(), pat_circle_on_pos(pos, 4.0), 0, Vec::new());
        core_later(s, 30, move |s| leap(s, i, pos, snap));
    }
}

/// Marks the active character while they stand in the zone.
fn a4_tick(s: &mut Sim, i: usize, pos: Point) {
    if on(s, i, BURST_KEY) && s.player_in_shape(&pat_circle_on_pos(pos, 6.0)) {
        s.add_status(s.active, A4_KEY, 60, true);
        core_later(s, 30, move |s| a4_tick(s, i, pos));
    }
}

impl CharacterKit for ColleiKit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let (asc, cons) = (s.chars[i].ascension, s.chars[i].cons);
        if asc >= 1 {
            let st = self.st.clone();
            on_react(s, DENDRO_REACTIONS, "collei-a1", move |s, r| {
                if r.enemy.is_none() && !matches!(r.kind, "hyperbloom" | "burgeon") {
                    return;
                }
                if on(s, i, SKILL_KEY) {
                    st.sprout_proc.set(true);
                }
            });
        }
        if asc >= 4 {
            let extends = self.st.burst_extends.clone();
            on_react(s, DENDRO_REACTIONS, "collei-a4", move |s, r| {
                if r.enemy.is_none() && !matches!(r.kind, "hyperbloom" | "burgeon") {
                    return;
                }
                if on(s, i, BURST_KEY) && on(s, r.actor, A4_KEY) && extends.get() < 3 {
                    s.extend_status(i, BURST_KEY, 60);
                    extends.set(extends.get() + 1);
                }
            });
        }
        if cons >= 1 {
            stat_fn(s, i, "collei-c1", -1, ER, move |s| (s.active != i).then(|| sv(&[(ER, 0.2)])));
        }
        if cons >= 2 && asc >= 1 {
            let st = self.st.clone();
            on_react(s, DENDRO_REACTIONS, "collei-c2", move |s, r| {
                if r.enemy.is_none() && !matches!(r.kind, "hyperbloom" | "burgeon") {
                    return;
                }
                if !st.sprout_extend.get() && (on(s, i, SPROUT) || on(s, i, SKILL_KEY)) {
                    st.sprout_extend.set(true);
                    if on(s, i, SPROUT) {
                        s.extend_status(i, SPROUT, 180);
                    }
                }
            });
        }
        Ok(())
    }
    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        Ok(match action {
            Action::Attack => bow_normal(s, i, p, T::ATTACK, &HITMARKS, &ATTACK_FRAMES),
            Action::Aim => {
                let mut aim = Aim::new(s, i, p, Element::Dendro, [T::AIM, T::FULLAIM], &[(15, 26), (86, 96)])?;
                aim.ai.hitlag_factor = 0.01;
                aim.shoot(s, p)
            }
            Action::Skill => {
                let mut ai = attack_info(i, "Floral Brush", tag::ELEMENTAL_ART, Element::Dendro, T::SKILL[char_talent(s, i, 1)]);
                ai.icd_tag = icd_tag::NONE;
                ai.strike_type = StrikeType::Slash;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                let mut cbs = Vec::new();
                if s.chars[i].cons >= 6 {
                    let done = var(false);
                    cbs.push(on_land(move |s, e, _| {
                        if !done.replace(true) {
                            let mut ai = attack_info(i, "Forest of Falling Arrows (C6)", tag::NONE, Element::Dendro, 2.0);
                            ai.icd_tag = icd_tag::NONE;
                            let ap = s.pat_circle_on_enemy(e, 4.0);
                            s.queue_attack(ai, ap, 0, 22, Vec::new());
                        }
                    }));
                }
                let done = var(false);
                cbs.push(on_enemy_cb(move |s| {
                    if !done.replace(true) {
                        let delay = s.chars[i].particle_delay;
                        s.queue_particle("collei", 3.0, Element::Dendro, delay);
                    }
                }));
                for hitmark in [34, 138] {
                    let ap = s.pat_circle_on_player(None, 2.0);
                    s.queue_attack(ai.clone(), ap, 20, hitmark, cbs.clone());
                }
                core_later(s, 20, move |s| s.add_status(i, SKILL_KEY, 137, false));
                self.st.sprout_extend.set(false);
                self.st.sprout_proc.set(s.chars[i].cons >= 2 && s.chars[i].ascension >= 1);
                let st = self.st.clone();
                core_later(s, 157, move |s| {
                    if !st.sprout_proc.get() {
                        return;
                    }
                    let src = s.f;
                    st.sprout_src.set(src);
                    s.add_status(i, SPROUT, if st.sprout_extend.get() { 360 } else { 180 }, true);
                    let snap = snap_for(s, i, &mut sprout_info(i));
                    later(s, i, 86, move |s| st.sprout_tick(s, i, src, snap));
                });
                s.set_cd_with_delay(i, Action::Skill, 720, 20);
                let frames = abil_frames(68, [(ATTACK, 65), (AIM, 65), (SKILL, 67), (DASH, 54), (JUMP, 53), (SWAP, 66)]);
                ActionInfo::abil(frames, 53, AnimState::Skill)
            }
            Action::Burst => {
                let mut ai = burst_info(s, i, "Trump-Card Kitty (Explosion)", T::BURSTEXPLOSION);
                let pos = s.player_pos;
                s.queue_attack(ai.clone(), pat_circle_on_pos(pos, 5.5), 25, 25, Vec::new());
                core_later(s, 25, move |s| {
                    s.add_status(i, BURST_KEY, 378, false);
                    let snap = snap_for(s, i, &mut ai);
                    core_later(s, 43, move |s| leap(s, i, pos, snap));
                    a4_tick(s, i, pos);
                });
                if s.chars[i].cons >= 4 {
                    for c in all(s).filter(|c| *c != i) {
                        stat(s, c, "collei-c4", 720, &[(EM, 60.0)]);
                    }
                }
                s.set_cd(i, Action::Burst, 900);
                s.consume_energy(i, 7);
                ActionInfo::abil(abil_frames(67, [(ATTACK, 65), (AIM, 65), (SWAP, 66)]), 65, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
