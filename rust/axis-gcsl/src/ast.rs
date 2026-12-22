use crate::attr::Action;

#[derive(Clone, Debug)]
pub enum Expr {
    Num(f64),
    Str(String),
    Ident(String),
    Field(Vec<String>),
    Unary(UnOp, Box<Expr>),
    Binary(BinOp, Box<Expr>, Box<Expr>),
    Call(String, Vec<Expr>),
    Map(Vec<(String, Expr)>),
    Fn(Vec<String>, Box<Stmt>),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum UnOp {
    Neg,
    Not,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum BinOp {
    Add,
    Sub,
    Mul,
    Div,
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
    And,
    Or,
}

#[derive(Clone, Debug)]
pub enum Stmt {
    Block(Vec<Stmt>),
    Let(String, Expr),
    Assign(String, Expr),
    If(Expr, Box<Stmt>, Option<Box<Stmt>>),
    While(Expr, Box<Stmt>),
    For(Option<Box<Stmt>>, Option<Expr>, Option<Box<Stmt>>, Box<Stmt>),
    Return(Option<Expr>),
    Break,
    Continue,
    Fallthrough,
    Expr(Expr),
    Fn(String, Vec<String>, Box<Stmt>),
    Action { char_key: String, action: Action, params: Vec<(String, Expr)> },
}
