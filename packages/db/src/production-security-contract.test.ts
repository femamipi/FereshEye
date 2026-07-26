import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

describe('production security contract', () => {
  it('hardens runtime containers and CI provenance', () => {
    const compose = read('docker-compose.yml');
    const workflow = read('.github/workflows/ci.yml');
    const worker = read('Dockerfile.worker');
    const searchWorker = read('Dockerfile.search-worker');
    const dockerIgnore = read('.dockerignore');

    expect(compose.match(/read_only: true/g)?.length).toBeGreaterThanOrEqual(2);
    expect(compose.match(/no-new-privileges:true/g)?.length).toBeGreaterThanOrEqual(2);
    expect(worker).toContain('USER node');
    expect(searchWorker).toContain('USER eagleeye');
    expect(worker).toContain('--workspace @eagleeye/worker --include-workspace-root=false');
    expect(searchWorker).toContain(
      '--workspace @eagleeye/search-worker --include-workspace-root=false',
    );
    expect(workflow).toContain('permissions:');
    expect(workflow).toContain('contents: read');
    expect(workflow).toContain('npm sbom --sbom-format cyclonedx');
    expect(dockerIgnore).toContain('*.dump');
  });

  it('documents threats, incident response, and lawful data governance', () => {
    expect(read('ops/security/THREAT_MODEL.md')).toContain('Cross-tenant access');
    expect(read('ops/security/INCIDENT_RESPONSE.md')).toContain('Preserve request IDs');
    expect(read('ops/security/COMPLIANCE.md')).toContain('Data minimization');
    expect(read('SECURITY.md')).toContain('private security-advisory channel');
  });
});
