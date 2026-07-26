import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

describe('cloud deployment contract', () => {
  it('uses private multi-AZ managed data services and immutable workloads', () => {
    const network = read('infra/terraform/network.tf');
    const data = read('infra/terraform/data.tf');
    const compute = read('infra/terraform/compute.tf');
    const operations = read('infra/terraform/operations.tf');

    expect(network).toContain('resource "aws_nat_gateway" "main"');
    expect(network).toContain('count         = 2');
    expect(data).toContain('multi_az');
    expect(data).toContain('node_to_node_encryption');
    expect(data).toContain('Principal = { AWS = aws_iam_role.runtime.arn }');
    expect(compute.match(/readonlyRootFilesystem = true/g)?.length).toBeGreaterThanOrEqual(4);
    expect(compute).toContain('cpu_architecture        = "ARM64"');
    expect(compute.match(/healthCheck = {/g)?.length).toBe(3);
    expect(compute).toContain('http://127.0.0.1:8081/health/ready');
    expect(compute).toContain('http://127.0.0.1:8082/health/ready');
    expect(operations).toContain('aws_backup_vault_lock_configuration');
    expect(operations).toContain('copy_action');
  });

  it('enforces migration and principal verification before activation', () => {
    const deploy = read('.github/workflows/deploy.yml');
    const edge = read('infra/terraform/edge.tf');
    const bootstrap = read('infra/bootstrap/main.tf');
    const compute = read('infra/terraform/compute.tf');

    expect(deploy.indexOf('Run database migrations')).toBeLessThan(
      deploy.indexOf('Provision and verify runtime database principals'),
    );
    expect(deploy.indexOf('Provision and verify runtime database principals')).toBeLessThan(
      deploy.indexOf('Plan and apply production services'),
    );
    expect(deploy).toContain('"command":["principals"]');
    expect(compute).toContain(
      '{ name = "API_DATABASE_URL", valueFrom = var.api_database_url_secret_arn }',
    );
    expect(compute).toContain(
      '{ name = "WORKER_DATABASE_URL", valueFrom = var.worker_database_url_secret_arn }',
    );
    expect(compute).toContain(
      '{ name = "SEARCH_DATABASE_URL", valueFrom = var.search_database_url_secret_arn }',
    );
    expect(deploy).toContain("if: inputs.confirm == 'DEPLOY'");
    expect(deploy).toContain('role-to-assume');
    expect(deploy).toContain('imageDigest');
    expect(deploy).toContain('image-scan-complete');
    expect(deploy).toContain("if: env.DEPLOY_SERVICES == 'true'");
    expect(bootstrap.match(/prevent_destroy = true/g)?.length).toBe(2);
    expect(bootstrap).not.toContain('"iam:*"');
    expect(edge).toContain('AWSManagedRulesCommonRuleSet');
    expect(edge).toContain('scope    = "CLOUDFRONT"');
    expect(edge).toContain('origin_access_control_id');
    expect(read('ops/production/LAUNCH_CHECKLIST.md')).toContain('Required approvals');
  });

  it('grants only the SNS and Backup control actions required by managed resources', () => {
    const bootstrap = read('infra/bootstrap/main.tf');
    const requiredActions = [
      'sns:CreateTopic',
      'sns:DeleteTopic',
      'sns:Subscribe',
      'sns:Unsubscribe',
      'backup:CreateBackupVault',
      'backup:PutBackupVaultLockConfiguration',
      'backup:CreateBackupPlan',
      'backup:CreateBackupSelection',
      'backup:GetBackupPlan',
      'backup:GetBackupSelection',
      'backup-storage:MountCapsule',
    ];

    for (const action of requiredActions) {
      expect(bootstrap).toContain(`"${action}"`);
    }
    expect(bootstrap).not.toContain('"sns:*"');
    expect(bootstrap).not.toContain('"backup:*"');
    expect(bootstrap).toContain(
      'arn:aws:sns:*:${data.aws_caller_identity.current.account_id}:eagleeye-*',
    );
    expect(bootstrap).toContain(
      'arn:aws:backup:*:${data.aws_caller_identity.current.account_id}:backup-vault:eagleeye-*',
    );
  });

  it('keeps database secrets out of deployment logs and command arguments', () => {
    const deploy = read('.github/workflows/deploy.yml');
    const principalControl = read('packages/db/src/runtime-principals.ts');
    const cli = read('packages/db/src/cli.ts');

    expect(deploy).not.toContain('get-secret-value');
    expect(deploy).not.toContain('echo "$DATABASE_URL"');
    expect(principalControl).not.toContain('console.');
    expect(cli).not.toContain('console.log(process.env');
    expect(cli).toContain('Provisioned and verified 3 restricted database principals.');
  });

  it('builds non-root API, web, worker, and migration artifacts', () => {
    const nodeImages = [
      'Dockerfile.api',
      'Dockerfile.worker',
      'Dockerfile.search-worker',
      'Dockerfile.migrations',
    ];
    for (const file of [...nodeImages, 'Dockerfile.web']) {
      expect(read(file)).toMatch(/USER (node|nginx|eagleeye)/);
      expect(read(file)).toContain('apk upgrade --no-cache');
    }
    for (const file of nodeImages) {
      expect(read(file)).toContain('rm -rf /usr/local/lib/node_modules/npm');
    }
    expect(read('Dockerfile.api')).toContain(
      'COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules',
    );
    expect(read('.github/workflows/ci.yml')).toContain('Verify API runtime dependency closure');
    expect(read('ops/web/nginx.conf').match(/add_header Content-Security-Policy/g)?.length).toBe(3);
    expect(read('ops/web/nginx.conf').match(/add_header X-Content-Type-Options/g)?.length).toBe(3);
    expect(read('.dockerignore')).toContain('**/.terraform');
  });
});
