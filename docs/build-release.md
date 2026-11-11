# Build, Packaging & Release (Windows .exe)

## Prerequisites (document these in README.md for the user, in Russian)
1. **Node.js LTS** (22+) and **pnpm** (`corepack enable`).
2. **Rust** via rustup, stable, target `x86_64-pc-windows-msvc`.
3. **Microsoft C++ Build Tools** (the "Desktop development with C++" workload).
4. **WebView2 Runtime** (preinstalled on Windows 11).
5. Optional: NSIS is downloaded automatically by the Tauri bundler.

## Scripts (`package.json`)
- `dev`: vite; `tauri`: tauri CLI; `tauri dev`; `tauri build`
- `test`, `test:watch`, `lint`, `typecheck`, `format`
- `seed:demo`: generate demo data into a separate DB (`--install` writes `%APPDATA%\com.lifelikegame.app\demo.db`; `--out <file>` anywhere else), opened by starting the app with the env var `LLG_DB=demo.db` (a bare `*.db` file name in the data folder; anything else falls back to the real database)
- `version:bump <x.y.z>`: writes the version into package.json, src-tauri/Cargo.toml and src-tauri/tauri.conf.json
- `licenses:gen`: regenerates `src/assets/licenses.json` (runtime npm dependencies + the Rust crate graph from `cargo metadata --offline`), shown in Settings → О программе; run it after changing dependencies
- `ai:eval`: prompt evaluation (see prompts.md): `pnpm ai:eval --mock` checks the harness offline; `pnpm ai:eval` runs the five scenarios of `tests/ai/fixtures/scenarios.json` against the providers in the git-ignored `ai-eval.providers.json` (keys come from the environment variables it names, never from the file)

## Bundling
- `tauri.conf.json` → `bundle.targets: ["nsis"]` (an MSI is optional). NSIS settings: `installMode: "currentUser"` (no admin rights needed), languages `["Russian", "English"]` (picked from the Windows language, no selector), `installerIcon: icons/icon.ico`, `compression: lzma`, `webviewInstallMode: downloadBootstrapper`; bundle metadata (publisher, category Productivity, short/long description). The CSP allows `media-src 'self' blob:` for video backgrounds.
- The uninstaller of Tauri's NSIS template keeps `%APPDATA%\com.lifelikegame.app` unless the user ticks «Удалить данные приложения» (unchecked by default).
- The output is `src-tauri/target/release/bundle/nsis/LifeLikeGame_<version>_x64-setup.exe`. The raw portable binary is `src-tauri/target/release/lifelikegame.exe`, which needs WebView2 and keeps its data in appData.
- App icon: generate all sizes with `pnpm tauri icon app-icon.png` from a 1024×1024 source. The icon is minimal and geometric (for example an ascending chevron or abstract "level" bars in the accent gradient on a dark rounded square), not cartoonish.
- Release profile in `Cargo.toml`: `lto = true`, `codegen-units = 1`, `opt-level = "s"`, `strip = true`, `panic = "abort"`.
- Code signing: optional. Without it, Windows SmartScreen shows a warning on first run. Document "More info → Run anyway" in the README.

## Versioning
SemVer in `package.json`, `Cargo.toml`, and `tauri.conf.json`, kept in sync by a small script `pnpm version:bump <x.y.z>`. Keep a CHANGELOG.md.

## Auto-update (optional, last milestone)
`tauri-plugin-updater` with a static `latest.json` hosted on GitHub Releases. Requires generating an updater signing key (keep the private key out of the repo). It is off by default; Settings → About → "Проверять обновления".

**Status (1.0.0): not shipped** (docs/decisions.md): there is no hosted release feed or signing key yet, and the app must not go online by itself. Settings → О программе says checking is off. To update, run the new installer over the old one; the data in appData stays.

## Data safety on upgrade
- Before running migrations, copy the DB to `backups/pre-migration-<version>.db`.
- Migrations are forward-only. A failed migration rolls back its transaction, and the app shows an error screen with "Restore backup" and "Open data folder".

## Backup & restore
- Auto-backup every `backup.interval_hours` with `VACUUM INTO`, done in Rust (consistent while the app runs). Keep the last N.
- Manual export zip: DB + `assets/` + `manifest.json` (app version, schema version, date) + an optional copy of the app vault folder.
- Restore: validate the manifest and the schema version (an older schema is migrated up; a newer schema is refused), make a safety backup, replace the files, and restart the app (`tauri-plugin-process` relaunch).

Implementation (M10, `src-tauri/src/data.rs` + `commands/data.rs`, frontend `src/features/data/`):
- Archive `LifeLikeGame-backup-<YYYYMMDD-HHMMSS UTC>-<auto|manual|safety>.zip` in `backups/` (or the `backup.folder` the user picked in a dialog): `manifest.json` (`format`, `app`, `appVersion`, `schemaVersion`, `createdAt`, `kind`, `includesVault`, `vaultBuiltin`, `counts`), `db/lifelikegame.db` (a `VACUUM INTO` snapshot through a read-only sqlx connection), `assets/…`, optional `vault/…` (the built-in vault, or only the app folder of an Obsidian vault; `.trash` skipped). Written through `.part` + rename.
- The auto-backup check runs a minute after start and then hourly (`isBackupDue`: the newest `auto` archive older than the interval); only `auto` archives are pruned to `backup.keep`.
- Restore: `backup_inspect` (dialog or a listed archive) returns the manifest for the preview and remembers the file; `backup_restore` makes a `safety` archive, unpacks into `restore-pending/` (only `db/`, `assets/`, `vault/`, names checked with `enclosed_name`, ≤ 4 GB), checks the staged DB's own schema, writes `READY` and restarts with `AppHandle::restart` (no process plugin needed). In `setup`, `apply_pending_restore` swaps the DB (dropping `-wal`/`-shm`), `assets/` and the vault copy before the frontend opens the database; the frontend shows a toast from `restore-report.json`.
- JSON export/import: every table as rows (with `__rowid`) in `{format:"lifelikegame-export", version:1, appVersion, schemaVersion, exportedAt, tables}`; import = preview of counts → safety backup → one transaction → window reload (`src/db/repositories/dataRepo.ts`).

## Acceptance criteria
- [ ] `pnpm tauri build` produces a working NSIS installer < 20 MB that installs without admin rights and appears in the Start menu with the icon.
- [ ] Uninstalling keeps user data in appData (state this in the uninstaller; offer a "delete data" checkbox, unchecked by default).
- [ ] A cold start of the release build takes < 1.5 s.
- [x] Backup → wipe → restore reproduces identical data (integration test on the DB layer): `tests/data.backup.test.ts` (JSON path, rows + rowids + full-text search) and `cargo test data::` (zip: snapshot, stage, apply byte-for-byte).
