//! Pairing's key exchange for the page (see the `repmaster-pake` crate in `pake/`).

use repmaster_pake::Exchanges;
use serde::Serialize;
use std::sync::Mutex;

#[derive(Default)]
pub struct PakeState(Mutex<Exchanges>);

#[derive(Serialize)]
pub struct Started {
    id: u64,
    message: String,
}

#[tauri::command]
pub fn pake_start(state: tauri::State<PakeState>, asking: bool, code: String, ask_id: String, answer_id: String) -> Started {
    let s = state.0.lock().unwrap().start(asking, &code, &ask_id, &answer_id);
    Started { id: s.id, message: s.message }
}

#[tauri::command]
pub fn pake_finish(state: tauri::State<PakeState>, id: u64, theirs: String) -> Result<String, String> {
    state.0.lock().unwrap().finish(id, &theirs)
}
