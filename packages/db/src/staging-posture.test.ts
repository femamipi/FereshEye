import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const verifier = resolve(root, 'ops/production/verify-cloud-posture.sh');
let directory: string;
let evidence: string;
let report: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'eagleeye-posture-'));
  evidence = join(directory, 'deployment.json');
  report = join(directory, 'report.json');
  writeFileSync(
    evidence,
    JSON.stringify({
      schemaVersion: 1,
      environment: 'staging',
      releaseSha: 'a'.repeat(40),
      servicesActivated: true,
      ecsCluster: 'eagleeye-staging',
      rdsIdentifier: 'eagleeye-staging-postgres',
      redisReplicationGroupId: 'eagleeye-staging-redis',
      rabbitmqBrokerId: 'broker-id',
      opensearchDomainName: 'eagleeye-staging-properties',
      drRegion: 'us-west-2',
      drBackupVaultName: 'eagleeye-staging-dr',
      apiLoadBalancerArn: 'arn:aws:elasticloadbalancing:us-east-1:1:loadbalancer/app/api',
      cloudfrontDistributionId: 'distribution-id',
    }),
  );

  const fakeAws = join(directory, 'aws');
  writeFileSync(fakeAws, fakeAwsSource);
  chmodSync(fakeAws, 0o755);
});

afterEach(() => {
  rmSync(directory, { force: true, recursive: true });
});

describe('staging cloud posture verifier', () => {
  it('accepts a stable encrypted private multi-AZ deployment', () => {
    executeVerifier();

    expect(JSON.parse(readFileSync(report, 'utf8'))).toMatchObject({
      schemaVersion: 1,
      releaseSha: 'a'.repeat(40),
      checks: {
        ecs: 'passed',
        rds: 'passed',
        redis: 'passed',
        rabbitmq: 'passed',
        opensearch: 'passed',
        backupVault: 'passed',
        apiWaf: 'passed',
        webWaf: 'passed',
      },
    });
  });

  it('fails closed when RDS is publicly accessible', () => {
    expect(() => executeVerifier({ FAKE_PUBLIC_RDS: 'true' })).toThrow();
  });
});

function executeVerifier(extraEnvironment: NodeJS.ProcessEnv = {}): void {
  execFileSync('bash', [verifier, evidence, report], {
    env: {
      ...process.env,
      ...extraEnvironment,
      PATH: `${directory}:${process.env.PATH ?? ''}`,
    },
    stdio: 'pipe',
  });
}

const fakeAwsSource = `#!/usr/bin/env node
const key = process.argv.slice(2, 4).join(' ');
const service = (name) => ({
  serviceName: name,
  desiredCount: 2,
  runningCount: 2,
  deployments: [{ status: 'PRIMARY', rolloutState: 'COMPLETED' }],
});
const responses = {
  'ecs describe-services': {
    failures: [],
    services: [service('api'), service('worker'), service('search-worker')],
  },
  'rds describe-db-instances': {
    DBInstances: [{
      MultiAZ: true,
      StorageEncrypted: true,
      DeletionProtection: true,
      PubliclyAccessible: process.env.FAKE_PUBLIC_RDS === 'true',
      BackupRetentionPeriod: 35,
    }],
  },
  'elasticache describe-replication-groups': {
    ReplicationGroups: [{
      TransitEncryptionEnabled: true,
      AtRestEncryptionEnabled: true,
      AutomaticFailover: 'enabled',
      MultiAZ: 'enabled',
    }],
  },
  'mq describe-broker': {
    DeploymentMode: 'CLUSTER_MULTI_AZ',
    PubliclyAccessible: false,
  },
  'opensearch describe-domain': {
    DomainStatus: {
      EncryptionAtRestOptions: { Enabled: true },
      NodeToNodeEncryptionOptions: { Enabled: true },
      DomainEndpointOptions: { EnforceHTTPS: true },
      VPCOptions: { VPCId: 'vpc-1' },
    },
  },
  'backup describe-backup-vault': {
    MinRetentionDays: 35,
    MaxRetentionDays: 365,
    EncryptionKeyArn: 'arn:aws:kms:us-west-2:1:key/key-id',
  },
  'wafv2 get-web-acl-for-resource': {
    WebACL: { ARN: 'arn:aws:wafv2:us-east-1:1:regional/webacl/api' },
  },
  'cloudfront get-distribution-config': {
    DistributionConfig: { WebACLId: 'arn:aws:wafv2:us-east-1:1:global/webacl/web' },
  },
};
const response = responses[key];
if (!response) {
  process.stderr.write(\`unexpected AWS command: \${process.argv.slice(2).join(' ')}\\n\`);
  process.exit(2);
}
process.stdout.write(JSON.stringify(response));
`;
