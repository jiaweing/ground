//! Sync between this computer and paired devices (web: lib/folder-sync.ts). The work is done by
//! the `ground` program, which also runs in a terminal: this file downloads it on first use,
//! starts it for the open folder and passes its lines on (apps/cli/src/sync-lines.ts says what
//! they mean).
//!
//! The program comes from the GitHub release of the version that is running, and is unpacked only
//! when it is signed with the same key as the app's updates (plugins.updater.pubkey in
//! tauri.conf.json) under its own name, which has the version in it.

use std::fs::{self, File};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use minisign_verify::{PublicKey, Signature};
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::folder::{self, Folders};

/// The kind of computer in the name of the download; empty where sync has no build.
const TARGET: &str = if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
  "windows-x64"
} else if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
  "macos-arm64"
} else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
  "linux-x64"
} else if cfg!(all(target_os = "linux", target_arch = "aarch64")) {
  "linux-arm64"
} else {
  ""
};

const PROGRAM: &str = if cfg!(windows) {
  "ground-sync.exe"
} else {
  "ground-sync"
};

/// The event with a line for the page.
const EVENT: &str = "sync";
/// How long the whole download may take.
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(30 * 60);
/// Time between two lines about the download.
const PROGRESS_EVERY: Duration = Duration::from_millis(200);
/// How long the program has to write what is left before it is ended.
const STOP_TIMEOUT: Duration = Duration::from_secs(4);
const STOPPED: &str = "Stopped";

struct Running {
  child: Child,
  folder: String,
  /// The last line with the whole status, for a page that starts to listen later.
  status: Arc<Mutex<Option<String>>>,
  stdin: ChildStdin,
}

#[derive(Default)]
pub struct FolderSync {
  running: Mutex<Option<Running>>,
  /// One start at a time.
  starting: Mutex<()>,
  /// Goes up with every start and stop, so an older start knows that it is not wanted any more.
  turn: AtomicU64,
}

/// What the page hears: a line of the program, or one of this file about it.
#[derive(Clone, Serialize)]
struct Line {
  folder: String,
  line: String,
}

fn text(error: impl std::fmt::Display) -> String {
  error.to_string()
}

fn hold<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
  lock.lock().unwrap_or_else(PoisonError::into_inner)
}

fn tell(app: &AppHandle, folder: &str, line: String) {
  let _ = app.emit(
    EVENT,
    Line {
      folder: folder.into(),
      line,
    },
  );
}

/// Both parts of a signature are minisign's text in base64, as the updater has them.
fn decoded(part: &str) -> Result<String, String> {
  String::from_utf8(STANDARD.decode(part.trim()).map_err(text)?).map_err(text)
}

/// Whether `bytes` is the file `name`, signed with the key.
fn check(bytes: &[u8], name: &str, signature: &str, public_key: &str) -> Result<(), String> {
  let key = PublicKey::decode(&decoded(public_key)?).map_err(text)?;
  let signature = Signature::decode(&decoded(signature)?).map_err(text)?;
  key
    .verify(bytes, &signature, false)
    .map_err(|_| "The download of sync is not signed by Ground".to_string())?;
  // The comment is part of what is signed: an older program cannot take the place of this one.
  let wanted = format!("file:{name}");
  if signature.trusted_comment().split('\t').any(|part| part == wanted) {
    Ok(())
  } else {
    Err("The download of sync is a different file".into())
  }
}

/// Unpacks the program to its place, which it only reaches whole.
fn unpack(packed: &[u8], program: &Path) -> Result<(), String> {
  let dir = program.parent().ok_or("No folder for sync")?;
  fs::create_dir_all(dir).map_err(text)?;
  let part = program.with_extension("part");
  let mut out = File::create(&part).map_err(text)?;
  io::copy(&mut flate2::read::GzDecoder::new(packed), &mut out).map_err(text)?;
  out.sync_all().map_err(text)?;
  drop(out);
  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(&part, fs::Permissions::from_mode(0o755)).map_err(text)?;
  }
  fs::rename(&part, program).map_err(text)
}

/// Removes the programs of other versions of the app.
fn remove_others(home: &Path, version: &str) {
  for entry in fs::read_dir(home).into_iter().flatten().flatten() {
    if entry.file_name() != version {
      let _ = fs::remove_dir_all(entry.path());
    }
  }
}

impl FolderSync {
  fn is_wanted(&self, turn: u64) -> bool {
    self.turn.load(Ordering::SeqCst) == turn
  }

