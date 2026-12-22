//! 2D hitbox geometry ported from pkg/core/info.

use std::f64::consts::PI;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

impl Default for Point {
    fn default() -> Self {
        Point::zero()
    }
}

impl Point {
    pub fn new(x: f64, y: f64) -> Self {
        Point { x, y }
    }
    pub fn zero() -> Self {
        Point { x: 0.0, y: 0.0 }
    }
    pub fn add(self, o: Point) -> Point {
        Point { x: self.x + o.x, y: self.y + o.y }
    }
    pub fn sub(self, o: Point) -> Point {
        Point { x: self.x - o.x, y: self.y - o.y }
    }
    pub fn mul(self, o: Point) -> Point {
        Point { x: self.x * o.x, y: self.y * o.y }
    }
    pub fn perp(self) -> Point {
        Point { x: -self.y, y: self.x }
    }
    pub fn mag_sq(self) -> f64 {
        self.x * self.x + self.y * self.y
    }
    pub fn magnitude(self) -> f64 {
        self.mag_sq().sqrt()
    }
    pub fn distance(self, o: Point) -> f64 {
        self.sub(o).magnitude()
    }
    pub fn dot(self, o: Point) -> f64 {
        self.x * o.x + self.y * o.y
    }
    pub fn cross(self, o: Point) -> f64 {
        self.x * o.y - self.y * o.x
    }
    pub fn normalize(self) -> Point {
        let d = self.magnitude();
        Point { x: self.x / d, y: self.y / d }
    }
    pub fn rotate(self, dir: Point) -> Point {
        if dir == default_direction() {
            return self;
        }
        Point { x: self.x * dir.y + self.y * dir.x, y: -self.x * dir.x + self.y * dir.y }
    }
}

pub fn default_direction() -> Point {
    Point { x: 0.0, y: 1.0 }
}

pub fn degrees_to_direction(angle: f64) -> Point {
    let r = angle * PI / 180.0;
    Point { x: r.sin(), y: r.cos() }
}

pub fn calc_offset_point(pos: Point, offset: Point, dir: Point) -> Point {
    if dir == default_direction() {
        return pos.add(offset);
    }
    pos.add(offset.rotate(dir))
}

pub fn calc_direction(src: Point, trg: Point) -> Point {
    if trg == src {
        return default_direction();
    }
    trg.sub(src).normalize()
}

fn fan_angle_area_check(attack_center: Point, trg: Point, facing: Point, fan_angle: f64) -> bool {
    let target_dir = calc_direction(attack_center, trg);
    let mut dot = facing.dot(target_dir);
    if dot > 1.0 {
        dot = 1.0;
    }
    if dot < -1.0 {
        dot = -1.0;
    }
    let angle = dot.acos() * 180.0 / PI;
    angle >= -fan_angle / 2.0 && angle <= fan_angle / 2.0
}

#[derive(Clone, Debug)]
pub struct Circle {
    pub center: Point,
    pub r: f64,
    pub dir: Point,
    pub fan_angle: f64,
    pub segments: Option<[Point; 2]>,
    pub aabb: [Point; 2],
}

impl Circle {
    pub fn new(center: Point, r: f64, dir: Point, fan_angle: f64) -> Self {
        let segments = if fan_angle > 0.0 && fan_angle < 360.0 {
            let start = Point { x: 0.0, y: r }.rotate(dir);
            let left = start.rotate(degrees_to_direction(-fan_angle / 2.0)).add(center);
            let right = start.rotate(degrees_to_direction(fan_angle / 2.0)).add(center);
            Some([left, right])
        } else {
            None
        };
        Circle {
            center,
            r,
            dir,
            fan_angle,
            segments,
            aabb: [
                Point { x: center.x - r, y: center.y - r },
                Point { x: center.x + r, y: center.y + r },
            ],
        }
    }
    pub fn point_in_shape(&self, p: Point) -> bool {
        let range = self.center.sub(p).mag_sq() <= self.r * self.r;
        if self.segments.is_none() {
            return range;
        }
        range && fan_angle_area_check(self.center, p, self.dir, self.fan_angle)
    }
    /// Receiver (`self`) is a target hurtbox (no fan); `c2` is the attack shape.
    pub fn intersect_circle(&self, c2: &Circle) -> bool {
        let radius_sum = self.r + c2.r;
        if self.center.sub(c2.center).mag_sq() > radius_sum * radius_sum {
            return false;
        }
        let segs = match &c2.segments {
            None => return true,
            Some(s) => s,
        };
        let o = self.center;
        let p = c2.center;
        let op = p.sub(o);
        let op_dist = o.distance(p);
        for &q in segs.iter() {
            let qp = p.sub(q);
            let pq = q.sub(p);
            let oq = q.sub(o);
            let oq_dist = o.distance(q);
            let mut min_dist = op_dist.min(oq_dist);
            if op.dot(qp) > 0.0 && oq.dot(pq) > 0.0 {
                min_dist = op.cross(oq).abs() / c2.r;
            }
            if min_dist <= self.r {
                return true;
            }
        }
        fan_angle_area_check(c2.center, self.center, c2.dir, c2.fan_angle)
    }
}

#[derive(Clone, Debug)]
pub struct Rectangle {
    pub center: Point,
    pub spawn: Point,
    pub w: f64,
    pub h: f64,
    pub dir: Point,
    pub corners: [Point; 4],
    pub aabb: [Point; 2],
}

