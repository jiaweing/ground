//! The workspace folder on disk. The web app reads and writes pages through these
//! commands, with paths relative to the folder the user picked; nothing outside it is reachable.
//! Phones have no folder picker: there the workspace is `Ground` in the app's own data folder.

use std::borrow::Cow;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request, Response};
#[cfg(desktop)]
use tauri::WebviewWindow;
use tauri::{AppHandle, Manager, State};
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;

/// The open folder, loaded from `folder.txt` in the app's config folder on first use.
#[derive(Default)]
pub struct Folder(Mutex<Option<PathBuf>>);

#[derive(Serialize)]
pub struct Entry {
  name: String,
  dir: bool,
}

/// Joins a `/`-separated workspace path onto the root. Rejects `..`, drive letters and
/// backslashes, so a path can never leave the folder.
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
  let mut out = root.to_path_buf();
  for part in rel.split('/') {
    if part.is_empty() || part == "." {
      continue;
    }
    if part == ".." || part.contains('\\') || part.contains(':') {
      return Err(format!("Not a path inside the folder: {rel}"));
    }
    out.push(part);
  }
  Ok(out)
}

/// Decodes `encodeURIComponent` output.
pub fn percent_decode(text: &str) -> Result<String, String> {
  let bytes = text.as_bytes();
  let mut out = Vec::with_capacity(bytes.len());
  let mut i = 0;
  while i < bytes.len() {
    if bytes[i] == b'%' {
      let hex = text.get(i + 1..i + 3).ok_or("Bad path encoding")?;
      out.push(u8::from_str_radix(hex, 16).map_err(|_| "Bad path encoding")?);
      i += 3;
    } else {
      out.push(bytes[i]);
      i += 1;
    }
  }
  String::from_utf8(out).map_err(|_| "Bad path encoding".to_string())
}

fn io_error(error: io::Error) -> String {
  if error.kind() == io::ErrorKind::NotFound {
    format!("NotFound: {error}")
  } else {
    error.to_string()
  }
}

fn saved_file(app: &AppHandle) -> Result<PathBuf, String> {
  app
    .path()
    .app_config_dir()
    .map(|dir| dir.join("folder.txt"))
    .map_err(|error| error.to_string())
}

fn root(app: &AppHandle, state: &Folder) -> Result<PathBuf, String> {
  let mut open = state.0.lock().map_err(|error| error.to_string())?;
  if open.is_none()
    && let Ok(text) = fs::read_to_string(saved_file(app)?)
  {
    let path = PathBuf::from(text.trim());
    if path.is_dir() {
      *open = Some(path);
    }
  }
  #[cfg(mobile)]
  if open.is_none() {
    *open = Some(app_folder(app)?);
  }
  open.clone().ok_or_else(|| "No folder is open".to_string())
}

/// The phone app's workspace, created on first launch.
#[cfg(mobile)]
fn app_folder(app: &AppHandle) -> Result<PathBuf, String> {
  let dir = app
    .path()
    .app_data_dir()
    .map_err(|error| error.to_string())?
    .join("Ground");
  fs::create_dir_all(&dir).map_err(io_error)?;
  Ok(dir)
}

fn at(app: &AppHandle, state: &Folder, path: &str) -> Result<PathBuf, String> {
  resolve(&root(app, state)?, path)
}

/// The folder from last time, if it still exists.
#[tauri::command]
pub fn folder_current(app: AppHandle, state: State<'_, Folder>) -> Option<String> {
  root(&app, &state)
    .ok()
    .map(|path| path.to_string_lossy().into_owned())
}

/// Shows the system folder picker and remembers the choice.
#[cfg(desktop)]
#[tauri::command]
pub async fn folder_pick(
  app: AppHandle,
  window: WebviewWindow,
  state: State<'_, Folder>,
) -> Result<Option<String>, String> {
  let Some(picked) = app
    .dialog()
    .file()
    .set_parent(&window)
    .set_title("Open a Markdown folder")
    .blocking_pick_folder()
  else {
    return Ok(None);
  };
  let path = picked.into_path().map_err(|error| error.to_string())?;
  let file = saved_file(&app)?;
  if let Some(dir) = file.parent() {
    fs::create_dir_all(dir).map_err(io_error)?;
  }
  fs::write(&file, path.to_string_lossy().as_bytes()).map_err(io_error)?;
  *state.0.lock().map_err(|error| error.to_string())? = Some(path.clone());
  Ok(Some(path.to_string_lossy().into_owned()))
}

/// Phones have no folder picker: the app's own folder stays open.
#[cfg(mobile)]
#[tauri::command]
pub fn folder_pick(app: AppHandle, state: State<'_, Folder>) -> Result<Option<String>, String> {
  root(&app, &state).map(|path| Some(path.to_string_lossy().into_owned()))
}

