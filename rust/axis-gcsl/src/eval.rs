use std::collections::HashMap;

use crate::ast::{BinOp, Expr, Stmt, UnOp};

#[derive(Clone, Debug)]
pub enum Value {
    Num(f64),
    Str(String),
    Map(Vec<(String, Value)>),
}

impl Value {
    pub fn as_num(&self) -> f64 {
        match self {
            Value::Num(n) => *n,
            Value::Str(s) => s.len() as f64,
            Value::Map(_) => 0.0,
        }
    }
    pub fn truthy(&self) -> bool {
        match self {
            Value::Num(n) => *n != 0.0,
            Value::Str(s) => !s.is_empty(),
            Value::Map(m) => !m.is_empty(),
        }
    }
    pub fn inspect(&self) -> String {
        match self {
            Value::Num(n) => {
                if n.fract() == 0.0 && n.abs() < 1e15 {
                    format!("{}", *n as i64)
                } else {
                    format!("{n}")
                }
            }
            Value::Str(s) => s.clone(),
            Value::Map(_) => "map".to_string(),
        }
    }
}

pub trait Host {
    fn field(&mut self, path: &[String]) -> Result<f64, String>;
    fn exec_action(
        &mut self,
        char_key: &str,
        action: crate::attr::Action,
        params: &HashMap<String, f64>,
    ) -> Result<bool, String>;
    fn wait(&mut self, frames: i64) -> Result<bool, String>;
    fn delay(&mut self, frames: i64) -> Result<bool, String>;
    fn now(&self) -> i64;
    fn rand(&mut self) -> f64;
    fn print(&mut self, s: &str);
    fn pick_up_crystallize(&mut self, element: &str) -> Result<bool, String>;
}

#[derive(Debug)]
pub enum Flow {
    Normal(Value),
    Break,
    Continue,
    Fallthrough,
    Return(Value),
    Terminated,
}

type EResult = Result<Flow, String>;

pub struct Evaluator<'a, H: Host> {
    host: &'a mut H,
    scopes: Vec<HashMap<String, Value>>,
}

impl<'a, H: Host> Evaluator<'a, H> {
    pub fn new(host: &'a mut H) -> Self {
        Evaluator { host, scopes: vec![HashMap::new()] }
    }

    pub fn run(&mut self, program: &Stmt) -> Result<(), String> {
        match self.eval_stmt(program) {
            Ok(_) => Ok(()),
            Err(e) if e == "\0terminated" => Ok(()),
            Err(e) => Err(e),
        }
    }

    fn lookup(&self, name: &str) -> Option<Value> {
        for s in self.scopes.iter().rev() {
            if let Some(v) = s.get(name) {
                return Some(v.clone());
            }
        }
        None
    }

    fn assign(&mut self, name: &str, v: Value) -> Result<(), String> {
        for s in self.scopes.iter_mut().rev() {
            if s.contains_key(name) {
                s.insert(name.to_string(), v);
                return Ok(());
            }
        }
        Err(format!("variable {name} does not exist"))
    }

    fn eval_block(&mut self, list: &[Stmt]) -> EResult {
        self.scopes.push(HashMap::new());
        let mut last = Flow::Normal(Value::Num(0.0));
        for st in list {
            let f = self.eval_stmt(st)?;
            match f {
                Flow::Normal(v) => last = Flow::Normal(v),
                other => {
                    self.scopes.pop();
                    return Ok(other);
                }
            }
        }
        self.scopes.pop();
        Ok(last)
    }

    fn eval_stmt(&mut self, stmt: &Stmt) -> EResult {
        match stmt {
            Stmt::Block(list) => self.eval_block(list),
            Stmt::Let(name, e) => {
                let v = self.eval_expr(e)?;
                let top = self.scopes.last_mut().unwrap();
                if top.contains_key(name) {
                    return Err(format!("variable {name} already exists; cannot redeclare"));
                }
                top.insert(name.clone(), v);
                Ok(Flow::Normal(Value::Num(0.0)))
            }
            Stmt::Assign(name, e) => {
                let v = self.eval_expr(e)?;
                self.assign(name, v.clone())?;
                Ok(Flow::Normal(v))
            }
            Stmt::If(cond, a, b) => {
                let c = self.eval_expr(cond)?;
                if c.truthy() {
                    self.eval_stmt(a)
                } else if let Some(b) = b {
                    self.eval_stmt(b)
                } else {
                    Ok(Flow::Normal(Value::Num(0.0)))
                }
            }
            Stmt::While(cond, body) => {
                loop {
                    let c = self.eval_expr(cond)?;
                    if !c.truthy() {
                        break;
                    }
                    match self.eval_stmt(body)? {
                        Flow::Break => break,
                        Flow::Terminated => return Ok(Flow::Terminated),
                        Flow::Return(v) => return Ok(Flow::Return(v)),
                        _ => {}
                    }
                }
                Ok(Flow::Normal(Value::Num(0.0)))
            }
            Stmt::For(init, cond, post, body) => {
                self.scopes.push(HashMap::new());
                if let Some(init) = init {
                    if let Flow::Terminated = self.eval_stmt(init)? {
                        self.scopes.pop();
                        return Ok(Flow::Terminated);
                    }
                }
                loop {
                    if let Some(cond) = cond {
                        let c = self.eval_expr(cond)?;
                        if !c.truthy() {
                            break;
                        }
                    }
                    match self.eval_stmt(body)? {
                        Flow::Break => break,
                        Flow::Terminated => {
                            self.scopes.pop();
                            return Ok(Flow::Terminated);
                        }
                        Flow::Return(v) => {
                            self.scopes.pop();
                            return Ok(Flow::Return(v));
                        }
                        _ => {}
                    }
                    if let Some(post) = post {
                        if let Flow::Terminated = self.eval_stmt(post)? {
                            self.scopes.pop();
                            return Ok(Flow::Terminated);
                        }
                    }
                }
                self.scopes.pop();
                Ok(Flow::Normal(Value::Num(0.0)))
            }
            Stmt::Return(e) => {
                let v = match e {
                    Some(e) => self.eval_expr(e)?,
                    None => Value::Num(0.0),
                };
                Ok(Flow::Return(v))
            }
            Stmt::Break => Ok(Flow::Break),
            Stmt::Continue => Ok(Flow::Continue),
            Stmt::Fallthrough => Ok(Flow::Fallthrough),
            Stmt::Expr(e) => Ok(Flow::Normal(self.eval_expr(e)?)),
            Stmt::Action { char_key, action, params } => {
                let mut m = HashMap::new();
                for (k, e) in params {
                    let v = self.eval_expr(e)?;
                    m.insert(k.clone(), v.as_num());
                }
                let alive = self.host.exec_action(char_key, *action, &m)?;
                if alive {
                    Ok(Flow::Normal(Value::Num(0.0)))
                } else {
                    Ok(Flow::Terminated)
                }
            }
        }
    }

