#[derive(Clone, Debug, PartialEq)]
pub enum Tok {
    Ident(String),
    Number(f64),
    Str(String),
    Field(Vec<String>),
    Semi,
    Comma,
    Colon,
    Assign,
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
    And,
    Or,
    Not,
    Plus,
    Minus,
    Star,
    Slash,
    LParen,
    RParen,
    LBracket,
    RBracket,
    LBrace,
    RBrace,
    Eof,
}

impl Tok {
    pub fn describe(&self) -> String {
        match self {
            Tok::Ident(s) => format!("identifier {s}"),
            Tok::Number(n) => format!("number {n}"),
            Tok::Str(s) => format!("string \"{s}\""),
            Tok::Field(p) => format!(".{}", p.join(".")),
            other => format!("{other:?}"),
        }
    }
}

pub fn lex(input: &str) -> Result<Vec<Tok>, String> {
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0usize;
    let mut out = Vec::new();
    let is_ident_char = |c: char| c == '_' || c == '-' || c == '%' || c.is_alphanumeric();
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c == '#' {
            while i < chars.len() && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }
        if c == '/' && i + 1 < chars.len() && chars[i + 1] == '/' {
            while i < chars.len() && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }
        match c {
            ';' => { out.push(Tok::Semi); i += 1; }
            ',' => { out.push(Tok::Comma); i += 1; }
            ':' => { out.push(Tok::Colon); i += 1; }
            '*' => { out.push(Tok::Star); i += 1; }
            '+' => { out.push(Tok::Plus); i += 1; }
            '/' => { out.push(Tok::Slash); i += 1; }
            '(' => { out.push(Tok::LParen); i += 1; }
            ')' => { out.push(Tok::RParen); i += 1; }
            '[' => { out.push(Tok::LBracket); i += 1; }
            ']' => { out.push(Tok::RBracket); i += 1; }
            '{' => { out.push(Tok::LBrace); i += 1; }
            '}' => { out.push(Tok::RBrace); i += 1; }
            '=' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    out.push(Tok::Eq); i += 2;
                } else { out.push(Tok::Assign); i += 1; }
            }
            '!' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    out.push(Tok::Ne); i += 2;
                } else { out.push(Tok::Not); i += 1; }
            }
            '<' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    out.push(Tok::Le); i += 2;
                } else if i + 1 < chars.len() && chars[i + 1] == '>' {
                    out.push(Tok::Ne); i += 2;
                } else { out.push(Tok::Lt); i += 1; }
            }
            '>' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    out.push(Tok::Ge); i += 2;
                } else { out.push(Tok::Gt); i += 1; }
            }
            '&' => {
                if i + 1 < chars.len() && chars[i + 1] == '&' { out.push(Tok::And); i += 2; }
                else { return Err(format!("unexpected '&' at {i}")); }
            }
            '|' => {
                if i + 1 < chars.len() && chars[i + 1] == '|' { out.push(Tok::Or); i += 2; }
                else { return Err(format!("unexpected '|' at {i}")); }
            }
            '"' => {
                i += 1;
                let mut s = String::new();
                while i < chars.len() && chars[i] != '"' {
                    if chars[i] == '\\' && i + 1 < chars.len() { i += 1; }
                    s.push(chars[i]);
                    i += 1;
                }
                if i >= chars.len() { return Err("unterminated string".into()); }
                i += 1;
                out.push(Tok::Str(s));
            }
            '.' => {
                if i + 1 < chars.len() && chars[i + 1].is_ascii_digit() {
                    let start = i;
                    i += 1;
                    while i < chars.len() && chars[i].is_ascii_digit() { i += 1; }
                    let s: String = chars[start..i].iter().collect();
                    out.push(Tok::Number(s.parse().map_err(|_| format!("bad number {s}"))?));
                } else {
                    let mut parts = Vec::new();
                    while i < chars.len() && chars[i] == '.' {
                        i += 1;
                        let start = i;
                        while i < chars.len() && is_ident_char(chars[i]) { i += 1; }
                        if i == start { return Err(format!("bad field at {i}")); }
                        parts.push(chars[start..i].iter().collect::<String>());
                    }
                    out.push(Tok::Field(parts));
                }
            }
            '-' => { out.push(Tok::Minus); i += 1; }
            _ if c.is_ascii_digit() => {
                let start = i;
                while i < chars.len() && chars[i].is_ascii_digit() { i += 1; }
                if i < chars.len() && chars[i] == '.' {
                    i += 1;
                    while i < chars.len() && chars[i].is_ascii_digit() { i += 1; }
                }
                let s: String = chars[start..i].iter().collect();
                out.push(Tok::Number(s.parse().map_err(|_| format!("bad number {s}"))?));
            }
            _ if is_ident_char(c) => {
                let start = i;
                while i < chars.len() && is_ident_char(chars[i]) { i += 1; }
                out.push(Tok::Ident(chars[start..i].iter().collect()));
            }
            _ => return Err(format!("unrecognized character {c:?} at {i}")),
        }
    }
    out.push(Tok::Eof);
    Ok(out)
}
