data "aws_caller_identity" "current" {}

# AMI mais recente do Amazon Linux 2023 (parâmetro público mantido pela AWS).
data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-${var.architecture}"
}

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
  filter {
    name   = "default-for-az"
    values = ["true"]
  }
}

locals {
  account_id   = data.aws_caller_identity.current.account_id
  bucket_name  = "${var.project}-artifacts-${local.account_id}-${var.region}"
  artifact_key = "releases/latest.tar.gz"
  ssm_prefix   = trimsuffix(var.ssm_prefix, "/")
  # Com hosted zone: <subdomain>.<zone> (Route 53 → IP da instância).
  # Sem hosted zone: sslip.io resolve "1-2-3-4.sslip.io" → 1.2.3.4 (fallback para testes).
  fqdn     = var.hosted_zone_name != "" ? "${var.subdomain}.${trimsuffix(var.hosted_zone_name, ".")}" : ""
  hostname = local.fqdn != "" ? local.fqdn : "${replace(aws_instance.app.public_ip, ".", "-")}.sslip.io"

  # Caddy fica restrito ao Let's Encrypt (sem fallback para outras CAs).
  acme_directories = {
    production = "https://acme-v02.api.letsencrypt.org/directory"
    staging    = "https://acme-staging-v02.api.letsencrypt.org/directory"
  }
  acme_ca = local.acme_directories[var.acme_env]
}

# ---------------------------------------------------------------------------
# DNS (Route 53): push.demoworkshop.click → IP público da instância
# ---------------------------------------------------------------------------
data "aws_route53_zone" "main" {
  count        = var.hosted_zone_name != "" ? 1 : 0
  name         = var.hosted_zone_name
  private_zone = false
}

resource "aws_route53_record" "app" {
  count   = var.hosted_zone_name != "" ? 1 : 0
  zone_id = data.aws_route53_zone.main[0].zone_id
  name    = local.fqdn
  type    = "A"
  ttl     = var.dns_ttl
  # Sem Elastic IP: se o IP mudar (stop/start), um "terraform apply" atualiza este registro.
  records = [aws_instance.app.public_ip]
}

# ---------------------------------------------------------------------------
# Bucket privado para os pacotes de release da aplicação
# ---------------------------------------------------------------------------
resource "aws_s3_bucket" "artifacts" {
  bucket        = local.bucket_name
  force_destroy = true # só contém artefatos de build, recriáveis
}

resource "aws_s3_bucket_public_access_block" "artifacts" {
  bucket                  = aws_s3_bucket.artifacts.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "artifacts" {
  bucket = aws_s3_bucket.artifacts.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "artifacts" {
  bucket = aws_s3_bucket.artifacts.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# ---------------------------------------------------------------------------
# IAM: a instância só lê o artefato, lê os parâmetros do app e fala com o SSM
# ---------------------------------------------------------------------------
data "aws_iam_policy_document" "ec2_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "app" {
  name               = "${var.project}-ec2"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json
}

# Session Manager / Run Command (substitui SSH: nenhuma porta 22 aberta).
resource "aws_iam_role_policy_attachment" "ssm_core" {
  role       = aws_iam_role.app.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

data "aws_iam_policy_document" "app" {
  statement {
    sid       = "ReadReleaseArtifact"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.artifacts.arn}/releases/*"]
  }

  statement {
    sid     = "ReadAppParameters"
    actions = ["ssm:GetParametersByPath", "ssm:GetParameter", "ssm:GetParameters"]
    resources = [
      "arn:aws:ssm:${var.region}:${local.account_id}:parameter${local.ssm_prefix}",
      "arn:aws:ssm:${var.region}:${local.account_id}:parameter${local.ssm_prefix}/*",
    ]
  }
}

resource "aws_iam_role_policy" "app" {
  name   = "${var.project}-app"
  role   = aws_iam_role.app.id
  policy = data.aws_iam_policy_document.app.json
}

resource "aws_iam_instance_profile" "app" {
  name = "${var.project}-ec2"
  role = aws_iam_role.app.name
}

# ---------------------------------------------------------------------------
# Rede: só HTTP (desafio ACME + redirect) e HTTPS abertos
# ---------------------------------------------------------------------------
resource "aws_security_group" "app" {
  name        = "${var.project}-web"
  description = "HTTP/HTTPS publico para o web-push-dashboard"
  vpc_id      = data.aws_vpc.default.id
}

resource "aws_vpc_security_group_ingress_rule" "http" {
  security_group_id = aws_security_group.app.id
  description       = "HTTP (desafio ACME Lets Encrypt + redirect para HTTPS)"
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_ingress_rule" "https" {
  security_group_id = aws_security_group.app.id
  description       = "HTTPS"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_egress_rule" "all" {
  security_group_id = aws_security_group.app.id
  description       = "Saida (push services, SSM, S3, downloads)"
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

# ---------------------------------------------------------------------------
# Instância (IP público automático, sem Elastic IP)
# ---------------------------------------------------------------------------
resource "aws_instance" "app" {
  ami                         = data.aws_ssm_parameter.al2023.value
  instance_type               = var.instance_type
  subnet_id                   = data.aws_subnets.default.ids[0]
  vpc_security_group_ids      = [aws_security_group.app.id]
  iam_instance_profile        = aws_iam_instance_profile.app.name
  associate_public_ip_address = true

  metadata_options {
    http_tokens   = "required" # IMDSv2
    http_endpoint = "enabled"
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = var.root_volume_size
    encrypted   = true
  }

  user_data = templatefile("${path.module}/templates/user-data.sh.tftpl", {
    domain_name   = local.fqdn
    acme_email    = var.acme_email
    acme_ca       = local.acme_ca
    region        = var.region
    bucket        = aws_s3_bucket.artifacts.bucket
    artifact_key  = local.artifact_key
    ssm_prefix    = local.ssm_prefix
    node_version  = var.node_version
    node_arch     = var.architecture == "arm64" ? "arm64" : "x64"
    caddy_version = var.caddy_version
    caddy_arch    = var.architecture == "arm64" ? "arm64" : "amd64"
  })
  user_data_replace_on_change = true

  # A AMI "latest" muda com o tempo; não recriar a instância só por isso.
  lifecycle {
    ignore_changes = [ami]
  }

  tags = { Name = var.project }
}
