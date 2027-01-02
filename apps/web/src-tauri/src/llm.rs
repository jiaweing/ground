//! The chat model (web: lib/local-chat.ts) and the search model (web:
//! lib/embed-native.ts) on this computer. Downloads a pinned llama.cpp release
//! and a GGUF model from Hugging Face into the app's data folder, then runs
//! llama-server on 127.0.0.1; the page talks to its OpenAI-style API. Each job
//! has its own server, which stops after a while without use and when the app
//! quits, on Windows also when the app is ended by force (tie.rs).

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};

/// The llama.cpp release the app runs, and each platform's archive with its sha256.
const RELEASE: &str = "b13171";

#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
const RUNTIME: (&str, &str) = (
  "llama-b13171-bin-win-vulkan-x64.zip",
  "71436f810fce3195ce5f90603184cc14da31f5401c60d1624ef8c723ff74a0cd",
);
#[cfg(all(target_os = "windows", target_arch = "aarch64"))]
const RUNTIME: (&str, &str) = (
  "llama-b13171-bin-win-vulkan-arm64.zip",
  "4c2ad3b5f810514ab27c8ff7de22aa9d43df7abda6717867481056d79605c225",
);
#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
const RUNTIME: (&str, &str) = (
  "llama-b13171-bin-macos-arm64.tar.gz",
  "2aabc6be47f7287c30c734c6af2118a765b8e1db17bde84af3a34c134561d84b",
);
#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
const RUNTIME: (&str, &str) = (
  "llama-b13171-bin-macos-x64.tar.gz",
  "bae9cd399cb4d676a85c736edbc7c0ef4e186a5be615efd0b8d17bdaaff04b86",
);
#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
const RUNTIME: (&str, &str) = (
  "llama-b13171-bin-ubuntu-vulkan-x64.tar.gz",
  "40233e459624654c2d05cc4e43df51c3072be4ac255e3d83e69380fe1a2708b0",
);
#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
const RUNTIME: (&str, &str) = (
  "llama-b13171-bin-ubuntu-vulkan-arm64.tar.gz",
  "ca976ee4314b0555021d4592864b46f0529731bb13defbcd88d3b035d03c139f",
);

/// Android and other systems: llama.cpp publishes no build to download, so there is no runtime.
#[cfg(not(any(
  all(any(target_os = "windows", target_os = "macos", target_os = "linux"), any(target_arch = "x86_64", target_arch = "aarch64")),
)))]
const RUNTIME: (&str, &str) = ("", "");

#[cfg(windows)]
const SERVER: &str = "llama-server.exe";
#[cfg(not(windows))]
const SERVER: &str = "llama-server";

/// Tokens of conversation the server keeps: the question, the pages it reads and the answer.
const CONTEXT: &str = "8192";
/// Tokens of one text to search by, all read at once: what the search model takes.
const SEARCH_CONTEXT: &str = "2048";
const STOPPED: &str = "Stopped";

/// llama.cpp is downloaded and unpacked once for both jobs.
static UNPACKING: Mutex<()> = Mutex::new(());

/// What a model is run for. The page leaves it out for the chat model.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Job {
  #[default]
  Chat,
  Search,
}

