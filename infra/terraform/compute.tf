resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_iam_role" "execution" {
  name = "${local.name}-ecs-execution"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:${data.aws_partition.current.partition}:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "execution_secrets" {
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = ["secretsmanager:GetSecretValue"]
        Resource = [
          var.api_database_url_secret_arn,
          var.worker_database_url_secret_arn,
          var.search_database_url_secret_arn,
          var.migration_database_url_secret_arn,
          var.queue_url_secret_arn,
          var.search_cursor_secret_arn,
          var.metrics_token_secret_arn,
          aws_secretsmanager_secret.redis_url.arn
        ]
      },
      {
        Effect   = "Allow"
        Action   = ["kms:Decrypt"]
        Resource = [aws_kms_key.data.arn]
      }
    ]
  })
}

resource "aws_iam_role" "runtime" {
  name = "${local.name}-runtime"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "runtime_opensearch" {
  role = aws_iam_role.runtime.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["es:ESHttpGet", "es:ESHttpHead", "es:ESHttpPost", "es:ESHttpPut", "es:ESHttpDelete"]
      Resource = "${aws_opensearch_domain.properties.arn}/*"
    }]
  })
}

resource "aws_iam_role" "runtime_restricted" {
  name = "${local.name}-runtime-restricted"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_secretsmanager_secret" "redis_url" {
  name                    = "${local.name}/redis-url"
  kms_key_id              = aws_kms_key.data.arn
  recovery_window_in_days = 30
}

resource "aws_secretsmanager_secret_version" "redis_url" {
  secret_id     = aws_secretsmanager_secret.redis_url.id
  secret_string = "rediss://:${urlencode(var.redis_auth_token)}@${aws_elasticache_replication_group.redis.primary_endpoint_address}:6379"
}

resource "aws_cloudwatch_log_group" "service" {
  for_each          = toset(["api", "worker", "search-worker", "migrations"])
  name              = "/eagleeye/${var.environment}/${each.key}"
  retention_in_days = 90
}

locals {
  common_environment = [
    { name = "NODE_ENV", value = "production" },
    { name = "AWS_REGION", value = var.aws_region },
    { name = "LOG_LEVEL", value = "info" }
  ]
  secret_arns = [
    var.api_database_url_secret_arn,
    var.worker_database_url_secret_arn,
    var.search_database_url_secret_arn,
    var.migration_database_url_secret_arn,
    var.queue_url_secret_arn,
    var.search_cursor_secret_arn,
    var.metrics_token_secret_arn
  ]
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 1024
  memory                   = 2048
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.runtime.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }
  container_definitions = jsonencode([{
    name                   = "api"
    image                  = var.api_image
    essential              = true
    readonlyRootFilesystem = true
    user                   = "node"
    portMappings           = [{ containerPort = 4000, protocol = "tcp" }]
    environment = concat(local.common_environment, [
      { name = "API_PORT", value = "4000" },
      { name = "AUTH_ENABLED", value = "true" },
      { name = "AUTH_ISSUER_URL", value = var.oidc_issuer_url },
      { name = "AUTH_AUDIENCE", value = var.oidc_audience },
      { name = "AUTH_JWKS_URL", value = var.oidc_jwks_url },
      { name = "CORS_ORIGINS", value = "https://${var.app_domain}" },
      { name = "TRUST_PROXY_HOPS", value = "1" },
      { name = "SEARCH_ENABLED", value = "true" },
      { name = "OPENSEARCH_URL", value = "https://${aws_opensearch_domain.properties.endpoint}" },
      { name = "OPENSEARCH_AWS_REGION", value = var.aws_region },
      { name = "OTEL_ENABLED", value = "false" }
    ])
    secrets = [
      { name = "DATABASE_URL", valueFrom = var.api_database_url_secret_arn },
      { name = "REDIS_URL", valueFrom = aws_secretsmanager_secret.redis_url.arn },
      { name = "SEARCH_CURSOR_SECRET", valueFrom = var.search_cursor_secret_arn },
      { name = "METRICS_BEARER_TOKEN", valueFrom = var.metrics_token_secret_arn }
    ]
    linuxParameters = { capabilities = { drop = ["ALL"] }, initProcessEnabled = true }
    healthCheck = {
      command     = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:4000/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
      interval    = 15
      timeout     = 5
      retries     = 3
      startPeriod = 30
    }
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.service["api"].name
        awslogs-region        = var.aws_region
        awslogs-stream-prefix = "api"
      }
    }
  }])
}

resource "aws_ecs_task_definition" "worker" {
  family                   = "${local.name}-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 2048
  memory                   = 4096
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.runtime_restricted.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }
  container_definitions = jsonencode([{
    name                   = "worker"
    image                  = var.worker_image
    essential              = true
    readonlyRootFilesystem = true
    user                   = "node"
    environment = concat(local.common_environment, [
      { name = "WORKER_HEALTH_PORT", value = "8081" },
      { name = "WORKER_PREFETCH", value = "8" },
      { name = "AGENT_CONCURRENCY", value = "8" }
    ])
    secrets = [
      { name = "DATABASE_URL", valueFrom = var.worker_database_url_secret_arn },
      { name = "QUEUE_URL", valueFrom = var.queue_url_secret_arn }
    ]
    linuxParameters = { capabilities = { drop = ["ALL"] }, initProcessEnabled = true }
    healthCheck = {
      command     = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:8081/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
      interval    = 15
      timeout     = 5
      retries     = 3
      startPeriod = 30
    }
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.service["worker"].name
        awslogs-region        = var.aws_region
        awslogs-stream-prefix = "worker"
      }
    }
  }])
}

