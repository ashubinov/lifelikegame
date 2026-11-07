//! Safety copy of the database taken *before* pending migrations run
//! (docs/build-release.md "Data safety on upgrade").
//!
//! `tauri-plugin-sql` runs migrations lazily when the frontend opens the database, so
//! this runs earlier, in `setup`. A small marker file remembers the newest migration
//! number this installation has seen. When the binary knows a newer one and a database
//! already exists, we copy it to `backups/pre-migration-<N>.db` first.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const MARKER_FILE: &str = ".known-migration";

fn read_marker(path: &Path) -> Option<i64> {
    fs::read_to_string(path).ok()?.trim().parse().ok()
}

fn write_marker(path: &Path, version: i64) -> io::Result<()> {
    fs::write(path, version.to_string())
}

/// Copies `<name>` to `<dest>`; a missing source is not an error (returns `false`).
fn copy_if_exists(from: &Path, to: &Path) -> io::Result<bool> {
    if from.exists() {
        fs::copy(from, to)?;
        Ok(true)
    } else {
        Ok(false)
    }
}

/// Backs up the database when this build carries migrations the installation has not
/// seen yet. Returns the path of the new backup, or `None` when nothing was copied
/// (fresh install, already up to date, or a backup for this version already exists).
pub fn backup_before_migration(
    data_dir: &Path,
    db_file: &str,
    latest_version: i64,
) -> io::Result<Option<PathBuf>> {
    fs::create_dir_all(data_dir)?;
    let db_path = data_dir.join(db_file);
    let marker_path = data_dir.join(MARKER_FILE);

    // Fresh install: nothing to protect yet.
    if !db_path.exists() {
        write_marker(&marker_path, latest_version)?;
        return Ok(None);
    }

    if read_marker(&marker_path).is_some_and(|known| known >= latest_version) {
        return Ok(None);
    }

    let backups_dir = data_dir.join("backups");
    fs::create_dir_all(&backups_dir)?;
    let target = backups_dir.join(format!("pre-migration-{latest_version}.db"));

    // Never overwrite: the first copy taken before a migration is the valuable one.
    let created = if target.exists() {
        None
    } else {
        fs::copy(&db_path, &target)?;
        // A crash can leave committed data only in the WAL; keep it with the copy.
        let wal_from = data_dir.join(format!("{db_file}-wal"));
        let wal_to = backups_dir.join(format!("pre-migration-{latest_version}.db-wal"));
        copy_if_exists(&wal_from, &wal_to)?;
        Some(target)
    };

    write_marker(&marker_path, latest_version)?;
    Ok(created)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    const DB: &str = "lifelikegame.db";

    #[test]
    fn fresh_install_makes_no_backup_but_remembers_the_version() {
        let dir = tempdir().unwrap();
        let result = backup_before_migration(dir.path(), DB, 1).unwrap();
        assert_eq!(result, None);
        assert!(!dir.path().join("backups").exists());
        assert_eq!(read_marker(&dir.path().join(MARKER_FILE)), Some(1));
    }

    #[test]
    fn existing_db_without_marker_is_backed_up_byte_for_byte() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(DB), b"sqlite-bytes").unwrap();

        let backup = backup_before_migration(dir.path(), DB, 1).unwrap().unwrap();

        assert_eq!(
            backup,
            dir.path().join("backups").join("pre-migration-1.db")
        );
        assert_eq!(fs::read(&backup).unwrap(), b"sqlite-bytes");
        assert_eq!(read_marker(&dir.path().join(MARKER_FILE)), Some(1));
    }

    #[test]
    fn is_idempotent_for_the_same_version() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(DB), b"data").unwrap();

        assert!(backup_before_migration(dir.path(), DB, 1)
            .unwrap()
            .is_some());
        assert_eq!(backup_before_migration(dir.path(), DB, 1).unwrap(), None);
        assert_eq!(fs::read_dir(dir.path().join("backups")).unwrap().count(), 1);
    }

    #[test]
    fn a_newer_migration_triggers_a_new_backup_and_keeps_the_old_one() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(DB), b"v1-data").unwrap();
        backup_before_migration(dir.path(), DB, 1).unwrap();

        fs::write(dir.path().join(DB), b"v1-data-plus-user-changes").unwrap();
        let second = backup_before_migration(dir.path(), DB, 2).unwrap().unwrap();

        assert_eq!(second.file_name().unwrap(), "pre-migration-2.db");
        assert_eq!(fs::read(&second).unwrap(), b"v1-data-plus-user-changes");
        let first = dir.path().join("backups").join("pre-migration-1.db");
        assert_eq!(fs::read(first).unwrap(), b"v1-data");
        assert_eq!(read_marker(&dir.path().join(MARKER_FILE)), Some(2));
    }

    #[test]
    fn never_overwrites_an_existing_backup() {
        let dir = tempdir().unwrap();
        let backups = dir.path().join("backups");
        fs::create_dir_all(&backups).unwrap();
        fs::write(backups.join("pre-migration-3.db"), b"original").unwrap();
        fs::write(dir.path().join(DB), b"newer").unwrap();

        assert_eq!(backup_before_migration(dir.path(), DB, 3).unwrap(), None);
        assert_eq!(
            fs::read(backups.join("pre-migration-3.db")).unwrap(),
            b"original"
        );
    }

    #[test]
    fn copies_the_wal_file_alongside_the_database() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(DB), b"main").unwrap();
        fs::write(dir.path().join(format!("{DB}-wal")), b"wal").unwrap();

        backup_before_migration(dir.path(), DB, 1).unwrap();

        let wal = dir.path().join("backups").join("pre-migration-1.db-wal");
        assert_eq!(fs::read(wal).unwrap(), b"wal");
    }

    #[test]
    fn a_corrupt_marker_is_treated_as_unknown() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(DB), b"data").unwrap();
        fs::write(dir.path().join(MARKER_FILE), "not a number").unwrap();

        assert!(backup_before_migration(dir.path(), DB, 1)
            .unwrap()
            .is_some());
    }
}