impl Job {
  /// The folder of its models. Settings offers every file in the chat model's
  /// folder that is not in use for deletion, so the search model has its own.
  fn models(self) -> &'static str {
    match self {
      Job::Chat => "models",
      Job::Search => "search",
    }
  }

  fn log(self) -> &'static str {
    match self {
      Job::Chat => "server.log",
      Job::Search => "search.log",
    }
  }

  fn pid(self) -> &'static str {
    match self {
      Job::Chat => "server.pid",
      Job::Search => "search.pid",
    }
  }

  /// The server leaves memory after this long without use. The page stops the
  /// search model sooner; this is for a page that was closed or loaded again.
  fn idle(self) -> Duration {
    match self {
      Job::Chat => Duration::from_secs(10 * 60),
      Job::Search => Duration::from_secs(2 * 60),
    }
  }

  /// Loading a big model from a slow disk takes a while. The search model is
  /// small, and the page has another way to run it.
  fn start_timeout(self) -> Duration {
    match self {
      Job::Chat => Duration::from_secs(300),
      Job::Search => Duration::from_secs(60),
    }
  }

  /// How llama-server is run, besides the model and the address.
  fn arguments(self) -> Vec<&'static str> {
    match self {
      Job::Chat => vec!["--ctx-size", CONTEXT, "--no-webui", "--reasoning", "off"],
      Job::Search => vec![
        "--embedding",
        "--no-webui",
        // A text has to fit in one batch, and one is read at a time.
        "--ctx-size",
        SEARCH_CONTEXT,
        "--batch-size",
        SEARCH_CONTEXT,
        "--ubatch-size",
        SEARCH_CONTEXT,
        "--parallel",
        "1",
        "--cache-ram",
        "0",
        // The weights stay a mapped file, which the system can drop from memory:
        // no copy for the graphics card, and none laid out again for the processor.
        "--device",
        "none",
        "--no-repack",
        // Everything else on the computer goes first, and a waiting thread sleeps.
        "--prio",
        "-1",
        "--poll",
        "0",
      ],
    }
  }

  /// The search model does not use the graphics card, so its driver is not
  /// loaded either (a setting of the Vulkan loader).
  fn environment(self) -> Option<(&'static str, &'static str)> {
    match self {
      Job::Chat => None,
      Job::Search => Some(("VK_LOADER_DRIVERS_DISABLE", "*")),
    }
  }
}

struct Server {
  child: Child,
  file: String,
  port: u16,
}

/// The chat model and the search model, each with its own downloads and server.
pub struct Llm {
  chat: Engine,
  search: Engine,
}

impl Default for Llm {
  fn default() -> Self {
    Self {
      chat: Engine::new(Job::Chat),
      search: Engine::new(Job::Search),
    }
  }
}

impl Llm {
  fn of(&self, job: Option<Job>) -> &Engine {
    match job.unwrap_or_default() {
      Job::Chat => &self.chat,
      Job::Search => &self.search,
    }
  }
}

/// Downloads in progress and the running server of one job.
#[derive(Default)]
struct Engine {
  job: Job,
  loaded: AtomicU64,
  total: AtomicU64,
  active: AtomicBool,
  cancel: AtomicBool,
  /// One download at a time.
  downloads: Mutex<()>,
  /// One server start at a time.
  starting: Mutex<()>,
  server: Mutex<Option<Server>>,
  /// Seconds since 1970 of the last use.
  last_use: AtomicU64,
}

#[derive(Serialize)]
pub struct Machine {
  ram: u64,
  unified: bool,
  vram: u64,
}

#[derive(Serialize)]
pub struct Progress {
  loaded: u64,
  total: u64,
}

fn now() -> u64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|time| time.as_secs())
    .unwrap_or(0)
}

fn text(error: impl std::fmt::Display) -> String {
  error.to_string()
}

/// The folder llama.cpp, the models and the servers' logs live in.
fn root(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().app_data_dir().map_err(text)?.join("llama"))
}

fn models_dir(home: &Path, job: Job) -> Result<PathBuf, String> {
  let dir = home.join(job.models());
  fs::create_dir_all(&dir).map_err(text)?;
  Ok(dir)
}

/// Model files are plain names like `gemma-4-E4B-it-Q4_K_M.gguf`.
fn check_file(file: &str) -> Result<(), String> {
  let plain = !file.is_empty()
    && !file.starts_with('.')
    && file
      .chars()
      .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
  if plain && file.ends_with(".gguf") {
    Ok(())
  } else {
    Err(format!("Not a model file: {file}"))
  }
}

/// Models only come from Hugging Face, and the URL must end in the file's name.
fn check_url(url: &str, file: &str) -> Result<(), String> {
  if url.starts_with("https://huggingface.co/") && url.ends_with(&format!("/{file}")) {
    Ok(())
  } else {
    Err(format!("Not a Hugging Face model address: {url}"))
  }
}

fn client(timeout: Option<Duration>) -> Result<reqwest::blocking::Client, String> {
  reqwest::blocking::Client::builder()
    .user_agent("Ground desktop")
    .connect_timeout(Duration::from_secs(20))
    .timeout(timeout)
    .build()
    .map_err(text)
}

impl Engine {
  fn new(job: Job) -> Self {
    Self {
      job,
      ..Self::default()
    }
  }

