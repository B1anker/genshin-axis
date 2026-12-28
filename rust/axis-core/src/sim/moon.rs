//! Moonsign, Hexerei and Verdant Dew: party-wide state of the Nod-Krai and Mondstadt teams.

use super::*;

impl Sim {
    pub fn get_moonsign_level(&self) -> i32 {
        self.chars.iter().map(|c| c.moonsign).sum()
    }
    pub fn get_hexerei_count(&self) -> i32 {
        self.chars.iter().filter(|c| c.is_hexerei).count() as i32
    }
    pub fn verdant_dew_tick(&mut self) {
        if self.verdant_dew >= 3 || self.verdant_dew_expiry_frame < self.f {
            return;
        }
        if self.verdant_dew_expiry_frame == self.f && self.debug {
            self.log_new("element", -1, "verdant dew generation stopped");
        }
        self.advance_verdant_dew(1);
    }
    fn advance_verdant_dew(&mut self, frames: i32) {
        const PERIOD: i32 = 146;
        self.partial_dew_count += frames;
        if self.partial_dew_count >= PERIOD {
            self.add_verdant_dew();
            self.partial_dew_count = if self.verdant_dew == 3 { 0 } else { self.partial_dew_count - PERIOD };
        }
    }
    pub fn on_lunar_bloom(&mut self) {
        // The first dew after an inactive interval takes ~140 frames, then 146.
        // Refreshing an active window or spending from the cap gives no head start.
        if self.verdant_dew_expiry_frame < self.f && self.verdant_dew < 3 {
            self.advance_verdant_dew(6);
        }
        self.verdant_dew_expiry_frame = self.f + 149;
    }
    pub fn dew(&self) -> i32 {
        self.verdant_dew + self.moonridge_dew
    }
    pub fn set_verdant_dew(&mut self, amt: i32) {
        self.verdant_dew = amt.clamp(0, 3);
    }
    pub fn add_verdant_dew(&mut self) {
        if self.verdant_dew >= 3 {
            return;
        }
        self.verdant_dew += 1;
        if self.debug {
            let v = self.verdant_dew;
            let eidx = self.log_new("element", -1, format!("verdant dew gained: {v}"));
            self.log_w(eidx, "max", 3);
        }
    }
    pub fn add_moonridge_dew(&mut self) {
        if self.moonridge_dew >= 3 {
            return;
        }
        self.moonridge_dew += 1;
        if self.debug {
            let v = self.moonridge_dew;
            let eidx = self.log_new("element", -1, format!("moonridge dew gained: {v}"));
            self.log_w(eidx, "max", 3);
        }
    }
    pub fn consume_dew(&mut self, amt: i32) -> i32 {
        let mut consumed = 0;
        if self.verdant_dew > 0 {
            let c = amt.min(self.verdant_dew);
            self.verdant_dew -= c;
            consumed += c;
            if self.debug {
                let v = self.verdant_dew;
                let eidx = self.log_new("element", -1, format!("{c} verdant dew consumed: {v}"));
                self.log_w(eidx, "max", 3);
            }
        }
        if consumed == amt {
            return consumed;
        }
        if self.moonridge_dew > 0 {
            let c = (amt - consumed).min(self.moonridge_dew);
            self.moonridge_dew -= c;
            consumed += c;
            if self.debug {
                let v = self.moonridge_dew;
                let eidx = self.log_new("element", -1, format!("{c} moonridge dew consumed: {v}"));
                self.log_w(eidx, "max", 3);
            }
        }
        consumed
    }
}
