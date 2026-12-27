//! For the unit and end-to-end tests only: the same exchanges over lines of text. Not part of the app.
//! `start <ask|answer> <code> <ask-id-hex> <answer-id-hex>` answers `<id> <message>`;
//! `finish <id> <message>` answers `ok <key>` or `error <why>`.

use repmaster_pake::Exchanges;
use std::io::{BufRead, Write};

fn text(hex: &str) -> String {
    let bytes: Vec<u8> = (0..hex.len() / 2).filter_map(|i| u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).ok()).collect();
    String::from_utf8_lossy(&bytes).into_owned()
}

fn main() {
    let mut exchanges = Exchanges::default();
    let mut out = std::io::stdout();
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let parts: Vec<&str> = line.split(' ').collect();
        let answer = match parts.as_slice() {
            ["start", side, code, ask, answer] => {
                let s = exchanges.start(*side == "ask", code, &text(ask), &text(answer));
                format!("{} {}", s.id, s.message)
            }
            ["finish", id, theirs] => match exchanges.finish(id.parse().unwrap_or(0), theirs) {
                Ok(key) => format!("ok {key}"),
                Err(why) => format!("error {why}"),
            },
            _ => "error unknown".to_string(),
        };
        if writeln!(out, "{answer}").and_then(|()| out.flush()).is_err() {
            break;
        }
    }
}
