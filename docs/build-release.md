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
- `ai:eval`: prompt evaluation (see prompts.md): `pnpm ai:eval --mock` checks the harness offline; `pnpm ai:eval` runs the five scenarios of `tests/ai/fixtures/scenarios.json` against the providers in the git-ignored `ai-eval.providers.json` (keys come from the environment variables it names, never from the file)

## Bundling
- `tauri.conf.json` → `bundle.targets: ["nsis"]` (an MSI is optional). NSIS settings: `installMode: "currentUser"` (no admin rights needed), languages `["Russian", "English"]`, a custom installer icon, `webviewInstallMode: downloadBootstrapper`.
- The output is `src-tauri/target/release/bundle/nsis/LifeLikeGame_<version>_x64-setup.exe`. The raw portable binary is `src-tauri/target/release/lifelikegame.exe`, which needs WebView2 and keeps its data in appData.
- App icon: generate all sizes with `pnpm tauri icon app-icon.png` from a 1024×1024 source. The icon is minimal and geometric (for example an ascending chevron or abstract "level" bars in the accent gradient on a dark rounded square), not cartoonish.
- Release profile in `Cargo.toml`: `lto = true`, `codegen-units = 1`, `opt-level = "s"`, `strip = true`, `panic = "abort"`.
- Code signing: optional. Without it, Windows SmartScreen shows a warning on first run. Document "More info → Run anyway" in the README.

## Versioning
SemVer in `package.json`, `Cargo.toml`, and `tauri.conf.json`, kept in sync by a small script `pnpm version:bump <x.y.z>`. Keep a CHANGELOG.md.

## Auto-update (optional, last milestone)
`tauri-plugin-updater` with a static `latest.json` hosted on GitHub Releases. Requires generating an updater signing key (keep the private key out of the repo). It is off by default; Settings → About → "Проверять обновления".

## Data safety on upgrade
- Before running migrations, copy the DB to `backups/pre-migration-<version>.db`.
- Migrations are forward-only. A failed migration rolls back its transaction, and the app shows an error screen with "Restore backup" and "Open data folder".

## Backup & restore
- Auto-backup every `backup.interval_hours` with `VACUUM INTO`, done in Rust (consistent while the app runs). Keep the last N.
- Manual export zip: DB + `assets/` + `manifest.json` (app version, schema version, date) + an optional copy of the app vault folder.
- Restore: validate the manifest and the schema version (an older schema is migrated up; a newer schema is refused), make a safety backup, replace the files, and restart the app (`tauri-plugin-process` relaunch).

## Acceptance criteria
- [ ] `pnpm tauri build` produces a working NSIS installer < 20 MB that installs without admin rights and appears in the Start menu with the icon.
- [ ] Uninstalling keeps user data in appData (state this in the uninstaller; offer a "delete data" checkbox, unchecked by default).
- [ ] A cold start of the release build takes < 1.5 s.
- [ ] Backup → wipe → restore reproduces identical data (integration test on the DB layer).
