use axis_data::talents::thoma as T;

use crate::kit::*;

#[derive(Default)]
pub struct ThomaKit;

const BURST_KEY: &str = "thoma-q";
const BURST_ICD: &str = "thoma-q-icd";
const HITMARKS: [&[i32]; 4] = [&[13], &[18], &[10, 23], &[20]];
static FRAMES: [[i32; FRAMES_LEN]; 4] = [
    normal_frames(13, 21, [(ATTACK, 20)]),
    normal_frames(18, 27, [(CHARGE, 25)]),
    normal_frames(23, 32, [(ATTACK, 31)]),
    normal_frames(20, 58, []),
];

fn gen_shield(s: &mut Sim, i: usize, name: &'static str, amount: f64, stack: bool) {
    if s.chars[i].ascension >= 1 && !on(s, i, "thoma-a1-icd") {
        if !on(s, i, "thoma-a1") {
            s.set_var(i, "thoma_a1_stacks", 0.0);
        }
        let next = (s.ivar(i, "thoma_a1_stacks") + 1).min(5);
        s.set_var(i, "thoma_a1_stacks", next as f64);
        s.add_status(i, "thoma-a1-icd", 18, true);
        s.add_status(i, "thoma-a1", 360, false);
        let val = next as f64 * 0.05;
        s.add_shield_bonus_mod("thoma-a1", 360, Box::new(move || (val, false)));
    }
    let mut hp = amount;
    if let Some(existing) = s.shield_of_type(shield_type::THOMA_SKILL).map(|x| x.hp) {
        let t = char_talent(s, i, 1);
        let max = T::SHIELDPPMAX[t] * s.char_max_hp(i) + T::SHIELDFLATMAX[t];
        hp = if stack { hp + existing } else { hp.max(existing) }.min(max);
    }
    core_later(s, 1, move |s| s.add_shield(i, shield_type::THOMA_SKILL, name, -1, hp, 480, Element::Pyro));
    if s.chars[i].cons >= 6 {
        for c in all(s) {
            atk(s, c, "thoma-c6", 360, &[tag::NORMAL, tag::EXTRA, tag::PLUNGE], &[(DMG_P, 0.15)]);
        }
    }
}

fn fiery_collapse(s: &mut Sim, i: usize) {
    let mut ai = attack_info(i, "Fiery Collapse", tag::ELEMENTAL_BURST, Element::Pyro, T::BURSTPROC[char_talent(s, i, 2)]);
    if s.chars[i].ascension >= 4 {
        ai.flat_dmg = 0.022 * s.char_max_hp(i);
    }
    let done = var(false);
    let shield: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, _: &AttackCB| {
        if !done.replace(true) {
            let t = char_talent(s, i, 2);
            let hp = T::BURSTSHIELDPP[t] * s.char_max_hp(i) + T::BURSTSHIELDFLAT[t];
            gen_shield(s, i, "Thoma Burst", hp, true);
        }
    }));
    let ap = s.pat_box_on_player(None, 4.5, 8.0);
    s.queue_attack(ai, ap, 0, 11, vec![shield]);
    s.add_status(i, BURST_ICD, 60, true);
}