  /// Downloads `url` to `dest`, through `dest.part` so a cut download never
  /// looks finished. A `.part` left by a failed download resumes. Returns the
  /// sha256 of the whole file when `hash` is set.
  fn fetch(&self, url: &str, dest: &Path, hash: bool) -> Result<Option<String>, String> {
    let part = dest.with_extension(format!(
      "{}.part",
      dest.extension().and_then(|ext| ext.to_str()).unwrap_or("")
    ));
    let have = if hash {
      0
    } else {
      fs::metadata(&part).map(|meta| meta.len()).unwrap_or(0)
    };
    let mut request = client(None)?.get(url);
    if have > 0 {
      request = request.header(reqwest::header::RANGE, format!("bytes={have}-"));
    }
    let mut response = request.send().map_err(text)?;
    let status = response.status();
    if have > 0 && status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
      // The last try got the whole file but did not finish renaming it.
      fs::rename(&part, dest).map_err(text)?;
      return Ok(None);
    }
    if !status.is_success() {
      return Err(format!("Download failed ({status}): {url}"));
    }
    let resumed = have > 0 && status == reqwest::StatusCode::PARTIAL_CONTENT;
    let mut out = if resumed {
      fs::OpenOptions::new().append(true).open(&part).map_err(text)?
    } else {
      File::create(&part).map_err(text)?
    };
    let start = if resumed { have } else { 0 };
    self.loaded.store(start, Ordering::Relaxed);
    self
      .total
      .store(start + response.content_length().unwrap_or(0), Ordering::Relaxed);
    let mut digest = Sha256::new();
    let mut buffer = vec![0u8; 256 * 1024];
    loop {
      if self.cancel.load(Ordering::Relaxed) {
        drop(out);
        let _ = fs::remove_file(&part);
        return Err(STOPPED.into());
      }
      let read = response.read(&mut buffer).map_err(text)?;
      if read == 0 {
        break;
      }
      out.write_all(&buffer[..read]).map_err(text)?;
      if hash {
        digest.update(&buffer[..read]);
      }
      self.loaded.fetch_add(read as u64, Ordering::Relaxed);
    }
    out.flush().map_err(text)?;
    drop(out);
    let total = self.total.load(Ordering::Relaxed);
    let loaded = self.loaded.load(Ordering::Relaxed);
    if total > 0 && loaded < total {
      return Err(format!("The download stopped early: {url}"));
    }
    fs::rename(&part, dest).map_err(text)?;
    Ok(hash.then(|| digest.finalize().iter().map(|b| format!("{b:02x}")).collect()))
  }

  /// The llama-server program, downloading and checking llama.cpp first when missing.
  fn runtime(&self, home: &Path) -> Result<PathBuf, String> {
    let _one = UNPACKING.lock().map_err(text)?;
    let dir = home.join(RELEASE);
    if let Some(found) = find(&dir, SERVER) {
      return Ok(found);
    }
    let (name, sha) = RUNTIME;
    if name.is_empty() {
      return Err("Models run with llama.cpp only in the desktop app on a computer".into());
    }
    let downloads = home.join("downloads");
    fs::create_dir_all(&downloads).map_err(text)?;
    let archive = downloads.join(name);
    let url = format!("https://github.com/ggml-org/llama.cpp/releases/download/{RELEASE}/{name}");
    let got = self.fetch(&url, &archive, true)?.unwrap_or_default();
    if got != sha {
      let _ = fs::remove_file(&archive);
      return Err(format!("llama.cpp did not match its checksum: {name}"));
    }
    let unpack = home.join(format!("{RELEASE}.unpack"));
    let _ = fs::remove_dir_all(&unpack);
    fs::create_dir_all(&unpack).map_err(text)?;
    extract(&archive, &unpack)?;
    let _ = fs::remove_file(&archive);
    let _ = fs::remove_dir_all(&dir);
    fs::rename(&unpack, &dir).map_err(text)?;
    find(&dir, SERVER).ok_or_else(|| format!("llama.cpp has no {SERVER}"))
  }

  /// llama.cpp and the model, each downloaded when missing.
  fn ensure(&self, home: &Path, file: &str, url: &str) -> Result<(PathBuf, PathBuf), String> {
    check_file(file)?;
    check_url(url, file)?;
    let _one = self.downloads.lock().map_err(text)?;
    self.cancel.store(false, Ordering::Relaxed);
    self.active.store(true, Ordering::Relaxed);
    let result = (|| {
      let server = self.runtime(home)?;
      let model = models_dir(home, self.job)?.join(file);
      if !model.exists() {
        self.fetch(url, &model, false)?;
      }
      Ok((server, model))
    })();
    self.active.store(false, Ordering::Relaxed);
    result
  }

  fn stop_server(&self) {
    if let Ok(mut server) = self.server.lock()
      && let Some(mut running) = server.take()
    {
      let _ = running.child.kill();
      let _ = running.child.wait();
    }
  }

  fn start(&self, home: &Path, file: &str, url: &str) -> Result<u16, String> {
    self.last_use.store(now(), Ordering::Relaxed);
    let _one = self.starting.lock().map_err(text)?;
    {
      let mut server = self.server.lock().map_err(text)?;
      if let Some(running) = server.as_mut() {
        let alive = matches!(running.child.try_wait(), Ok(None));
        if alive && running.file == file {
          return Ok(running.port);
        }
      }
    }
    let (program, model) = self.ensure(home, file, url)?;
    self.stop_server();
    stop_orphan(home, self.job);
    let port = TcpListener::bind("127.0.0.1:0")
      .and_then(|listener| listener.local_addr())
      .map_err(text)?
      .port();
    let log_path = home.join(self.job.log());
    let log = File::create(&log_path).map_err(text)?;
    let mut command = Command::new(&program);
    command
      .arg("--model")
      .arg(&model)
      .args(["--host", "127.0.0.1", "--port", &port.to_string()])
      .args(self.job.arguments())
      .envs(self.job.environment())
      .current_dir(program.parent().unwrap_or(Path::new(".")))
      .stdin(Stdio::null())
      .stdout(log.try_clone().map_err(text)?)
      .stderr(log);
    #[cfg(windows)]
    {
      use std::os::windows::process::CommandExt;
      const CREATE_NO_WINDOW: u32 = 0x0800_0000;
      command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command.spawn().map_err(|error| format!("llama-server did not start: {error}"))?;
    #[cfg(windows)]
    crate::tie::to_app(&child);
    let _ = fs::write(home.join(self.job.pid()), child.id().to_string());
    let health = format!("http://127.0.0.1:{port}/health");
    let http = client(Some(Duration::from_secs(5)))?;
    let began = Instant::now();
    loop {
      if let Ok(Some(status)) = child.try_wait() {
        return Err(format!(
          "llama-server stopped ({status}): {}",
          tail(&log_path)
        ));
      }
      if http
        .get(&health)
        .send()
        .is_ok_and(|response| response.status().is_success())
      {
        break;
      }
      let cancelled = self.cancel.load(Ordering::Relaxed);
      if cancelled || began.elapsed() > self.job.start_timeout() {
        let _ = child.kill();
        let _ = child.wait();
        if cancelled {
          return Err(STOPPED.into());
        }
        return Err(format!("The model took too long to load: {}", tail(&log_path)));
      }
      std::thread::sleep(Duration::from_millis(100));
    }
    self.last_use.store(now(), Ordering::Relaxed);
    *self.server.lock().map_err(text)? = Some(Server {
      child,
      file: file.to_string(),
      port,
    });
    Ok(port)
  }

  /// Stops the current download. The search model stops altogether, also when
  /// it is only just starting; the chat model that runs stays.
  fn cancel(&self) {
    match self.job {
      Job::Chat => {
        if self.active.load(Ordering::Relaxed) {
          self.cancel.store(true, Ordering::Relaxed);
        }
      }
      Job::Search => {
        self.cancel.store(true, Ordering::Relaxed);
        self.stop_server();
      }
    }
  }

  /// Stops the server once it was not used for a while.
  fn rest(&self) {
    let idle = now().saturating_sub(self.last_use.load(Ordering::Relaxed));
    if idle > self.job.idle().as_secs() {
      self.stop_server();
    }
  }
}

