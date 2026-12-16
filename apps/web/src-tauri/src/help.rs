use std::process::Command;

/// The docs, opened by Help and docs in the workspace menu and the palette.
const DOCS_URL: &str = "https://docs-ground.amajor.ai/docs";

/// The code, opened by Source code on GitHub in the workspace menu and Settings.
const SOURCE_URL: &str = "https://github.com/jiaweing/ground";

/// The installers, opened by Download in the update prompt of a copy that
/// cannot replace itself (src/update.rs).
const DOWNLOAD_URL: &str = "https://docs-ground.amajor.ai/docs/download";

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

/// Opens the download page in the default browser, outside the app's window.
#[tauri::command]
pub fn open_download() -> Result<(), String> {
  open(DOWNLOAD_URL)
}

/// Opens a link from a page or a document in the default browser or mail app. Only web and mail
/// addresses: anything else could start a program or open a file.
#[tauri::command(async)]
pub fn open_link(app: tauri::AppHandle, url: String) -> Result<(), String> {
  use tauri_plugin_opener::OpenerExt;
  let url = web_link(&url)?;
  app.opener().open_url(url, None::<&str>).map_err(|error| error.to_string())
}

/// The address, as the parser writes it, when it is a web or mail one.
fn web_link(url: &str) -> Result<String, String> {
  let url = tauri::Url::parse(url).map_err(|error| error.to_string())?;
  match url.scheme() {
    "http" | "https" | "mailto" => Ok(url.into()),
    scheme => Err(format!("Ground does not open {scheme} links")),
  }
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

#[cfg(test)]
mod tests {
  use super::web_link;

  #[test]
  fn only_web_and_mail_links_open() {
    assert_eq!(web_link("https://example.com/a b").unwrap(), "https://example.com/a%20b");
    assert_eq!(web_link("mailto:a@example.com").unwrap(), "mailto:a@example.com");
    for url in ["file:///C:/Windows/System32/calc.exe", "javascript:alert(1)", "ms-settings:", "C:\\a.exe", "Report.pdf"] {
      assert!(web_link(url).is_err(), "{url}");
    }
  }
}