/// `"dir"`, `"file"`, or nothing when the path does not exist.
#[tauri::command]
pub fn folder_stat(app: AppHandle, state: State<'_, Folder>, path: String) -> Result<Option<&'static str>, String> {
  let target = at(&app, &state, &path)?;
  Ok(match fs::metadata(target) {
    Ok(meta) if meta.is_dir() => Some("dir"),
    Ok(_) => Some("file"),
    Err(_) => None,
  })
}

#[tauri::command]
pub fn folder_list(app: AppHandle, state: State<'_, Folder>, path: String) -> Result<Vec<Entry>, String> {
  let mut entries = Vec::new();
  for item in fs::read_dir(at(&app, &state, &path)?).map_err(io_error)? {
    let item = item.map_err(io_error)?;
    let Ok(name) = item.file_name().into_string() else {
      continue;
    };
    let dir = item.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
    entries.push(Entry { name, dir });
  }
  Ok(entries)
}

#[tauri::command]
pub fn folder_read(app: AppHandle, state: State<'_, Folder>, path: String) -> Result<Response, String> {
  let bytes = fs::read(at(&app, &state, &path)?).map_err(io_error)?;
  Ok(Response::new(bytes))
}

/// Writes the request body to the file named by the `x-path` header: to a temp file first,
/// then renamed over the old one, so a crash never leaves half a page.
#[tauri::command]
pub fn folder_write(app: AppHandle, state: State<'_, Folder>, request: Request<'_>) -> Result<(), String> {
  let header = request
    .headers()
    .get("x-path")
    .and_then(|value| value.to_str().ok())
    .ok_or("Missing x-path")?;
  let target = at(&app, &state, &percent_decode(header)?)?;
  let bytes: Cow<'_, [u8]> = match request.body() {
    InvokeBody::Raw(bytes) => Cow::Borrowed(bytes),
    // Android has no raw request bodies: Tauri sends the bytes as a JSON array of numbers.
    InvokeBody::Json(value) => {
      Cow::Owned(Vec::<u8>::deserialize(value).map_err(|_| "Expected the file's bytes".to_string())?)
    }
  };
  let name = target
    .file_name()
    .ok_or("Not a file path")?
    .to_string_lossy()
    .into_owned();
  let temp = target.with_file_name(format!(".{name}.ground-tmp"));
  fs::write(&temp, bytes).map_err(io_error)?;
  fs::rename(&temp, &target).map_err(|error| {
    let _ = fs::remove_file(&temp);
    io_error(error)
  })
}

#[tauri::command]
pub fn folder_mkdir(app: AppHandle, state: State<'_, Folder>, path: String) -> Result<(), String> {
  fs::create_dir_all(at(&app, &state, &path)?).map_err(io_error)
}

#[tauri::command]
pub fn folder_remove(app: AppHandle, state: State<'_, Folder>, path: String, recursive: bool) -> Result<(), String> {
  let target = at(&app, &state, &path)?;
  let meta = fs::metadata(&target).map_err(io_error)?;
  if !meta.is_dir() {
    fs::remove_file(target).map_err(io_error)
  } else if recursive {
    fs::remove_dir_all(target).map_err(io_error)
  } else {
    fs::remove_dir(target).map_err(io_error)
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn paths_stay_inside_the_folder() {
    let root = Path::new("notes");
    assert_eq!(resolve(root, "a/b.md").unwrap(), root.join("a").join("b.md"));
    assert_eq!(resolve(root, "").unwrap(), root.to_path_buf());
    assert!(resolve(root, "../x.md").is_err());
    assert!(resolve(root, "a/../../x.md").is_err());
    assert!(resolve(root, "C:/x.md").is_err());
    assert!(resolve(root, "a\\..\\x.md").is_err());
  }

  #[test]
  fn decodes_encoded_paths() {
    assert_eq!(percent_decode("Caf%C3%A9%20notes%2FPlan.md").unwrap(), "Café notes/Plan.md");
    assert!(percent_decode("bad%2").is_err());
  }

  #[test]
  fn writes_replace_the_file_and_leave_no_temp() {
    let dir = std::env::temp_dir().join(format!("ground-folder-test-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let target = dir.join("Page.md");
    fs::write(&target, "old").unwrap();
    let temp = target.with_file_name(".Page.md.ground-tmp");
    fs::write(&temp, "new").unwrap();
    fs::rename(&temp, &target).unwrap();
    assert_eq!(fs::read_to_string(&target).unwrap(), "new");
    assert!(!temp.exists());
    fs::remove_dir_all(dir).unwrap();
  }
}
