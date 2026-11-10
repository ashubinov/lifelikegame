import { describe, expect, it } from 'vitest';
import { checkBaseUrl } from './url';

describe('checkBaseUrl', () => {
  it('accepts https and local http, and normalises', () => {
    expect(checkBaseUrl(' https://api.groq.com/openai/v1/ ')).toEqual({
      ok: true,
      url: 'https://api.groq.com/openai/v1',
    });
    expect(checkBaseUrl('http://localhost:11434/v1')).toEqual({
      ok: true,
      url: 'http://localhost:11434/v1',
    });
    expect(checkBaseUrl('http://127.0.0.1:1234/v1/')).toEqual({
      ok: true,
      url: 'http://127.0.0.1:1234/v1',
    });
    expect(checkBaseUrl('https://x.test/v1?key=1#frag')).toEqual({
      ok: true,
      url: 'https://x.test/v1',
    });
  });

  it('rejects the rest', () => {
    expect(checkBaseUrl('')).toEqual({ ok: false, reason: 'empty' });
    expect(checkBaseUrl('not a url')).toEqual({ ok: false, reason: 'invalid' });
    expect(checkBaseUrl('ftp://x.test')).toEqual({ ok: false, reason: 'invalid' });
    expect(checkBaseUrl('http://api.example.com/v1')).toEqual({ ok: false, reason: 'insecure' });
    // Only the loopback hosts the HTTP scope lists: no IPv6 literal, no `*.localhost`.
    expect(checkBaseUrl('http://[::1]:11434/v1')).toEqual({ ok: false, reason: 'insecure' });
    expect(checkBaseUrl('http://app.localhost/v1')).toEqual({ ok: false, reason: 'insecure' });
    expect(checkBaseUrl('https://user:pass@x.test/v1')).toEqual({
      ok: false,
      reason: 'credentials',
    });
  });
});
