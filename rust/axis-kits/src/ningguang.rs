use axis_data::talents::ningguang as T;

use crate::kit::*;

#[derive(Default)]
pub struct NingguangKit {
    jades: Var,
    prev_attack: usize,
    last_screen: i32,
    c2_reset: Var,
    /// Taken when the last Jade Screen landed.
    screen_snap: Rc<RefCell<Option<Snapshot>>>,
}

const SCREEN_DUR: i32 = 1800;
const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(15, 61);
    t[0][CHARGE] = 42;
    t[0][WALK] = 44;
    t[1] = init_normal_cancel_slice(5, 56);
    t[1][CHARGE] = 40;
    t[1][WALK] = 41;
    t[2] = init_normal_cancel_slice(13, 66);
    t[2][CHARGE] = 40;
    t[2][WALK] = 42;
    t
};
const ATTACK_LOCKOUT: [i32; 3] = [15, 5, 13];
const ATTACK_HITMARKS: [i32; 3] = [29, 19, 27];

const CHARGE_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_abil_slice(52);
    t[0][ATTACK] = 46;
    t[0][CHARGE] = 47;
    t[0][SKILL] = 48;
    t[0][BURST] = 47;
    t[0][DASH] = 32;
    t[0][JUMP] = 32;
    t[0][SWAP] = 46;
    t[1] = init_abil_slice(74);
    t[1][ATTACK] = 68;
    t[1][CHARGE] = 69;
    t[1][SKILL] = 72;
    t[1][BURST] = 69;
    t[1][DASH] = 54;
    t[1][JUMP] = 54;
    t[1][SWAP] = 67;
    t[2] = init_abil_slice(82);
    t[2][ATTACK] = 76;
    t[2][CHARGE] = 76;
    t[2][SKILL] = 77;
    t[2][BURST] = 77;
    t[2][DASH] = 61;
    t[2][JUMP] = 62;
    t[2][SWAP] = 76;
    t
};
const CHARGE_HITMARKS: [i32; 3] = [35, 58, 66];
const CHARGE_JADE_HITMARKS: [i32; 3] = [45, 66, 74];
const CHARGE_C6_HITMARKS: [i32; 3] = [40, 58, 67];

const SKILL_HITMARK: i32 = 17;
const BURST_HITMARKS: [i32; 6] = [62, 97, 106, 110, 116, 124];

const TYPES: [&str; 3] = ["Left", "Right", "Twirl"];
const NEXT: [[usize; 2]; 3] = [[1, 2], [0, 2], [0, 1]];

/// Star Jades are Blunt Geo hits that halt armored targets.
fn jade_attack(i: usize, name: impl Into<String>, tag: i32, mult: f64) -> AttackInfo {
    let mut ai = attack_info(i, name, tag, Element::Geo, mult);
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 30.0;
    ai.durability = 50.0;
    ai.can_be_defense_halted = true;
    ai.is_deployable = true;
    ai
}

