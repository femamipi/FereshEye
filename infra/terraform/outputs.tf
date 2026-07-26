output "api_url" {
  value = "https://${var.api_domain}"
}

output "web_url" {
  value = "https://${var.app_domain}"
}

output "web_bucket" {
  value = aws_s3_bucket.web.id
}

output "cloudfront_distribution_id" {
  value = aws_cloudfront_distribution.web.id
}

output "ecs_cluster_name" {
  value = aws_ecs_cluster.main.name
}

output "migration_task_definition_arn" {
  value = aws_ecs_task_definition.migrations.arn
}

output "private_subnet_ids" {
  value = aws_subnet.private[*].id
}

output "runtime_security_group_id" {
  value = aws_security_group.runtime.id
}

output "rds_master_secret_arn" {
  value     = aws_db_instance.postgres.master_user_secret[0].secret_arn
  sensitive = true
}

output "postgres_endpoint" {
  value = aws_db_instance.postgres.address
}

output "rabbitmq_endpoints" {
  value     = aws_mq_broker.rabbitmq.instances[*].endpoints
  sensitive = true
}

output "opensearch_endpoint" {
  value = aws_opensearch_domain.properties.endpoint
}

output "rds_identifier" {
  value = aws_db_instance.postgres.identifier
}

output "redis_replication_group_id" {
  value = aws_elasticache_replication_group.redis.replication_group_id
}

output "rabbitmq_broker_id" {
  value = aws_mq_broker.rabbitmq.id
}

output "opensearch_domain_name" {
  value = aws_opensearch_domain.properties.domain_name
}

output "dr_region" {
  value = var.dr_region
}

output "dr_backup_vault_name" {
  value = aws_backup_vault.dr.name
}

output "api_load_balancer_arn" {
  value = aws_lb.api.arn
}