impl Rectangle {
    pub fn new(spawn: Point, w: f64, h: f64, dir: Point) -> Self {
        let top_left = Point { x: -w / 2.0, y: h };
        let top_right = Point { x: w / 2.0, y: h };
        let bottom_right = Point { x: w / 2.0, y: 0.0 };
        let bottom_left = Point { x: -w / 2.0, y: 0.0 };
        let corners = [top_left, top_right, bottom_right, bottom_left]
            .map(|c| c.rotate(dir).add(spawn));
        let center = Point { x: 0.0, y: h / 2.0 }.rotate(dir).add(spawn);
        let mut min_x = corners[3].x;
        let mut min_y = corners[3].y;
        let mut max_x = corners[1].x;
        let mut max_y = corners[1].y;
        for c in corners.iter() {
            if min_x > c.x {
                min_x = c.x;
            }
            if min_y > c.y {
                min_y = c.y;
            }
            if max_x < c.x {
                max_x = c.x;
            }
            if max_y < c.y {
                max_y = c.y;
            }
        }
        Rectangle {
            center,
            spawn,
            w,
            h,
            dir,
            corners,
            aabb: [Point { x: min_x, y: min_y }, Point { x: max_x, y: max_y }],
        }
    }
    pub fn point_in_shape(&self, p: Point) -> bool {
        let relative = p.sub(self.center);
        let dir = self.dir.mul(Point { x: -1.0, y: 1.0 });
        let local = relative.rotate(dir);
        local.x >= -self.w / 2.0
            && local.x <= self.w / 2.0
            && local.y >= -self.h / 2.0
            && local.y <= self.h / 2.0
    }
    pub fn intersect_circle(&self, c: &Circle) -> bool {
        let a_min = self.aabb[0];
        let a_max = self.aabb[1];
        let b_min = c.aabb[0];
        let b_max = c.aabb[1];
        if !(a_min.x <= b_max.x && a_max.x >= b_min.x && a_min.y <= b_max.y && a_max.y >= b_min.y) {
            return false;
        }
        let relative = c.center.sub(self.center);
        let dir = self.dir.mul(Point { x: -1.0, y: 1.0 });
        let mut local = relative.rotate(dir);
        local.x = local.x.abs();
        local.y = local.y.abs();
        let top_right = Point { x: self.w / 2.0, y: self.h / 2.0 };
        if local.x > c.r + top_right.x || local.y > c.r + top_right.y {
            return false;
        }
        if local.x <= top_right.x || local.y <= top_right.y {
            return true;
        }
        local.sub(top_right).mag_sq() <= c.r * c.r
    }
}

#[derive(Clone, Debug)]
pub enum Shape {
    Circle(Circle),
    Rectangle(Rectangle),
    SingleTarget(i32),
}

impl Shape {
    pub fn point_in_shape(&self, p: Point) -> bool {
        match self {
            Shape::Circle(c) => c.point_in_shape(p),
            Shape::Rectangle(r) => r.point_in_shape(p),
            Shape::SingleTarget(_) => true,
        }
    }
}

#[derive(Clone, Debug)]
pub struct AttackPattern {
    pub shape: Shape,
    pub skip_player: bool,
    pub skip_enemy: bool,
    pub skip_gadget: bool,
    pub ignored_keys: Vec<i32>,
}

impl AttackPattern {
    pub fn circle(src_pos: Point, src_dir: Point, center_pos: Point, center_dir: Point, offset: Option<Point>, r: f64, fan_angle: f64) -> Self {
        let (mut c, mut dir) = (center_pos, center_dir);
        if let Some(off) = offset {
            if off.x != 0.0 || off.y != 0.0 {
                c = calc_offset_point(center_pos, off, dir);
            }
        }
        let _ = (src_pos, src_dir);
        // caller computes direction explicitly through helpers below
        let _ = &mut dir;
        AttackPattern {
            shape: Shape::Circle(Circle::new(c, r, dir, fan_angle)),
            skip_player: true,
            skip_enemy: false,
            skip_gadget: false,
            ignored_keys: Vec::new(),
        }
    }
    pub fn new_circle(center: Point, r: f64, dir: Point, fan_angle: f64) -> Self {
        AttackPattern {
            shape: Shape::Circle(Circle::new(center, r, dir, fan_angle)),
            skip_player: true,
            skip_enemy: false,
            skip_gadget: false,
            ignored_keys: Vec::new(),
        }
    }
    pub fn new_box(spawn: Point, w: f64, h: f64, dir: Point) -> Self {
        AttackPattern {
            shape: Shape::Rectangle(Rectangle::new(spawn, w, h, dir)),
            skip_player: true,
            skip_enemy: false,
            skip_gadget: false,
            ignored_keys: Vec::new(),
        }
    }
    pub fn single_target(key: i32) -> Self {
        AttackPattern {
            shape: Shape::SingleTarget(key),
            skip_player: true,
            skip_enemy: false,
            skip_gadget: false,
            ignored_keys: Vec::new(),
        }
    }
    pub fn target_in_shape(&self, pos: Point, r: f64) -> bool {
        self.hits_circle(pos, r)
    }
    pub fn hits_circle(&self, pos: Point, r: f64) -> bool {
        let c = Circle::new(pos, r, default_direction(), 360.0);
        match &self.shape {
            Shape::Circle(s) => s.intersect_circle(&c),
            Shape::Rectangle(s) => s.intersect_circle(&c),
            Shape::SingleTarget(_) => true,
        }
    }
}
