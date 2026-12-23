use serde_json::{json, Map, Value};

use crate::sim::Sim;

#[derive(Clone)]
pub struct LogEvent {
    pub event: &'static str,
    pub frame: i32,
    pub ended: i32,
    pub char_index: i32,
    pub msg: String,
    pub logs: Map<String, Value>,
}

impl LogEvent {
    pub fn to_value(&self) -> Value {
        json!({
            "event": self.event,
            "frame": self.frame,
            "ended": self.ended,
            "char_index": self.char_index,
            "msg": self.msg,
            "logs": Value::Object(self.logs.clone()),
        })
    }
}

pub const NO_LOG: usize = usize::MAX;

impl Sim {
    pub fn log_new(&mut self, event: &'static str, char_index: i32, msg: impl Into<String>) -> usize {
        if !self.debug {
            return NO_LOG;
        }
        let idx = self.logs.len();
        self.logs.push(LogEvent {
            event,
            frame: self.f,
            ended: self.f,
            char_index,
            msg: msg.into(),
            logs: Map::new(),
        });
        idx
    }
    pub fn log_write(&mut self, idx: usize, key: &str, value: Value) {
        if idx != NO_LOG {
            self.logs[idx].logs.insert(key.to_string(), value);
        }
    }
    pub fn log_w<T: Into<Value>>(&mut self, idx: usize, key: &str, value: T) {
        if idx != NO_LOG {
            self.logs[idx].logs.insert(key.to_string(), value.into());
        }
    }
    pub fn log_set_ended(&mut self, idx: usize, ended: i32) {
        if idx != NO_LOG {
            self.logs[idx].ended = ended;
        }
    }
    pub(crate) fn log_mod_extension(&mut self, actor: i32, original: usize, key: &str, amt: i32, expiry: i32, total: i32) {
        self.log_set_ended(original, expiry);
        let event = self.log_new("status", actor, "mod extended");
        self.log_w(event, "key", key);
        self.log_w(event, "amt", amt);
        self.log_w(event, "expiry", expiry);
        self.log_w(event, "ext", total);
    }
    pub fn log_event_value(&self, idx: usize, key: &str) -> Option<&Value> {
        if idx == NO_LOG {
            return None;
        }
        self.logs.get(idx).and_then(|l| l.logs.get(key))
    }
    pub fn active_aura_string(&self, e: usize) -> Value {
        let mut out: Vec<String> = Vec::new();
        for i in 0..crate::combat::mod_key::END {
            let v = self.enemies[e].aura_dura(i);
            if v > crate::combat::ZERO_DUR {
                out.push(format!("{}: {:.3}", crate::combat::mod_key::name(i), v));
            }
        }
        if out.is_empty() {
            Value::Null
        } else {
            serde_json::json!(out)
        }
    }
    pub fn log_write_all(&mut self, idx: usize, fields: Vec<(String, Value)>) {
        if idx != NO_LOG {
            for (k, v) in fields {
                self.logs[idx].logs.insert(k, v);
            }
        }
    }
}

impl Sim {
    pub fn aura_json(&self, e: usize) -> Value {
        let en = &self.enemies[e];
        let mut out = Vec::new();
        for k in 0..crate::combat::mod_key::END {
            let v = en.aura_dura(k);
            if v > crate::combat::ZERO_DUR {
                out.push(format!("{}: {:.3}", crate::combat::mod_key::name(k), v));
            }
        }
        if out.is_empty() {
            Value::Null
        } else {
            serde_json::json!(out)
        }
    }
}
