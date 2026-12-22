use super::*;
use axis_data::talents::travelerelectro as t;

const BURST_KEY: &str = "travelerelectroburst";

#[derive(Default)]
pub struct Kit {
    amulets: Var,
    /// Falling Thunder as snapshotted by the last burst.
    thunder: Rc<RefCell<Option<(AttackInfo, Snapshot)>>>,
}

fn any_cb(f: impl Fn(&mut Sim) + 'static) -> AttackCallback {
    Rc::new(RefCell::new(move |s: &mut Sim, _: &AttackCB| f(s)))
}

/// Lightning Shroud: normal and charged hits of the active character call down Falling Thunder.
fn thunder(s: &mut Sim, i: usize, atk: Rc<RefCell<Option<(AttackInfo, Snapshot)>>>) {
    let (ready, c6_hits, c6_energy) = (var(0), var(0), var(false));
    on_any_dmg(s, "travelerelectro-bellowingthunder", move |s, h| {
        if !h.is(NACA) || h.actor != s.active || !s.core_status_active(BURST_KEY) || ready.get() > s.f {
            return;
        }
        let Some((mut ai, snap)) = atk.borrow().clone() else { return };
        let cons = s.chars[i].cons;
        let ap = s.pat_circle_on_enemy(h.enemy, if cons >= 6 && c6_energy.get() { 2.5 } else { 2.0 });
        if cons >= 6 {
            c6_hits.set(c6_hits.get() + 1);
            if c6_hits.get() >= 3 {
                ai.mult *= 2.0;
                c6_hits.set(0);
                c6_energy.set(true);
            }
        }
        let mut cbs = vec![any_cb(move |s| {
            let e = t::BURSTREGEN[char_talent(s, i, 2)];
            s.add_energy(s.active, "travelerelectro-fallingthunder", e);
        })];
        if cons >= 2 {
            cbs.push(on_land(|s, e, _| s.add_enemy_resist_mod(e, "travelerelectro-c2", Element::Electro, -0.15, 480, true)));
        }
        let c6_energy = c6_energy.clone();
        cbs.push(any_cb(move |s| {
            if c6_energy.replace(false) {
                s.add_energy(s.active, "travelerelectro-c6", 1.0);
            }
        }));
        s.queue_attack_with_snap(ai, snap, ap, 1, cbs);
        ready.set(s.f + 30);
    });
}

fn collect(s: &mut Sim, i: usize, amulets: &Var) {
    let n = amulets.replace(0);
    if n <= 0 {
        return;
    }
    let to = s.active;
    let er = 0.2 + if s.chars[i].ascension >= 4 { s.non_extra_stat(i, ER) * 0.1 } else { 0.0 };
    // Go indexes this one with the bare talent level.
    let mut e = t::SKILLREGEN[s.chars[i].talents[1] as usize] * n as f64;
    if s.chars[i].cons >= 4 && s.chars[to].energy / s.chars[to].energy_max < 0.35 {
        e *= 2.0;
    }
    s.add_energy(to, "abundance-amulet", e);
    if s.chars[i].ascension >= 1 && to != i {
        s.reduce_action_cooldown(i, Action::Skill, 90 * n);
    }
    stat_extra(s, to, "abundance-amulet", 360, ER, move |_| er);
}

fn skill(s: &mut Sim, i: usize, p: &Params, amulets: &Var) -> ActionInfo {
    const FRAMES: [[i32; FRAMES_LEN]; 2] = [
        abil_frames(57, [(BURST, 56), (DASH, 42), (JUMP, 42), (SWAP, 56)]),
        abil_frames(57, [(DASH, 42), (JUMP, 42), (SWAP, 55)]),
    ];
    let mut ai = attack_info(i, "Lightning Blade", tag::ELEMENTAL_ART, Element::Electro, t::SKILL[char_talent(s, i, 1)]);
    ai.strike_type = StrikeType::Pierce;
    let snap = snap_for(s, i, &mut ai);
    let max = arg(p, "max_amulets", 3).min(if s.chars[i].cons >= 1 { 3 } else { 2 });
    amulets.set(0);
    let made = amulets.clone();
    let amulet = on_enemy_cb(move |s| {
        if made.get() < max {
            made.set(made.get() + 1);
            s.chars[i].tags.insert("generated".into(), made.get());
        }
    });
    let ap = pat_box_player_to_primary(s, None, 0.1, 0.6);
    for _ in 0..arg(p, "hits", 1).min(3) {
        let cbs = vec![particle_once(i, Element::Electro, |_| 1.0), amulet.clone()];
        s.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), 21, cbs);
    }
    let amulets = amulets.clone();
    core_later(s, arg(p, "amulet_delay", 0).max(107), move |s| collect(s, i, &amulets));
    s.set_cd_with_delay(i, Action::Skill, 810, 20);
    let f = FRAMES[gender(s, i)];
    ActionInfo::abil(f, f[DASH], AnimState::Skill)
}

fn burst(s: &mut Sim, i: usize, atk: &Rc<RefCell<Option<(AttackInfo, Snapshot)>>>) -> ActionInfo {
    const FRAMES: [[i32; FRAMES_LEN]; 2] = [
        abil_frames(63, [(ATTACK, 62), (DASH, 62), (JUMP, 61), (SWAP, 60)]),
        abil_frames(62, [(ATTACK, 61), (JUMP, 61), (SWAP, 61)]),
    ];
    let lvl = char_talent(s, i, 2);
    let mut ai = attack_info(i, "Bellowing Thunder", tag::ELEMENTAL_BURST, Element::Electro, t::BURST[lvl]);
    ai.icd_tag = icd_tag::NONE;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 150.0;
    let ap = s.pat_circle_on_player(None, 5.0);
    s.queue_attack(ai, ap, 0, 37, Vec::new());
    s.set_cd_with_delay(i, Action::Burst, 1200, 35);
    s.consume_energy(i, 37);
    s.add_core_status(BURST_KEY, 720);
    let mut proc = attack_info(i, "Falling Thunder", tag::ELEMENTAL_BURST, Element::Electro, t::BURSTTICK[lvl]);
    let snap = snap_for(s, i, &mut proc);
    *atk.borrow_mut() = Some((proc, snap));
    let f = FRAMES[gender(s, i)];
    ActionInfo::abil(f, f[SWAP], AnimState::Burst)
}

impl CharacterKit for Kit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        thunder(s, i, self.thunder.clone());
        Ok(())
    }
    fn action(&mut self, s: &mut Sim, i: usize, a: Action, p: &Params) -> Acted {
        Ok(match a {
            Action::Attack => attack(s, i, |_, _| {}, Vec::new()),
            Action::Charge => charge(s, i, |_, _, _| {}, Vec::new()),
            Action::Skill => skill(s, i, p, &self.amulets),
            Action::Burst => burst(s, i, &self.thunder),
            other => return make_ability(other),
        })
    }
}
