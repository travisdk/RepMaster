//! The password-authenticated key exchange of pairing (see docs/sync.md): RustCrypto's `spake2`. This is only the
//! bookkeeping around it, so that the page can start an exchange, send its message and finish it later. It is a crate
//! of its own so that the unit tests run the very same code as the app (src/main.rs), without building the app.

use spake2::{Ed25519Group, Identity, Password, Spake2};
use std::collections::BTreeMap;

/// Exchanges waiting for the other side's message; the oldest is dropped past this.
const MAX_WAITING: usize = 16;

#[derive(Default)]
pub struct Exchanges {
    waiting: BTreeMap<u64, Spake2<Ed25519Group>>,
    next: u64,
}

pub struct Started {
    pub id: u64,
    /// To send to the other side, as hex.
    pub message: String,
}

impl Exchanges {
    /// `asking` is the side that types the code. Both sides give the same two names.
    pub fn start(&mut self, asking: bool, code: &str, ask_id: &str, answer_id: &str) -> Started {
        let password = Password::new(code.as_bytes());
        let (ask, answer) = (Identity::new(ask_id.as_bytes()), Identity::new(answer_id.as_bytes()));
        let (state, message) = if asking {
            Spake2::<Ed25519Group>::start_a(&password, &ask, &answer)
        } else {
            Spake2::<Ed25519Group>::start_b(&password, &ask, &answer)
        };
        while self.waiting.len() >= MAX_WAITING {
            self.waiting.pop_first();
        }
        self.next += 1;
        self.waiting.insert(self.next, state);
        Started { id: self.next, message: to_hex(&message) }
    }

    /// The shared key (hex) from the other side's message. An exchange can be finished once. With different codes the
    /// two sides get different keys: they find out by proving the key to each other.
    pub fn finish(&mut self, id: u64, theirs: &str) -> Result<String, String> {
        let state = self.waiting.remove(&id).ok_or("no such exchange")?;
        let theirs = from_hex(theirs).ok_or("not a message")?;
        state.finish(&theirs).map(|key| to_hex(&key)).map_err(|e| format!("{e:?}"))
    }
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn from_hex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(a: &str, b: &str) -> (String, String) {
        let mut e = Exchanges::default();
        let ask = e.start(true, a, "phone", "desk");
        let answer = e.start(false, b, "phone", "desk");
        (e.finish(ask.id, &answer.message).unwrap(), e.finish(answer.id, &ask.message).unwrap())
    }

    #[test]
    fn the_same_code_gives_the_same_key() {
        let (x, y) = keys("123456", "123456");
        assert_eq!(x, y);
        let (p, q) = keys("123456", "123457");
        assert_ne!(p, q);
    }

    #[test]
    fn an_exchange_is_finished_once_and_bad_messages_are_refused() {
        let mut e = Exchanges::default();
        let ask = e.start(true, "000000", "a", "b");
        assert!(e.finish(ask.id, "zz").is_err());
        assert!(e.finish(ask.id, &ask.message).is_err());
        let again = e.start(true, "000000", "a", "b");
        assert!(e.finish(again.id, &again.message).is_err()); // its own side's message
    }
}