  fn download(
    &self,
    url: &str,
    turn: u64,
    mut progress: impl FnMut(u64, u64),
  ) -> Result<Vec<u8>, String> {
    let mut response = reqwest::blocking::Client::builder()
      .user_agent("Ground desktop")
      .connect_timeout(Duration::from_secs(20))
      .timeout(DOWNLOAD_TIMEOUT)
      .build()
      .map_err(text)?
      .get(url)
      .send()
      .map_err(text)?;
    if !response.status().is_success() {
      return Err(format!("Download failed ({}): {url}", response.status()));
    }
    let total = response.content_length().unwrap_or(0);
    let mut bytes = Vec::with_capacity(usize::try_from(total).unwrap_or(0));
    let mut buffer = vec![0u8; 256 * 1024];
    let mut told: Option<Instant> = None;
    loop {
      if !self.is_wanted(turn) {
        return Err(STOPPED.into());
      }
      let read = response.read(&mut buffer).map_err(text)?;
      if read == 0 {
        return Ok(bytes);
      }
      bytes.extend_from_slice(&buffer[..read]);
      if told.is_none_or(|time| time.elapsed() > PROGRESS_EVERY) {
        told = Some(Instant::now());
        progress(bytes.len() as u64, total);
      }
    }
  }

  /// The program for this version of the app, downloaded when it is not there yet.
  fn program(&self, app: &AppHandle, folder: &str, turn: u64) -> Result<PathBuf, String> {
    if TARGET.is_empty() {
      return Err("Sync does not work on this kind of computer yet".into());
    }
    let version = app.package_info().version.to_string();
    let home = app.path().app_data_dir().map_err(text)?.join("sync");
    let program = home.join(&version).join(PROGRAM);
    if program.is_file() {
      return Ok(program);
    }
    let name = format!("ground-sync_{version}_{TARGET}.gz");
    let url = format!("https://github.com/jiaweing/ground/releases/download/v{version}/{name}");
    let progress = |loaded, total| {
      let line = json!({ "loaded": loaded, "total": total, "type": "download" });
      tell(app, folder, line.to_string());
    };
    progress(0, 0);
    let signature = self.download(&format!("{url}.sig"), turn, |_, _| {})?;
    let packed = self.download(&url, turn, progress)?;
    let config = app.config();
    let public_key = config
      .plugins
      .0
      .get("updater")
      .and_then(|updater| updater.get("pubkey"))
      .and_then(Value::as_str)
      .ok_or("The app has no update key")?;
    check(&packed, &name, &String::from_utf8_lossy(&signature), public_key)?;
    unpack(&packed, &program)?;
    remove_others(&home, &version);
    Ok(program)
  }

  /// Starts sync for a folder. Answers with the last status when it runs already.
  fn start(&self, app: &AppHandle, folder: &str, fresh: bool) -> Result<Option<String>, String> {
    let turn = self.turn.fetch_add(1, Ordering::SeqCst) + 1;
    let _one = hold(&self.starting);
    if !fresh
      && let Some(running) = hold(&self.running).as_mut()
      && running.folder == folder
      && matches!(running.child.try_wait(), Ok(None))
    {
      return Ok(hold(&running.status).clone());
    }
    self.end();
    let root = folder::at(app, &app.state::<Folders>(), folder, "")?;
    let program = self.program(app, folder, turn)?;
    if !self.is_wanted(turn) {
      return Err(STOPPED.into());
    }
    let mut command = Command::new(program);
    command
      .arg("--dir")
      .arg(root)
      .args(["sync", "--json"])
      .stdin(Stdio::piped())
      .stdout(Stdio::piped())
      .stderr(Stdio::piped());
    if fresh {
      command.arg("--new");
    }
    // An AppImage points this at its own libraries, which are not for other programs.
    if std::env::var_os("APPIMAGE").is_some() {
      command.env_remove("LD_LIBRARY_PATH");
    }
    #[cfg(windows)]
    {
      use std::os::windows::process::CommandExt;
      const CREATE_NO_WINDOW: u32 = 0x0800_0000;
      command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
      .spawn()
      .map_err(|error| format!("Sync did not start: {error}"))?;
    let (Some(stdin), Some(stdout), Some(stderr)) =
      (child.stdin.take(), child.stdout.take(), child.stderr.take())
    else {
      let _ = child.kill();
      return Err("Sync did not start".into());
    };
    let status = Arc::new(Mutex::new(None));
    let id = child.id();
    *hold(&self.running) = Some(Running {
      child,
      folder: folder.into(),
      status: status.clone(),
      stdin,
    });
    std::thread::spawn(move || {
      for line in BufReader::new(stderr).lines().map_while(Result::ok) {
        log::warn!("sync: {line}");
      }
    });
    let (app, folder) = (app.clone(), folder.to_string());
    std::thread::spawn(move || {
      for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let parsed: Value = serde_json::from_str(&line).unwrap_or_default();
        if parsed["type"] == "status" {
          *hold(&status) = Some(line.clone());
        }
        tell(&app, &folder, line);
      }
      app.state::<FolderSync>().ended(&app, &folder, id);
    });
    Ok(None)
  }

