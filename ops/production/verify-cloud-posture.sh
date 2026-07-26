#!/usr/bin/env bash
set -euo pipefail

evidence_file="${1:-}"
report_file="${2:-cloud-posture.json}"

if [[ -z "${evidence_file}" || ! -f "${evidence_file}" ]]; then
  echo "usage: verify-cloud-posture.sh DEPLOYMENT_EVIDENCE [REPORT]" >&2
  exit 64
fi

for command_name in aws jq; do
  command -v "${command_name}" >/dev/null || {
    echo "${command_name} is required" >&2
    exit 69
  }
done

jq -e '
  .schemaVersion == 1 and
  .environment == "staging" and
  .servicesActivated == true and
  (.releaseSha | test("^[0-9a-f]{40}$"))
' "${evidence_file}" >/dev/null

cluster="$(jq -r '.ecsCluster' "${evidence_file}")"
rds_identifier="$(jq -r '.rdsIdentifier' "${evidence_file}")"
redis_id="$(jq -r '.redisReplicationGroupId' "${evidence_file}")"
mq_id="$(jq -r '.rabbitmqBrokerId' "${evidence_file}")"
opensearch_domain="$(jq -r '.opensearchDomainName' "${evidence_file}")"
dr_region="$(jq -r '.drRegion' "${evidence_file}")"
dr_backup_vault="$(jq -r '.drBackupVaultName' "${evidence_file}")"
alb_arn="$(jq -r '.apiLoadBalancerArn' "${evidence_file}")"
distribution_id="$(jq -r '.cloudfrontDistributionId' "${evidence_file}")"

work_dir="$(mktemp -d)"
trap 'rm -rf "${work_dir}"' EXIT

aws ecs describe-services --cluster "${cluster}" \
  --services api worker search-worker >"${work_dir}/ecs.json"
aws rds describe-db-instances --db-instance-identifier "${rds_identifier}" \
  >"${work_dir}/rds.json"
aws elasticache describe-replication-groups --replication-group-id "${redis_id}" \
  >"${work_dir}/redis.json"
aws mq describe-broker --broker-id "${mq_id}" >"${work_dir}/mq.json"
aws opensearch describe-domain --domain-name "${opensearch_domain}" \
  >"${work_dir}/opensearch.json"
aws backup describe-backup-vault --region "${dr_region}" --backup-vault-name "${dr_backup_vault}" \
  >"${work_dir}/backup.json"
aws wafv2 get-web-acl-for-resource --resource-arn "${alb_arn}" \
  >"${work_dir}/api-waf.json"
aws cloudfront get-distribution-config --id "${distribution_id}" \
  >"${work_dir}/cloudfront.json"

jq -e '
  (.failures | length) == 0 and
  (.services | length) == 3 and
  all(.services[];
    .desiredCount >= 2 and
    .runningCount >= .desiredCount and
    any(.deployments[]; .status == "PRIMARY" and .rolloutState == "COMPLETED")
  )
' "${work_dir}/ecs.json" >/dev/null

jq -e '
  .DBInstances[0] |
  .MultiAZ == true and
  .StorageEncrypted == true and
  .DeletionProtection == true and
  .PubliclyAccessible == false and
  .BackupRetentionPeriod >= 35
' "${work_dir}/rds.json" >/dev/null

jq -e '
  .ReplicationGroups[0] |
  .TransitEncryptionEnabled == true and
  .AtRestEncryptionEnabled == true and
  .AutomaticFailover == "enabled" and
  .MultiAZ == "enabled"
' "${work_dir}/redis.json" >/dev/null

jq -e '
  .DeploymentMode == "CLUSTER_MULTI_AZ" and
  .PubliclyAccessible == false
' "${work_dir}/mq.json" >/dev/null

jq -e '
  .DomainStatus |
  .EncryptionAtRestOptions.Enabled == true and
  .NodeToNodeEncryptionOptions.Enabled == true and
  .DomainEndpointOptions.EnforceHTTPS == true and
  (.VPCOptions.VPCId | length) > 0
' "${work_dir}/opensearch.json" >/dev/null

jq -e '
  .MinRetentionDays >= 35 and
  .MaxRetentionDays >= .MinRetentionDays and
  (.EncryptionKeyArn | length) > 0
' "${work_dir}/backup.json" >/dev/null

jq -e '(.WebACL.ARN | length) > 0' "${work_dir}/api-waf.json" >/dev/null
jq -e '(.DistributionConfig.WebACLId | length) > 0' "${work_dir}/cloudfront.json" >/dev/null

jq -n \
  --arg releaseSha "$(jq -r '.releaseSha' "${evidence_file}")" \
  --arg checkedAt "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  '{
    schemaVersion: 1,
    releaseSha: $releaseSha,
    checkedAt: $checkedAt,
    checks: {
      ecs: "passed",
      rds: "passed",
      redis: "passed",
      rabbitmq: "passed",
      opensearch: "passed",
      backupVault: "passed",
      apiWaf: "passed",
      webWaf: "passed"
    }
  }' >"${report_file}"
