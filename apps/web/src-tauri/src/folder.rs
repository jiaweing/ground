//! The folders on disk that are workspaces. The web app reads and writes pages through these
//! commands, with the id of a folder the user picked and a path relative to it; nothing outside
//! those folders is reachable.
//! Phones have no folder picker: there the workspace is `Ground` in the app's own data folder.
//!
//! The commands are `(async)`, so they run on the thread pool: one that waits for the disk on the
//! window's own thread freezes the window.

use std::borrow::Cow;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request, Response};
#[cfg(desktop)]
use tauri::WebviewWindow;
use tauri::{AppHandle, Manager, State};
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;

use crate::file::opens;

/// A folder the user opened. `id` is the folder's name, with a number when another folder has it:
/// the app keeps what belongs to a workspace (open pages, chats, the search index) under it.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
struct Known {
  id: String,
  path: PathBuf,
  /// Off the list, but still remembered, so the folder gets its id back when it is opened again.
  #[serde(default)]
  removed: bool,
}

/// `folders.json` in the app's config folder.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
struct Saved {
  /// The folder open last; none for the app's own pages.
  current: Option<String>,
  folders: Vec<Known>,
}

/// The front matter of the notes a scan read, by path, with the file's stamp then.
type Heads = HashMap<String, (String, String)>;

#[derive(Default)]
pub struct Folders {
  saved: Mutex<Option<Saved>>,
  /// By folder id and scanned path, so the next scan reads only the notes that changed.
  heads: Mutex<HashMap<(String, String), Heads>>,
  scans: Mutex<HashMap<u32, Arc<Scan>>>,
}

/// A scan in progress: the notes found so far, and whether to give up.
#[derive(Default)]
struct Scan {
  count: AtomicUsize,
  stop: AtomicBool,
}

#[derive(Serialize)]
pub struct Entry {
  name: String,
  dir: bool,
}

/// A folder on the list.
#[derive(Debug, PartialEq, Serialize)]
pub struct Listed {
  id: String,
  name: String,
  path: String,
}

#[derive(Serialize)]
pub struct Workspaces {
  current: Option<String>,
  folders: Vec<Listed>,
}

#[derive(Serialize)]
pub struct Picked {
  /// Whether the folder was not on the list before.
  added: bool,
  folder: Listed,
}

/// A note in a folder, or another file Ground opens: what the page tree needs of it.
#[derive(Debug, PartialEq, Serialize)]
pub struct Note {
  /// The front matter with its `---` lines, or nothing. Files have none.
  head: String,
  path: String,
  /// A note's time and size. Files have none: the view of an open file reads it.
  stamp: String,
}

fn hold<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
  lock.lock().unwrap_or_else(PoisonError::into_inner)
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
  match error.kind() {
    io::ErrorKind::NotFound => format!("NotFound: {error}"),
    io::ErrorKind::PermissionDenied => format!("Denied: {error}"),
    _ => error.to_string(),
  }
}

/// Writes to a temp file first, then renames it over the old one, so a crash never leaves half a file.
fn replace_file(target: &Path, bytes: &[u8]) -> io::Result<()> {
  static COUNT: AtomicUsize = AtomicUsize::new(0);
  let name = target
    .file_name()
    .ok_or(io::ErrorKind::InvalidInput)?
    .to_string_lossy();
  let count = COUNT.fetch_add(1, Ordering::Relaxed);
  let temp = target.with_file_name(format!(".{name}.{count}.ground-tmp"));
  fs::write(&temp, bytes)?;
  fs::rename(&temp, target).inspect_err(|_| {
    let _ = fs::remove_file(&temp);
  })
}

/// The last part of a folder's path; `D:` for a drive.
fn name_of(path: &Path) -> String {
  let full = path.to_string_lossy();
  let name = path.file_name().map_or_else(
    || full.trim_end_matches(['/', '\\']).into(),
    |name| name.to_string_lossy(),
  );
  if name.is_empty() { full } else { name }.into_owned()
}

