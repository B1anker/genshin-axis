//! Healing, HP loss and Bond of Life.

use super::*;

/// One party heal emits an event per member, all sharing the initial HP check.
#[derive(Clone, Copy)]
pub struct PartyHeal {
    was_full: bool,
}

#[derive(Clone)]
pub struct Drain<'a> {
    pub target: usize,
    pub ability: &'a str,
    pub amount: f64,
    pub external: bool,
}

impl Sim {
    pub fn begin_party_heal(&self) -> PartyHeal {
        PartyHeal { was_full: self.chars.iter().all(|c| c.hp_ratio >= 1.0) }
    }
    pub fn heal_all(&mut self, caller: usize, msg: &str, src: f64, bonus: f64) {
        let party = self.begin_party_heal();
        for i in 0..self.chars.len() {
            self.heal_party_member(party, caller, i, msg, src, bonus);
        }
    }
    pub fn current_hp(&self, idx: usize) -> f64 {
        self.chars[idx].hp_ratio * self.char_max_hp(idx)
    }
    pub fn char_max_hp(&self, idx: usize) -> f64 {
        let c = &self.chars[idx];
        let mut base_hp = c.base_stats[BASE_HP];
        let mut hpp = c.base_stats[HPP];
        let mut hp = c.base_stats[HP];
        for m in &c.mods {
            if let ModKind::Stat { affected, amount, .. } = &m.kind {
                if *affected != NO_STAT
                    && *affected != BASE_HP
                    && *affected != HPP
                    && *affected != HP
                {
                    continue;
                }
                if m.active(self.f) {
                    if let Some(st) = amount(self, idx) {
                        base_hp += st[BASE_HP];
                        hpp += st[HPP];
                        hp += st[HP];
                    }
                }
            }
        }
        crate::combat::fma_f64(base_hp, 1.0 + hpp, hp)
    }
    pub fn heal(&mut self, caller: usize, target: usize, message: &str, src: f64, bonus: f64) {
        self.heal_impl(caller, target, None, message, src, bonus);
    }
    pub fn heal_party_member(&mut self, party: PartyHeal, caller: usize, target: usize, message: &str, src: f64, bonus: f64) {
        self.heal_impl(caller, target, Some(party), message, src, bonus);
    }
    fn heal_impl(&mut self, caller: usize, target: usize, party: Option<PartyHeal>, message: &str, src: f64, bonus: f64) {
        let requested_target = party.is_none().then_some(target);
        let party_was_full = party.unwrap_or_else(|| self.begin_party_heal()).was_full;
        let max_hp = self.char_max_hp(target);
        let heal_bonus = self.heal_bonus(target);
        let b = 1.0 + heal_bonus + bonus;
        let heal_amt = src * b;
        if !self.chars[target].kit.as_ref().map(|k| k.can_receive_heal(target, caller, message)).unwrap_or(true) {
            self.emit(Event::Heal { caller, target, requested_target, party_was_full, message: message.to_string(), amount: 0.0, overheal: 0.0, before_debt: heal_amt });
            return;
        }
        let mut kit = self.chars[target].kit.take();
        let intercepted = kit.as_mut().map(|k| k.intercept_heal(self, target, caller, message, heal_amt)).unwrap_or(false);
        self.chars[target].kit = kit;
        if intercepted {
            self.emit(Event::Heal { caller, target, requested_target, party_was_full, message: message.to_string(), amount: 0.0, overheal: 0.0, before_debt: heal_amt });
            return;
        }
        let debt = self.chars[target].hp_debt;
        let mut heal = heal_amt - debt;
        if heal < 0.0 {
            heal = 0.0;
        }
        if heal_amt != 0.0 {
            self.modify_hp_debt(target, -heal_amt);
        }
        let new_hp = crate::combat::fma_f64(self.chars[target].hp_ratio, max_hp, heal);
        let overheal = (self.current_hp(target) + heal - max_hp).max(0.0);
        let ratio = (new_hp / max_hp).clamp(0.0, 1.0);
        let prev_ratio = self.chars[target].hp_ratio;
        self.chars[target].hp_ratio = ratio;
        if self.debug {
            let i = self.log_new("heal", target as i32, message);
            self.log_w(i, "previous_hp_ratio", prev_ratio);
            self.log_w(i, "previous_hp", prev_ratio * max_hp);
            self.log_w(i, "previous_hp_debt", debt);
            self.log_w(i, "base amount", src);
            self.log_w(i, "bonus", b);
            self.log_w(i, "final amount", heal_amt);
            self.log_w(i, "received amount", heal);
            self.log_w(i, "overheal", overheal);
            self.log_w(i, "current_hp_ratio", ratio);
            self.log_w(i, "current_hp", ratio * max_hp);
            self.log_w(i, "current_hp_debt", self.chars[target].hp_debt);
            self.log_w(i, "max_hp", max_hp);
        }
        self.emit(Event::Heal { caller, target, requested_target, party_was_full, message: message.to_string(), amount: heal, overheal, before_debt: heal_amt });
    }
    /// HP a character spends or loses to its own kit.
    pub fn drain_hp(&mut self, target: usize, ability: &str, amount: f64) {
        self.drain_hp_from(target, ability, amount, false);
    }
    pub fn drain_hp_from(&mut self, target: usize, ability: &str, amount: f64, external: bool) {
        let mut drain = Drain { target, ability, amount, external };
        for f in self.pre_drain.clone() {
            f(self, &mut drain);
        }
        let amount = drain.amount;
        let max_hp = self.char_max_hp(target);
        let prev_ratio = self.chars[target].hp_ratio;
        let new_hp = crate::combat::fma_f64(prev_ratio, max_hp, -amount);
        let ratio = (new_hp / max_hp).clamp(0.0, 1.0);
        self.chars[target].hp_ratio = ratio;
        if self.debug {
            let i = self.log_new("hurt", target as i32, ability);
            self.log_w(i, "previous_hp_ratio", prev_ratio);
            self.log_w(i, "previous_hp", prev_ratio * max_hp);
            self.log_w(i, "amount", amount);
            self.log_w(i, "current_hp_ratio", ratio);
            self.log_w(i, "current_hp", ratio * max_hp);
            self.log_w(i, "max_hp", max_hp);
        }
        self.emit(Event::HpDrain { target, ability: ability.to_owned(), amount, external });
    }
    pub fn modify_hp_debt(&mut self, target: usize, amount: f64) {
        if amount == 0.0 { return; }
        let previous = self.chars[target].hp_debt;
        self.chars[target].hp_debt = (previous + amount).clamp(0.0, self.char_max_hp(target) * 2.0);
        self.emit(Event::HpDebt { target, change: previous - self.chars[target].hp_debt });
    }
    pub fn heal_party(&mut self, caller: usize, message: &str, src: f64, bonus: f64) {
        self.heal_all(caller, message, src, bonus);
    }
    pub fn set_hp_ratio(&mut self, idx: usize, ratio: f64) {
        self.chars[idx].hp_ratio = ratio.clamp(0.0, 1.0);
    }
    pub fn drain_hp_ratio(&mut self, idx: usize, delta: f64, min_ratio: f64) {
        let next = (self.chars[idx].hp_ratio - delta).max(min_ratio).clamp(0.0, 1.0);
        self.chars[idx].hp_ratio = next;
    }
    pub fn heal_bonus(&self, idx: usize) -> f64 {
        let mut amt = 0.0;
        for m in &self.chars[idx].mods {
            if let ModKind::HealBonus(amount) = &m.kind {
                if m.active(self.f) { amt += amount(self, idx); }
            }
        }
        amt
    }
}
