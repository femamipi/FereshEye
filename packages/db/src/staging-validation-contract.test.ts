import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

describe('staging validation contract', () => {
  it('retains activated deployment evidence for the exact release', () => {
    const deploy = read('.github/workflows/deploy.yml');

    expect(deploy).toContain('Create deployment evidence');
    expect(deploy).toContain('servicesActivated: true');
    expect(deploy).toContain('deployment-${{ inputs.environment }}-${{ github.sha }}');
    expect(deploy.indexOf('Wait for services and smoke test')).toBeLessThan(
      deploy.indexOf('Create deployment evidence'),
    );
  });

  it('requires a protected exact-SHA staging gate with pinned tools and retained evidence', () => {
    const workflow = read('.github/workflows/staging-validation.yml');

    expect(workflow).toContain('environment: staging');
    expect(workflow).toContain("if: inputs.confirm == 'VALIDATE'");
    expect(workflow).toContain('^[0-9a-f]{40}$');
    expect(workflow).toContain('deployment-staging-${RELEASE_SHA}');
    expect(workflow.match(/@sha256:[a-f0-9]{64}/g)).toHaveLength(2);
    expect(workflow).toContain('STAGING_VALIDATION_CREDENTIAL');
    expect(workflow).toContain('AWS_VALIDATION_ROLE_ARN');
    expect(workflow).not.toContain('AWS_DEPLOY_ROLE_ARN');
    expect(workflow).toContain("API_BASE_URL=$(jq -r '.apiUrl' evidence/deployment.json)");
    expect(workflow).toContain('verify-cloud-posture.sh');
    expect(workflow).toContain('staging-load.js');
    expect(workflow).toContain('zap-baseline.py');
    expect(workflow).toContain('if: always()');
  });

  it('enforces availability, latency, TLS, service posture, and WAF checks', () => {
    const load = read('ops/production/staging-load.js');
    const posture = read('ops/production/verify-cloud-posture.sh');

    expect(load).toContain('ACCESS_TOKEN is required');
    expect(load).toContain('must use HTTPS');
    expect(load).toContain('without credentials, query, or fragment');
    expect(load).toContain('rate>=${availability}');
    expect(load).toContain('MIN_AVAILABILITY');
    expect(load).toContain('MAX_P95_MS');
    expect(load).toContain('authenticated_read');
    expect(posture).toContain('.BackupRetentionPeriod >= 35');
    expect(posture).toContain('.EncryptionKeyArn');
    expect(posture).toContain('.runningCount >= .desiredCount');
    expect(posture).toContain('get-web-acl-for-resource');
    expect(posture).toContain('.DistributionConfig.WebACLId');
  });
});
