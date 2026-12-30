//! What a problem report needs from the desktop app: a log file with the
//! version, panics with their backtrace, and the errors of the page
//! (apps/web/src/lib/problems.ts).
//!
//! The log is `ground.log` in the system's log folder of the app. It stays on
//! this computer until its owner copies it into a report.

use std::backtrace::Backtrace;
use std::panic::{self, PanicHookInfo};

use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

const FILE_NAME: &str = "ground";
/// The file starts again at this size; the one before it stays.
const MAX_FILE: u32 = 1_000_000;
const OLD_FILES: usize = 1;
/// A comment on GitHub holds 65,536 characters.
const MAX_COPY: usize = 60_000;
const MAX_NOTE: usize = 8_000;

const VERSION: &str = env!("CARGO_PKG_VERSION");

/// The commit of a build on GitHub Actions, as the page shows it.
fn build() -> &'static str {
  option_env!("GITHUB_SHA").and_then(|sha| sha.get(..7)).unwrap_or("dev")
}

/// Our own lines, and only warnings from the libraries.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
  tauri_plugin_log::Builder::new()
    .level(log::LevelFilter::Warn)
    .level_for("ground_desktop_lib", log::LevelFilter::Info)
    .max_file_size(MAX_FILE.into())
    .rotation_strategy(RotationStrategy::KeepSome(OLD_FILES))
    .targets([
      Target::new(TargetKind::Stdout),
      Target::new(TargetKind::LogDir { file_name: Some(FILE_NAME.into()) }),
    ])
    .build()
}

/// Writes the version, and from now on every panic, to the log.
pub fn start() {
  log::info!("Ground {VERSION} ({}) started on {} {}", build(), std::env::consts::OS, std::env::consts::ARCH);
  let default_hook = panic::take_hook();
  panic::set_hook(Box::new(move |info| {
    log::error!("{}", panic_text(info));
    default_hook(info);
  }));
}

fn panic_text(info: &PanicHookInfo) -> String {
  let payload = info.payload();
  let message = payload
    .downcast_ref::<&str>()
    .copied()
    .or_else(|| payload.downcast_ref::<String>().map(String::as_str))
    .unwrap_or("no message");
  let place = info.location().map(|place| format!("{}:{}", place.file(), place.line())).unwrap_or_default();
  format!("Panic in Ground {VERSION} ({}) at {place}: {message}\n{}", build(), Backtrace::force_capture())
}

/// Fails on purpose when Ground starts with `GROUND_TEST_PROBLEM` set: once in
/// the page and once here, to check that both reach the log.
#[cfg(desktop)]
pub fn test_problem(app: &AppHandle) {
  if std::env::var_os("GROUND_TEST_PROBLEM").is_none() {
    return;
  }
  let app = app.clone();
  std::thread::spawn(move || {
    std::thread::sleep(std::time::Duration::from_secs(5));
    if let Some(window) = app.get_webview_window("main") {
      let _ = window.eval("location.hash = 'test-problem'");
    }
    panic!("a test problem, made on purpose");
  });
}

/// Writes an error of the page to the log.
#[tauri::command]
pub fn problem_note(text: String) {
  log::error!("{}", first(&text, MAX_NOTE));
}

/// The end of the log, for a report.
#[tauri::command(async)]
pub fn problem_log(app: AppHandle) -> Result<String, String> {
  let dir = app.path().app_log_dir().map_err(|error| error.to_string())?;
  let bytes = std::fs::read(dir.join(FILE_NAME).with_extension("log")).map_err(|error| error.to_string())?;
  Ok(last(&String::from_utf8_lossy(&bytes), MAX_COPY).to_string())
}

/// At most `max` bytes from the start, never half a character.
fn first(text: &str, max: usize) -> &str {
  let mut end = text.len().min(max);
  while !text.is_char_boundary(end) {
    end -= 1;
  }
  &text[..end]
}

/// At most `max` bytes from the end, from the start of a line.
fn last(text: &str, max: usize) -> &str {
  let mut start = text.len().saturating_sub(max);
  if start == 0 {
    return text;
  }
  while !text.is_char_boundary(start) {
    start += 1;
  }
  let text = &text[start..];
  text.split_once('\n').map_or(text, |(_, rest)| rest)
}

#[cfg(test)]
mod tests {
  use super::{first, last, panic_text};
  use std::panic;
  use std::sync::{Arc, Mutex};

  #[test]
  fn a_long_text_is_cut_between_characters() {
    assert_eq!(first("caf\u{e9}", 4), "caf");
    assert_eq!(first("short", 10), "short");
    assert_eq!(last("one\ntwo\nthree", 8), "three");
    assert_eq!(last("one\ntwo", 100), "one\ntwo");
    assert_eq!(last("\u{e9}\nlast", 6), "last");
  }

  #[test]
  fn a_panic_has_its_place_version_and_message() {
    let seen = Arc::new(Mutex::new(String::new()));
    let kept = seen.clone();
    let before = panic::take_hook();
    panic::set_hook(Box::new(move |info| *kept.lock().unwrap() = panic_text(info)));
    let _ = panic::catch_unwind(|| panic!("out of {}", "tea"));
    panic::set_hook(before);
    let text = seen.lock().unwrap().clone();
    assert!(text.contains(env!("CARGO_PKG_VERSION")), "{text}");
    assert!(text.contains("problem.rs:"), "{text}");
    assert!(text.contains(": out of tea\n"), "{text}");
  }
}
