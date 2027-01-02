mod file;
mod folder;
mod help;
mod llm;
mod plugin;
mod problem;
#[cfg(desktop)]
mod sync;
#[cfg(windows)]
mod tie;
#[cfg(desktop)]
mod update;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default()
    .plugin(problem::plugin())
    .plugin(tauri_plugin_dialog::init())
    // The app opens its links itself (src/help.rs), so the plugin leaves clicks alone.
    .plugin(
      tauri_plugin_opener::Builder::new()
        .open_js_links_on_click(false)
        .build(),
    );
  // No system title bar: the app's top bars drag the window, and on Windows
  // and Linux the plugin puts the window buttons in the top right corner.
  #[cfg(desktop)]
  let builder = builder.plugin(tauri_plugin_decorum::init());
  // Updates from the GitHub releases (src/update.rs). Phones update through their store or a new .apk.
  #[cfg(desktop)]
  let builder = builder
    .plugin(tauri_plugin_updater::Builder::new().build())
    .manage(sync::FolderSync::default())
    .manage(update::Updates::default());
  builder
    .manage(folder::Folders::default())
    .manage(llm::Llm::default())
    .invoke_handler(tauri::generate_handler![
      #[cfg(desktop)]
      file::file_open,
      #[cfg(desktop)]
      file::file_reveal,
      file::file_media,
      folder::folder_all,
      folder::folder_pick,
      folder::folder_use,
      folder::folder_forget,
      folder::folder_scan,
      folder::folder_scanned,
      folder::folder_scan_stop,
      folder::folder_stat,
      folder::folder_list,
      folder::folder_read,
      folder::folder_write,
      folder::folder_mkdir,
      folder::folder_remove,
      help::open_docs,
      help::open_link,
      help::open_download,
      help::open_source,
      llm::llm_machine,
      llm::llm_files,
      llm::llm_download,
      llm::llm_progress,
      llm::llm_cancel,
      llm::llm_start,
      llm::llm_delete,
      plugin::plugin_release,
      problem::problem_log,
      problem::problem_note,
      #[cfg(desktop)]
      sync::sync_send,
      #[cfg(desktop)]
      sync::sync_start,
      #[cfg(desktop)]
      sync::sync_stop,
      #[cfg(desktop)]
      update::update_status,
      #[cfg(desktop)]
      update::update_fetch,
      #[cfg(desktop)]
      update::update_install,
    ])
    .setup(|app| {
      problem::start();
      #[cfg(desktop)]
      problem::test_problem(app.handle());
      // macOS keeps its traffic lights over the page (titleBarStyle Overlay).
      #[cfg(any(target_os = "windows", target_os = "linux"))]
      {
        use tauri::Manager;
        use tauri_plugin_decorum::WebviewWindowExt;
        if let Some(window) = app.get_webview_window("main") {
          window.create_overlay_titlebar()?;
        }
      }
      llm::watch_idle(app.handle().clone());
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      if let tauri::RunEvent::Exit = event {
        llm::shutdown(app);
        #[cfg(desktop)]
        sync::shutdown(app);
      }
    });
}
