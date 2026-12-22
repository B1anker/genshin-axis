use axis_data::talents::yaemiko as T;

use crate::kit::*;

/// Source frames of the standing Sesshou Sakura, oldest first.
#[derive(Default)]
pub struct YaeMikoKit {
    totems: Totems,
}
type Totems = Rc<RefCell<Vec<i32>>>;

const TOTEM_EXPIRY: &str = "yae_oldest_totem_expiry";
const REVELATION: &str = "yae-revelation";
const REVELATION_ICD: &str = "yae-revelation-icd";
const HITMARKS: [i32; 3] = [14, 22, 33];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] =
    [normal_frames(14, 28, [(ATTACK, 16)]), normal_frames(22, 40, [(ATTACK, 36)]), normal_frames(33, 79, [(CHARGE, 74)])];

fn revelation(s: &Sim, i: usize) -> bool {
    *s.chars[i].params.get("revelation").unwrap_or(&1) > 0
}
fn radiance_ssc(s: &Sim, i: usize) -> bool {
    revelation(s, i) && on(s, i, POLESTAR_FIELD_KEY)
}
/// How long a totem stands, counted from the end of the cast.
fn totem_dur(s: &Sim, i: usize) -> i32 {
    900 - 34 + if revelation(s, i) { 600 } else { 0 }
}
fn sakura_level(s: &Sim, i: usize) -> usize {
    let n = s.chars[i].tags.get("totems").copied().unwrap_or(0) as usize;
    if n > 0 && s.chars[i].cons >= 2 { n + 1 } else { n }
}

fn set_count(s: &mut Sim, i: usize, n: usize) {
    s.chars[i].tags.insert("totems".into(), n as i32);
}

fn pop_oldest(s: &mut Sim, i: usize, totems: &Totems) {
    if totems.borrow().is_empty() {
        return;
    }
    totems.borrow_mut().remove(0);
    let next = totems.borrow().first().copied();
    match next {
        Some(src) => {
            let dur = s.f - src + totem_dur(s, i);
            s.add_core_status(TOTEM_EXPIRY, dur);
        }
        None => s.delete_core_status(TOTEM_EXPIRY),
    }
    set_count(s, i, totems.borrow().len());
}

fn a1_on_pop(s: &mut Sim, i: usize) {
    if s.chars[i].ascension < 1 || !revelation(s, i) {
        return;
    }
    let mut ai = if radiance_ssc(s, i) {
        let mut ai = attack_info(i, "Yae A1 (Stellar-Conduct)", tag::DIRECT_STELLAR_CONDUCT, Element::Electro, 0.5);
        ai.ignore_def_percent = 1.0;
        ai
    } else {
        attack_info(i, "Yae A1", tag::NONE, Element::Electro, 0.4)
    };
    ai.durability = 0.0;
    let ap = s.pat_circle_on_primary(0.5);
    s.queue_attack(ai, ap, 64, 64, Vec::new());
}

fn make_totem(s: &mut Sim, i: usize, totems: Totems) {
    let src = s.f;
    let area = pat_circle_on_pos(s.player_pos, if s.chars[i].cons >= 2 { 20.0 } else { 12.5 });
    let dur = totem_dur(s, i);
    let t = totems.clone();
    core_later(s, 86, move |s| totem_tick(s, i, src, area, t));
    let t = totems.clone();
    core_later(s, dur, move |s| {
        if t.borrow().contains(&src) {
            pop_oldest(s, i, &t);
        }
    });
    let n = totems.borrow().len();
    if n == 0 {
        s.add_core_status(TOTEM_EXPIRY, dur);
    }
    if n == 3 {
        pop_oldest(s, i, &totems);
        a1_on_pop(s, i);
    }
    totems.borrow_mut().push(src);
    set_count(s, i, totems.borrow().len());
}

