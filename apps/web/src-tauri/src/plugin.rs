//! Plugins from GitHub (web: lib/plugins/sources.ts). GitHub does not let web
//! pages read the files attached to a release, so the computer app reads them
//! here. Nothing is written or run: the page checks the files like those of a
//! zip and asks the user before the plugin starts.

use std::io::Read;
use std::time::Duration;

use reqwest::StatusCode;
use reqwest::blocking::{Client, Response};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// The largest size of each file, as in packages/plugin-api/src/limits.ts.
const MAIN_LIMIT: u64 = 5 * 1024 * 1024;
const MANIFEST_LIMIT: u64 = 64 * 1024;
const STYLES_LIMIT: u64 = 512 * 1024;
/// What GitHub says about a release: its notes and the list of its files.
const RELEASE_LIMIT: u64 = 2 * 1024 * 1024;

#[derive(Deserialize)]
struct Asset {
  browser_download_url: String,
  digest: Option<String>,
  name: String,
}

#[derive(Deserialize)]
struct Latest {
  #[serde(default)]
  assets: Vec<Asset>,
}

/// The files of a plugin, as attached to the latest release of its repo.
#[derive(Serialize)]
pub struct Release {
  main: String,
  manifest: String,
  styles: Option<String>,
}

fn text(error: impl std::fmt::Display) -> String {
  error.to_string()
}

/// `owner/repo` and nothing that could change the rest of the address.
fn check_repo(repo: &str) -> Result<(), String> {
  let plain = |part: &str| {
    !part.is_empty()
      && part.len() <= 100
      && part.chars().any(|c| c != '.')
      && part
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
  };
  match repo.split_once('/') {
    Some((owner, name)) if plain(owner) && plain(name) => Ok(()),
    _ => Err(format!("Not a GitHub repo: {repo}")),
  }
}

/// Reads at most `limit` bytes, whatever size the server gives.
fn read(from: impl Read, limit: u64, name: &str) -> Result<Vec<u8>, String> {
  let mut bytes = Vec::new();
  from.take(limit + 1).read_to_end(&mut bytes).map_err(text)?;
  if bytes.len() as u64 > limit {
    return Err(format!("{name} is larger than {} KB.", limit / 1024));
  }
  Ok(bytes)
}

/// GitHub gives the sha256 of files attached since 2025.
fn check_digest(asset: &Asset, bytes: &[u8]) -> Result<(), String> {
  let Some(wanted) = asset
    .digest
    .as_deref()
    .and_then(|digest| digest.strip_prefix("sha256:"))
  else {
    return Ok(());
  };
  let hash: String = Sha256::digest(bytes)
    .iter()
    .map(|byte| format!("{byte:02x}"))
    .collect();
  if hash.eq_ignore_ascii_case(wanted) {
    Ok(())
  } else {
    Err(format!("{} did not arrive whole. Try again.", asset.name))
  }
}

fn get(client: &Client, url: &str) -> Result<Response, String> {
  client
    .get(url)
    .send()
    .map_err(|_| "Could not reach GitHub.".to_string())
}

fn latest(client: &Client, repo: &str) -> Result<Latest, String> {
  let url = format!("https://api.github.com/repos/{repo}/releases/latest");
  let response = get(client, &url)?;
  match response.status() {
    StatusCode::NOT_FOUND => Err(format!("{repo} has no public release.")),
    StatusCode::FORBIDDEN | StatusCode::TOO_MANY_REQUESTS => {
      Err("GitHub allows no more requests for now. Try in an hour.".into())
    }
    status if status.is_success() => {
      let bytes = read(response, RELEASE_LIMIT, "The release")?;
      serde_json::from_slice(&bytes)
        .map_err(|_| "GitHub gave no release that can be read.".into())
    }
    status => Err(format!("GitHub answered with an error ({status}).")),
  }
}

/// A file of the release as text, or None when the release does not have it.
fn file(
  client: &Client,
  release: &Latest,
  name: &str,
  limit: u64,
) -> Result<Option<String>, String> {
  let Some(asset) = release.assets.iter().find(|asset| asset.name == name) else {
    return Ok(None);
  };
  if !asset.browser_download_url.starts_with("https://github.com/") {
    return Err(format!("GitHub gave no address for {name}."));
  }
  let response = get(client, &asset.browser_download_url)?;
  let status = response.status();
  if !status.is_success() {
    return Err(format!("GitHub answered with an error ({status})."));
  }
  let bytes = read(response, limit, name)?;
  check_digest(asset, &bytes)?;
  String::from_utf8(bytes)
    .map(Some)
    .map_err(|_| format!("{name} is not text."))
}

/// The plugin attached to the latest release of `repo`. None when the release
/// has no manifest.json: the page then reads the repo's files at its tag.
#[tauri::command(async)]
pub fn plugin_release(repo: String) -> Result<Option<Release>, String> {
  check_repo(&repo)?;
  let client = Client::builder()
    .user_agent("Ground desktop")
    .https_only(true)
    .connect_timeout(Duration::from_secs(20))
    .timeout(Duration::from_secs(60))
    .build()
    .map_err(text)?;
  let release = latest(&client, &repo)?;
  let Some(manifest) = file(&client, &release, "manifest.json", MANIFEST_LIMIT)? else {
    return Ok(None);
  };
  let Some(main) = file(&client, &release, "main.js", MAIN_LIMIT)? else {
    return Err(format!("There is no main.js in the release of {repo}."));
  };
  let styles = file(&client, &release, "styles.css", STYLES_LIMIT)?;
  Ok(Some(Release {
    main,
    manifest,
    styles,
  }))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn takes_only_owner_and_repo() {
    for repo in ["jiaweing/ground", "a/b.c_d-e"] {
      assert!(check_repo(repo).is_ok(), "{repo}");
    }
    for repo in [
      "", "ground", "/ground", "a/", "a/..", "../b", "a/b/c", "a/b?c", "a/b#c", "a/b%2f", "a b/c",
      "a@b/c",
    ] {
      assert!(check_repo(repo).is_err(), "{repo}");
    }
  }

  #[test]
  fn stops_reading_at_the_limit() {
    assert_eq!(read(&b"1234"[..], 4, "main.js").unwrap(), b"1234");
    assert!(read(&b"12345"[..], 4, "main.js").is_err());
    assert!(read(std::io::repeat(0), 1024, "main.js").is_err());
  }

  #[test]
  fn refuses_a_file_with_another_hash() {
    let asset = |digest: Option<&str>| Asset {
      browser_download_url: String::new(),
      digest: digest.map(str::to_string),
      name: "main.js".into(),
    };
    let hash = "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    assert!(check_digest(&asset(Some(hash)), b"abc").is_ok());
    assert!(check_digest(&asset(Some(hash)), b"abd").is_err());
    assert!(check_digest(&asset(None), b"abc").is_ok());
  }
}
