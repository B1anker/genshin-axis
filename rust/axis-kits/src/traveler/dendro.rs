use super::*;
use axis_data::talents::travelerdendro as t;

const BURST_KEY: &str = "travelerdendro-q";
const A1: &str = "dmc-a1";
const C6: &str = "dmc-c6";
const LEA_LOTUS: i32 = 3;

/// State of the current Lea Lotus Lamp that the passives read.
struct Lamp {
    pos: Cell<Point>,
    radius: Cell<f64>,
    /// Overflowing Lotuslight.
    stacks: Cell<i32>,
    transfig: Cell<Option<Element>>,
}
pub struct Kit {
    lamp: Rc<Lamp>,
    /// C1 gives energy once per cast.
    c1: Var<bool>,
}
impl Default for Kit {
    fn default() -> Self {
        let lamp = Lamp {
            pos: Cell::new(Point::new(0.0, 0.0)),
            radius: Cell::new(0.0),
            stacks: Cell::new(0),
            transfig: Cell::new(None),
        };
        Kit { lamp: Rc::new(lamp), c1: var(false) }
    }
}
impl Lamp {
    fn covers_player(&self, s: &Sim) -> bool {
        s.core_status_active(BURST_KEY) && s.player_in_shape(&pat_circle_on_pos(self.pos.get(), self.radius.get()))
    }
}

/// One planted lamp.
struct Lotus {
    i: usize,
    lamp: Rc<Lamp>,
    pos: Point,
    hitbox: Cell<f64>,
    atk: RefCell<(AttackInfo, Snapshot)>,
}
impl Lotus {
    fn attack(&self, s: &mut Sim, delay: i32) {
        let area = pat_circle_on_pos(self.pos, self.lamp.radius.get());
        if let Some(e) = s.random_enemy_within_area(&area) {
            let (ai, snap) = self.atk.borrow().clone();
            let ap = s.pat_circle_on_enemy(e, self.hitbox.get());
            s.queue_attack_with_snap(ai, snap, ap, delay, Vec::new());
        }
    }
    /// A reaction with `ele` changes the lamp's last act and uses it up.
    fn transfigure(self: &Rc<Self>, s: &mut Sim, g: usize, ele: Element) {
        let left = s.gadgets[g].duration;
        let mut burst_of = |step: usize| {
            for delay in (15..=left).step_by(step) {
                self.attack(s, delay);
            }
        };
        match ele {
            Element::Electro => burst_of(54),
            Element::Hydro => {
                self.lamp.radius.set(12.0);
                self.hitbox.set(4.0);
                burst_of(90);
            }
            _ => {
                let mult = t::BURSTEXPLODE[char_talent(s, self.i, 2)];
                let ai = &mut self.atk.borrow_mut().0;
                ai.abil = "Lea Lotus Lamp (Explosion)".into();
                ai.durability = 50.0;
                ai.icd_tag = icd_tag::NONE;
                ai.mult = mult;
                let lotus = self.clone();
                core_later(s, 60, move |s| {
                    let (ai, snap) = lotus.atk.borrow().clone();
                    s.queue_attack_with_snap(ai, snap, pat_circle_on_pos(lotus.pos, 6.5), 0, Vec::new());
                    s.delete_core_status(BURST_KEY);
                });
            }
        }
        self.lamp.transfig.set(Some(ele));
        if s.chars[self.i].cons >= 4 {
            self.lamp.stacks.set((self.lamp.stacks.get() + 5).min(10));
        }
        s.kill_gadget(g);
    }
}

