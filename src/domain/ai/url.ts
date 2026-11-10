/** Provider URL rules (docs/ai/providers.md): HTTPS everywhere, plain HTTP only for this machine. */

/**
 * The hosts plain HTTP may reach. Keep this list equal to the `http://…` entries of the `http:default`
 * scope in `src-tauri/capabilities/default.json` (a test compares them): a host the gate accepts but
 * the scope lacks fails at request time, and one the scope cannot even parse (`[::1]` is not a valid
 * URL pattern) breaks every request of the plugin.
 */
export const LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1'];

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.includes(hostname.toLowerCase());
}

export type BaseUrlCheck =
  | { ok: true; url: string }
  | { ok: false; reason: 'empty' | 'invalid' | 'insecure' | 'credentials' };

/** Trims, validates and normalises a base URL (no trailing slash, no query, no credentials). */
export function checkBaseUrl(input: string): BaseUrlCheck {
  const text = input.trim();
  if (text === '') return { ok: false, reason: 'empty' };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return { ok: false, reason: 'invalid' };
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'credentials' };
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
    return { ok: false, reason: 'insecure' };
  }
  url.search = '';
  url.hash = '';
  return { ok: true, url: url.toString().replace(/\/+$/, '') };
}
