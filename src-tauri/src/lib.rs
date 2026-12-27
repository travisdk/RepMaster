mod backup;
mod lansync;
mod migrate;
mod oauth;
mod pake;
// Android has no keychain the `keyring` crate can use: the page keeps the login in the app's own data there
#[cfg_attr(target_os = "android", path = "secrets_android.rs")]
mod secrets;
mod selftest;
mod vault;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        // first of all: brings the data over from before the rename, ahead of everything that opens a folder
        .plugin(migrate::init())
        .manage(oauth::OAuthState::default())
        .manage(lansync::SyncState::default())
        .manage(pake::PakeState::default())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init());
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());
    builder
        .setup(|app| {
            // a restore chosen in the last run is put in place before the page opens the data
            backup::apply_pending_restore(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            backup::list_backups,
            backup::stage_restore,
            backup::apply_restore,
            backup::restart_app,
            secrets::secret_get,
            secrets::secret_set,
            secrets::secret_delete,
            oauth::oauth_prepare,
            oauth::oauth_wait,
            oauth::oauth_cancel,
            lansync::sync_listen,
            lansync::sync_unlisten,
            lansync::sync_reply,
            lansync::sync_request,
            lansync::sync_device_name,
            pake::pake_start,
            pake::pake_finish,
            vault::vault_get,
            vault::vault_set,
            vault::vault_delete,
            selftest::selftest_requested,
            selftest::selftest_done
        ])
        .run(tauri::generate_context!())
        .expect("error while running RepMaster");
}
