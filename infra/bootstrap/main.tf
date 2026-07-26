terraform {
  required_version = ">= 1.8.0, < 2.0.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

data "aws_caller_identity" "current" {}

variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "github_organization" {
  type = string
}

variable "github_repository" {
  type = string
}

variable "state_bucket_name" {
  type = string
}

variable "lock_table_name" {
  type = string
}

resource "aws_s3_bucket" "state" {
  bucket = var.state_bucket_name

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_dynamodb_table" "locks" {
  name         = var.lock_table_name
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "LockID"
  attribute {
    name = "LockID"
    type = "S"
  }
  point_in_time_recovery { enabled = true }
  server_side_encryption { enabled = true }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_ecr_repository" "service" {
  for_each             = toset(["api", "worker", "search-worker", "migrations"])
  name                 = "eagleeye-${each.key}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "AES256" }
}

resource "aws_ecr_lifecycle_policy" "service" {
  for_each   = aws_ecr_repository.service
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Retain the latest 100 immutable releases"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 100
      }
      action = { type = "expire" }
    }]
  })
}

data "tls_certificate" "github" {
  url = "https://token.actions.githubusercontent.com"
}

resource "aws_iam_openid_connect_provider" "github" {
  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = [data.tls_certificate.github.certificates[0].sha1_fingerprint]
}

resource "aws_iam_role" "deploy" {
  name = "eagleeye-github-deploy"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        }
        StringLike = {
          "token.actions.githubusercontent.com:sub" = [
            "repo:${var.github_organization}/${var.github_repository}:ref:refs/heads/main",
            "repo:${var.github_organization}/${var.github_repository}:environment:*"
          ]
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "deploy" {
  role = aws_iam_role.deploy.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "acm:DescribeCertificate", "application-autoscaling:*", "cloudfront:*",
          "cloudwatch:*", "dynamodb:*", "ec2:*", "ecr:*", "ecs:*",
          "elasticache:*", "elasticloadbalancing:*", "es:*",
          "kms:*", "logs:*", "mq:*", "rds:*", "route53:*", "s3:*",
          "secretsmanager:*", "wafv2:*"
        ]
        Resource = "*"
      },
      {
        Sid    = "ManageEagleEyeOperationsTopics"
        Effect = "Allow"
        Action = [
          "sns:CreateTopic",
          "sns:DeleteTopic",
          "sns:GetTopicAttributes",
          "sns:SetTopicAttributes",
          "sns:ListTagsForResource",
          "sns:TagResource",
          "sns:UntagResource",
          "sns:Subscribe",
          "sns:ListSubscriptionsByTopic",
          "sns:GetSubscriptionAttributes",
          "sns:SetSubscriptionAttributes",
          "sns:Unsubscribe"
        ]
        Resource = "arn:aws:sns:*:${data.aws_caller_identity.current.account_id}:eagleeye-*"
      },
      {
        Sid    = "ManageEagleEyeBackupVaults"
        Effect = "Allow"
        Action = [
          "backup:CreateBackupVault",
          "backup:DeleteBackupVault",
          "backup:DescribeBackupVault",
          "backup:PutBackupVaultLockConfiguration",
          "backup:DeleteBackupVaultLockConfiguration",
          "backup:ListTags",
          "backup:TagResource",
          "backup:UntagResource"
        ]
        Resource = "arn:aws:backup:*:${data.aws_caller_identity.current.account_id}:backup-vault:eagleeye-*"
      },
      {
        Sid    = "ManageEagleEyeBackupPlans"
        Effect = "Allow"
        Action = [
          "backup:CreateBackupPlan",
          "backup:GetBackupPlan",
          "backup:UpdateBackupPlan",
          "backup:DeleteBackupPlan",
          "backup:ListBackupPlanVersions",
          "backup:CreateBackupSelection",
          "backup:GetBackupSelection",
          "backup:DeleteBackupSelection",
          "backup:ListBackupSelections",
          "backup:ListTags",
          "backup:TagResource",
          "backup:UntagResource"
        ]
        Resource = "arn:aws:backup:*:${data.aws_caller_identity.current.account_id}:backup-plan:*"
      },
      {
        Sid      = "CreateEncryptedBackupVaultStorage"
        Effect   = "Allow"
        Action   = ["backup-storage:MountCapsule"]
        Resource = "*"
      },
      {
        Effect = "Allow"
        Action = [
          "iam:AttachRolePolicy",
          "iam:CreateRole",
          "iam:DeleteRole",
          "iam:DeleteRolePolicy",
          "iam:DetachRolePolicy",
          "iam:GetRole",
          "iam:GetRolePolicy",
          "iam:ListAttachedRolePolicies",
          "iam:ListInstanceProfilesForRole",
          "iam:ListRolePolicies",
          "iam:PassRole",
          "iam:PutRolePolicy",
          "iam:TagRole",
          "iam:UntagRole",
          "iam:UpdateAssumeRolePolicy",
          "iam:UpdateRoleDescription"
        ]
        Resource = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/eagleeye-*"
      },
      {
        Effect   = "Allow"
        Action   = ["iam:CreateServiceLinkedRole"]
        Resource = "arn:aws:iam::*:role/aws-service-role/*"
        Condition = {
          StringLike = {
            "iam:AWSServiceName" = [
              "autoscaling.amazonaws.com",
              "ecs.amazonaws.com",
              "elasticache.amazonaws.com",
              "opensearchservice.amazonaws.com",
              "rds.amazonaws.com"
            ]
          }
        }
      },
      {
        Effect   = "Allow"
        Action   = ["sts:GetCallerIdentity"]
        Resource = "*"
      }
    ]
  })
}

resource "aws_iam_role" "validation" {
  name = "eagleeye-github-staging-validation"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          "token.actions.githubusercontent.com:sub" = "repo:${var.github_organization}/${var.github_repository}:environment:staging"
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "validation" {
  role = aws_iam_role.validation.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = [
        "backup:DescribeBackupVault",
        "cloudfront:GetDistributionConfig",
        "ec2:DescribeRegions",
        "ecs:DescribeServices",
        "elasticache:DescribeReplicationGroups",
        "es:DescribeDomain",
        "mq:DescribeBroker",
        "rds:DescribeDBInstances",
        "sts:GetCallerIdentity",
        "wafv2:GetWebACLForResource"
      ]
      Resource = "*"
    }]
  })
}

output "deployment_role_arn" {
  value = aws_iam_role.deploy.arn
}

output "staging_validation_role_arn" {
  value = aws_iam_role.validation.arn
}

output "repository_urls" {
  value = { for name, repository in aws_ecr_repository.service : name => repository.repository_url }
}
