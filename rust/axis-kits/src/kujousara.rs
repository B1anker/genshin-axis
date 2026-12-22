use crate::kit::*;
use axis_data::talents::kujousara as T;

pub struct KujouSaraKit;

const COVER: &str = "sara-e-cover";
const C6_KEY: &str = "sara-c6";
const HITMARKS: [i32; 5] = [14, 13, 19, 19, 32];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = [
    normal_frames(14, 25, []),
    normal_frames(13, 28, []),
    normal_frames(19, 37, []),
    normal_frames(19, 38, []),
    normal_frames(32, 45, []),
];

fn c1(s: &mut Sim, i: usize) {
    if icd(s, i, "sara-c1-icd", 180) {
        s.reduce_action_cooldown(i, Action::Skill, 60);
        let l = s.log_new("character", i as i32, "c1 reducing skill cooldown");
        let cd = s.cooldown(i, Action::Skill);
        s.log_w(l, "new_cooldown", cd);
    }
}

/// Buff the active character if they stand in `ap` when it lands.
fn attack_buff(s: &mut Sim, i: usize, ap: AttackPattern, delay: i32) {
    core_later(s, delay, move |s| {
        if !s.player_hit_by(&ap) {
            return;
        }
        let active = s.active;
        let buff = T::ATKBUFF[char_talent(s, i, 1)] * s.stat(i, BASE_ATK);
        let l = s.log_new("character", i as i32, "sara attack buff applied");
        s.log_w(l, "char", active as i32);
        s.log_w(l, "buff", buff);
        s.log_w(l, "expiry", s.f + 360);
        stat_extra(s, active, "sara-attack-buff", 360, ATK, move |_| buff);
        s.drain_hp_from(0, "Tengu Juurai: Ambush", 0.0, true);
        if s.chars[i].cons >= 1 {
            c1(s, i);
        }
        if s.chars[i].cons >= 6 {
            atk_fn(s, active, C6_KEY, 360, |_, ai, _| (ai.element == Element::Electro).then(|| sv(&[(CD, 0.6)])));
        }
    });
}

fn a4_cb(s: &Sim, i: usize) -> Option<AttackCallback> {
    (s.chars[i].ascension >= 4).then(|| {
        on_enemy_cb(move |s| {
            if icd(s, i, "sara-a4-icd", 180) {
                let amount = 1.2 * s.non_extra_stat(i, ER);
                for c in all(s) {
                    s.add_energy(c, "sara-a4", amount);
                }
            }
        })
    })
}

impl CharacterKit for KujouSaraKit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        if s.chars[i].cons >= 6 {
            s.events.subscribe_special_contrib(
                "sara-c6-lunarcharged",
                Rc::new(|s, _, ae| {
                    if ae.info.attack_tag == tag::REACTION_LUNAR_CHARGE && on(s, ae.info.actor_index, C6_KEY) {
                        ae.snapshot.stats[CD] += 0.6;
                    }
                }),
            );
        }
        Ok(())
    }
    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        Ok(match action {
            Action::Attack => bow_normal(s, i, p, T::ATTACK, &HITMARKS, &ATTACK_FRAMES),
            Action::Aim => {
                let mut aim = Aim::new(s, i, p, Element::Electro, [T::AIM, T::FULLAIM], &[(15, 25), (86, 96)])?;
                let cover = s.chars[i].ascension >= 1 && s.core_status_active(COVER) && aim.hold == 1;
                if cover {
                    aim.ai.abil += " (A1)";
                    aim.timing((50, 60));
                }
                let info = aim.shoot(s, p);
                // The shot leaves a crowfeather that goes off 1.5s later.
                if cover {
                    let mut ai = attack_info(i, "Tengu Juurai: Ambush", tag::ELEMENTAL_ART, Element::Electro, T::SKILL[char_talent(s, i, 1)]);
                    ai.icd_tag = icd_tag::NONE;
                    ai.strike_type = StrikeType::Pierce;
                    let ap = pat_circle_on_primary(s, None, 6.0);
                    let land = 50 + arg(p, "travel", 10) + 90;
                    let mut cbs: Vec<_> = a4_cb(s, i).into_iter().collect();
                    cbs.push(particles(i, "kujousara", Element::Electro, "sara-particle-icd", 6, false, 3.0));
                    s.queue_attack(ai, ap.clone(), 50, land, cbs);
                    attack_buff(s, i, ap, land + 1);
                    s.delete_core_status(COVER);
                }
                info
            }
            Action::Skill => {
                s.add_core_status(COVER, 1080);
                if s.chars[i].cons >= 2 {
                    let mult = 0.3 * T::SKILL[char_talent(s, i, 1)];
                    let mut ai = attack_info(i, "Tengu Juurai: Ambush (C2)", tag::ELEMENTAL_ART, Element::Electro, mult);
                    ai.icd_tag = icd_tag::NONE;
                    let ap = s.pat_circle_on_player(None, 6.0);
                    let cbs = a4_cb(s, i).into_iter().collect();
                    s.queue_attack(ai, ap.clone(), 50, 103, cbs);
                    attack_buff(s, i, ap, 104);
                }
                s.set_cd_with_delay(i, Action::Skill, 600, 7);
                let frames = abil_frames(52, [(ATTACK, 29), (AIM, 30), (BURST, 32), (JUMP, 51), (SWAP, 50)]);
                ActionInfo::abil(frames, 29, AnimState::Skill)
            }
            Action::Burst => {
                let t = char_talent(s, i, 2);
                let mut ai = attack_info(i, "Tengu Juurai: Titanbreaker", tag::ELEMENTAL_BURST, Element::Electro, T::BURSTMAIN[t]);
                ai.icd_tag = icd_tag::NONE;
                let cbs: Vec<_> = (s.chars[i].cons >= 1).then(|| on_enemy_cb(move |s| c1(s, i))).into_iter().collect();
                let pos = s.enemies[s.primary_target()].pos;
                let dir = s.player_dir;
                let ap = pat_circle_on_pos(pos, 6.0);
                s.queue_attack(ai.clone(), ap.clone(), 47, 51, cbs.clone());
                attack_buff(s, i, ap, 52);
                ai.abil = "Tengu Juurai: Stormcluster".into();
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.mult = T::BURSTCLUSTER[t];
                let clusters = if s.chars[i].cons >= 4 { 6 } else { 4 };
                for c in 0..clusters {
                    let dir = degrees_to_direction(c as f64 * (360 / clusters) as f64).rotate(dir);
                    for tick in 0..6 {
                        let at = calc_offset_point(pos, Point::new(0.0, 3.6 + 1.35 * tick as f64), dir);
                        let ap = pat_circle_on_pos(at, 3.0);
                        s.queue_attack(ai.clone(), ap.clone(), 47, 100 + 18 * tick, cbs.clone());
                        attack_buff(s, i, ap, 101 + 18 * tick);
                    }
                }
                s.set_cd_with_delay(i, Action::Burst, 1200, 47);
                s.consume_energy(i, 50);
                let frames = abil_frames(80, [(ATTACK, 78), (SKILL, 57), (DASH, 58), (JUMP, 58), (SWAP, 56)]);
                ActionInfo::abil(frames, 56, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
