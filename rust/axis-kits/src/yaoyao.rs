use crate::kit::*;
use axis_data::talents::yaoyao as T;

/// Yuegui, throwing (skill) or jumping (burst).
const YUEGUI_THROWING: i32 = 7;
const YUEGUI_JUMPING: i32 = 8;
const TRAVEL_DELAY: i32 = 13;
const A4_STATUS: &str = "yaoyao-a4";

#[derive(Default)]
pub struct YaoyaoKit {
    st: State,
}

#[derive(Default, Clone)]
struct State {
    /// Keys of the burst's Yuegui.
    jumping: Rc<RefCell<Vec<i32>>>,
    a4_src: Rc<RefCell<[i32; 4]>>,
}


const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(13, 28);
    t[0][ATTACK] = 22;
    t[0][CHARGE] = 22;
    t[1] = init_normal_cancel_slice(16, 31);
    t[1][ATTACK] = 22;
    t[1][CHARGE] = 25;
    t[2] = init_normal_cancel_slice(31, 51);
    t[2][ATTACK] = 41;
    t[2][CHARGE] = 37;
    t[3] = init_normal_cancel_slice(21, 59);
    t[3][WALK] = 54;
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[13], &[16], &[12, 31], &[21]];
const ATTACK_HALT: [&[f64]; 4] = [&[0.06], &[0.06], &[0.0, 0.01], &[0.09]];
const ATTACK_DEF_HALT: [&[bool]; 4] = [&[true], &[true], &[false, true], &[true]];
const ATTACK_OFFSETS: [f64; 4] = [0.0, 0.5, 0.5, 0.5];
const ATTACK_FAN: [f64; 4] = [360.0, 270.0, 270.0, 360.0];

const SKILL_CD_START: i32 = 15;
const YUEGUI_THROW_SPAWN: i32 = 48;
const BURST_KEY: &str = "yaoyaoburst";
const BURST_INITIAL_HITMARK: i32 = 16;
const BURST_DUR: i32 = 360;
const PARTICLE_ICD_KEY: &str = "skill-particle-icd";

fn radish(sim: &Sim, idx: usize, burst: bool) -> AttackInfo {
    let t = char_talent(sim, idx, if burst { 2 } else { 1 });
    let mut ai = if burst {
        attack_info(idx, "Radish (Burst)", tag::ELEMENTAL_BURST, Element::Dendro, T::BURSTRADISHDMG[t])
    } else {
        attack_info(idx, "Radish (Skill)", tag::ELEMENTAL_ART, Element::Dendro, T::SKILLRADISHDMG[t])
    };
    ai.icd_group = if burst { icd_group::YAOYAO_RADISH_BURST } else { icd_group::YAOYAO_RADISH_SKILL };
    ai.can_be_defense_halted = true;
    ai.is_deployable = true;
    ai
}

/// A radish's heal: everyone for the burst's, the active character otherwise.
struct Heal {
    burst: bool,
    c6: bool,
    src: f64,
    bonus: f64,
}

fn radish_heal(sim: &Sim, idx: usize, burst: bool, stats: &Stats) -> Heal {
    let t = char_talent(sim, idx, if burst { 2 } else { 1 });
    let table = if burst { &T::BURSTRADISHHEALING } else { &T::SKILLRADISHHEALING };
    Heal { burst, c6: false, src: table[0][t] * stats_max_hp(stats) + table[1][t], bonus: stats[HEAL] }
}

fn c4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons >= 4 {
        let em = (sim.char_max_hp(idx) * 0.003).min(120.0);
        stat_extra(sim, idx, "yaoyao-c4", 528, EM, move |_| em);
    }
}

fn c2_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    (sim.chars[idx].cons >= 2 && sim.mod_active(idx, BURST_KEY)).then(|| {
        on_enemy_cb(move |sim| {
            if !sim.mod_active(idx, "yaoyao-c2-icd") {
                sim.add_energy(idx, "yaoyao-c2", 3.0);
                sim.add_status(idx, "yaoyao-c2-icd", 48, false);
            }
        })
    })
}

impl State {
    fn heal(self, sim: &mut Sim, idx: usize, area: AttackPattern, heal: Heal, delay: i32) {
        core_later(sim, delay, move |sim| {
            if !sim.player_in_shape(&area) {
                return;
            }
            let active = sim.active;
            if heal.burst {
                sim.heal_all(idx, "Yuegui Burst Heal", heal.src, heal.bonus);
            } else {
                sim.heal(idx, active, if heal.c6 { "Radish C6" } else { "Yuegui Skill" }, heal.src, heal.bonus);
            }
            if heal.c6 {
                return;
            }
            if sim.chars[idx].cons >= 1 {
                stat_nh(sim, active, "yaoyao-c1", 480, &[(DENDRO_P, 0.15)]);
                if !sim.mod_active(idx, "yaoyao-c1-stam-icd") {
                    sim.restore_stam(15.0);
                    sim.add_status(idx, "yaoyao-c1-stam-icd", 300, false);
                }
            }
            if sim.chars[idx].ascension >= 4 {
                sim.add_status(active, A4_STATUS, 300, true);
                self.a4_src.borrow_mut()[active] = sim.f;
                let src = sim.f;
                self.a4(sim, idx, active, src);
            }
        });
    }