fn same_folder(left: &Path, right: &Path) -> bool {
  left == right
    || matches!((fs::canonicalize(left), fs::canonicalize(right)), (Ok(left), Ok(right)) if left == right)
}

impl Known {
  fn listed(&self) -> Listed {
    Listed {
      id: self.id.clone(),
      name: name_of(&self.path),
      path: self.path.to_string_lossy().into_owned(),
    }
  }
}

impl Saved {
  /// One folder, open: how Ground kept it before there could be several, and how phones have it.
  fn single(path: PathBuf) -> Self {
    let id = name_of(&path);
    Saved {
      current: Some(id.clone()),
      folders: vec![Known { id, path, removed: false }],
    }
  }

  /// Puts a folder on the list, with the id it had before if it was there.
  fn add(&mut self, path: PathBuf) -> Picked {
    if let Some(known) = self.folders.iter_mut().find(|known| same_folder(&known.path, &path)) {
      let added = std::mem::replace(&mut known.removed, false);
      return Picked { added, folder: known.listed() };
    }
    let name = name_of(&path);
    let taken = |id: &str| self.folders.iter().any(|known| known.id == id);
    let id = if taken(&name) {
      (2..).map(|count| format!("{name} {count}")).find(|id| !taken(id)).unwrap_or_default()
    } else {
      name
    };
    let known = Known { id, path, removed: false };
    let folder = known.listed();
    self.folders.push(known);
    Picked { added: true, folder }
  }

  fn remove(&mut self, id: &str) {
    for known in &mut self.folders {
      known.removed |= known.id == id;
    }
    if self.current.as_deref() == Some(id) {
      self.current = None;
    }
  }

  fn path(&self, id: &str) -> Option<&Path> {
    self
      .folders
      .iter()
      .find(|known| known.id == id && !known.removed)
      .map(|known| known.path.as_path())
  }
}

fn config_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
  app
    .path()
    .app_config_dir()
    .map(|dir| dir.join(name))
    .map_err(|error| error.to_string())
}

/// The folders from `folders.json`, or the one folder `folder.txt` kept before 0.2.6.
#[cfg(desktop)]
fn load(app: &AppHandle) -> Result<Saved, String> {
  if let Ok(text) = fs::read_to_string(config_file(app, "folders.json")?)
    && let Ok(saved) = serde_json::from_str(&text)
  {
    return Ok(saved);
  }
  Ok(match fs::read_to_string(config_file(app, "folder.txt")?) {
    Ok(text) if !text.trim().is_empty() => Saved::single(PathBuf::from(text.trim())),
    _ => Saved::default(),
  })
}

/// The phone app's workspace, created on first launch.
#[cfg(mobile)]
fn load(app: &AppHandle) -> Result<Saved, String> {
  let dir = app
    .path()
    .app_data_dir()
    .map_err(|error| error.to_string())?
    .join("Ground");
  fs::create_dir_all(&dir).map_err(io_error)?;
  Ok(Saved::single(dir))
}

fn read_saved<T>(app: &AppHandle, state: &Folders, read: impl FnOnce(&Saved) -> T) -> Result<T, String> {
  let mut saved = hold(&state.saved);
  if saved.is_none() {
    *saved = Some(load(app)?);
  }
  Ok(read(saved.as_ref().ok_or("No folders")?))
}

/// Changes the list and writes it to `folders.json`.
fn change_saved<T>(app: &AppHandle, state: &Folders, change: impl FnOnce(&mut Saved) -> T) -> Result<T, String> {
  let mut next = read_saved(app, state, Saved::clone)?;
  let result = change(&mut next);
  let mut saved = hold(&state.saved);
  if saved.as_ref() != Some(&next) {
    let file = config_file(app, "folders.json")?;
    if let Some(dir) = file.parent() {
      fs::create_dir_all(dir).map_err(io_error)?;
    }
    let text = serde_json::to_vec_pretty(&next).map_err(|error| error.to_string())?;
    replace_file(&file, &text).map_err(io_error)?;
    *saved = Some(next);
  }
  Ok(result)
}