impl CharacterKit for ThomaKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        if s.chars[i].ascension >= 1 {
            on_swap(s, "thoma-a1-swap", move |s, _, _| {
                s.set_var(i, "thoma_a1_stacks", 0.0);
                s.delete_mod(i, "thoma-a1");
                s.shield_bonus_mods.retain(|m| m.key != "thoma-a1");
            });
        }
        let watcher = Watcher { caster: i, status: BURST_KEY, icd: BURST_ICD, delay: StartDelay::Xingqiu, tick_on_active: false };
        watcher.watch(s, "thoma-burst-state-change-hook", move |s| fiery_collapse(s, i));
        Ok(())
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, _p: &Params) -> Acted {
        Ok(match action {
            Action::Attack => {
                let n = s.chars[i].normal_counter as usize;
                for (h, &hm) in HITMARKS[n].iter().enumerate() {
                    let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, T::ATTACK[n][h][char_talent(s, i, 0)]);
                    ai.strike_type = if n == 3 { StrikeType::Spear } else { StrikeType::Slash };
                    hitlag(&mut ai, [0.06, 0.09, 0.0, 0.0][n], 0.01, n < 2);
                    let ap = match n {
                        2 => s.pat_box_on_player(Some(Point::new(0.0, -1.0)), 2.6, 3.5),
                        3 => s.pat_box_on_player(Some(Point::new(0.0, 0.5)), 2.2, 6.5),
                        _ => s.pat_circle_fan_on_player(Some(Point::new(0.0, 0.8)), 2.0, 270.0),
                    };
                    later(s, i, hm, move |s| s.queue_attack(ai, ap, 0, 0, Vec::new()));
                }
                let info = normal_attack_info(s, i, &FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(s, i);
                info
            }
            Action::Charge => {
                let mut ai = attack_info(i, "Charge", tag::EXTRA, Element::Physical, T::CHARGED[char_talent(s, i, 0)]);
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Spear;
                hitlag(&mut ai, 0.0, 0.01, true);
                ai.is_deployable = true;
                let ap = s.pat_circle_player_to_primary(0.8);
                s.queue_attack(ai, ap, 27, 27, Vec::new());
                ActionInfo::abil(abil_frames(64, [(DASH, 34), (JUMP, 34), (SWAP, 63)]), 27, AnimState::ChargeAttack)
            }
            Action::Skill => {
                let t = char_talent(s, i, 1);
                core_later(s, 9, move |s| {
                    let hp = T::SHIELDPP[t] * s.char_max_hp(i) + T::SHIELDFLAT[t];
                    gen_shield(s, i, "Thoma Skill", hp, false);
                });
                let mut ai = attack_info(i, "Blazing Blessing", tag::ELEMENTAL_ART, Element::Pyro, T::SKILL[t]);
                ai.icd_tag = icd_tag::NONE;
                ai.strike_type = StrikeType::Slash;
                hitlag(&mut ai, 0.06, 0.01, true);
                let particle = on_enemy_cb(move |s| {
                    if icd(s, i, "thoma-particle-icd", 18) {
                        let count = if s.rng.float64() < 0.5 { 4.0 } else { 3.0 };
                        let delay = s.chars[i].particle_delay;
                        s.queue_particle("thoma", count, Element::Pyro, delay);
                    }
                });
                let ap = s.pat_circle_fan_on_player(Some(Point::new(0.0, 1.0)), 3.0, 270.0);
                s.queue_attack(ai, ap, 11, 11, vec![particle]);
                core_later(s, 9, |s| s.apply_self_infusion(Element::Pyro, 25.0, 30));
                s.set_cd_with_delay(i, Action::Skill, if s.chars[i].cons >= 1 { 720 } else { 900 }, 9);
                ActionInfo::abil(abil_frames(46, [(DASH, 32), (JUMP, 32), (SWAP, 44)]), 32, AnimState::Skill)
            }
            Action::Burst => {
                let mut ai = attack_info(i, "Crimson Ooyoroi", tag::ELEMENTAL_BURST, Element::Pyro, T::BURST[char_talent(s, i, 2)]);
                ai.icd_tag = icd_tag::NONE;
                ai.durability = 50.0;
                let ap = s.pat_circle_on_player(None, 4.0);
                s.queue_attack(ai, ap, 40, 40, Vec::new());
                let cons = s.chars[i].cons;
                s.add_status(i, BURST_KEY, if cons >= 2 { 1080 } else { 900 }, true);
                if cons >= 4 {
                    core_later(s, 8, move |s| s.add_energy(i, "thoma-c4", 15.0));
                }
                s.set_cd(i, Action::Burst, if cons >= 1 { 1020 } else { 1200 });
                s.consume_energy(i, 7);
                ActionInfo::abil(abil_frames(58, [(ATTACK, 57), (SKILL, 56), (DASH, 57), (SWAP, 56)]), 56, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
