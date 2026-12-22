use crate::kit::*;
use axis_data::talents::kirara as T;

#[derive(Default)]
pub struct KiraraKit {
    a1_stacks: Var,
    cardamoms: Var,
    mine_snap: Rc<RefCell<Option<Snapshot>>>,
}

const HITMARKS: [&[i32]; 4] = [&[13], &[18], &[17, 39], &[39]];
static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = [
    normal_frames(13, 33, [(ATTACK, 20), (CHARGE, 24)]),
    normal_frames(18, 35, [(ATTACK, 28), (CHARGE, 28)]),
    normal_frames(39, 61, [(ATTACK, 54), (CHARGE, 40)]),
    normal_frames(39, 63, [(ATTACK, 60)]),
];

fn gen_shield(s: &mut Sim, i: usize, amount: f64) {
    let t = char_talent(s, i, 1);
    let max = T::MAXSHIELDPP[t] * s.char_max_hp(i) + T::MAXSHIELDFLAT[t];
    let old = s.shield_of_type(shield_type::KIRARA_SKILL).map_or(0.0, |s| s.hp);
    let hp = (amount + old).min(max);
    core_later(s, 1, move |s| {
        s.add_shield(i, shield_type::KIRARA_SKILL, "Shield of Safe Transport", -1, hp, 720, Element::Dendro);
    });
}
fn shield_hp(s: &Sim, i: usize) -> f64 {
    let t = char_talent(s, i, 1);
    T::SHIELDPP[t] * s.char_max_hp(i) + T::SHIELDFLAT[t]
}
fn skill_shield(s: &mut Sim, i: usize) {
    let hp = shield_hp(s, i);
    gen_shield(s, i, hp);
    s.apply_self_infusion(Element::Dendro, 25.0, 6);
}
fn c6(s: &mut Sim, i: usize) {
    if s.chars[i].cons >= 6 {
        let mut buff = all_ele(0.12);
        buff[PHY_P] = 0.12;
        for c in all(s) {
            stat_v(s, c, "kirara-c6", 900, buff);
        }
    }
}
fn kick_particles(i: usize) -> AttackCallback {
    particles(i, "kirara-kick", Element::Dendro, "kirara-kick-particle-icd", 18, true, 3.0)
}

impl KiraraKit {
    /// Rolling for `duration` frames and then the kick; `None` is the short hold.
    fn hold(&self, s: &mut Sim, i: usize, duration: Option<i32>) -> ActionInfo {
        let t = char_talent(s, i, 1);
        let mut ai = attack_info(i, "Urgent Neko Parcel", tag::ELEMENTAL_ART_HOLD, Element::Dendro, T::CATDMG[t]);
        ai.icd_tag = icd_tag::ELEMENTAL_ART_HOLD;
        let snap = snap_for(s, i, &mut ai);
        let mut cbs = vec![particles(i, "kirara-roll", Element::Dendro, "kirara-roll-particle-icd", 240, true, 1.0)];
        if s.chars[i].ascension >= 1 {
            let stacks = self.a1_stacks.clone();
            cbs.push(on_enemy_cb(move |s| {
                if stacks.get() < 3 && icd(s, i, "kirara-a1-icd", 30) {
                    stacks.set(stacks.get() + 1);
                }
            }));
        }
        let ticks: Vec<i32> = match duration {
            None => vec![17],
            Some(d) => (16..=d + 12).step_by(30).collect(),
        };
        for delay in ticks {
            let (ai, snap, cbs, cast) = (ai.clone(), snap.clone(), cbs.clone(), s.f);
            core_later(s, delay, move |s| {
                let ap = s.pat_circle_on_player(None, 3.0);
                s.queue_attack_with_snap_source(ai, snap, ap, 0, cbs, cast);
            });
        }
        let mut ai = attack_info(i, "Flipclaw Strike", tag::ELEMENTAL_ART, Element::Dendro, T::FLIPCLAWDMG[t]);
        ai.icd_tag = icd_tag::NONE;
        hitlag(&mut ai, 0.1, 0.01, true);
        let snap = snap_for(s, i, &mut ai);
        let ap = s.pat_circle_on_player(Some(Point::new(0.0, 0.5)), 2.6);
        let (kick, cd_start, cd) = duration.map_or((48, 27, 492), |d| (36 + d, 14 + d, 480 + d / 30 * 12));
        s.queue_attack_with_snap(ai, snap, ap, kick, vec![kick_particles(i)]);
        if s.chars[i].ascension >= 1 {
            let stacks = self.a1_stacks.clone();
            let delay = if duration.is_some() { cd_start } else { cd_start - 1 };
            later(s, i, delay, move |s| {
                let hp = shield_hp(s, i) * 0.2 * stacks.get() as f64;
                gen_shield(s, i, hp);
            });
        }
        c6(s, i);
        later(s, i, 14, move |s| skill_shield(s, i));
        s.set_cd_with_delay(i, Action::Skill, cd, cd_start);
        match duration {
            None => {
                let set = [(ATTACK, 72), (SKILL, 75), (BURST, 74), (DASH, 74), (JUMP, 74), (SWAP, 72)];
                ActionInfo::abil(abil_frames(79, set), 72, AnimState::Skill)
            }
            Some(d) => {
                let set = [(ATTACK, 659), (SKILL, 662), (BURST, 663), (DASH, 662), (JUMP, 663), (SWAP, 663)];
                ActionInfo::abil(abil_frames(668, set).map(|f| f - 600 + d), 59 + d, AnimState::Skill)
            }
        }
    }
}

