//! The same commands as `secrets.rs`, on Android: there is no keychain to use, so each of them says so and the page keeps
//! the login in the app's own data (and says that in Settings).

const NONE: &str = "no keychain on this system";

#[tauri::command]
pub fn secret_get(_key: String) -> Result<Option<String>, String> {
    Err(NONE.into())
}

#[tauri::command]
pub fn secret_set(_key: String, _value: String) -> Result<(), String> {
    Err(NONE.into())
}

#[tauri::command]
pub fn secret_delete(_key: String) -> Result<(), String> {
    Err(NONE.into())
}
