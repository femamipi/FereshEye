import type { CredentialResolver, ResolvedCredential } from '@eagleeye/acquisition';

export class EnvironmentCredentialResolver implements CredentialResolver {
  constructor(private readonly environment: NodeJS.ProcessEnv) {}

  async resolve(secretReference: string, signal: AbortSignal): Promise<ResolvedCredential> {
    if (signal.aborted) {
      throw signal.reason;
    }
    const bearer = /^env:(EAGLEEYE_SOURCE_[A-Z0-9_]{1,100})$/.exec(secretReference);
    if (bearer) {
      return { kind: 'bearer', token: this.requireValue(bearer[1] as string) };
    }
    const header = /^env-header:(EAGLEEYE_SOURCE_[A-Z0-9_]{1,100}):(x-[a-z0-9-]{1,100})$/.exec(
      secretReference,
    );
    if (header) {
      return {
        kind: 'header',
        name: header[2] as string,
        value: this.requireValue(header[1] as string),
      };
    }
    throw new TypeError('Unsupported source credential reference');
  }

  private requireValue(name: string): string {
    const value = this.environment[name];
    if (!value || value.includes('\r') || value.includes('\n')) {
      throw new Error(`Source credential ${name} is unavailable or invalid`);
    }
    return value;
  }
}
