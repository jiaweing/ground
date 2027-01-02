//! Updates of the desktop app. The app looks at the latest GitHub release,
//! downloads a newer version in the background and installs it when the user
//! picks "Restart to update" (src/lib/app-update.ts shows that prompt).
//!
//! Each download is checked against the public key in tauri.conf.json
//! (plugins.updater.pubkey) before it is kept and again before it is
//! installed, so only a file signed by the release workflow can replace the app.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::utils::config::BundleType;
use tauri::utils::platform::bundle_type;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::{llm, sync};

/// How long the look at the release list may take.
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
/// How long the download of one installer may take.
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(30 * 60);

/// How this copy gets a newer version.
#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
  /// Downloads the new version in the background and installs it on a restart.
  Auto,
  /// Says that a new version is out and opens the download page. A copy from
  /// the Windows .msi is installed for all users, so replacing it needs an
  /// administrator and cannot happen quietly.
  Manual,
  /// A development build: no installer behind it, nothing to replace.
  Off,
}

fn mode() -> Mode {
  if cfg!(debug_assertions) {
    Mode::Off
  } else if matches!(bundle_type(), Some(BundleType::Msi)) {
    Mode::Manual
  } else {
    Mode::Auto
  }
}

/// A newer release. `bytes` is its installer, already checked against the
/// public key; it stays empty in manual mode, where nothing is downloaded.
struct Newer {
  bytes: Vec<u8>,
  update: Update,
}

#[derive(Default)]
pub struct Updates {
  /// One check or download at a time: the timer and the Settings button can ask together.
  fetching: tauri::async_runtime::Mutex<()>,
  newer: Mutex<Option<Newer>>,
}

impl Updates {
  fn newer_version(&self) -> Option<String> {
    self
      .newer
      .lock()
      .ok()
      .and_then(|newer| newer.as_ref().map(|newer| newer.update.version.clone()))
  }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
  mode: Mode,
  /// The newer version: downloaded and waiting for a restart in auto mode,
  /// out on the download page in manual mode.
  newer: Option<String>,
  /// The version that is running.
  version: String,
}

fn text(error: impl std::fmt::Display) -> String {
  error.to_string()
}

/// The running version and the newer one, if a check found it.
#[tauri::command]
pub fn update_status(app: AppHandle, updates: State<'_, Updates>) -> Status {
  Status {
    mode: mode(),
    newer: updates.newer_version(),
    version: app.package_info().version.to_string(),
  }
}

/// Looks for a newer release and, in auto mode, downloads it. Answers with
/// the newer version, or nothing when this copy is the latest.
#[tauri::command]
pub async fn update_fetch(
  app: AppHandle,
  updates: State<'_, Updates>,
) -> Result<Option<String>, String> {
  let mode = mode();
  if mode == Mode::Off {
    return Ok(None);
  }
  let _one_at_a_time = updates.fetching.lock().await;
  // On Windows the installer starts and the app exits at once, without the
  // normal exit event, so the chat model and sync are stopped here.
  let before_exit = app.clone();
  let updater = app
    .updater_builder()
    .timeout(CHECK_TIMEOUT)
    .on_before_exit(move || {
      llm::shutdown(&before_exit);
      sync::shutdown(&before_exit);
    })
    .build()
    .map_err(text)?;
  let Some(mut update) = updater.check().await.map_err(text)? else {
    return Ok(updates.newer_version());
  };
  if updates.newer_version().as_deref() == Some(update.version.as_str()) {
    return Ok(Some(update.version));
  }
  let bytes = if mode == Mode::Auto {
    update.timeout = Some(DOWNLOAD_TIMEOUT);
    update.download(|_, _| {}, || {}).await.map_err(text)?
  } else {
    Vec::new()
  };
  let version = update.version.clone();
  *updates.newer.lock().map_err(text)? = Some(Newer { bytes, update });
  Ok(Some(version))
}

/// Installs the downloaded update and starts the new version.
#[tauri::command(async)]
pub fn update_install(app: AppHandle, updates: State<'_, Updates>) -> Result<(), String> {
  if mode() != Mode::Auto {
    return Err("This copy of Ground is updated from the download page".into());
  }
  let Some(newer) = updates.newer.lock().map_err(text)?.take() else {
    return Err("No update is ready".into());
  };
  if let Err(error) = newer.update.install(&newer.bytes) {
    // Kept, so "Try again" does not download it a second time.
    *updates.newer.lock().map_err(text)? = Some(newer);
    return Err(text(error));
  }
  // Windows never gets here: its installer closes the app and opens the new
  // one. macOS and Linux replaced the app in place and start it again.
  app.restart()
}
