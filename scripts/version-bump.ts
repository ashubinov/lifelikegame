/**
 * Keeps the version in step across package.json, src-tauri/Cargo.toml and
 * src-tauri/tauri.conf.json (docs/build-release.md "Versioning").
 *
 *   pnpm version:bump 0.2.0
 *
 * Remember to add a section to CHANGELOG.md and to run `cargo check` (it updates Cargo.lock).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const version = process.argv[2] ?? '';

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('usage: pnpm version:bump <major.minor.patch>');
  process.exit(1);
}

function update(file: string, edit: (text: string) => string): void {
  const path = join(root, file);
  const before = readFileSync(path, 'utf8');
  const after = edit(before);
  if (after === before) {
    console.error(`${file}: version field not found or already ${version}`);
    return;
  }
  writeFileSync(path, after);
  console.log(`${file} → ${version}`);
}

update('package.json', (text) => text.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`));
update('src-tauri/tauri.conf.json', (text) =>
  text.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`),
);
// Only the [package] version (the first `version =` line of the file).
update('src-tauri/Cargo.toml', (text) =>
  text.replace(/^version = "[^"]+"/m, `version = "${version}"`),
);