pub fn at(app: &AppHandle, state: &Folders, folder: &str, path: &str) -> Result<PathBuf, String> {
  let root = read_saved(app, state, |saved| saved.path(folder).map(Path::to_path_buf))?;
  resolve(&root.ok_or("This folder is not open in Ground")?, path)
}

/// The folders on the list, and the one open last.
#[tauri::command(async)]
pub fn folder_all(app: AppHandle, state: State<'_, Folders>) -> Result<Workspaces, String> {
  read_saved(&app, &state, |saved| Workspaces {
    current: saved.current.clone(),
    folders: saved
      .folders
      .iter()
      .filter(|known| !known.removed)
      .map(Known::listed)
      .collect(),
  })
}

/// Shows the system folder picker and puts the choice on the list. It opens once its pages are
/// read (`folder_use`).
#[cfg(desktop)]
#[tauri::command]
pub async fn folder_pick(
  app: AppHandle,
  window: WebviewWindow,
  state: State<'_, Folders>,
) -> Result<Option<Picked>, String> {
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
  change_saved(&app, &state, |saved| saved.add(path)).map(Some)
}

/// Phones have no folder picker.
#[cfg(mobile)]
#[tauri::command]
pub fn folder_pick() -> Option<Picked> {
  None
}

/// Opens this folder at the next start; none for the app's own pages.
#[tauri::command(async)]
pub fn folder_use(app: AppHandle, state: State<'_, Folders>, folder: Option<String>) -> Result<(), String> {
  change_saved(&app, &state, |saved| saved.current = folder)
}

/// Takes a folder off the list. Its files stay.
#[tauri::command(async)]
pub fn folder_forget(app: AppHandle, state: State<'_, Folders>, folder: String) -> Result<(), String> {
  hold(&state.heads).retain(|(id, _), _| *id != folder);
  change_saved(&app, &state, |saved| saved.remove(&folder))
}

/// Where the front matter at the start of a note ends, past its closing `---` line. `whole` says
/// the bytes are the whole file, so the last line may have no line break.
fn head_end(bytes: &[u8], whole: bool) -> Option<usize> {
  let mut at = 0;
  for (index, line) in bytes.split_inclusive(|byte| *byte == b'\n').enumerate() {
    at += line.len();
    let text = line.trim_ascii_end();
    if index == 0 {
      if text != b"---" || line.len() > 5 {
        return None;
      }
    } else if text == b"---" && (whole || line.ends_with(b"\n")) {
      return Some(at);
    }
  }
  None
}

/// The front matter of a note with its `---` lines, or "" without any. Reads no more of the file
/// than that takes.
fn read_head(path: &Path) -> io::Result<String> {
  const BOM: &[u8] = b"\xEF\xBB\xBF";
  let mut file = File::open(path)?;
  let mut bytes = Vec::new();
  let mut take = 4096;
  loop {
    let read = file.by_ref().take(take).read_to_end(&mut bytes)?;
    let whole = (read as u64) < take;
    let text = bytes.strip_prefix(BOM).unwrap_or(&bytes);
    if let Some(end) = head_end(text, whole) {
      return Ok(String::from_utf8_lossy(&text[..end]).into_owned());
    }
    if whole || !text.starts_with(b"---") {
      return Ok(String::new());
    }
    take *= 4;
  }
}

/// A folder to list, notes to read, or files that only need their name.
enum Job {
  Dir { path: PathBuf, rel: String },
  Files(Vec<String>),
  Notes(Vec<Found>),
}

struct Found {
  path: PathBuf,
  rel: String,
  stamp: String,
  /// Changed long enough ago that another change would show in the stamp.
  settled: bool,
}