    fn a4(self, sim: &mut Sim, idx: usize, target: usize, src: i32) {
        later(sim, idx, 60, move |sim| {
            if self.a4_src.borrow()[target] == src && sim.mod_active(target, A4_STATUS) {
                let (heal, bonus) = (0.008 * sim.char_max_hp(idx), sim.stat(idx, HEAL));
                sim.heal(idx, target, "Yaoyao A4", heal, bonus);
                self.a4(sim, idx, target, src);
            }
        });
    }

    /// A1: moving during the burst throws extra radishes.
    fn a1_ticker(self, sim: &mut Sim, idx: usize) {
        later(sim, idx, 36, move |sim| {
            if !sim.mod_active(idx, BURST_KEY) {
                return;
            }
            if matches!(sim.anim_state, AnimState::Dash | AnimState::Jump) {
                self.a1_throw(sim, idx);
            }
            self.a1_ticker(sim, idx);
        });
    }

    fn a1_throw(&self, sim: &mut Sim, idx: usize) {
        let l = sim.log_new("character", idx as i32, "yaoyao a1 triggered");
        sim.log_w(l, "state", sim.anim_state as i32);
        let Some(e) = sim.random_enemy_within_area(&pat_circle_on_pos(sim.player_pos, 8.0)) else { return };
        let area = pat_circle_on_pos(sim.enemies[e].pos, 2.0);
        let st = self.clone();
        later(sim, idx, TRAVEL_DELAY - 1, move |sim| {
            let burst = sim.mod_active(idx, BURST_KEY);
            let mut ai = radish(sim, idx, burst);
            let snap = snap_for(sim, idx, &mut ai);
            let heal = radish_heal(sim, idx, burst, &snap.stats);
            st.heal(sim, idx, area.clone(), heal, 1);
            let cbs = c2_cb(sim, idx).into_iter().collect();
            sim.queue_attack_with_snap(ai, snap, area, 1, cbs);
        });
    }

    fn yuegui(&self, sim: &mut Sim, idx: usize, throwing: bool) {
        if !throwing && (!sim.mod_active(idx, BURST_KEY) || self.jumping.borrow().len() >= 3) {
            return;
        }
        let mut ai = radish(sim, idx, !throwing);
        let snap = snap_for(sim, idx, &mut ai);
        let y = if throwing { 2.0 } else { -2.0 };
        let pos = calc_offset_point(sim.player_pos, Point::new(0.0, y), sim.player_dir);
        let mut g = Gadget::new(pos, 0.5, if throwing { YUEGUI_THROWING } else { YUEGUI_JUMPING });
        g.duration = if throwing { 600 } else { -1 };
        g.think_interval = 29;
        let area = pat_circle_on_pos(pos, 8.0);
        let st = self.clone();
        let mut throws = 0;
        g.on_think = Some(Box::new(move |sim, key| {
            if let Some(g) = sim.gadget_index_by_key(key) {
                sim.gadgets[g].think_interval = 60;
            }
            st.throw(sim, idx, throwing, &area, &ai, &snap, throws);
            throws += 1;
        }));
        let kind = if throwing { "Throwing" } else { "Jumping" };
        g.on_kill = Some(Box::new(move |sim, _| {
            sim.log_new("character", idx as i32, format!("Yuegui ({kind}) removed"));
        }));
        sim.log_new("character", idx as i32, format!("Yuegui ({kind}) summoned"));
        let g = sim.add_gadget_indexed(g);
        if !throwing {
            let key = sim.gadgets[g].key;
            self.jumping.borrow_mut().push(key);
        }
    }

