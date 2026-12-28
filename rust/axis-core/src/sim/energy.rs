//! Energy and elemental particles.

use super::*;

impl Sim {
    pub fn add_energy(&mut self, idx: usize, src: &str, e: f64) {
        let pre = self.chars[idx].energy;
        let mut post = pre + e;
        if post > self.chars[idx].energy_max {
            post = self.chars[idx].energy_max;
        }
        if post < 0.0 {
            post = 0.0;
        }
        self.chars[idx].energy = post;
        self.emit(Event::EnergyChange { char_idx: idx, pre, amount: e, src: src.to_string(), is_particle: false });
        if self.debug {
            let max = self.chars[idx].energy_max;
            let eidx = self.log_new("energy", idx as i32, "adding energy");
            self.log_w(eidx, "rec'd", e);
            self.log_w(eidx, "pre_recovery", pre);
            self.log_w(eidx, "post_recovery", post);
            self.log_w(eidx, "source", src.to_string());
            self.log_w(eidx, "max_energy", max);
        }
    }
    pub fn consume_energy_partial(&mut self, idx: usize, delay: i32, amount: f64) {
        let fnow = self.f;
        let run = move |sim: &mut Sim| {
            let pre = sim.chars[idx].energy;
            let post = (pre - amount).max(0.0);
            sim.chars[idx].energy = post;
            sim.emit(Event::EnergyBurst { char_idx: idx, pre, amount });
            if sim.debug {
                let key = sim.chars[idx].key.clone();
                let max = sim.chars[idx].energy_max;
                let eidx = sim.log_new("energy", idx as i32, "draining energy");
                sim.log_w(eidx, "pre_drain", pre);
                sim.log_w(eidx, "post_drain", post);
                sim.log_w(eidx, "source", format!("{key}-burst-energy-drain"));
                sim.log_w(eidx, "max_energy", max);
            }
        };
        if delay == 0 {
            run(self);
        } else {
            self.tasks.add(Box::new(run), delay, fnow);
        }
    }
    pub fn consume_energy(&mut self, idx: usize, delay: i32) {
        let max = self.chars[idx].energy_max;
        self.consume_energy_partial(idx, delay, max);
    }
    pub fn track_particle(&mut self, num: f64, ele: Element, delay: i32) {
        if delay <= 0 || num <= 0.0 {
            return;
        }
        let now = self.f;
        self.particle_flights.retain(|f| f.0 > now);
        self.particle_flights.push((now + delay, num, ele));
    }
    pub fn particle_forecast(&self, idx: usize, field: &str) -> f64 {
        let mut amount = 0.0;
        let mut earliest = 0i32;
        let mut share = 1.0;
        if field == "incomingoff" {
            share -= 0.1 * self.chars.len() as f64;
        }
        let mut er = 0.0;
        for &(due, count, ele) in &self.particle_flights {
            let left = due - self.f;
            if left <= 0 || left > 120 {
                continue;
            }
            if field == "arrival" {
                if earliest == 0 || left < earliest {
                    earliest = left;
                }
                continue;
            }
            if self.chars[idx].energy_max <= 0.0 {
                return 0.0;
            }
            if er == 0.0 {
                er = self.stat(idx, ER);
            }
            let base = if ele == self.chars[idx].element {
                3.0
            } else if ele == Element::NoElement {
                2.0
            } else {
                1.0
            };
            amount += base * share * er * count;
        }
        if field == "arrival" {
            earliest as f64
        } else {
            amount
        }
    }
    pub fn queue_particle(&mut self, src: &str, num: f64, ele: Element, delay: i32) {
        if self.debug {
            let eidx = self.log_new("energy", -1, "particle queued");
            self.log_w(eidx, "source", src.to_string());
            self.log_w(eidx, "count", num);
            self.log_w(eidx, "ele", ele.name());
            self.log_w(eidx, "delay", delay);
        }
        let produced = self.f;
        if delay == 0 {
            self.distribute_particle_at(src, num, ele, produced, false);
            return;
        }
        if delay < 0 {
            return;
        }
        self.track_particle(num, ele, delay);
        let src = src.to_string();
        let fnow = self.f;
        self.tasks.add(
            Box::new(move |sim: &mut Sim| {
                sim.distribute_particle_at(&src, num, ele, produced, true);
            }),
            delay,
            fnow,
        );
    }
    pub fn distribute_particle(&mut self, src: &str, num: f64, ele: Element) {
        let produced = self.f;
        self.distribute_particle_at(src, num, ele, produced, false);
    }
    fn distribute_particle_at(&mut self, src: &str, num: f64, ele: Element, produced: i32, queued: bool) {
        let party = self.chars.len() as f64;
        let active = self.active;
        for i in 0..self.chars.len() {
            let mut base = 1.0;
            if ele == self.chars[i].element {
                base = 3.0;
            } else if ele == Element::NoElement {
                base = 2.0;
            }
            let mut r = 1.0;
            if i != active {
                r = 1.0 - 0.1 * party;
            }
            let er = self.stat(i, ER);
            let amt = base * r * er * num;
            let pre = self.chars[i].energy;
            let mut post = pre + amt;
            if post > self.chars[i].energy_max {
                post = self.chars[i].energy_max;
            }
            self.chars[i].energy = post;
            self.emit(Event::EnergyChange { char_idx: i, pre, amount: amt, src: src.to_string(), is_particle: true });
            if self.debug {
                let max = self.chars[i].energy_max;
                let eidx = self.log_new("energy", i as i32, "particle");
                self.log_w(eidx, "source", src.to_string());
                self.log_w(eidx, "count", num);
                self.log_w(eidx, "ele", ele.name());
                self.log_w(eidx, "ER", er);
                self.log_w(eidx, "is_active", i == active);
                self.log_w(eidx, "party_count", party as i64);
                self.log_w(eidx, "pre_recovery", pre);
                self.log_w(eidx, "amt", amt);
                self.log_w(eidx, "post_recovery", post);
                self.log_w(eidx, "max_energy", max);
                self.log_w(eidx, "produced", produced);
                let _ = queued;
            }
        }
        self.emit(Event::ParticleReceived { element: ele, num });
    }
}
