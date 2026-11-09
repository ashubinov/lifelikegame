//! Native file watcher for the vault (docs/obsidian.md "Two-way sync rules").
//!
//! Raw `notify` events are noisy (an editor save is several events, Obsidian writes temp files),
//! so they are collected and flushed as one batch after a short quiet period. Each batch item says
//! whether the path *exists now*; the frontend re-reads and diffs against its index, so the exact
//! event kind does not matter and a lost event is harmless.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::mpsc;
use std::time::Duration;

use notify::{recommended_watcher, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::vault::{is_ignored_path, VaultConfig};

/// Name of the Tauri event the frontend listens to.
pub const EVENT: &str = "vault://changed";
/// Events closer together than this are merged into one batch.
const QUIET: Duration = Duration::from_millis(250);
/// A batch is flushed after this long even if events keep coming.
const MAX_WAIT: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, Serialize, PartialEq, Eq, PartialOrd, Ord)]
pub struct Change {
    pub path: String,
    /// `present` (created or modified) or `missing` (deleted, or the old name of a rename).
    pub state: &'static str,
}

/// Keeps the OS watcher (and its forwarding thread) alive; dropping it stops both.
pub struct VaultWatcher {
    _watcher: RecommendedWatcher,
}

impl VaultWatcher {
    pub fn start(app: AppHandle, config: &VaultConfig) -> notify::Result<Self> {
        let (tx, rx) = mpsc::channel::<PathBuf>();
        let mut watcher = recommended_watcher(move |event: notify::Result<notify::Event>| {
            if let Ok(event) = event {
                for path in event.paths {
                    let _ = tx.send(path);
                }
            }
        })?;
        watcher.watch(&config.root, RecursiveMode::Recursive)?;

        let config = config.clone();
        std::thread::spawn(move || {
            let mut pending: BTreeSet<String> = BTreeSet::new();
            // Wait for the first event, then keep collecting until things go quiet.
            while let Ok(first) = rx.recv() {
                collect(&config, &mut pending, &first);
                let started = std::time::Instant::now();
                // A timeout or a closed channel both end the batch.
                while let Ok(path) = rx.recv_timeout(QUIET) {
                    collect(&config, &mut pending, &path);
                    if started.elapsed() >= MAX_WAIT {
                        break;
                    }
                }
                if pending.is_empty() {
                    continue;
                }
                let changes: Vec<Change> = std::mem::take(&mut pending)
                    .into_iter()
                    .map(|path| {
                        let state = if config.abs(&path).exists() {
                            "present"
                        } else {
                            "missing"
                        };
                        Change { path, state }
                    })
                    .collect();
                if let Err(error) = app.emit(EVENT, changes) {
                    log::warn!("could not emit vault changes: {error}");
                }
            }
        });

        Ok(Self { _watcher: watcher })
    }
}

fn collect(config: &VaultConfig, pending: &mut BTreeSet<String>, abs: &std::path::Path) {
    if let Some(rel) = config.rel_of(abs) {
        if !rel.is_empty() && !is_ignored_path(&rel) {
            pending.insert(rel);
        }
    }
}
