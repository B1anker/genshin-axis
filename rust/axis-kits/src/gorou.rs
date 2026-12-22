use crate::kit::*;
use axis_data::talents::gorou as T;

pub struct GorouKit;

const BANNER: &str = "gorou-e-warbanner";
const GLORY: &str = "gorou-q-glory";
const C6_KEY: &str = "gorou-c6";
const HITMARKS: [i32; 4] = [17, 12, 27, 31];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] =
    [normal_frames(17, 21, []), normal_frames(12, 26, []), normal_frames(27, 43, []), normal_frames(31, 55, [])];

fn geo(s: &Sim) -> i32 {
    count(s, |c| c.element == Element::Geo)
}
fn a4(s: &Sim, i: usize, ratio: f64) -> f64 {
    if s.chars[i].ascension >= 4 { total_def_non_extra(s, i) * ratio } else { 0.0 }
}
fn c6_crit(s: &Sim) -> f64 {
    match geo(s) {
        1 => 0.1,
        2 => 0.2,
        _ => 0.4,
    }
}
fn c6(s: &mut Sim) {
    let buff = sv(&[(CD, c6_crit(s))]);
    for c in all(s) {
        atk_fn(s, c, C6_KEY, 720, move |_, ai, _| (ai.element == Element::Geo).then_some(buff));
    }
}
/// The banner stays where it was placed; General's Glory follows the player.
fn banner_area(s: &Sim, i: usize) -> AttackPattern {
    pat_circle_on_pos(Point::new(s.var(i, "field_x"), s.var(i, "field_y")), 8.0)
}

fn buff_field(s: &mut Sim, i: usize) {
    let src = s.f;
    s.set_var(i, "field_src", src as f64);
    core_later(s, 17, move |s| buff_tick(s, i, src));
}
fn buff_tick(s: &mut Sim, i: usize, src: i32) {
    let (e, q) = (s.core_status_active(BANNER), s.core_status_active(GLORY));
    if s.ivar(i, "field_src") != src || (!e && !q) || (e && !q && !s.player_in_shape(&banner_area(s, i))) {
        return;
    }
    let geo_p = if geo(s) > 2 { 0.15 } else { 0.0 };
    let buff = sv(&[(DEF, T::SKILLDEFBONUS[char_talent(s, i, 1)]), (GEO_P, geo_p)]);
    let active = s.active;
    stat_v(s, active, "gorou-e-defbuff", 120, buff);
    core_later(s, 18, move |s| buff_tick(s, i, src));
}

fn glory(s: &Sim, i: usize, src: i32) -> bool {
    s.ivar(i, "burst_src") == src && s.core_status_active(GLORY)
}
fn collapse(s: &mut Sim, i: usize, src: i32) {
    if !glory(s, i, src) {
        return;
    }
    let mut ai = attack_info(i, "Crystal Collapse", tag::ELEMENTAL_BURST, Element::Geo, T::BURSTTICK[char_talent(s, i, 2)]);
    ai.flat_dmg = a4(s, i, 0.156);
    ai.use_def = true;
    if let Some(e) = s.closest_enemy_within(s.player_pos, 8.0) {
        let ap = s.pat_circle_on_enemy(e, 3.5);
        s.queue_attack(ai, ap, 0, 1, Vec::new());
    }
    s.attract_shard(8.0);
    core_later(s, 90, move |s| collapse(s, i, src));
}
fn heal_field(s: &mut Sim, i: usize, src: i32, def: f64) {
    if !glory(s, i, src) {
        return;
    }
    let bonus = s.stat(i, HEAL);
    s.heal(i, s.active, "Lapping Hound: Warm as Water", def * 0.5, bonus);
    core_later(s, 90, move |s| heal_field(s, i, src, def));
}
fn c2_extend(s: &mut Sim, i: usize) {
    let n = s.ivar(i, "c2_extension");
    if n < 3 {
        s.set_var(i, "c2_extension", (n + 1) as f64);
        s.extend_core_status(GLORY, 60);
    }
}

