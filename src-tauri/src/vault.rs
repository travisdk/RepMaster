//! Secrets that have no keychain to go to (Android, or a Linux without one): the Lichess sign-in and the sync keys, in
//! a file of their own beside the data file. Not in the data file, so a backup can never carry them. The file is
//! readable by the user only; on Android it lies in the app's own folder, which other apps cannot read.

use std::collections::BTreeMap;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::Manager;

const FILE: &str = "secrets.json";

static LOCK: Mutex<()> = Mutex::new(());

fn read(path: &Path) -> Result<BTreeMap<String, String>, String> {
    match fs::read(path) {
        // a damaged file only means signing in and pairing again
        Ok(bytes) => Ok(serde_json::from_slice(&bytes).unwrap_or_default()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(e) => Err(e.to_string()),
    }
}

/// Written beside and renamed, so a stop halfway never leaves half a file.
fn write(path: &Path, all: &BTreeMap<String, String>) -> Result<(), String> {
    let run = || -> std::io::Result<()> {
        fs::create_dir_all(path.parent().unwrap_or(Path::new(".")))?;
        let partial = path.with_extension("partial");
        let _ = fs::remove_file(&partial);
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&partial)?;
        file.write_all(&serde_json::to_vec(all)?)?;
        file.sync_all()?;
        fs::rename(&partial, path)
    };
    run().map_err(|e| e.to_string())
}

fn change(path: &Path, key: String, value: Option<String>) -> Result<(), String> {
    let _held = LOCK.lock().unwrap();
    let mut all = read(path)?;
    match value {
        Some(v) => all.insert(key, v),
        None => all.remove(&key),
    };
    write(path, &all)
}

fn file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join(FILE))
}

#[tauri::command]
pub fn vault_get(app: tauri::AppHandle, key: String) -> Result<Option<String>, String> {
    let _held = LOCK.lock().unwrap();
    Ok(read(&file(&app)?)?.remove(&key))
}

#[tauri::command]
pub fn vault_set(app: tauri::AppHandle, key: String, value: String) -> Result<(), String> {
    change(&file(&app)?, key, Some(value))
}

#[tauri::command]
pub fn vault_delete(app: tauri::AppHandle, key: String) -> Result<(), String> {
    change(&file(&app)?, key, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_and_forgets_in_a_private_file() {
        let dir = std::env::temp_dir().join(format!("repmaster-vault-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join(FILE);
        assert!(read(&path).unwrap().is_empty());
        change(&path, "a".into(), Some("1".into())).unwrap();
        change(&path, "b".into(), Some("2".into())).unwrap();
        change(&path, "a".into(), None).unwrap();
        assert_eq!(read(&path).unwrap().into_iter().collect::<Vec<_>>(), [("b".to_string(), "2".to_string())]);
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(&path).unwrap().permissions()) & 0o777, 0o600);
        fs::remove_dir_all(&dir).unwrap();
    }
}
