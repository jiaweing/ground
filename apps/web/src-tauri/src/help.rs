use std::process::Command;

/// The docs, opened by Help and docs in the workspace menu and the palette.
/// Fixed addresses: the page cannot ask the system to open anything else.
const DOCS_URL: &str = "https://docs-ground.amajor.ai/docs";

/// The code, opened by Source code on GitHub in the workspace menu and Settings.
const SOURCE_URL: &str = "https://github.com/jiaweing/ground";

/// Opens the docs in the default browser, outside the app's window.
#[tauri::command]
pub fn open_docs() -> Result<(), String> {
  open(DOCS_URL)
}

/// Opens the code on GitHub in the default browser, outside the app's window.
#[tauri::command]
pub fn open_source() -> Result<(), String> {
  open(SOURCE_URL)
}

fn open(url: &str) -> Result<(), String> {
  #[cfg(target_os = "windows")]
  let mut command = {
    let mut command = Command::new("rundll32");
    command.args(["url.dll,FileProtocolHandler", url]);
    command
  };
  #[cfg(target_os = "macos")]
  let mut command = {
    let mut command = Command::new("open");
    command.arg(url);
    command
  };
  #[cfg(not(any(target_os = "windows", target_os = "macos")))]
  let mut command = {
    let mut command = Command::new("xdg-open");
    command.arg(url);
    command
  };
  command.spawn().map(|_| ()).map_err(|error| error.to_string())
}