    fn eval_expr(&mut self, e: &Expr) -> Result<Value, String> {
        match e {
            Expr::Num(n) => Ok(Value::Num(*n)),
            Expr::Str(s) => Ok(Value::Str(s.clone())),
            Expr::Ident(name) => self
                .lookup(name)
                .ok_or_else(|| format!("variable {name} does not exist")),
            Expr::Field(path) => Ok(Value::Num(self.host.field(path)?)),
            Expr::Unary(op, r) => {
                let v = self.eval_expr(r)?.as_num();
                Ok(Value::Num(match op {
                    UnOp::Neg => -v,
                    UnOp::Not => if v == 0.0 { 1.0 } else { 0.0 },
                }))
            }
            Expr::Binary(op, l, r) => {
                let a = self.eval_expr(l)?.as_num();
                let b = self.eval_expr(r)?.as_num();
                let v = match op {
                    BinOp::Add => a + b,
                    BinOp::Sub => a - b,
                    BinOp::Mul => a * b,
                    BinOp::Div => a / b,
                    BinOp::Eq => if a == b { 1.0 } else { 0.0 },
                    BinOp::Ne => if a != b { 1.0 } else { 0.0 },
                    BinOp::Lt => if a < b { 1.0 } else { 0.0 },
                    BinOp::Le => if a <= b { 1.0 } else { 0.0 },
                    BinOp::Gt => if a > b { 1.0 } else { 0.0 },
                    BinOp::Ge => if a >= b { 1.0 } else { 0.0 },
                    BinOp::And => if a != 0.0 && b != 0.0 { 1.0 } else { 0.0 },
                    BinOp::Or => if a != 0.0 || b != 0.0 { 1.0 } else { 0.0 },
                };
                Ok(Value::Num(v))
            }
            Expr::Call(name, args) => {
                match name.as_str() {
                    "wait" | "sleep" => {
                        let f = args.first().map(|a| self.eval_expr(a)).transpose()?.map(|v| v.as_num()).unwrap_or(0.0) as i64;
                        if f < 0 {
                            return Ok(Value::Num(0.0));
                        }
                        if self.host.wait(f)? {
                            Ok(Value::Num(0.0))
                        } else {
                            Err("\0terminated".into())
                        }
                    }
                    "delay" => {
                        let f = args.first().map(|a| self.eval_expr(a)).transpose()?.map(|v| v.as_num()).unwrap_or(0.0) as i64;
                        if f < 0 {
                            return Ok(Value::Num(0.0));
                        }
                        if self.host.delay(f)? {
                            Ok(Value::Num(0.0))
                        } else {
                            Err("\0terminated".into())
                        }
                    }
                    "rand" => Ok(Value::Num(self.host.rand())),
                    "pick_up_crystallize" => {
                        if args.len() != 1 { return Err("pick_up_crystallize requires one element".into()); }
                        let Value::Str(element) = self.eval_expr(&args[0])? else { return Err("pick_up_crystallize requires a string".into()); };
                        Ok(Value::Num(if self.host.pick_up_crystallize(&element)? { 1.0 } else { 0.0 }))
                    }
                    "f" => Ok(Value::Num(self.host.now() as f64)),
                    "print" => {
                        let mut s = String::new();
                        for a in args {
                            s.push_str(&self.eval_expr(a)?.inspect());
                        }
                        self.host.print(&s);
                        Ok(Value::Num(0.0))
                    }
                    "sin" | "cos" | "asin" | "acos" => {
                        let x = self.eval_expr(&args[0])?.as_num();
                        let v = match name.as_str() {
                            "sin" => x.sin(),
                            "cos" => x.cos(),
                            "asin" => x.asin(),
                            "acos" => x.acos(),
                            _ => unreachable!(),
                        };
                        Ok(Value::Num(v))
                    }
                    "is_even" => {
                        let x = self.eval_expr(&args[0])?.as_num();
                        Ok(Value::Num(if (x as i64) % 2 == 0 { 1.0 } else { 0.0 }))
                    }
                    other => Err(format!("unsupported function {other}")),
                }
            }
            Expr::Map(fields) => {
                let mut m = Vec::new();
                for (k, e) in fields {
                    m.push((k.clone(), self.eval_expr(e)?));
                }
                Ok(Value::Map(m))
            }
        }
    }
}
