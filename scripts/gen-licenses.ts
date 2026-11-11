/**
 * Generates `src/assets/licenses.json`: the open-source packages the app ships with and their
 * licences, for Settings → О программе (docs/features/settings.md "About").
 *
 *   pnpm licenses:gen
 *
 * JavaScript: the runtime `dependencies` of package.json (dev tools are not shipped).
 * Rust: every crate of the `lifelikegame` build graph from `cargo metadata` (offline: uses the
 * lockfile and the local registry cache, no network).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

interface Entry {
  name: string;
  version: string;
  license: string;
}

const root = resolve(import.meta.dirname, '..');

function jsPackages(): Entry[] {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>;
  };
  return Object.keys(pkg.dependencies).map((name) => {
    const meta = JSON.parse(
      readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8'),
    ) as { version: string; license?: string | { type: string } };
    const license = typeof meta.license === 'object' ? meta.license.type : meta.license;
    return { name, version: meta.version, license: license ?? 'UNKNOWN' };
  });
}

function rustCrates(): Entry[] {
  const raw = execFileSync(
    'cargo',
    [
      'metadata',
      '--format-version',
      '1',
      '--offline',
      '--filter-platform',
      'x86_64-pc-windows-msvc',
      '--manifest-path',
      join(root, 'src-tauri', 'Cargo.toml'),
    ],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  const meta = JSON.parse(raw) as {
    packages: { id: string; name: string; version: string; license: string | null }[];
    resolve: { nodes: { id: string; deps: { pkg: string }[] }[]; root: string };
  };
  // Walk the dependency graph from the app crate (skips crates only other targets need).
  const nodes = new Map(meta.resolve.nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const stack = [meta.resolve.root];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined) break;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id)?.deps ?? []) stack.push(dep.pkg);
  }
  return meta.packages
    .filter((p) => seen.has(p.id) && p.id !== meta.resolve.root)
    .map((p) => ({ name: p.name, version: p.version, license: p.license ?? 'UNKNOWN' }));
}

const byName = (a: Entry, b: Entry): number =>
  a.name.localeCompare(b.name) || a.version.localeCompare(b.version);

const output = {
  generatedAt: new Date().toISOString().slice(0, 10),
  javascript: jsPackages().sort(byName),
  rust: rustCrates().sort(byName),
};
writeFileSync(join(root, 'src', 'assets', 'licenses.json'), `${JSON.stringify(output, null, 1)}\n`);
console.log(
  `licenses.json: ${String(output.javascript.length)} JavaScript packages, ${String(output.rust.length)} Rust crates`,
);