/// The first file called `name` under `dir`.
fn find(dir: &Path, name: &str) -> Option<PathBuf> {
  for entry in fs::read_dir(dir).ok()?.flatten() {
    let path = entry.path();
    if path.is_dir() {
      if let Some(found) = find(&path, name) {
        return Some(found);
      }
    } else if entry.file_name() == name {
      return Some(path);
    }
  }
  None
}

fn extract(archive: &Path, dest: &Path) -> Result<(), String> {
  let input = File::open(archive).map_err(text)?;
  if archive.to_string_lossy().ends_with(".zip") {
    zip::ZipArchive::new(input)
      .and_then(|mut zip| zip.extract(dest))
      .map_err(text)
  } else {
    tar::Archive::new(flate2::read::GzDecoder::new(input))
      .unpack(dest)
      .map_err(text)
  }
}

/// The end of the server's log, for an error message.
fn tail(path: &Path) -> String {
  let log = fs::read_to_string(path).unwrap_or_default();
  let lines: Vec<&str> = log.lines().filter(|line| !line.trim().is_empty()).collect();
  lines[lines.len().saturating_sub(6)..].join("\n")
}

/// Stops a llama-server left running when the app last closed without quitting cleanly.
fn stop_orphan(home: &Path, job: Job) {
  let pid_path = home.join(job.pid());
  let Some(pid) = fs::read_to_string(&pid_path)
    .ok()
    .and_then(|pid| pid.trim().parse::<u32>().ok())
  else {
    return;
  };
  let _ = fs::remove_file(&pid_path);
  let pid = sysinfo::Pid::from_u32(pid);
  let mut system = sysinfo::System::new();
  system.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
  if let Some(process) = system.process(pid)
    && process.name().to_string_lossy().starts_with("llama-server")
  {
    process.kill();
  }
}

