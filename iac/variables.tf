variable "aws_profile" {
  description = "Profile do AWS CLI usado pelo Terraform."
  type        = string
  default     = "superdev"
}

variable "region" {
  description = "Região AWS."
  type        = string
  default     = "sa-east-1"
}

variable "project" {
  description = "Prefixo dos nomes dos recursos."
  type        = string
  default     = "web-push-dashboard"
}

variable "instance_type" {
  description = "Tipo da instância. Deve ser compatível com var.architecture (t3.* = x86_64, t4g.* = arm64)."
  type        = string
  default     = "t3.micro"
}

variable "architecture" {
  description = "Arquitetura da AMI/binários: x86_64 ou arm64."
  type        = string
  default     = "x86_64"

  validation {
    condition     = contains(["x86_64", "arm64"], var.architecture)
    error_message = "architecture deve ser x86_64 ou arm64."
  }
}

variable "hosted_zone_name" {
  description = "Hosted zone pública no Route 53 onde o registro A será criado. Vazio = sem DNS próprio (usa <ip>.sslip.io)."
  type        = string
  default     = "demoworkshop.click"
}

variable "subdomain" {
  description = "Subdomínio do app dentro da hosted zone (ex.: push → push.demoworkshop.click)."
  type        = string
  default     = "push"
}

variable "dns_ttl" {
  description = "TTL do registro A. Baixo porque, sem Elastic IP, o IP pode mudar."
  type        = number
  default     = 60
}

variable "acme_email" {
  description = "E-mail opcional de contato da conta ACME no Let's Encrypt."
  type        = string
  default     = ""
}

variable "acme_env" {
  description = <<-EOT
    Ambiente do Let's Encrypt:
      production = certificado confiável (limite: 5 certificados/semana para o mesmo nome)
      staging    = sem limite prático, mas NÃO confiável pelo navegador (o Service Worker não registra);
                   use só para testar a infra/emissão quando for recriar a instância várias vezes.
    Trocar o valor altera o user_data e recria a instância.
  EOT
  type        = string
  default     = "production"

  validation {
    condition     = contains(["production", "staging"], var.acme_env)
    error_message = "acme_env deve ser production ou staging."
  }
}

variable "ssm_prefix" {
  description = "Prefixo dos parâmetros no SSM Parameter Store (segredos da aplicação)."
  type        = string
  default     = "/web-push-dashboard"
}

variable "node_version" {
  description = "Versão do Node.js instalada na instância (binário oficial nodejs.org)."
  type        = string
  default     = "24.15.0"
}

variable "caddy_version" {
  description = "Versão do Caddy (proxy reverso + HTTPS automático)."
  type        = string
  default     = "2.11.9"
}

variable "root_volume_size" {
  description = "Tamanho do disco raiz (GiB)."
  type        = number
  default     = 10
}
