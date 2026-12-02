output "url" {
  description = "URL pública (opt-in). O dashboard fica em /admin."
  value       = "https://${local.hostname}/"
}

output "admin_url" {
  value = "https://${local.hostname}/admin"
}

output "acme_ca" {
  description = "Diretório ACME do Let's Encrypt em uso (production ou staging)."
  value       = local.acme_ca
}

output "public_ip" {
  description = "IP público atual. Sem Elastic IP, muda após stop/start (rode terraform apply -refresh-only para atualizar)."
  value       = aws_instance.app.public_ip
}

output "instance_id" {
  value = aws_instance.app.id
}

output "artifact_bucket" {
  value = aws_s3_bucket.artifacts.bucket
}

output "artifact_key" {
  value = local.artifact_key
}

output "region" {
  value = var.region
}

output "aws_profile" {
  value = var.aws_profile
}

output "ssm_prefix" {
  value = local.ssm_prefix
}

output "ssm_session_command" {
  description = "Abre um shell na instância via Session Manager (sem SSH)."
  value       = "aws ssm start-session --target ${aws_instance.app.id} --region ${var.region} --profile ${var.aws_profile}"
}