  /// The program ended by itself, unless it was stopped here.
  fn ended(&self, app: &AppHandle, folder: &str, id: u32) {
    let mut running = hold(&self.running);
    if running.as_ref().is_some_and(|one| one.child.id() == id)
      && let Some(mut one) = running.take()
    {
      drop(running);
      let _ = one.child.wait();
      tell(app, folder, json!({ "type": "stopped" }).to_string());
    }
  }

  /// Closes the program's input, which ends it once it has written what is left.
  fn end(&self) {
    let Some(Running {
      mut child, stdin, ..
    }) = hold(&self.running).take()
    else {
      return;
    };
    drop(stdin);
    let began = Instant::now();
    while began.elapsed() < STOP_TIMEOUT {
      if !matches!(child.try_wait(), Ok(None)) {
        return;
      }
      std::thread::sleep(Duration::from_millis(25));
    }
    let _ = child.kill();
    let _ = child.wait();
  }

  fn stop(&self) {
    self.turn.fetch_add(1, Ordering::SeqCst);
    self.end();
  }
}

/// Runs sync for a folder on the list, and stops it for another one. `fresh` pairs the folder
/// anew, as a new device. Answers with the last status line when sync runs already.
#[tauri::command]
pub async fn sync_start(
  app: AppHandle,
  folder: String,
  fresh: bool,
) -> Result<Option<String>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    app.state::<FolderSync>().start(&app, &folder, fresh)
  })
  .await
  .map_err(text)?
}

/// Passes a request on to the program.
#[tauri::command(async)]
pub fn sync_send(sync: State<'_, FolderSync>, folder: String, line: Value) -> Result<(), String> {
  let mut running = hold(&sync.running);
  let Some(one) = running.as_mut().filter(|one| one.folder == folder) else {
    return Err("Sync is not running".into());
  };
  writeln!(one.stdin, "{line}")
    .and_then(|()| one.stdin.flush())
    .map_err(text)
}

/// Stops sync, or the download of it.
#[tauri::command(async)]
pub fn sync_stop(sync: State<'_, FolderSync>) {
  sync.stop();
}

/// Stops sync when the app quits.
pub fn shutdown(app: &AppHandle) {
  app.state::<FolderSync>().stop();
}

#[cfg(test)]
mod tests {
  use super::*;

  /// A key made for this test, and a file signed with it.
  const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXkKUldRdlpCNnhyTVlFUnkxNmZ3L2JoWGgzZ2QxZk0zSS85ODFnREEwSWladzBEZVNmOWFLMjEzSloK";
  const SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZQpSVVF2WkI2eHJNWUVSd0h2eXIrNWV4ODZVQXZxSXJ5SVZXaE9KN0tZTGNHVHplY2xUa0dpaElTM0hIbkJSUmtvQTBOY0U3amJ5bVFtK1FkSWRnYlhQSWk0WDRHRmpLZUxGQU09CnRydXN0ZWQgY29tbWVudDogdGltZXN0YW1wOjE3NjczNDA4MDAJZmlsZTpncm91bmQtc3luY185LjkuOV90ZXN0Lmd6CmFHMjI0cFZLVjRyd0QrVUN0Zjh5dTF0TVVzbzFYR3VtRGE4QWI1WFNGMWtHSGV5WGRUZm9CaDg0RktQV084OURQTWtpUWE2c3hZMU5DNUdBNktJaEF3PT0K";
  const PACKED: &str = "H4sIAAAAAAACCivJSFUorsxLVigoyk8vSswFAGLr11sQAAAA";
  const NAME: &str = "ground-sync_9.9.9_test.gz";

  #[test]
  fn takes_only_the_signed_file() {
    let packed = STANDARD.decode(PACKED).unwrap();
    assert_eq!(check(&packed, NAME, SIGNATURE, KEY), Ok(()));
    let mut changed = packed.clone();
    changed[12] ^= 1;
    assert!(check(&changed, NAME, SIGNATURE, KEY).is_err());
    assert!(check(&packed, "ground-sync_9.9.10_test.gz", SIGNATURE, KEY).is_err());
    assert!(check(&packed, NAME, "", KEY).is_err());
  }

  #[test]
  fn unpacks_and_removes_older_programs() {
    let home = std::env::temp_dir().join(format!("ground-sync-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&home);
    fs::create_dir_all(home.join("9.9.8")).unwrap();
    let program = home.join("9.9.9").join(PROGRAM);
    unpack(&STANDARD.decode(PACKED).unwrap(), &program).unwrap();
    assert_eq!(fs::read_to_string(&program).unwrap(), "the sync program");
    remove_others(&home, "9.9.9");
    assert!(!home.join("9.9.8").exists());
    assert!(program.is_file());
    fs::remove_dir_all(&home).unwrap();
  }
}
