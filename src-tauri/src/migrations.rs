//! Embedded SQL migrations (docs/01-architecture.md §4).
//!
//! Migrations are append-only: never edit one that has shipped, add the next number.
//! `tauri-plugin-sql` applies pending ones (each inside a transaction) the first time
//! the frontend opens the database, so migration files must not contain PRAGMAs.

use tauri_plugin_sql::{Migration, MigrationKind};

/// File name of the real database inside the app data directory.
pub const DB_FILE: &str = "lifelikegame.db";
/// Environment variable that points the app at another database file in the same folder
/// (docs/build-release.md "Scripts": `LLG_DB=demo.db` opens the demo data from `pnpm seed:demo`).
pub const DB_ENV: &str = "LLG_DB";

/// The database file to open: `lifelikegame.db`, or the value of `LLG_DB` when it is a bare file
/// name (letters, digits, `-`, `_`, `.`) ending in `.db` — never a path, so the variable cannot
/// reach outside the app's data folder.
pub fn pick_db_file(requested: Option<&str>) -> String {
    match requested {
        Some(name)
            if name.len() <= 64
                && !name.starts_with('.')
                && name.ends_with(".db")
                && name.len() > 3
                && name
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) =>
        {
            name.to_string()
        }
        _ => DB_FILE.to_string(),
    }
}

/// The file this run uses (see `pick_db_file`).
pub fn db_file() -> String {
    pick_db_file(std::env::var(DB_ENV).ok().as_deref())
}

/// Connection string the frontend passes to `Database.load`.
pub fn db_url() -> String {
    format!("sqlite:{}", db_file())
}

/// (version, description, sql). Versions start at 1 and increase by exactly 1.
const MIGRATIONS: &[(i64, &str, &str)] = &[
    (1, "init", include_str!("../migrations/0001_init.sql")),
    (2, "goals", include_str!("../migrations/0002_goals.sql")),
    (3, "habits", include_str!("../migrations/0003_habits.sql")),
    (
        4,
        "achievements",
        include_str!("../migrations/0004_achievements.sql"),
    ),
    (5, "notes", include_str!("../migrations/0005_notes.sql")),
    (6, "ai", include_str!("../migrations/0006_ai.sql")),
    (
        7,
        "reminders",
        include_str!("../migrations/0007_reminders.sql"),
    ),
];

pub fn all() -> Vec<Migration> {
    MIGRATIONS
        .iter()
        .map(|&(version, description, sql)| Migration {
            version,
            description,
            sql,
            kind: MigrationKind::Up,
        })
        .collect()
}

/// The newest migration number known to this build.
pub fn latest_version() -> i64 {
    MIGRATIONS.last().map_or(0, |&(version, _, _)| version)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_start_at_one_and_are_consecutive() {
        for (index, &(version, _, _)) in MIGRATIONS.iter().enumerate() {
            assert_eq!(
                version,
                index as i64 + 1,
                "migration list must be 1, 2, 3, …"
            );
        }
        assert_eq!(latest_version(), MIGRATIONS.len() as i64);
    }

    #[test]
    fn descriptions_are_snake_case_and_unique() {
        let mut seen = std::collections::HashSet::new();
        for &(_, description, _) in MIGRATIONS {
            assert!(!description.is_empty());
            assert!(
                description
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_'),
                "description `{description}` must be snake_case"
            );
            assert!(
                seen.insert(description),
                "duplicate description `{description}`"
            );
        }
    }

    #[test]
    fn sql_is_present_and_has_no_pragmas() {
        for &(version, _, sql) in MIGRATIONS {
            assert!(sql.trim().len() > 20, "migration {version} is empty");
            for line in sql.lines() {
                let line = line.trim_start().to_ascii_uppercase();
                assert!(
                    !line.starts_with("PRAGMA"),
                    "migration {version}: PRAGMA cannot run inside a migration transaction"
                );
            }
        }
    }

    #[test]
    fn the_database_file_defaults_to_the_real_one() {
        assert_eq!(pick_db_file(None), "lifelikegame.db");
        assert_eq!(pick_db_file(Some("demo.db")), "demo.db");
        assert_eq!(pick_db_file(Some("my-demo_2.db")), "my-demo_2.db");
    }

    #[test]
    fn the_database_file_never_leaves_the_data_folder() {
        for bad in [
            "",
            ".db",
            "demo",
            "demo.sqlite",
            "../demo.db",
            "a/b.db",
            r"a\b.db",
            "C:demo.db",
            ".hidden.db",
            "ква.db",
        ] {
            assert_eq!(pick_db_file(Some(bad)), "lifelikegame.db", "{bad:?}");
        }
    }

    #[test]
    fn all_returns_every_migration_as_up() {
        let list = all();
        assert_eq!(list.len(), MIGRATIONS.len());
        assert!(list.iter().all(|m| matches!(m.kind, MigrationKind::Up)));
    }
}
