import { describe, expect, it } from 'vitest';
import { EnvironmentCredentialResolver } from './credentials.js';

describe('environment credential resolver', () => {
  it('resolves allowlisted bearer and header references without exposing values', async () => {
    const resolver = new EnvironmentCredentialResolver({
      EAGLEEYE_SOURCE_MLS: 'secret-value',
    });
    const signal = new AbortController().signal;

    await expect(resolver.resolve('env:EAGLEEYE_SOURCE_MLS', signal)).resolves.toEqual({
      kind: 'bearer',
      token: 'secret-value',
    });
    await expect(
      resolver.resolve('env-header:EAGLEEYE_SOURCE_MLS:x-api-key', signal),
    ).resolves.toEqual({
      kind: 'header',
      name: 'x-api-key',
      value: 'secret-value',
    });
  });

  it('rejects arbitrary environment access and newline injection', async () => {
    const signal = new AbortController().signal;
    await expect(
      new EnvironmentCredentialResolver({ HOME: '/private' }).resolve('env:HOME', signal),
    ).rejects.toThrow('Unsupported');
    await expect(
      new EnvironmentCredentialResolver({ EAGLEEYE_SOURCE_MLS: 'bad\nvalue' }).resolve(
        'env:EAGLEEYE_SOURCE_MLS',
        signal,
      ),
    ).rejects.toThrow('invalid');
  });
});