impl CharacterKit for NingguangKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        if s.chars[i].ascension >= 4 {
            on_ev(s, EV_DASH, "ningguang-a4", |s| {
                if s.count_by_type(CONSTRUCT_NING_SKILL) > 0 {
                    let active = s.active;
                    stat(s, active, "ning-screen", 600, &[(GEO_P, 0.12)]);
                }
            });
        }
        self.c2_reset.set(-9999);
        let jades = self.jades.clone();
        on_swap(s, "ningguang-exit", move |_, prev, _| {
            if prev == i {
                jades.set(0);
            }
        });
        Ok(())
    }

    fn condition(&mut self, _s: &Sim, _i: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first()?.as_str() {
            "jadeCount" => Some(Ok(self.jades.get() as f64)),
            "prevAttack" => Some(Ok(self.prev_attack as f64)),
            _ => None,
        }
    }

    fn action_stam(&self, s: &Sim, i: usize, action: Action, _p: &Params) -> Option<f64> {
        (action == Action::Charge).then(|| if s.chars[i].ascension >= 1 && self.jades.get() > 0 { 0.0 } else { 50.0 })
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        Ok(match action {
            Action::Attack => {
                let mut n = NEXT[self.prev_attack][s.rng.intn(2) as usize];
                if s.anim_state == AnimState::Dash {
                    n = 0;
                }
                let mut ai = attack_info(i, format!("Normal ({})", TYPES[n]), tag::NORMAL, Element::Geo, T::ATTACK[char_talent(s, i, 0)]);
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 45.0;
                let ap = s.pat_circle_player_to_primary(if s.chars[i].cons >= 1 { 3.5 } else { 0.5 });
                let (jades, done) = (self.jades.clone(), var(false));
                let gain: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, _: &AttackCB| {
                    if s.active == i && !done.replace(true) && jades.get() != 7 {
                        jades.set((jades.get() + 1).min(3));
                    }
                }));
                let hm = ATTACK_HITMARKS[n];
                for _ in 0..2 {
                    s.queue_attack(ai.clone(), ap.clone(), hm, hm + arg(p, "travel", 10), vec![gain.clone()]);
                }
                self.prev_attack = n;
                s.set_var(i, "ningguang_attack", n as f64);
                normal_attack_info(s, i, &ATTACK_FRAMES, n, ATTACK_LOCKOUT[n])
            }
            Action::Charge => {
                let after_attack = s.anim_state == AnimState::NormalAttack;
                let mut n = NEXT[self.prev_attack][s.rng.intn(2) as usize];
                if after_attack {
                    n = (self.prev_attack == 1) as usize;
                }
                // The windup is skipped right after another attack.
                let windup = if after_attack || s.anim_state == AnimState::ChargeAttack { 15 } else { 0 };
                let (t, travel) = (char_talent(s, i, 0), arg(p, "travel", 10));
                let mut ai = attack_info(i, format!("Charge ({})", TYPES[n]), tag::EXTRA, Element::Geo, T::CHARGE[t]);
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 45.0;
                let ap = s.pat_circle_player_to_primary(1.5);
                let hm = CHARGE_HITMARKS[n] - windup;
                s.queue_attack(ai, ap, hm, hm + travel, Vec::new());

                let ai = jade_attack(i, format!("Charge Gem ({})", TYPES[n]), tag::EXTRA, T::JADE[t]);
                let ap = s.pat_circle_player_to_primary(0.5);
                let jades = self.jades.replace(0);
                let hm = if jades == 7 { CHARGE_C6_HITMARKS[n] } else { CHARGE_JADE_HITMARKS[n] } - windup;
                for _ in 0..jades {
                    s.queue_attack(ai.clone(), ap.clone(), hm, hm + travel, Vec::new());
                }
                let frames = CHARGE_FRAMES[n].map(|f| f - windup);
                ActionInfo::abil(frames, *frames.iter().min().unwrap(), AnimState::ChargeAttack)
            }
            Action::Skill => {
                let mut ai = jade_attack(i, "Jade Screen", tag::ELEMENTAL_ART, T::SKILL[char_talent(s, i, 1)]);
                ai.icd_tag = icd_tag::NONE;
                ai.poise_dmg = 133.2;
                ai.durability = 25.0;
                hitlag(&mut ai, 0.05, 0.05, true);
                let dir = s.player_dir;
                let pos = calc_offset_point(s.player_pos, Point::new(0.0, 3.0), dir);
                let snap_slot = self.screen_snap.clone();
                core_later(s, SKILL_HITMARK, move |s| {
                    let snap = snap_for(s, i, &mut ai);
                    *snap_slot.borrow_mut() = Some(snap.clone());
                    let cb = on_enemy_cb(move |s| {
                        if icd(s, i, "ningguang-particle-icd", 360) {
                            let count = if s.rng.float64() < 0.33 { 4.0 } else { 3.0 };
                            let delay = s.chars[i].particle_delay;
                            s.queue_particle("ningguang", count, Element::Geo, delay);
                        }
                    });
                    s.queue_attack_with_snap(ai, snap, pat_circle_on_pos(pos, 5.0), 0, vec![cb]);
                });
                // On cooldown first: replacing the old screen may reset it (C2).
                s.set_cd(i, Action::Skill, 720);
                let src = s.f;
                let reset = self.c2_reset.clone();
                let on_destruct = move |s: &mut Sim| {
                    if s.chars[i].cons >= 2 && reset.get() <= s.f - 360 && s.cooldown(i, Action::Skill) > 0 {
                        reset.set(s.f);
                        s.reset_action_cooldown(i, Action::Skill);
                    }
                };
                s.new_construct(
                    Construct {
                        kind: CONSTRUCT_NING_SKILL,
                        pos,
                        dir,
                        expiry: src + SCREEN_DUR,
                        src,
                        limited: true,
                        on_destruct: Some(Rc::new(on_destruct)),
                    },
                    true,
                );
                self.last_screen = src;
                if arg(p, "noscreen", 0) != 0 {
                    core_later(s, 1, move |s| {
                        s.destroy_construct(src);
                    });
                }
                ActionInfo::abil(abil_frames(62, [(DASH, 28), (JUMP, 29), (WALK, 53), (SWAP, 60)]), 28, AnimState::Skill)
            }
            Action::Burst => {
                let travel = arg(p, "travel", 0);
                let mut ai = jade_attack(i, "Starshatter", tag::ELEMENTAL_BURST, T::BURST[char_talent(s, i, 2)]);
                let ap = s.pat_circle_player_to_primary(0.5);
                for hm in &BURST_HITMARKS[..arg(p, "jade", 6).clamp(0, 6) as usize] {
                    s.queue_attack(ai.clone(), ap.clone(), 0, hm + travel, Vec::new());
                }
                if s.destroy_construct(self.last_screen) {
                    ai.abil = "Starshatter (Jade Screen Gems)".into();
                    let snap = self.screen_snap.borrow().clone().unwrap_or_else(Snapshot::empty);
                    for _ in 0..arg(p, "screen", 6) {
                        s.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), BURST_HITMARKS[5] + 30 + travel, Vec::new());
                    }
                }
                if s.chars[i].cons >= 6 {
                    self.jades.set(7);
                }
                s.consume_energy(i, 3);
                s.set_cd(i, Action::Burst, 720);
                ActionInfo::abil(abil_frames(127, [(DASH, 99), (JUMP, 100), (WALK, 99), (SWAP, 98)]), 98, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
