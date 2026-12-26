use axis_core::stellar::POLESTAR_FIELD_KEY;
use axis_data::talents::beidou as T;

use crate::kit::*;

type Bounce = Rc<RefCell<Option<(AttackInfo, Snapshot)>>>;

#[derive(Default)]
pub struct BeidouKit {
    /// The burst's chain lightning, snapshotted on cast.
    bounce: Bounce,
    revelation: bool,
}

const BURST_KEY: &str = "beidouburst";
const BURST_DUR: i32 = 15 * 60;
const C4_KEY: &str = "beidou-c4";
const HITMARKS: [i32; 5] = [23, 22, 45, 25, 43];
static FRAMES: [[i32; FRAMES_LEN]; 5] = [
    normal_frames(23, 31, []),
    normal_frames(22, 36, []),
    normal_frames(45, 54, []),
    normal_frames(25, 36, []),
    normal_frames(43, 96, []),
];

fn a4(s: &mut Sim, i: usize) {
    if s.chars[i].ascension >= 4 {
        atk(s, i, "beidou-a4-dmg", 600, &[tag::NORMAL, tag::EXTRA], &[(DMG_P, 0.15)]);
        stat(s, i, "beidou-a4-atkspd", 600, &[(ATK_SPD, 0.15)]);
    }
}

/// Bounce number `count`, which passes the lightning on to another enemy.
fn strike(s: &mut Sim, i: usize, bounce: &Bounce, enemy_key: i32, src: i32, count: i32) {
    let Some((ai, snap)) = bounce.borrow().clone() else { return };
    let mut cbs: Vec<AttackCallback> = Vec::new();
    if count < if s.chars[i].cons >= 2 { 5 } else { 3 } {
        let bounce = bounce.clone();
        cbs.push(on_land(move |s, e, _| {
            let area = s.pat_circle_on_enemy(e, 8.0);
            let others: Vec<usize> = s.enemies_within_area(&area).into_iter().filter(|&x| x != e).collect();
            if !others.is_empty() {
                let next = others[s.rng.intn(others.len() as i32) as usize];
                let key = s.enemies[next].key;
                strike(s, i, &bounce, key, src, count + 1);
            }
        }));
    }
    s.queue_attack_with_snap_source(ai, snap, AttackPattern::single_target(enemy_key), 1, cbs, src);
}

fn c4_cb(i: usize) -> AttackCallback {
    on_land(move |s, e, _| {
        if on(s, i, C4_KEY) {
            let mut ai = attack_info(i, "Stunning Revenge (C4)", tag::NONE, Element::Electro, 0.2);
            ai.icd_tag = icd_tag::ELEMENTAL_BURST;
            let key = s.enemies[e].key;
            s.queue_attack(ai, AttackPattern::single_target(key), 0, 1, Vec::new());
        }
    })
}

fn c6_cryo(s: &mut Sim, i: usize, e: usize, end: i32) {
    let expiry = match s.chars[i].mod_expiry(POLESTAR_FIELD_KEY) {
        x if x < 0 || x > end => end,
        x => x,
    };
    if expiry <= s.f {
        return;
    }
    let left = expiry - s.f;
    s.add_enemy_resist_mod(e, "beidou-c6-revelation-cryo", Element::Cryo, -0.15, left, false);
    if expiry < end {
        // The field refreshes a frame before it expires: carry the rest of this pulse over.
        core_later(s, left, move |s| c6_cryo(s, i, e, end));
    }
}

fn c6(s: &mut Sim, i: usize, revelation: bool) {
    if revelation {
        for c in all(s) {
            let f: StatFn = Box::new(move |s, _| (s.active == c && on(s, i, POLESTAR_FIELD_KEY)).then(|| sv(&[(EM, 200.0)])));
            s.add_stat_mod(c, "beidou-c6-revelation-em", BURST_DUR, false, EM, false, f, None);
        }
    }
    for n in 1..=BURST_DUR / 30 {
        core_later(s, n * 30, move |s| {
            let area = s.pat_circle_on_player(None, 5.0);
            for e in s.enemies_within_area(&area) {
                s.add_enemy_resist_mod(e, "beidouc6", Element::Electro, -0.15, 90, true);
                if revelation {
                    let end = (s.f + 90).min(s.chars[i].mod_expiry(BURST_KEY));
                    c6_cryo(s, i, e, end);
                }
            }
        });
    }
}