impl CharacterKit for KiraraKit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        if s.chars[i].ascension >= 4 {
            for (key, tags, ratio) in [("kirara-a4-skill", ART, 0.004), ("kirara-a4-burst", &[tag::ELEMENTAL_BURST][..], 0.003)] {
                atk_fn(s, i, key, -1, move |s, ai, _| {
                    tags.contains(&ai.attack_tag).then(|| sv(&[(DMG_P, s.char_max_hp(i) * 0.001 * ratio)]))
                });
            }
        }
        if s.chars[i].cons >= 4 {
            on_any_dmg(s, "kirara-c4", move |s, h| {
                if h.is(NACAPL)
                    && !on(s, i, "kirara-c4-icd")
                    && s.shield_of_type(shield_type::KIRARA_SKILL).is_some()
                {
                    let mut ai = attack_info(i, "Steed of Skanda", tag::ELEMENTAL_BURST, Element::Dendro, 2.0);
                    ai.can_be_defense_halted = true;
                    let ap = s.pat_circle_on_enemy(h.enemy, 2.0);
                    s.queue_attack(ai, ap, 0, 0, Vec::new());
                    s.add_status(i, "kirara-c4-icd", 228, true);
                }
            });
        }
        Ok(())
    }
    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        Ok(match action {
            Action::Attack => {
                const HALT: [&[f64]; 4] = [&[0.03], &[0.03], &[0.01, 0.05], &[0.06]];
                const OFFSETS: [&[f64]; 4] = [&[0.6], &[-0.3], &[0.4, 0.9], &[1.0]];
                let n = s.chars[i].normal_counter as usize;
                for (k, &hm) in HITMARKS[n].iter().enumerate() {
                    let mult = T::ATTACK[n][k][char_talent(s, i, 0)];
                    let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, mult);
                    ai.strike_type = StrikeType::Slash;
                    hitlag(&mut ai, HALT[n][k], 0.01, true);
                    let at = Some(Point::new(0.0, OFFSETS[n][k]));
                    let ap = if n == 1 {
                        s.pat_box_on_player(at, 1.8, 3.8)
                    } else {
                        s.pat_circle_on_player(at, [2.0, 0.0, 2.0, 2.1][n])
                    };
                    later(s, i, hm, move |s| s.queue_attack(ai, ap, 0, 0, Vec::new()));
                }
                let info = normal_attack_info(s, i, &ATTACK_FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(s, i);
                info
            }
            Action::Charge => {
                for (k, hm) in [20, 27, 37].into_iter().enumerate() {
                    let mult = T::CHARGE[k][char_talent(s, i, 0)];
                    let mut ai = attack_info(i, format!("Charge {k}"), tag::EXTRA, Element::Physical, mult);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = StrikeType::Slash;
                    if k == 2 {
                        hitlag(&mut ai, 0.1, 0.01, true);
                    }
                    let ap = s.pat_circle_on_player(Some(Point::new(0.0, [1.0, 1.0, 1.5][k])), 2.8);
                    s.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let set = [(ATTACK, 43), (SKILL, 43), (BURST, 43), (DASH, 38), (JUMP, 38), (SWAP, 37)];
                ActionInfo::abil(abil_frames(52, set), 37, AnimState::ChargeAttack)
            }
            Action::Skill if arg(p, "short_hold", 0) != 0 => self.hold(s, i, None),
            Action::Skill if arg(p, "hold", 0) > 0 => self.hold(s, i, Some(arg(p, "hold", 0).min(600))),
            Action::Skill => {
                let mult = T::SKILLPRESS[char_talent(s, i, 1)];
                let mut ai = attack_info(i, "Tail-Flicking Flying Kick", tag::ELEMENTAL_ART, Element::Dendro, mult);
                ai.icd_tag = icd_tag::NONE;
                ai.strike_type = StrikeType::Slash;
                hitlag(&mut ai, 0.0, 0.01, true);
                let ap = s.pat_circle_fan_on_player(Some(Point::new(0.0, 0.5)), 2.5, 270.0);
                s.queue_attack(ai, ap, 14, 14, vec![kick_particles(i)]);
                c6(s, i);
                later(s, i, 14, move |s| skill_shield(s, i));
                s.set_cd_with_delay(i, Action::Skill, 480, 12);
                let set = [(ATTACK, 34), (SKILL, 34), (BURST, 34), (DASH, 35), (JUMP, 35), (SWAP, 33)];
                ActionInfo::abil(abil_frames(38, set), 33, AnimState::Skill)
            }
            Action::Burst => {
                let t = char_talent(s, i, 2);
                let mut ai = attack_info(i, "Secret Art: Surprise Dispatch", tag::ELEMENTAL_BURST, Element::Dendro, T::BURST[t]);
                ai.icd_tag = icd_tag::NONE;
                ai.durability = 50.0;
                let bonus = if s.chars[i].cons >= 1 { ((s.char_max_hp(i) / 8000.0) as i32).min(4) } else { 0 };
                let left = self.cardamoms.clone();
                left.set(6 + bonus);
                let hits = arg(p, "hits", 2).min(left.get());
                let mut mine = attack_info(i, "Cat Grass Cardamom Explosion", tag::ELEMENTAL_BURST, Element::Dendro, T::CARDAMOM[t]);
                mine.can_be_defense_halted = true;
                mine.is_deployable = true;
                let snap = self.mine_snap.clone();
                let (mut m, out) = (mine.clone(), snap.clone());
                later(s, i, 34, move |s| *out.borrow_mut() = Some(snap_for(s, i, &mut m)));
                let area = pat_circle_on_primary(s, None, 2.0);
                let pos = calc_offset_point(s.player_pos, Point::new(0.0, 3.0), s.player_dir);
                later(s, i, 38, move |s| {
                    s.add_status(i, "kirara-cardamoms-expired", 720, true);
                    s.queue_attack(ai, pat_circle_on_pos(pos, 6.0), 0, 0, Vec::new());
                });
                let explode = move |s: &mut Sim, n: i32, gap: i32| {
                    let snap = snap.borrow().clone().unwrap_or_else(Snapshot::empty);
                    for k in 0..n {
                        s.queue_attack_with_snap(mine.clone(), snap.clone(), area.clone(), k * gap, Vec::new());
                    }
                };
                let (now, on_hit, count) = (explode.clone(), left.clone(), left);
                later(s, i, arg(p, "mine_delay", 180), move |s| {
                    now(s, hits, 0);
                    on_hit.set((on_hit.get() - hits).max(0));
                });
                later(s, i, 800, move |s| explode(s, count.replace(0), 18));
                c6(s, i);
                s.set_cd(i, Action::Burst, 900);
                s.consume_energy(i, 7);
                let set = [(ATTACK, 57), (SKILL, 57), (DASH, 52), (JUMP, 52), (SWAP, 57)];
                ActionInfo::abil(abil_frames(58, set), 52, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