/// The largest graphics card memory in bytes, 0 when none is found.
fn vram() -> u64 {
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    let output = Command::new("reg")
      .args([
        "query",
        r"HKLM\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}",
        "/s",
        "/v",
        "HardwareInformation.qwMemorySize",
      ])
      .creation_flags(0x0800_0000)
      .output();
    output
      .map(|out| {
        String::from_utf8_lossy(&out.stdout)
          .lines()
          .filter_map(|line| line.split_whitespace().last()?.strip_prefix("0x").map(str::to_owned))
          .filter_map(|hex| u64::from_str_radix(&hex, 16).ok())
          .max()
          .unwrap_or(0)
      })
      .unwrap_or(0)
  }
  #[cfg(target_os = "linux")]
  {
    let nvidia = Command::new("nvidia-smi")
      .args(["--query-gpu=memory.total", "--format=csv,noheader,nounits"])
      .output()
      .map(|out| {
        String::from_utf8_lossy(&out.stdout)
          .lines()
          .filter_map(|line| line.trim().parse::<u64>().ok())
          .map(|mib| mib * 1024 * 1024)
          .max()
          .unwrap_or(0)
      })
      .unwrap_or(0);
    let amd = fs::read_dir("/sys/class/drm")
      .map(|cards| {
        cards
          .flatten()
          .filter_map(|card| {
            fs::read_to_string(card.path().join("device/mem_info_vram_total"))
              .ok()?
              .trim()
              .parse::<u64>()
              .ok()
          })
          .max()
          .unwrap_or(0)
      })
      .unwrap_or(0);
    nvidia.max(amd)
  }
  #[cfg(not(any(windows, target_os = "linux")))]
  {
    0
  }
}

/// This computer's memory and graphics card, for picking the model's quantization.
#[tauri::command]
pub async fn llm_machine() -> Result<Machine, String> {
  tauri::async_runtime::spawn_blocking(|| {
    let mut system = sysinfo::System::new();
    system.refresh_memory();
    Machine {
      ram: system.total_memory(),
      unified: cfg!(all(target_os = "macos", target_arch = "aarch64")),
      vram: vram(),
    }
  })
  .await
  .map_err(text)
}

/// The downloaded model files.
#[tauri::command]
pub fn llm_files(app: AppHandle, job: Option<Job>) -> Result<Vec<String>, String> {
  let mut files: Vec<String> = fs::read_dir(models_dir(&root(&app)?, job.unwrap_or_default())?)
    .map_err(text)?
    .flatten()
    .filter_map(|entry| entry.file_name().into_string().ok())
    .filter(|name| name.ends_with(".gguf"))
    .collect();
  files.sort();
  Ok(files)
}