/// Notes one thread reads before it looks for more work.
const NOTES_AT_ONCE: usize = 64;

/// The notes, files and folders directly in a folder, as jobs. Dot names, `node_modules` and the
/// workspace's own `attachments` are left out (docs/format.md).
fn list_dir(path: &Path, rel: &str) -> io::Result<Vec<Job>> {
  let mut jobs = Vec::new();
  let mut files = Vec::new();
  let mut notes = Vec::new();
  let now = SystemTime::now();
  for item in fs::read_dir(path)? {
    let Ok(item) = item else { continue };
    let Ok(name) = item.file_name().into_string() else {
      continue;
    };
    if name.starts_with('.') || name == "node_modules" || (rel.is_empty() && name == "attachments") {
      continue;
    }
    let Ok(kind) = item.file_type() else { continue };
    let item_rel = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
    if kind.is_dir() {
      jobs.push(Job::Dir { path: item.path(), rel: item_rel });
      continue;
    }
    if !name.to_lowercase().ends_with(".md") {
      if opens(&name) {
        files.push(item_rel);
      }
      continue;
    }
    let meta = if kind.is_symlink() { fs::metadata(item.path()) } else { item.metadata() };
    let Ok(meta) = meta else { continue };
    if meta.is_dir() {
      continue;
    }
    let changed = meta.modified().unwrap_or(UNIX_EPOCH);
    let time = changed.duration_since(UNIX_EPOCH).unwrap_or_default();
    notes.push(Found {
      path: item.path(),
      rel: item_rel,
      stamp: format!("{}-{}", time.as_nanos(), meta.len()),
      settled: now.duration_since(changed).is_ok_and(|age| age > Duration::from_secs(3)),
    });
  }
  while !notes.is_empty() {
    let rest = notes.split_off(notes.len().min(NOTES_AT_ONCE));
    jobs.push(Job::Notes(std::mem::replace(&mut notes, rest)));
  }
  if !files.is_empty() {
    jobs.push(Job::Files(files));
  }
  Ok(jobs)
}

/// Jobs left, and how many threads are on one that can still add more.
struct Queue {
  jobs: Vec<Job>,
  busy: usize,
}

/// Every note and file under `root`, sorted by path, with several threads at once. `known` has the front
/// matter from the scan before; only notes whose stamp changed are read. Also gives what the next
/// scan can use.
fn scan_notes(root: &Path, known: &Heads, scan: &Scan) -> Result<(Vec<Note>, Heads), String> {
  let queue = Mutex::new(Queue {
    jobs: list_dir(root, "").map_err(io_error)?,
    busy: 0,
  });
  let ready = Condvar::new();
  let found = Mutex::new((Vec::new(), Heads::new()));
  let read_notes = |notes: Vec<Found>| {
    for note in notes {
      if scan.stop.load(Ordering::Relaxed) {
        return;
      }
      let head = match known.get(&note.rel) {
        Some((stamp, head)) if *stamp == note.stamp => Ok(head.clone()),
        _ => read_head(&note.path),
      };
      scan.count.fetch_add(1, Ordering::Relaxed);
      let mut found = hold(&found);
      // A note that cannot be read now still has its row; opening it says why.
      if let (Ok(head), true) = (&head, note.settled) {
        found.1.insert(note.rel.clone(), (note.stamp.clone(), head.clone()));
      }
      found.0.push(Note {
        head: head.unwrap_or_default(),
        path: note.rel,
        stamp: note.stamp,
      });
    }
  };
  let work = || {
    let mut left = hold(&queue);
    while !scan.stop.load(Ordering::Relaxed) {
      let Some(job) = left.jobs.pop() else {
        if left.busy == 0 {
          break;
        }
        left = ready.wait(left).unwrap_or_else(PoisonError::into_inner);
        continue;
      };
      left.busy += 1;
      drop(left);
      let more = match job {
        // A folder that cannot be read is left out.
        Job::Dir { path, rel } => list_dir(&path, &rel).unwrap_or_default(),
        Job::Files(files) => {
          hold(&found).0.extend(files.into_iter().map(|path| Note {
            head: String::new(),
            path,
            stamp: String::new(),
          }));
          Vec::new()
        }
        Job::Notes(notes) => {
          read_notes(notes);
          Vec::new()
        }
      };
      left = hold(&queue);
      left.jobs.extend(more);
      left.busy -= 1;
      ready.notify_all();
    }
    drop(left);
    ready.notify_all();
  };
  let threads = thread::available_parallelism().map_or(4, |count| count.get().clamp(2, 8));
  thread::scope(|scope| {
    for _ in 0..threads {
      scope.spawn(work);
    }
  });
  if scan.stop.load(Ordering::Relaxed) {
    return Err("Stopped".to_string());
  }
  let (mut notes, heads) = found.into_inner().unwrap_or_else(PoisonError::into_inner);
  notes.sort_unstable_by(|left: &Note, right| left.path.cmp(&right.path));
  Ok((notes, heads))
}