fn totem_tick(s: &mut Sim, i: usize, src: i32, area: AttackPattern, totems: Totems) {
    if !totems.borrow().contains(&src) {
        return;
    }
    let pos = match s.random_enemy_within_area(&area) {
        Some(e) => Some(s.enemies[e].pos),
        None => random_gadget(s, &area),
    };
    if let Some(pos) = pos {
        let mut ai = attack_info(
            i,
            "Sesshou Sakura Tick",
            tag::ELEMENTAL_ART,
            Element::Electro,
            T::SKILL[sakura_level(s, i) - 1][char_talent(s, i, 1)],
        );
        let mut cbs = vec![particles(i, "yaemiko", Element::Electro, "yaemiko-particle-icd", 150, true, 1.0)];
        cbs.extend(revelation_enhance(s, i, &mut ai));
        if s.chars[i].cons >= 6 {
            ai.ignore_def_percent = 0.6;
        }
        if s.chars[i].cons >= 4 {
            let done = var(false);
            cbs.push(on_enemy_cb(move |s| {
                if !done.replace(true) {
                    c4(s, i);
                }
            }));
        }
        s.queue_attack(ai, pat_circle_on_pos(pos, 0.5), 1, 1, cbs);
    }
    core_later(s, 176, move |s| totem_tick(s, i, src, area, totems));
}

fn revelation_enhance(s: &mut Sim, i: usize, ai: &mut AttackInfo) -> Option<AttackCallback> {
    if !revelation(s, i) || !on(s, i, REVELATION) || !icd(s, i, REVELATION_ICD, 150) {
        return None;
    }
    s.delete_mod(i, REVELATION);
    ai.flat_dmg = 0.8 * total_atk(s, i);
    if !radiance_ssc(s, i) {
        return None;
    }
    let done = var(false);
    Some(on_land(move |s, e, _| {
        if done.replace(true) {
            return;
        }
        let mut ai = attack_info(i, "Sesshou Sakura (Stellar-Conduct)", tag::DIRECT_STELLAR_CONDUCT, Element::Electro, 2.0);
        ai.strike_type = StrikeType::Pierce;
        ai.durability = 0.0;
        ai.ignore_def_percent = 1.0;
        let ap = AttackPattern::single_target(s.enemies[e].key);
        s.queue_attack(ai, ap, 12, 12, Vec::new());
    }))
}

fn c1(s: &mut Sim, i: usize) {
    fn gain(s: &mut Sim) {
        for c in all(s) {
            stat(s, c, "yae-c1-electro", 600, &[(ELECTRO_P, 0.5)]);
            react_tags(s, c, "yae-c1-ssc", 600, &[tag::DIRECT_STELLAR_CONDUCT], 0.5);
        }
    }
    on_react(s, &["superconduct", "stellar-conduct"], "yae-c1", move |s, r| {
        if r.enemy.is_some() && r.actor == i {
            gain(s);
        }
    });
    on_any_dmg(s, "yae-c1", move |s, h| {
        if h.actor == i && h.tag == tag::DIRECT_STELLAR_CONDUCT {
            gain(s);
        }
    });
}

fn c2(s: &mut Sim, i: usize) {
    for c in all(s) {
        stat_fn(s, c, "yae-c2", -1, EM, move |s| {
            let level = sakura_level(s, i);
            (level > 0 && (c == i || s.active == c)).then(|| sv(&[(EM, [0.0, 60.0, 90.0, 120.0, 200.0][level])]))
        });
    }
}

fn c4(s: &mut Sim, i: usize) {
    for c in all(s) {
        stat(s, c, "yaemiko-c4", 300, &[(ELECTRO_P, 0.2)]);
    }
    if revelation(s, i) && icd(s, i, "yae-c4-icd", 300) {
        energy(s, i, "yae-c4", 8.0);
    }
}

