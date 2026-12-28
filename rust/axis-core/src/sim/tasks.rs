//! Work scheduled for a later frame: on the world clock, or on a character's or enemy's own clock,
//! which hitlag stops.

use std::cmp::Ordering;
use std::collections::BinaryHeap;

use super::*;

pub struct TaskItem {
    pub execute_by: i32,
    pub id: u64,
    pub f: Box<dyn FnOnce(&mut Sim)>,
}

impl PartialEq for TaskItem {
    fn eq(&self, o: &Self) -> bool {
        self.execute_by == o.execute_by && self.id == o.id
    }
}

impl Eq for TaskItem {}

impl PartialOrd for TaskItem {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

impl Ord for TaskItem {
    fn cmp(&self, o: &Self) -> Ordering {
        // BinaryHeap is a max-heap; reverse so earliest (execute_by, id) comes first.
        (o.execute_by, o.id).cmp(&(self.execute_by, self.id))
    }
}

pub struct TaskQueue {
    heap: BinaryHeap<TaskItem>,
    counter: u64,
}

impl TaskQueue {
    pub fn new() -> Self {
        TaskQueue { heap: BinaryHeap::new(), counter: 0 }
    }
    pub fn add(&mut self, f: Box<dyn FnOnce(&mut Sim)>, delay: i32, current_frame: i32) {
        let id = self.counter;
        self.counter += 1;
        self.heap.push(TaskItem { execute_by: current_frame + delay, id, f });
    }
    pub fn extend(&mut self, delay: i32) {
        let items: Vec<TaskItem> = self.heap.drain().collect();
        self.heap = items
            .into_iter()
            .map(|mut it| {
                it.execute_by += delay;
                it
            })
            .collect();
    }
    pub fn is_due(&self, f: i32) -> bool {
        self.heap.peek().map(|t| t.execute_by <= f).unwrap_or(false)
    }
    pub fn pop_due(&mut self, f: i32) -> Option<TaskItem> {
        if self.is_due(f) {
            self.heap.pop()
        } else {
            None
        }
    }
    pub fn len(&self) -> usize {
        self.heap.len()
    }
}

impl Sim {
    pub fn add_task(&mut self, f: Box<dyn FnOnce(&mut Sim)>, delay: i32) {
        let fnow = self.f;
        self.tasks.add(f, delay, fnow);
    }
    pub fn queue_char_task(&mut self, idx: usize, f: Box<dyn FnOnce(&mut Sim)>, delay: i32) {
        if delay == 0 {
            f(self);
        } else {
            let fnow = self.f;
            self.char_queues[idx].add(f, delay, fnow);
        }
    }
    pub fn queue_enemy_task(&mut self, idx: usize, f: Box<dyn FnOnce(&mut Sim)>, delay: i32) {
        if delay == 0 {
            f(self);
        } else {
            let fnow = self.f;
            self.enemy_queues[idx].add(f, delay, fnow);
        }
    }
    pub fn run_core_tasks(&mut self) {
        loop {
            let t = match self.tasks.pop_due(self.f) {
                Some(t) => t,
                None => break,
            };
            (t.f)(self);
        }
    }
    pub fn run_char_queue(&mut self, idx: usize) {
        loop {
            let t = match self.char_queues[idx].pop_due(self.f) {
                Some(t) => t,
                None => break,
            };
            (t.f)(self);
        }
    }
    pub fn run_enemy_queue(&mut self, idx: usize) {
        loop {
            let t = match self.enemy_queues[idx].pop_due(self.f) {
                Some(t) => t,
                None => break,
            };
            (t.f)(self);
        }
    }
}