/// Downloads llama.cpp and the model `file` from `url` when missing.
#[tauri::command]
pub async fn llm_download(app: AppHandle, file: String, url: String, job: Option<Job>) -> Result<(), String> {
  tauri::async_runtime::spawn_blocking(move || {
    app.state::<Llm>().of(job).ensure(&root(&app)?, &file, &url).map(|_| ())
  })
  .await
  .map_err(text)?
}

/// How far the current download is, or nothing when none runs.
#[tauri::command]
pub fn llm_progress(llm: State<'_, Llm>, job: Option<Job>) -> Option<Progress> {
  let engine = llm.of(job);
  engine.active.load(Ordering::Relaxed).then(|| Progress {
    loaded: engine.loaded.load(Ordering::Relaxed),
    total: engine.total.load(Ordering::Relaxed),
  })
}

/// Stops the current download, and the search model with it.
#[tauri::command]
pub fn llm_cancel(llm: State<'_, Llm>, job: Option<Job>) {
  llm.of(job).cancel();
}

/// Runs llama-server with the model `file`, downloading what is missing, and returns its port.
#[tauri::command]
pub async fn llm_start(app: AppHandle, file: String, url: String, job: Option<Job>) -> Result<u16, String> {
  tauri::async_runtime::spawn_blocking(move || app.state::<Llm>().of(job).start(&root(&app)?, &file, &url))
    .await
    .map_err(text)?
}

/// Removes downloaded model files; the one running stays.
#[tauri::command]
pub fn llm_delete(
  app: AppHandle,
  llm: State<'_, Llm>,
  files: Vec<String>,
  job: Option<Job>,
) -> Result<(), String> {
  let engine = llm.of(job);
  let running = engine
    .server
    .lock()
    .map_err(text)?
    .as_ref()
    .map(|server| server.file.clone());
  let dir = models_dir(&root(&app)?, engine.job)?;
  for file in files {
    check_file(&file)?;
    if running.as_deref() == Some(file.as_str()) {
      continue;
    }
    match fs::remove_file(dir.join(&file)) {
      Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(text(error)),
      _ => {}
    }
    let _ = fs::remove_file(dir.join(format!("{file}.part")));
  }
  Ok(())
}

/// Stops each server once it was not used for a while.
pub fn watch_idle(app: AppHandle) {
  std::thread::spawn(move || {
    loop {
      std::thread::sleep(Duration::from_secs(30));
      let llm = app.state::<Llm>();
      llm.chat.rest();
      llm.search.rest();
    }
  });
}