resource "aws_ecs_task_definition" "search_worker" {
  family                   = "${local.name}-search-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 1024
  memory                   = 2048
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.runtime.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }
  container_definitions = jsonencode([{
    name                   = "search-worker"
    image                  = var.search_worker_image
    essential              = true
    readonlyRootFilesystem = true
    user                   = "eagleeye"
    environment = concat(local.common_environment, [
      { name = "SEARCH_HEALTH_PORT", value = "8082" },
      { name = "OPENSEARCH_URL", value = "https://${aws_opensearch_domain.properties.endpoint}" },
      { name = "OPENSEARCH_AWS_REGION", value = var.aws_region }
    ])
    secrets = [
      { name = "DATABASE_URL", valueFrom = var.search_database_url_secret_arn },
      { name = "REDIS_URL", valueFrom = aws_secretsmanager_secret.redis_url.arn }
    ]
    linuxParameters = { capabilities = { drop = ["ALL"] }, initProcessEnabled = true }
    healthCheck = {
      command     = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:8082/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
      interval    = 15
      timeout     = 5
      retries     = 3
      startPeriod = 30
    }
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.service["search-worker"].name
        awslogs-region        = var.aws_region
        awslogs-stream-prefix = "search-worker"
      }
    }
  }])
}

resource "aws_ecs_task_definition" "migrations" {
  family                   = "${local.name}-migrations"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.runtime_restricted.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }
  container_definitions = jsonencode([{
    name                   = "migrations"
    image                  = var.migration_image
    essential              = true
    readonlyRootFilesystem = true
    user                   = "node"
    secrets = [
      { name = "DATABASE_URL", valueFrom = var.migration_database_url_secret_arn },
      { name = "API_DATABASE_URL", valueFrom = var.api_database_url_secret_arn },
      { name = "WORKER_DATABASE_URL", valueFrom = var.worker_database_url_secret_arn },
      { name = "SEARCH_DATABASE_URL", valueFrom = var.search_database_url_secret_arn }
    ]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.service["migrations"].name
        awslogs-region        = var.aws_region
        awslogs-stream-prefix = "migrations"
      }
    }
  }])
}

resource "aws_lb" "api" {
  name                       = "${local.name}-api"
  internal                   = false
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.alb.id]
  subnets                    = aws_subnet.public[*].id
  enable_deletion_protection = var.deletion_protection
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "api" {
  name                 = "${local.name}-api"
  port                 = 4000
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = aws_vpc.main.id
  deregistration_delay = 30
  health_check {
    path                = "/health/ready"
    healthy_threshold   = 2
    unhealthy_threshold = 3
    timeout             = 5
    interval            = 15
    matcher             = "200"
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.api.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}

resource "aws_ecs_service" "api" {
  name                   = "api"
  cluster                = aws_ecs_cluster.main.id
  task_definition        = aws_ecs_task_definition.api.arn
  desired_count          = var.enable_services ? var.api_desired_count : 0
  launch_type            = "FARGATE"
  platform_version       = "LATEST"
  enable_execute_command = false
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.runtime.id]
    assign_public_ip = false
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 4000
  }
  depends_on = [aws_lb_listener.https]
}

resource "aws_ecs_service" "worker" {
  name                   = "worker"
  cluster                = aws_ecs_cluster.main.id
  task_definition        = aws_ecs_task_definition.worker.arn
  desired_count          = var.enable_services ? var.worker_desired_count : 0
  launch_type            = "FARGATE"
  enable_execute_command = false
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.runtime.id]
    assign_public_ip = false
  }
}

resource "aws_ecs_service" "search_worker" {
  name                   = "search-worker"
  cluster                = aws_ecs_cluster.main.id
  task_definition        = aws_ecs_task_definition.search_worker.arn
  desired_count          = var.enable_services ? var.search_worker_desired_count : 0
  launch_type            = "FARGATE"
  enable_execute_command = false
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.runtime.id]
    assign_public_ip = false
  }
}

resource "aws_appautoscaling_target" "api" {
  count              = var.enable_services ? 1 : 0
  max_capacity       = 20
  min_capacity       = 2
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.api.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

resource "aws_appautoscaling_policy" "api_cpu" {
  count              = var.enable_services ? 1 : 0
  name               = "${local.name}-api-cpu"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.api[0].resource_id
  scalable_dimension = aws_appautoscaling_target.api[0].scalable_dimension
  service_namespace  = aws_appautoscaling_target.api[0].service_namespace
  target_tracking_scaling_policy_configuration {
    target_value       = 55
    scale_in_cooldown  = 300
    scale_out_cooldown = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

locals {
  worker_scaling = var.enable_services ? {
    worker = {
      service_name = aws_ecs_service.worker.name
      max          = 40
    }
    search-worker = {
      service_name = aws_ecs_service.search_worker.name
      max          = 20
    }
  } : {}
}

resource "aws_appautoscaling_target" "worker" {
  for_each           = local.worker_scaling
  max_capacity       = each.value.max
  min_capacity       = 2
  resource_id        = "service/${aws_ecs_cluster.main.name}/${each.value.service_name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

resource "aws_appautoscaling_policy" "worker_cpu" {
  for_each           = aws_appautoscaling_target.worker
  name               = "${local.name}-${each.key}-cpu"
  policy_type        = "TargetTrackingScaling"
  resource_id        = each.value.resource_id
  scalable_dimension = each.value.scalable_dimension
  service_namespace  = each.value.service_namespace
  target_tracking_scaling_policy_configuration {
    target_value       = 60
    scale_in_cooldown  = 300
    scale_out_cooldown = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