/// Every note and file under `path` in a folder, for the page tree. `scan` is a number the caller picks, to
/// follow it with `folder_scanned` and end it with `folder_scan_stop`.
#[tauri::command(async)]
pub fn folder_scan(
  app: AppHandle,
  state: State<'_, Folders>,
  folder: String,
  path: String,
  scan: u32,
) -> Result<Vec<Note>, String> {
  let root = at(&app, &state, &folder, &path)?;
  let progress = hold(&state.scans).entry(scan).or_default().clone();
  let key = (folder, path);
  let known = hold(&state.heads).get(&key).cloned().unwrap_or_default();
  let result = scan_notes(&root, &known, &progress);
  hold(&state.scans).remove(&scan);
  let (notes, heads) = result?;
  hold(&state.heads).insert(key, heads);
  Ok(notes)
}

/// How many notes a running scan has found.
#[tauri::command(async)]
pub fn folder_scanned(state: State<'_, Folders>, scan: u32) -> usize {
  hold(&state.scans)
    .get(&scan)
    .map_or(0, |progress| progress.count.load(Ordering::Relaxed))
}

/// Ends a scan, also one that is about to start.
#[tauri::command(async)]
pub fn folder_scan_stop(state: State<'_, Folders>, scan: u32) {
  let mut scans = hold(&state.scans);
  let progress = scans.entry(scan).or_default();
  progress.stop.store(true, Ordering::Relaxed);
}

/// `"dir"`, `"file"`, or nothing when the path does not exist.
#[tauri::command(async)]
pub fn folder_stat(app: AppHandle, state: State<'_, Folders>, folder: String, path: String) -> Result<Option<&'static str>, String> {
  let target = at(&app, &state, &folder, &path)?;
  Ok(match fs::metadata(target) {
    Ok(meta) if meta.is_dir() => Some("dir"),
    Ok(_) => Some("file"),
    Err(_) => None,
  })
}

#[tauri::command(async)]
pub fn folder_list(app: AppHandle, state: State<'_, Folders>, folder: String, path: String) -> Result<Vec<Entry>, String> {
  let mut entries = Vec::new();
  for item in fs::read_dir(at(&app, &state, &folder, &path)?).map_err(io_error)? {
    let item = item.map_err(io_error)?;
    let Ok(name) = item.file_name().into_string() else {
      continue;
    };
    let dir = item.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
    entries.push(Entry { name, dir });
  }
  Ok(entries)
}

#[tauri::command(async)]
pub fn folder_read(app: AppHandle, state: State<'_, Folders>, folder: String, path: String) -> Result<Response, String> {
  let bytes = fs::read(at(&app, &state, &folder, &path)?).map_err(io_error)?;
  Ok(Response::new(bytes))
}

fn header(request: &Request<'_>, name: &str) -> Result<String, String> {
  let value = request
    .headers()
    .get(name)
    .and_then(|value| value.to_str().ok())
    .ok_or_else(|| format!("Missing {name}"))?;
  percent_decode(value)
}

/// Writes the request body to the file named by the `x-folder` and `x-path` headers.
#[tauri::command(async)]
pub fn folder_write(app: AppHandle, state: State<'_, Folders>, request: Request<'_>) -> Result<(), String> {
  let target = at(&app, &state, &header(&request, "x-folder")?, &header(&request, "x-path")?)?;
  let bytes: Cow<'_, [u8]> = match request.body() {
    InvokeBody::Raw(bytes) => Cow::Borrowed(bytes),
    // Android has no raw request bodies: Tauri sends the bytes as a JSON array of numbers.
    InvokeBody::Json(value) => {
      Cow::Owned(Vec::<u8>::deserialize(value).map_err(|_| "Expected the file's bytes".to_string())?)
    }
  };
  replace_file(&target, &bytes).map_err(io_error)
}