/// Stops the servers when the app quits.
pub fn shutdown(app: &AppHandle) {
  let llm = app.state::<Llm>();
  for engine in [&llm.chat, &llm.search] {
    engine.stop_server();
    // One that is still loading its model is known only by its number.
    if let Ok(dir) = root(app) {
      stop_orphan(&dir, engine.job);
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn checks_names_and_addresses() {
    assert!(check_file("gemma-4-E4B-it-Q4_K_M.gguf").is_ok());
    assert!(check_file("../x.gguf").is_err());
    assert!(check_file("a/b.gguf").is_err());
    assert!(check_file("x.exe").is_err());
    let url = "https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/resolve/main/x.gguf";
    assert!(check_url(url, "x.gguf").is_ok());
    assert!(check_url("https://example.com/x.gguf", "x.gguf").is_err());
  }

  #[test]
  fn the_page_names_the_job() {
    let job = |name: &str| serde_json::from_value::<Option<Job>>(serde_json::json!(name)).ok();
    assert_eq!(job("search"), Some(Some(Job::Search)));
    assert_eq!(job("chat"), Some(Some(Job::Chat)));
    assert_eq!(job("other"), None);
    let llm = Llm::default();
    assert_eq!(llm.of(None).job, Job::Chat);
    assert_eq!(llm.of(Some(Job::Search)).job, Job::Search);
  }

  #[test]
  fn the_jobs_share_no_file() {
    let (chat, search) = (Job::Chat, Job::Search);
    assert_ne!(chat.models(), search.models());
    assert_ne!(chat.log(), search.log());
    assert_ne!(chat.pid(), search.pid());
  }

  #[test]
  fn a_cancel_is_for_one_job() {
    let llm = Llm::default();
    llm.chat.active.store(true, Ordering::Relaxed);
    llm.search.cancel();
    assert!(!llm.chat.cancel.load(Ordering::Relaxed));
    assert!(llm.search.cancel.load(Ordering::Relaxed));
    llm.chat.cancel();
    assert!(llm.chat.cancel.load(Ordering::Relaxed));
  }

  /// Downloads llama.cpp and the search model (334 MB) into `LLM_TEST_HOME` and
  /// checks that a question is as close to three passages as in the original model
  /// (the example on https://huggingface.co/google/embeddinggemma-300m):
  /// `LLM_TEST_HOME=... cargo test --release finds_by_meaning -- --ignored --nocapture`.
  #[test]
  #[ignore]
  fn finds_by_meaning() {
    let home = PathBuf::from(std::env::var("LLM_TEST_HOME").expect("LLM_TEST_HOME"));
    let file = "embeddinggemma-300M-Q8_0.gguf";
    let url = format!(
      "https://huggingface.co/ggml-org/embeddinggemma-300M-GGUF/resolve/0f741b5a6585bd53aeb15cd1372c56f2a0f65e12/{file}"
    );
    let llm = Llm::default();
    let began = Instant::now();
    let port = llm.search.start(&home, file, &url).expect("start");
    println!("ready on port {port} after {:?}", began.elapsed());
    let http = client(Some(Duration::from_secs(120))).unwrap();
    let embed = |input: &str| -> Vec<f64> {
      let answer: serde_json::Value = http
        .post(format!("http://127.0.0.1:{port}/v1/embeddings"))
        .json(&serde_json::json!({ "encoding_format": "float", "input": [input] }))
        .send()
        .expect("ask")
        .json()
        .expect("json");
      serde_json::from_value(answer["data"][0]["embedding"].clone()).expect("a vector")
    };
    let passages = [
      ("Venus is often called Earth's twin because of its similar size and proximity.", 0.301),
      ("Mars, known for its reddish appearance, is often referred to as the Red Planet.", 0.636),
      ("Saturn, famous for its rings, is sometimes mistaken for the Red Planet.", 0.489),
    ];
    let query = embed("task: search result | query: Which planet is known as the Red Planet?");
    assert_eq!(query.len(), 768);
    // The vectors have length 1, so this is how close they are.
    for (passage, original) in passages {
      let vector = embed(&format!("title: none | text: {passage}"));
      let close: f64 = vector.iter().zip(&query).map(|(a, b)| a * b).sum();
      println!("closeness {close:.3}, in the original model {original}: {passage}");
      assert!((close - original).abs() < 0.05);
    }
    let began = Instant::now();
    let long = format!("title: Note | text: {}", "A line of text in the note. ".repeat(20));
    for _ in 0..20 {
      embed(&long);
    }
    println!("{:.1} passages a second", 20.0 / began.elapsed().as_secs_f64());
    llm.search.stop_server();
  }

  /// Downloads llama.cpp and Gemma 4 E2B (3 GB) into `LLM_TEST_HOME` and asks one
  /// question: `LLM_TEST_HOME=... cargo test --release downloads_starts -- --ignored --nocapture`.
  #[test]
  #[ignore]
  fn downloads_starts_and_answers() {
    let home = PathBuf::from(std::env::var("LLM_TEST_HOME").expect("LLM_TEST_HOME"));
    let file = "gemma-4-E2B-it-Q4_K_M.gguf";
    let url = format!("https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/resolve/main/{file}");
    let llm = Llm::default().chat;
    let began = Instant::now();
    let port = llm.start(&home, file, &url).expect("start");
    println!("ready on port {port} after {:?}", began.elapsed());
    assert_eq!(llm.start(&home, file, &url).expect("again"), port);
    let answer: serde_json::Value = client(Some(Duration::from_secs(120)))
      .unwrap()
      .post(format!("http://127.0.0.1:{port}/v1/chat/completions"))
      .json(&serde_json::json!({
        "model": file,
        "messages": [{ "role": "user", "content": "What is the capital of Poland? One word." }],
        "max_tokens": 20
      }))
      .send()
      .expect("ask")
      .json()
      .expect("json");
    let text = answer["choices"][0]["message"]["content"].as_str().unwrap_or("");
    println!("answer: {text}");
    assert!(text.to_lowercase().contains("warsaw"));
    llm.stop_server();
  }
}
