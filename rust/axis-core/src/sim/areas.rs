//! Attack areas around the player and the enemies.

use super::*;

impl Sim {
    /// Matches Go `Target.IsWithinArea(a)`: tests `a.Shape.PointInShape(pos)`.
    pub fn point_in_area(&self, pos: Point, p: &AttackPattern) -> bool {
        match &p.shape {
            Shape::Circle(c) => c.point_in_shape(pos),
            Shape::Rectangle(r) => r.point_in_shape(pos),
            Shape::SingleTarget(_) => false,
        }
    }
    /// Go `Player().AttackWillLand`: the player's own radius counts.
    pub fn player_hit_by(&self, p: &AttackPattern) -> bool {
        let player = Circle::new(self.player_pos, self.player_radius, self.player_dir, 360.0);
        match &p.shape {
            Shape::Circle(c) => player.intersect_circle(c),
            Shape::Rectangle(r) => r.intersect_circle(&player),
            Shape::SingleTarget(_) => false,
        }
    }
    pub fn player_in_shape(&self, p: &AttackPattern) -> bool {
        match &p.shape {
            Shape::Circle(c) => c.point_in_shape(self.player_pos),
            Shape::Rectangle(r) => r.point_in_shape(self.player_pos),
            Shape::SingleTarget(_) => true,
        }
    }
    // pattern helpers mirroring combat.New*Hit
    pub fn pat_circle_on_player(&self, offset: Option<Point>, r: f64) -> AttackPattern {
        let dir = self.player_dir;
        let center = match offset {
            Some(off) if off.x != 0.0 || off.y != 0.0 => calc_offset_point(self.player_pos, off, dir),
            _ => self.player_pos,
        };
        AttackPattern::new_circle(center, r, dir, 360.0)
    }
    pub fn pat_circle_fan_on_player(&self, offset: Option<Point>, r: f64, fan: f64) -> AttackPattern {
        let dir = self.player_dir;
        let center = match offset {
            Some(off) if off.x != 0.0 || off.y != 0.0 => calc_offset_point(self.player_pos, off, dir),
            _ => self.player_pos,
        };
        AttackPattern::new_circle(center, r, dir, fan)
    }
    pub fn pat_box_on_player(&self, offset: Option<Point>, w: f64, h: f64) -> AttackPattern {
        let dir = self.player_dir;
        let spawn = match offset {
            Some(off) if off.x != 0.0 || off.y != 0.0 => calc_offset_point(self.player_pos, off, dir),
            _ => self.player_pos,
        };
        AttackPattern::new_box(spawn, w, h, dir)
    }
    pub fn pat_circle_on_enemy(&self, enemy_idx: usize, r: f64) -> AttackPattern {
        let e = &self.enemies[enemy_idx];
        AttackPattern::new_circle(e.pos, r, default_direction(), 360.0)
    }
    pub fn pat_circle_player_to_primary(&self, r: f64) -> AttackPattern {
        let ei = self.primary_enemy_idx();
        let e = &self.enemies[ei];
        let dir = calc_direction(self.player_pos, e.pos);
        AttackPattern::new_circle(e.pos, r, dir, 360.0)
    }
    /// The same, `offset` being relative to the player-to-target direction.
    pub fn pat_circle_player_to_primary_offset(&self, offset: Option<Point>, r: f64) -> AttackPattern {
        let e = &self.enemies[self.primary_enemy_idx()];
        let dir = calc_direction(self.player_pos, e.pos);
        let center = offset.map_or(e.pos, |off| calc_offset_point(e.pos, off, dir));
        AttackPattern::new_circle(center, r, dir, 360.0)
    }
    pub fn pat_circle_on_primary(&self, r: f64) -> AttackPattern {
        self.pat_circle_on_enemy(self.primary_enemy_idx(), r)
    }
}