fn plant(s: &mut Sim, i: usize, lamp: Rc<Lamp>) {
    let cons = s.chars[i].cons;
    let pos = calc_offset_point(s.player_pos, Point::new(0.0, 1.0), s.player_dir);
    let duration = if cons >= 2 { 900 } else { 720 };
    s.add_core_status(BURST_KEY, duration);
    lamp.pos.set(pos);
    lamp.radius.set(8.0);
    lamp.stacks.set(0);
    lamp.transfig.set(None);
    let mut ai = attack_info(i, "Lea Lotus Lamp", tag::ELEMENTAL_BURST, Element::Dendro, t::BURSTTICK[char_talent(s, i, 2)]);
    let snap = snap_for(s, i, &mut ai);
    let lotus = Rc::new(Lotus { i, lamp: lamp.clone(), pos, hitbox: Cell::new(2.0), atk: RefCell::new((ai, snap)) });

    let key = var(0);
    let (first, first_key) = (lotus.clone(), key.clone());
    core_later(s, 37, move |s| {
        let Some(g) = s.gadget_index_by_key(first_key.get()).filter(|&g| s.gadgets[g].alive) else { return };
        first.attack(s, 0);
        s.gadgets[g].on_think = Some(Box::new(move |s, _| first.attack(s, 0)));
        s.gadgets[g].think_interval = 90;
    });
    if s.chars[i].ascension >= 1 {
        for delay in (0..=duration).step_by(60) {
            let lamp = lamp.clone();
            core_later(s, delay, move |s| {
                if s.core_status_active(BURST_KEY) && lamp.stacks.get() < 10 {
                    lamp.stacks.set(lamp.stacks.get() + 1);
                }
            });
        }
        for delay in (0..=duration).step_by(18) {
            let lamp = lamp.clone();
            core_later(s, delay, move |s| {
                if lamp.covers_player(s) {
                    stat(s, s.active, A1, 60, &[(EM, 6.0 * lamp.stacks.get() as f64)]);
                }
            });
        }
    }
    if cons >= 6 {
        for delay in (0..=duration).step_by(18) {
            let lamp = lamp.clone();
            core_later(s, delay, move |s| {
                if lamp.covers_player(s) {
                    let mut st = sv(&[(DENDRO_P, 0.12)]);
                    match lamp.transfig.get() {
                        Some(Element::Hydro) => st[HYDRO_P] = 0.12,
                        Some(Element::Electro) => st[ELECTRO_P] = 0.12,
                        Some(Element::Pyro) => st[PYRO_P] = 0.12,
                        _ => {}
                    }
                    stat_v(s, s.active, C6, 60, st);
                }
            });
        }
    }

    let mut g = Gadget::new(pos, 1.0, LEA_LOTUS);
    g.owner = i;
    g.kind = 3;
    g.src = s.f;
    g.duration = duration;
    g.on_hit = Some(Rc::new(RefCell::new(move |s: &mut Sim, g: usize, ae: &mut AttackEvent| {
        let label = serde_json::json!(s.gadgets[g].key);
        let mut ele = None;
        s.gadget_apply_element_with(g, ae, label, |s, p, ae| ele = s.react_lea_lotus(p, ae));
        if let Some(ele) = ele {
            lotus.transfigure(s, g, ele);
        }
    })));
    let g = s.add_gadget_indexed(g);
    key.set(s.gadgets[g].key);
    let p = s.gadget_reactable(g);
    s.set_aura_durability(p, mod_key::DENDRO, 10.0, 0);
}

impl CharacterKit for Kit {
    as_any!();
    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        let (asc, cons) = (s.chars[i].ascension, s.chars[i].cons);
        if asc >= 1 {
            on_swap(s, "dmc-a1-remove", |s, prev, _| s.delete_mod(prev, A1));
        }
        if asc >= 4 {
            atk_fn(s, i, "dmc-a4", -1, move |s, ai, _| {
                let per = match ai.attack_tag {
                    tag::ELEMENTAL_ART => 0.0015,
                    tag::ELEMENTAL_BURST => 0.001,
                    _ => return None,
                };
                Some(sv(&[(DMG_P, s.stat(i, EM) * per)]))
            });
        }
        if cons >= 6 {
            on_swap(s, "dmc-c6-remove", |s, prev, _| s.delete_mod(prev, C6));
        }
        Ok(())
    }
    fn action(&mut self, s: &mut Sim, i: usize, a: Action, _: &Params) -> Acted {
        Ok(match a {
            Action::Attack => attack(s, i, |_, _| {}, Vec::new()),
            Action::Charge => charge(s, i, |_, _, _| {}, Vec::new()),
            Action::Skill => {
                const FRAMES: [[i32; FRAMES_LEN]; 2] = [
                    abil_frames(37, [(DASH, 29), (JUMP, 29), (SWAP, 36)]),
                    abil_frames(37, [(DASH, 28), (JUMP, 28), (SWAP, 35)]),
                ];
                let mut ai = attack_info(i, "Razorgrass Blade", tag::ELEMENTAL_ART, Element::Dendro, t::SKILL[char_talent(s, i, 1)]);
                ai.icd_tag = icd_tag::NONE;
                let mut cbs = Vec::new();
                if s.chars[i].cons >= 1 {
                    self.c1.set(true);
                    let c1 = self.c1.clone();
                    cbs.push(on_enemy_cb(move |s| {
                        if c1.replace(false) {
                            s.add_energy(i, "dmc-c1", 3.5);
                        }
                    }));
                }
                cbs.push(on_enemy_cb(move |s| {
                    if icd(s, i, "travelerdendro-particle-icd", 18) {
                        let n = roll(s, 0.5, 2.0);
                        particle(s, i, n, Element::Dendro);
                    }
                }));
                let ap = s.pat_circle_fan_on_player(Some(Point::new(0.0, -0.3)), 6.5, 130.0);
                s.queue_attack(ai, ap, 28, 28, cbs);
                s.set_cd_with_delay(i, Action::Skill, 480, 25);
                let f = FRAMES[gender(s, i)];
                ActionInfo::abil(f, f[DASH], AnimState::Skill)
            }
            Action::Burst => {
                s.set_cd(i, Action::Burst, 1200);
                s.consume_energy(i, 2);
                let lamp = self.lamp.clone();
                core_later(s, 54, move |s| plant(s, i, lamp));
                ActionInfo::abil(abil_frames(58, [(SWAP, 57)]), 57, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
