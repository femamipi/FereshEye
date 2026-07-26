import { afterEach, describe, expect, it } from 'vitest';
import { accessToken } from './auth.js';

describe('browser session token boundary', () => {
  afterEach(() => sessionStorage.clear());

  it('returns only unexpired session tokens', () => {
    sessionStorage.setItem('eagleeye.access_token', 'valid-token');
    sessionStorage.setItem('eagleeye.access_token_expires', String(Date.now() + 60_000));
    expect(accessToken()).toBe('valid-token');
  });

  it('removes expired session tokens', () => {
    sessionStorage.setItem('eagleeye.access_token', 'expired-token');
    sessionStorage.setItem('eagleeye.access_token_expires', String(Date.now() - 1));
    expect(accessToken()).toBeNull();
    expect(sessionStorage.getItem('eagleeye.access_token')).toBeNull();
  });
});