#[tauri::command(async)]
pub fn folder_mkdir(app: AppHandle, state: State<'_, Folders>, folder: String, path: String) -> Result<(), String> {
  fs::create_dir_all(at(&app, &state, &folder, &path)?).map_err(io_error)
}

#[tauri::command(async)]
pub fn folder_remove(app: AppHandle, state: State<'_, Folders>, folder: String, path: String, recursive: bool) -> Result<(), String> {
  let target = at(&app, &state, &folder, &path)?;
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

  /// A folder for one test, gone when it ends.
  struct Temp(PathBuf);

  impl Temp {
    fn new(name: &str) -> Self {
      let dir = std::env::temp_dir().join(format!("ground-{name}-{}", std::process::id()));
      let _ = fs::remove_dir_all(&dir);
      fs::create_dir_all(&dir).unwrap();
      Temp(dir)
    }

    fn write(&self, path: &str, text: &str) {
      let file = self.0.join(path);
      fs::create_dir_all(file.parent().unwrap()).unwrap();
      fs::write(file, text).unwrap();
    }
  }

  impl Drop for Temp {
    fn drop(&mut self) {
      let _ = fs::remove_dir_all(&self.0);
    }
  }

  fn scan(dir: &Temp, known: &Heads) -> (Vec<(String, String)>, Heads) {
    let (notes, heads) = scan_notes(&dir.0, known, &Scan::default()).unwrap();
    (notes.into_iter().map(|note| (note.path, note.head)).collect(), heads)
  }

  #[test]
  fn writes_replace_the_file_and_leave_no_temp() {
    let dir = Temp::new("write");
    dir.write("Page.md", "old");
    replace_file(&dir.0.join("Page.md"), b"new").unwrap();
    assert_eq!(fs::read_to_string(dir.0.join("Page.md")).unwrap(), "new");
    assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 1);
  }

  #[test]
  fn a_scan_finds_the_notes_the_files_and_their_front_matter() {
    let dir = Temp::new("scan");
    dir.write("B.md", "---\nicon: x\n---\nText");
    dir.write("A/Deep/One.MD", "Text");
    dir.write("A/attachments/Two.md", "");
    dir.write("A/Report.PDF", "");
    dir.write("picture.png", "");
    dir.write("setup.exe", "");
    dir.write("no-extension", "");
    dir.write("attachments/No.pdf", "");
    dir.write("attachments/No.md", "");
    dir.write(".obsidian/No.md", "");
    dir.write("node_modules/pkg/README.md", "");
    let found = scan(&dir, &Heads::new()).0;
    let expected = [
      ("A/Deep/One.MD", ""),
      ("A/Report.PDF", ""),
      ("A/attachments/Two.md", ""),
      ("B.md", "---\nicon: x\n---\n"),
      ("picture.png", ""),
    ];
    assert_eq!(found, expected.map(|(path, head)| (path.to_string(), head.to_string())));
  }

  #[test]
  fn a_scan_finds_every_note_in_a_large_folder() {
    let dir = Temp::new("large");
    for index in 0..1000 {
      dir.write(&format!("{}/{index}.md", index % 30), "---\norder: a0\n---\n");
    }
    let found = scan(&dir, &Heads::new()).0;
    assert_eq!(found.len(), 1000);
    assert!(found.iter().all(|(_, head)| head == "---\norder: a0\n---\n"));
  }

  #[test]
  fn a_scan_reads_only_notes_that_changed() {
    let dir = Temp::new("again");
    dir.write("A.md", "---\nicon: x\n---\n");
    let long_ago = SystemTime::now() - Duration::from_secs(60);
    let file = File::options().write(true).open(dir.0.join("A.md")).unwrap();
    file.set_modified(long_ago).unwrap();
    drop(file);
    let mut heads = scan(&dir, &Heads::new()).1;
    heads.get_mut("A.md").unwrap().1 = "kept".to_string();
    let (found, again) = scan(&dir, &heads);
    assert_eq!(found[0].1, "kept");
    assert_eq!(again, heads);
    // Written just now: read, and not kept for the next scan.
    dir.write("A.md", "---\nicon: yy\n---\n");
    let (found, heads) = scan(&dir, &heads);
    assert_eq!(found[0].1, "---\nicon: yy\n---\n");
    assert!(heads.is_empty());
  }

  #[test]
  fn a_scan_stops_and_says_when_the_folder_is_gone() {
    let dir = Temp::new("stop");
    dir.write("A.md", "");
    let stopped = Scan { stop: AtomicBool::new(true), ..Scan::default() };
    assert_eq!(scan_notes(&dir.0, &Heads::new(), &stopped).unwrap_err(), "Stopped");
    let gone = scan_notes(&dir.0.join("gone"), &Heads::new(), &Scan::default());
    assert!(gone.unwrap_err().starts_with("NotFound: "));
  }

  #[test]
  fn front_matter_ends_at_its_closing_line() {
    let dir = Temp::new("head");
    let long = format!("---\ntitle: {}\n---\n", "x".repeat(20_000));
    let cases = [
      ("---\na: 1\n---\nText", "---\na: 1\n---\n"),
      ("---\r\na: 1\r\n---\r\nText", "---\r\na: 1\r\n---\r\n"),
      ("\u{feff}---\na: 1\n---\n", "---\na: 1\n---\n"),
      ("---\na: 1\n---", "---\na: 1\n---"),
      ("---\na: 1\n", ""),
      ("----\na: 1\n---\n", ""),
      ("Text\n---\na\n---\n", ""),
      ("", ""),
      (long.as_str(), long.as_str()),
    ];
    for (text, head) in cases {
      dir.write("Page.md", text);
      assert_eq!(read_head(&dir.0.join("Page.md")).unwrap(), head);
    }
  }

  #[test]
  fn folders_keep_their_id() {
    let mut saved = Saved::single(PathBuf::from("/home/jo/Notes"));
    assert_eq!(saved.current.as_deref(), Some("Notes"));
    assert!(!saved.add(PathBuf::from("/home/jo/Notes")).added);
    let other = saved.add(PathBuf::from("/work/Notes"));
    assert!(other.added);
    assert_eq!((other.folder.id.as_str(), other.folder.name.as_str()), ("Notes 2", "Notes"));
    saved.remove("Notes");
    assert_eq!(saved.current, None);
    assert_eq!(saved.path("Notes"), None);
    assert_eq!(saved.path("Notes 2"), Some(Path::new("/work/Notes")));
    let back = saved.add(PathBuf::from("/home/jo/Notes"));
    assert!(back.added);
    assert_eq!(back.folder.id, "Notes");
  }
}