impl CharacterKit for BeidouKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        self.revelation = char_param(s, i, "revelation").is_none_or(|v| v > 0);
        let bounce = self.bounce.clone();
        on_any_dmg(s, "beidou-burst", move |s, h| {
            let on_field = h.actor == s.active && h.is(&[tag::NORMAL, tag::EXTRA]);
            if on_field && on(s, i, BURST_KEY) && !on(s, i, "beidou-burst-icd") {
                let key = s.enemies[h.enemy].key;
                strike(s, i, &bounce, key, s.f, 1);
                s.add_status(i, "beidou-burst-icd", 60, false);
            }
        });
        if s.chars[i].cons >= 4 {
            s.on(EV_HP_DRAIN, C4_KEY, move |s, ev| {
                if matches!(ev, Event::HpDrain { external: true, .. }) && s.active == i {
                    s.add_status(i, C4_KEY, 600, true);
                }
            });
        }
        Ok(())
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        let cons = s.chars[i].cons;
        Ok(match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, T::ATTACK[n][char_talent(s, i, 0)]);
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = [85.67, 85.33, 106.37, 104.19, 135.12][n];
                hitlag(&mut ai, [0.09, 0.12, 0.09, 0.09, 0.12][n], 0.01, true);
                let ap = match n {
                    0 => s.pat_circle_fan_on_player(Some(Point::new(0.0, 0.5)), 2.0, 270.0),
                    1 => s.pat_box_on_player(None, 2.0, 2.5),
                    2 => s.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 2.0),
                    3 => s.pat_circle_fan_on_player(Some(Point::new(0.0, 1.0)), 2.0, 270.0),
                    _ => s.pat_box_on_player(Some(Point::new(0.0, -0.5)), 2.0, 3.0),
                };
                let cbs = if cons >= 4 { vec![c4_cb(i)] } else { Vec::new() };
                s.queue_attack(ai, ap, HITMARKS[n], HITMARKS[n], cbs);
                let info = normal_attack_info(s, i, &FRAMES, n, HITMARKS[n]);
                advance_normal(s, i);
                info
            }
            Action::Skill => {
                for k in p.keys() {
                    if !matches!(k.as_str(), "hold" | "counter") {
                        return Err(format!("invalid action param {k}"));
                    }
                }
                let hold = arg(p, "hold", 0).max(0);
                let mut counter = arg(p, "counter", 0).clamp(0, 2);
                let revelation = self.revelation;
                if revelation {
                    counter = (counter + hold / 48).min(2);
                }
                if counter == 2 {
                    later(s, i, hold, move |s| a4(s, i));
                }
                let (t, c) = (char_talent(s, i, 1), counter as usize);
                let mult = T::SKILLBASE[t] + T::SKILLBONUS[t] * counter as f64;
                let abil = if counter > 0 { format!("Tidecaller (Level {counter})") } else { "Tidecaller".into() };
                let mut ai = attack_info(i, abil, tag::ELEMENTAL_ART, Element::Electro, mult);
                ai.icd_tag = icd_tag::NONE;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 100.0 * (counter + 1) as f64;
                ai.durability = 50.0;
                hitlag(&mut ai, [0.09, 0.09, 0.15][c], 0.01, true);
                let cb = on_enemy_cb(move |s| {
                    if hold > 0 && revelation && counter > 0 && !on(s, i, "beidou-hold-refund-icd") {
                        s.add_status(i, "beidou-hold-refund-icd", 900, false);
                        s.reduce_action_cooldown(i, Action::Skill, 240 * counter);
                        s.add_energy(i, "beidou-hold-refund", 8.0 * counter as f64);
                    }
                    if icd(s, i, "beidou-particle-icd", 24) {
                        let delay = s.chars[i].particle_delay;
                        s.queue_particle("beidou", 2.0 + counter as f64, Element::Electro, delay);
                    }
                });
                let hitmark = 23 + hold;
                let ap = s.pat_circle_on_player(None, [6.0, 7.0, 8.0][c]);
                s.queue_attack(ai, ap, hitmark, hitmark, vec![cb]);
                let hp = T::SHIELDPER[t] * s.char_max_hp(i) + T::SHIELDBASE[t];
                s.add_shield(i, shield_type::BEIDOU_THUNDER_SHIELD, "Tidecaller (Shield)", i as i32, hp, hitmark, Element::Electro);
                s.set_cd_with_delay(i, Action::Skill, 450, 4 + hold);
                let frames = abil_frames(45, [(ATTACK, 44), (DASH, 24), (JUMP, 24), (SWAP, 44)]).map(|f| f + hold);
                ActionInfo::abil(frames, frames[DASH], AnimState::Skill)
            }
            Action::Burst => {
                let t = char_talent(s, i, 2);
                let mut ai = attack_info(i, "Stormbreaker (Initial)", tag::ELEMENTAL_BURST, Element::Electro, T::BURSTONHIT[t]);
                ai.icd_tag = icd_tag::NONE;
                ai.durability = 100.0;
                hitlag(&mut ai, 0.1, 0.01, false);
                let ap = s.pat_circle_on_player(None, 4.0);
                s.queue_attack(ai, ap, 28, 28, Vec::new());
                s.add_status(i, BURST_KEY, BURST_DUR, false);
                let mut ai = attack_info(i, "Stormbreaker (Bounce)", tag::ELEMENTAL_BURST, Element::Electro, T::BURSTPROC[t]);
                let snap = snap_for(s, i, &mut ai);
                *self.bounce.borrow_mut() = Some((ai, snap));
                if cons >= 1 {
                    let hp = 0.16 * s.char_max_hp(i);
                    s.add_shield(i, shield_type::BEIDOU_C1, "Sea Beast's Scourge (Shield)", -1, hp, BURST_DUR, Element::Electro);
                }
                if cons >= 6 {
                    c6(s, i, self.revelation);
                }
                s.consume_energy(i, 6);
                s.set_cd(i, Action::Burst, 1200);
                ActionInfo::abil(abil_frames(58, [(ATTACK, 55), (DASH, 48), (JUMP, 48), (SWAP, 46)]), 46, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
