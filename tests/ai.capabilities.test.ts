import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOOPBACK_HOSTS } from '@/domain/ai/url';

/**
 * The HTTP plugin parses every `allow` entry as a URL pattern when it reads the capability. One
 * entry it cannot parse (`http://[::1]:*` — the colons of an IPv6 literal start pattern groups)
 * makes it fail with "error deserializing scope" on EVERY request, https ones included.
 */
interface Permission {
  identifier: string;
  allow?: { url: string }[];
}

function httpScope(): string[] {
  const raw = readFileSync('src-tauri/capabilities/default.json', 'utf8');
  const capability = JSON.parse(raw) as { permissions: (string | Permission)[] };
  const entry = capability.permissions.find(
    (permission): permission is Permission =>
      typeof permission !== 'string' && permission.identifier === 'http:default',
  );
  return (entry?.allow ?? []).map((item) => item.url);
}

describe('the http capability', () => {
  it('lists https plus exactly the loopback hosts the app accepts for http', () => {
    const urls = httpScope();
    expect(urls).toContain('https://*');
    const plainHosts = urls
      .filter((url) => url.startsWith('http://'))
      .map((url) => /^http:\/\/([^:/]+):\*$/.exec(url)?.[1]);
    expect(plainHosts.sort()).toEqual([...LOOPBACK_HOSTS].sort());
  });

  it('only holds patterns the plugin can parse', () => {
    const Pattern = (globalThis as { URLPattern?: new (input: string) => unknown }).URLPattern;
    // Node 24+ ships URLPattern, which follows the same spec as the plugin's Rust crate.
    if (!Pattern) return;
    for (const url of httpScope()) {
      expect(() => new Pattern(url), url).not.toThrow();
    }
  });
});
