//! Ties a program to the app on Windows, so it ends when the app does, also
//! when the app is ended by force and no exit event comes: by the setup of a
//! newer version, by Task Manager or by a crash. A program that stays behind
//! keeps its own files locked.
//!
//! Windows ends every program of a job object once the last handle to the job
//! is closed. Only the app holds one, and Windows closes it with the app.

use std::io;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::process::Child;
use std::sync::OnceLock;

use windows_sys::Win32::System::JobObjects::{
  AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation, SetInformationJobObject,
};

static JOB: OnceLock<Result<OwnedHandle, String>> = OnceLock::new();

/// Makes `child` end with the app. Without it `child` still runs, so a
/// failure only goes into the log.
pub fn to_app(child: &Child) {
  let tied = match JOB.get_or_init(|| job().map_err(|error| error.to_string())) {
    Ok(job) => add(job, child).map_err(|error| error.to_string()),
    Err(error) => Err(error.clone()),
  };
  if let Err(error) = tied {
    log::warn!("program {} is not tied to the app: {error}", child.id());
  }
}

/// A job whose programs end when its handle is closed. Programs the app
/// starts do not inherit the handle, or they would keep the job open.
fn job() -> io::Result<OwnedHandle> {
  // SAFETY: both pointers may be null: default security and no name.
  let raw = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
  if raw.is_null() {
    return Err(io::Error::last_os_error());
  }
  // SAFETY: the handle is new, and nothing else owns it.
  let job = unsafe { OwnedHandle::from_raw_handle(raw) };
  // SAFETY: a plain C struct of numbers, for which zeros mean "no limit".
  let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  // SAFETY: the pointer and the size describe `limits`, which outlives the call.
  let set = unsafe {
    SetInformationJobObject(
      job.as_raw_handle(),
      JobObjectExtendedLimitInformation,
      (&raw const limits).cast(),
      size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
    )
  };
  if set == 0 {
    return Err(io::Error::last_os_error());
  }
  Ok(job)
}

fn add(job: &OwnedHandle, child: &Child) -> io::Result<()> {
  // SAFETY: both handles are open for as long as the borrows last.
  if unsafe { AssignProcessToJobObject(job.as_raw_handle(), child.as_raw_handle()) } == 0 {
    return Err(io::Error::last_os_error());
  }
  Ok(())
}

#[cfg(test)]
mod tests {
  use std::process::{Command, Stdio};
  use std::time::{Duration, Instant};

  use super::*;

  #[test]
  fn a_program_ends_with_its_job() {
    let mut child = Command::new("ping")
      .args(["-n", "60", "127.0.0.1"])
      .stdout(Stdio::null())
      .spawn()
      .unwrap();
    let job = job().unwrap();
    add(&job, &child).unwrap();
    assert!(child.try_wait().unwrap().is_none());
    drop(job);
    let began = Instant::now();
    while child.try_wait().unwrap().is_none() {
      if began.elapsed() > Duration::from_secs(10) {
        let _ = child.kill();
        panic!("the program outlived its job");
      }
      std::thread::sleep(Duration::from_millis(50));
    }
  }
}
