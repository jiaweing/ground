mod folder;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .manage(folder::Folder::default())
    .invoke_handler(tauri::generate_handler![
      folder::folder_current,
      folder::folder_pick,
      folder::folder_stat,
      folder::folder_list,
      folder::folder_read,
      folder::folder_write,
      folder::folder_mkdir,
      folder::folder_remove,
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