impl CharacterKit for YaeMikoKit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        s.set_num_charges(i, Action::Skill, 3);
        if s.chars[i].ascension >= 4 {
            atk_fn(s, i, "yaemiko-a4", -1, move |s, ai, _| {
                (ai.attack_tag == tag::ELEMENTAL_ART).then(|| sv(&[(DMG_P, s.stat(i, EM) * 0.0015)]))
            });
        }
        if !revelation(s, i) {
            return Ok(());
        }
        on_react(s, &["superconduct", "stellar-conduct"], REVELATION, move |s, r| {
            if r.enemy.is_some() {
                st(s, i, REVELATION, 480);
            }
        });
        let cons = s.chars[i].cons;
        if cons >= 1 {
            c1(s, i);
        }
        if cons >= 2 {
            c2(s, i);
        }
        if cons >= 4 {
            atk(s, i, "yae-c4", -1, &[tag::ELEMENTAL_BURST], &[(DMG_P, 1.0)]);
        }
        if cons >= 6 {
            atk(s, i, "yae-c6", -1, &[tag::DIRECT_STELLAR_CONDUCT], &[(CD, 2.0)]);
        }
        Ok(())
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                let mult = T::ATTACK[n][char_talent(s, i, 0)];
                let ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Electro, mult);
                let ap = pat_box_player_to_primary(s, None, 2.0, 8.0);
                s.queue_attack(ai, ap, 0, HITMARKS[n] + arg(p, "travel", 10), Vec::new());
                let info = normal_attack_info(s, i, &ATTACK_FRAMES, n, HITMARKS[n]);
                advance_normal(s, i);
                Ok(info)
            }
            Action::Charge => {
                let windup = if s.anim_state == AnimState::NormalAttack { 14 } else { 0 };
                let mut ai = attack_info(i, "Charge Attack", tag::EXTRA, Element::Electro, T::CHARGE[char_talent(s, i, 0)]);
                ai.icd_group = icd_group::YAE_CHARGED;
                let dir = s.player_dir;
                for n in 0..5 {
                    let pos = calc_offset_point(s.player_pos, Point::new(0.0, 1.65 * (n + 1) as f64), dir);
                    let ap = AttackPattern::new_box(pos, 2.0, 2.0, calc_direction(s.player_pos, pos));
                    s.queue_attack(ai.clone(), ap, 0, 90 + n * 9 - windup, Vec::new());
                }
                let fr = abil_frames(96, [(CHARGE, 95), (DASH, 46), (JUMP, 47), (SWAP, 94)]).map(|f| f - windup);
                Ok(ActionInfo::abil(fr, 46 - windup, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let totems = self.totems.clone();
                core_later(s, 34, move |s| make_totem(s, i, totems));
                s.set_cd_with_delay(i, Action::Skill, 240, 16);
                let fr = abil_frames(37, [(CHARGE, 36), (BURST, 36), (DASH, 20), (JUMP, 20), (SWAP, 20)]);
                Ok(ActionInfo::abil(fr, 20, AnimState::Skill))
            }
            Action::Burst => {
                let t = char_talent(s, i, 2);
                let mut ai = attack_info(i, "Great Secret Art: Tenko Kenshin", tag::ELEMENTAL_BURST, Element::Electro, T::BURST[0][t]);
                ai.icd_tag = icd_tag::NONE;
                let ap = s.pat_circle_on_primary(7.0);
                s.queue_attack(ai.clone(), ap.clone(), 100, 100, Vec::new());
                ai.abil = "Tenko Thunderbolt".into();
                ai.mult = T::BURST[1][t];
                for n in 0..self.totems.borrow().len() as i32 {
                    let at = 154 + n * 24;
                    s.queue_attack(ai.clone(), ap.clone(), at, at, Vec::new());
                    if s.chars[i].cons >= 1 {
                        core_later(s, at, move |s| energy(s, i, "yae-c1", 8.0));
                    }
                    if s.chars[i].ascension >= 1 {
                        s.reset_action_cooldown(i, Action::Skill);
                    }
                }
                if !revelation(s, i) {
                    self.totems.borrow_mut().clear();
                    s.delete_core_status(TOTEM_EXPIRY);
                    set_count(s, i, 0);
                }
                s.consume_energy(i, 2);
                s.set_cd(i, Action::Burst, 1320);
                let fr = abil_frames(114, [(ATTACK, 112), (SKILL, 113), (DASH, 103), (JUMP, 104), (SWAP, 101)]);
                Ok(ActionInfo::abil(fr, 101, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
