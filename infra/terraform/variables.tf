variable "aws_region" {
  type        = string
  description = "AWS region for the deployment."
  default     = "us-east-1"
}

variable "dr_region" {
  type        = string
  description = "Distinct AWS region for locked backup copies."
  default     = "us-west-2"
  validation {
    condition     = var.dr_region != var.aws_region
    error_message = "dr_region must differ from aws_region."
  }
}

variable "environment" {
  type        = string
  description = "Deployment environment."
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "vpc_cidr" {
  type    = string
  default = "10.42.0.0/16"
}

variable "app_domain" {
  type        = string
  description = "Investor application hostname."
}

variable "api_domain" {
  type        = string
  description = "API hostname."
}

variable "hosted_zone_id" {
  type        = string
  description = "Route53 public hosted-zone ID."
}

variable "operations_alert_email" {
  type        = string
  description = "Monitored operations mailbox that confirms the SNS subscription."
  validation {
    condition     = can(regex("^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$", var.operations_alert_email))
    error_message = "operations_alert_email must be a valid mailbox."
  }
}

variable "certificate_arn" {
  type        = string
  description = "ACM certificate in the deployment region covering the API hostname."
}

variable "cloudfront_certificate_arn" {
  type        = string
  description = "ACM us-east-1 certificate covering the application hostname."
}

variable "api_image" {
  type        = string
  description = "Immutable API image reference containing @sha256."
  validation {
    condition     = can(regex("@sha256:[a-f0-9]{64}$", var.api_image))
    error_message = "api_image must be pinned by digest."
  }
}

variable "worker_image" {
  type        = string
  description = "Immutable acquisition-worker image reference."
  validation {
    condition     = can(regex("@sha256:[a-f0-9]{64}$", var.worker_image))
    error_message = "worker_image must be pinned by digest."
  }
}

variable "search_worker_image" {
  type        = string
  description = "Immutable search-worker image reference."
  validation {
    condition     = can(regex("@sha256:[a-f0-9]{64}$", var.search_worker_image))
    error_message = "search_worker_image must be pinned by digest."
  }
}

variable "migration_image" {
  type        = string
  description = "Immutable database migration image reference."
  validation {
    condition     = can(regex("@sha256:[a-f0-9]{64}$", var.migration_image))
    error_message = "migration_image must be pinned by digest."
  }
}

variable "oidc_issuer_url" {
  type = string
  validation {
    condition     = startswith(var.oidc_issuer_url, "https://")
    error_message = "OIDC issuer must use HTTPS."
  }
}

variable "oidc_jwks_url" {
  type = string
  validation {
    condition     = startswith(var.oidc_jwks_url, "https://")
    error_message = "OIDC JWKS URL must use HTTPS."
  }
}

variable "oidc_audience" {
  type = string
}

variable "api_database_url_secret_arn" {
  type        = string
  description = "Secrets Manager ARN containing the restricted API DATABASE_URL."
}

variable "worker_database_url_secret_arn" {
  type        = string
  description = "Secrets Manager ARN containing the restricted worker DATABASE_URL."
}

variable "search_database_url_secret_arn" {
  type        = string
  description = "Secrets Manager ARN containing the restricted search-worker DATABASE_URL."
}

variable "migration_database_url_secret_arn" {
  type        = string
  description = "Secrets Manager ARN containing the migration-owner DATABASE_URL."
}

variable "queue_url_secret_arn" {
  type        = string
  description = "Secrets Manager ARN containing the AMQPS worker URL."
}

variable "search_cursor_secret_arn" {
  type        = string
  description = "Secrets Manager ARN containing a random search cursor key."
}

variable "metrics_token_secret_arn" {
  type        = string
  description = "Secrets Manager ARN containing the private metrics bearer token."
}

variable "redis_auth_token" {
  type        = string
  sensitive   = true
  description = "ElastiCache auth token supplied through protected Terraform inputs."
  validation {
    condition     = length(var.redis_auth_token) >= 32
    error_message = "Redis auth token must contain at least 32 characters."
  }
}

variable "mq_username" {
  type      = string
  sensitive = true
}

variable "mq_password" {
  type      = string
  sensitive = true
  validation {
    condition     = length(var.mq_password) >= 32
    error_message = "MQ password must contain at least 32 characters."
  }
}

variable "api_desired_count" {
  type    = number
  default = 2
  validation {
    condition     = floor(var.api_desired_count) == var.api_desired_count && var.api_desired_count >= 2 && var.api_desired_count <= 20
    error_message = "api_desired_count must be an integer between 2 and 20."
  }
}

variable "worker_desired_count" {
  type    = number
  default = 2
  validation {
    condition     = floor(var.worker_desired_count) == var.worker_desired_count && var.worker_desired_count >= 2 && var.worker_desired_count <= 40
    error_message = "worker_desired_count must be an integer between 2 and 40."
  }
}

variable "search_worker_desired_count" {
  type    = number
  default = 2
  validation {
    condition     = floor(var.search_worker_desired_count) == var.search_worker_desired_count && var.search_worker_desired_count >= 2 && var.search_worker_desired_count <= 20
    error_message = "search_worker_desired_count must be an integer between 2 and 20."
  }
}

variable "deletion_protection" {
  type    = bool
  default = true
}

variable "enable_services" {
  type        = bool
  description = "Set false only for the first infrastructure apply before migrations."
  default     = true
}