    fn throw(&self, sim: &mut Sim, idx: usize, throwing: bool, area: &AttackPattern, ai: &AttackInfo, snap: &Snapshot, n: i32) {
        let hp = sim.chars[sim.active].hp_ratio;
        // The random pick happens whether or not it is used.
        let target = match sim.random_enemy_within_area(area) {
            Some(e) if hp > 0.7 => sim.enemies[e].pos,
            _ => sim.player_pos,
        };
        let hit = pat_circle_on_pos(target, 2.0);
        let (st, ai, snapshot) = (self.clone(), ai.clone(), snap.clone());
        later(sim, idx, TRAVEL_DELAY - 1, move |sim| {
            let burst = sim.mod_active(idx, BURST_KEY);
            let ai = if burst { radish(sim, idx, true) } else { ai };
            let heal = radish_heal(sim, idx, burst, &snapshot.stats);
            st.heal(sim, idx, hit.clone(), heal, 1);
            let mut cbs = Vec::new();
            if throwing {
                cbs.push(on_enemy_cb(move |sim| {
                    if icd(sim, idx, PARTICLE_ICD_KEY, 90) {
                        let delay = sim.chars[idx].particle_delay;
                        sim.queue_particle("yaoyao", 1.0, Element::Dendro, delay);
                    }
                }));
            }
            cbs.extend(c2_cb(sim, idx));
            sim.queue_attack_with_snap(ai, snapshot, hit, 1, cbs);
        });
        if throwing && sim.chars[idx].cons >= 6 && (n == 2 || n == 5) {
            let mut mega = attack_info(idx, "Mega Radish", tag::NONE, Element::Dendro, 0.75);
            mega.can_be_defense_halted = true;
            mega.is_deployable = true;
            let heal = Heal { burst: false, c6: true, src: sim.char_max_hp(idx) * 0.075, bonus: sim.stat(idx, HEAL) };
            let area = pat_circle_on_pos(target, 4.0);
            self.clone().heal(sim, idx, area.clone(), heal, 20);
            sim.queue_attack_with_snap(mega, snap.clone(), area, 20, Vec::new());
        }
    }

    fn end_burst(&self, sim: &mut Sim, idx: usize) {
        sim.delete_mod(idx, BURST_KEY);
        for key in self.jumping.take() {
            if let Some(g) = sim.gadget_index_by_key(key) {
                sim.kill_gadget(g);
            }
        }
    }
}

impl CharacterKit for YaoyaoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let st = self.st.clone();
        sim.subscribe(EV_CHARACTER_SWAP, "yaoyao-exit", move |sim, _| {
            if sim.mod_active(idx, BURST_KEY) {
                st.end_burst(sim, idx);
            }
        });
        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hms = ATTACK_HITMARKS[nc];
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let ap = if nc == 0 {
                        sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 1.2, 3.0)
                    } else {
                        let r = if nc == 3 { 2.2 } else { 2.0 };
                        sim.pat_circle_fan_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), r, ATTACK_FAN[nc])
                    };
                    sim.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                sim.add_core_status("yuegui", 600 + YUEGUI_THROW_SPAWN);
                let st = self.st.clone();
                core_later(sim, SKILL_CD_START + YUEGUI_THROW_SPAWN, move |sim| st.yuegui(sim, idx, true));
                c4(sim, idx);
                sim.set_cd_with_delay(idx, Action::Skill, 900, SKILL_CD_START);
                let mut fr = init_abil_slice(52);
                fr[DASH] = 49;
                fr[JUMP] = 48;
                fr[SWAP] = 50;
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Moonjade Descent", tag::ELEMENTAL_BURST, Element::Dendro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURSTDMG[talent];
                ai.hitlag_halt_frames = 0.02 * 60.0;
                ai.hitlag_factor = 0.05;
                let ap = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai.clone(), ap, BURST_INITIAL_HITMARK, BURST_INITIAL_HITMARK, Vec::new());

                for delay in [104, 162, 221] {
                    let st = self.st.clone();
                    core_later(sim, delay, move |sim| st.yuegui(sim, idx, false));
                }
                let st = self.st.clone();
                core_later(sim, BURST_DUR, move |sim| st.end_burst(sim, idx));
                sim.add_status(idx, BURST_KEY, BURST_DUR, false);
                c4(sim, idx);
                if sim.chars[idx].ascension >= 1 {
                    self.st.clone().a1_ticker(sim, idx);
                }
                sim.set_cd(idx, Action::Burst, 1200);
                sim.consume_energy(idx, 7);
                let mut fr = init_abil_slice(63);
                fr[ATTACK] = 58;
                fr[SKILL] = 57;
                fr[DASH] = 58;
                fr[JUMP] = 57;
                fr[SWAP] = 56;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            Action::Charge => {
                let mult = T::NC[char_talent(sim, idx, 0)];
                let frames = abil_frames(55, [(ATTACK, 49), (SKILL, 49), (BURST, 50), (DASH, 24), (JUMP, 24), (SWAP, 49)]);
                Ok(spear_charge(sim, idx, mult, 0.0, 0.0, 24, frames, 24))
            }
            other => make_ability(other),
        }
    }
}
