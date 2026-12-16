//! The files beside the notes: which ones the page tree shows, and opening one outside the page.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, State};

use crate::folder::{Folders, at};

/// The same list as `packages/core/src/files/kinds.ts` (its test compares the two). Only documents
/// and media: the page can ask the system to open these, so nothing that runs belongs here.
const FILES: &[&str] = &[
  "avif", "bmp", "csv", "doc", "docx", "flac", "gif", "jpeg", "jpg", "m4a", "m4v", "mkv", "mov",
  "mp3", "mp4", "odp", "ods", "odt", "oga", "ogg", "ogv", "pdf", "png", "ppt", "pptx", "rtf", "svg",
  "tsv", "txt", "wav", "webm", "webp", "xls", "xlsm", "xlsx",
];

/// The ones that play from the disk instead of being read whole.
const MEDIA: &[&str] = &[
  "flac", "m4a", "m4v", "mkv", "mov", "mp3", "mp4", "oga", "ogg", "ogv", "wav", "webm",
];

fn is_one_of(name: &str, extensions: &[&str]) -> bool {
  Path::new(name)
    .extension()
    .and_then(|extension| extension.to_str())
    .is_some_and(|extension| extensions.contains(&extension.to_ascii_lowercase().as_str()))
}

/// Whether Ground opens a file, from its name.
pub fn opens(name: &str) -> bool {
  is_one_of(name, FILES)
}

/// A file in a workspace that exists and has one of `extensions`.
fn file_at(
  app: &AppHandle,
  state: &Folders,
  folder: &str,
  path: &str,
  extensions: &[&str],
) -> Result<PathBuf, String> {
  let target = at(app, state, folder, path)?;
  if !is_one_of(path, extensions) {
    return Err(format!("Ground does not open this kind of file: {path}"));
  }
  if !target.is_file() {
    return Err(format!("NotFound: {path}"));
  }
  Ok(target)
}

/// Opens a file in the app the system has for it.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn file_open(app: AppHandle, state: State<'_, Folders>, folder: String, path: String) -> Result<(), String> {
  let target = file_at(&app, &state, &folder, &path, FILES)?;
  tauri_plugin_opener::open_path(target, None::<&str>).map_err(|error| error.to_string())
}

/// Shows a file in Explorer, Finder or the file manager.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn file_reveal(app: AppHandle, state: State<'_, Folders>, folder: String, path: String) -> Result<(), String> {
  let target = file_at(&app, &state, &folder, &path, FILES)?;
  tauri_plugin_opener::reveal_item_in_dir(target).map_err(|error| error.to_string())
}

/// Lets the page play one video or audio file from the disk, and gives its path for the asset
/// address. A long video would not fit in memory.
#[tauri::command(async)]
pub fn file_media(app: AppHandle, state: State<'_, Folders>, folder: String, path: String) -> Result<String, String> {
  use tauri::Manager;
  let target = file_at(&app, &state, &folder, &path, MEDIA)?;
  app
    .asset_protocol_scope()
    .allow_file(&target)
    .map_err(|error| error.to_string())?;
  Ok(target.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn opens_documents_and_media_only() {
    for name in ["Report.pdf", "Plan.DOCX", "a.b.xlsx", "clip.mp4"] {
      assert!(opens(name), "{name}");
    }
    for name in ["setup.exe", "run.bat", "x.lnk", "page.html", "macro.docm", "pdf", "Report.pdf.exe", ""] {
      assert!(!opens(name), "{name}");
    }
    assert!(MEDIA.iter().all(|extension| FILES.contains(extension)));
  }
}