impl CharacterKit for GorouKit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let cons = s.chars[i].cons;
        if cons >= 1 {
            let ready = var(-1);
            on_any_dmg(s, "gorou-c1", move |s, h| {
                let (e, q) = (s.core_status_active(BANNER), s.core_status_active(GLORY));
                if (!e && !q) || ready.get() > s.f {
                    return;
                }
                let area = if e { banner_area(s, i) } else { s.pat_circle_on_player(None, 8.0) };
                if s.enemy_in_area(h.enemy, &area) && h.actor != i && h.ele == Element::Geo && h.dmg != 0.0 {
                    ready.set(s.f + 600);
                    s.reduce_action_cooldown(i, Action::Skill, 120);
                }
            });
        }
        if cons >= 2 {
            s.on(EV_LUNAR_CRYSTALLIZE, "gorou-c2", move |s, ev| {
                if matches!(ev, Event::LunarCrystallize { actor, .. } if *actor == s.active) && s.core_status_active(GLORY) {
                    c2_extend(s, i);
                }
            });
            s.on(EV_SHIELDED, "gorou-c2", move |s, ev| {
                if matches!(ev, Event::Shielded { typ: shield_type::CRYSTALLIZE, .. }) && s.core_status_active(GLORY) {
                    c2_extend(s, i);
                }
            });
        }
        if cons >= 6 {
            s.events.subscribe_special_contrib(
                "gorou-c6-on-lunar-crystallize",
                Rc::new(|s, _, ae| {
                    if ae.info.element == Element::Geo && on(s, ae.info.actor_index, C6_KEY) {
                        ae.snapshot.stats[CD] += c6_crit(s);
                    }
                }),
            );
        }
        Ok(())
    }
    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        Ok(match action {
            Action::Attack => bow_normal(s, i, p, T::ATTACK, &HITMARKS, &ATTACK_FRAMES),
            Action::Aim => Aim::new(s, i, p, Element::Geo, [T::AIM, T::FULLAIM], &[(15, 23), (86, 94)])?.shoot(s, p),
            Action::Skill => {
                core_later(s, 34, move |s| {
                    let mult = T::SKILL[char_talent(s, i, 1)];
                    let mut ai = attack_info(i, "Inuzaka All-Round Defense", tag::ELEMENTAL_ART, Element::Geo, mult);
                    ai.icd_tag = icd_tag::NONE;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 80.0;
                    ai.flat_dmg = a4(s, i, 1.56);
                    let pos = calc_offset_point(s.player_pos, Point::new(0.0, 2.0), s.player_dir);
                    s.set_var(i, "field_x", pos.x);
                    s.set_var(i, "field_y", pos.y);
                    let cb = particles(i, "gorou", Element::Geo, "gorou-particle-icd", 12, true, 2.0);
                    s.queue_attack(ai, pat_circle_on_pos(pos, 5.0), 0, 0, vec![cb]);
                    if !s.core_status_active(GLORY) {
                        buff_field(s, i);
                        s.add_core_status(BANNER, 600);
                    }
                    if s.chars[i].cons == 6 {
                        c6(s);
                    }
                });
                s.set_cd_with_delay(i, Action::Skill, 600, 32);
                ActionInfo::abil(abil_frames(47, [(DASH, 33), (JUMP, 33), (SWAP, 46)]), 33, AnimState::Skill)
            }
            Action::Burst => {
                core_later(s, 31, move |s| {
                    let mult = T::BURST[char_talent(s, i, 2)];
                    let mut ai = attack_info(i, "Juuga: Forward Unto Victory", tag::ELEMENTAL_BURST, Element::Geo, mult);
                    ai.icd_tag = icd_tag::NONE;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 40.0;
                    ai.flat_dmg = a4(s, i, 0.156);
                    ai.use_def = true;
                    let ap = s.pat_circle_on_player(None, 5.0);
                    s.queue_attack(ai, ap, 0, 0, Vec::new());
                    buff_field(s, i);
                    s.delete_core_status(BANNER);
                    s.add_core_status(GLORY, 540);
                    let src = s.f;
                    s.set_var(i, "burst_src", src as f64);
                    core_later(s, 90, move |s| collapse(s, i, src));
                    if s.chars[i].ascension >= 1 {
                        for c in all(s) {
                            stat(s, c, "gorou-a1", 720, &[(DEFP, 0.25)]);
                        }
                    }
                    if s.chars[i].cons >= 4 && geo(s) > 1 {
                        let def = total_def(s, i);
                        core_later(s, 90, move |s| heal_field(s, i, src, def));
                    }
                    if s.chars[i].cons >= 6 {
                        c6(s);
                    }
                });
                s.set_var(i, "c2_extension", 0.0);
                s.set_cd(i, Action::Burst, 1200);
                s.consume_energy(i, 7);
                ActionInfo::abil(abil_frames(56, [(ATTACK, 53), (DASH, 42), (JUMP, 43), (SWAP, 55)]), 42, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
