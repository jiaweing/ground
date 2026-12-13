use std::process::Command;

/// The docs, opened by Help and docs in the workspace menu and the palette.
/// A fixed address: the page cannot ask the system to open anything else.
const DOCS_URL: &str = "https://docs-ground.amajor.ai/docs";

/// Opens the docs in the default browser, outside the app's window.
#[tauri::command]
pub fn open_docs() -> Result<(), String> {
  #[cfg(target_os = "windows")]
  let mut command = {
    let mut command = Command::new("rundll32");
    command.args(["url.dll,FileProtocolHandler", DOCS_URL]);
    command
  };
  #[cfg(target_os = "macos")]
  let mut command = {
    let mut command = Command::new("open");
    command.arg(DOCS_URL);
    command
  };
  #[cfg(not(any(target_os = "windows", target_os = "macos")))]
  let mut command = {
    let mut command = Command::new("xdg-open");
    command.arg(DOCS_URL);
    command
  };
  command.spawn().map(|_| ()).map_err(|error| error.to_string())
}
