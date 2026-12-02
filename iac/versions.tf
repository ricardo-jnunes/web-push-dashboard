terraform {
  required_version = ">= 1.6"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.74"
    }
  }

  # State local por padrão. Para uso em equipe, configure um backend remoto (S3 + lock), ex.:
  # backend "s3" {
  #   bucket       = "meu-bucket-de-state"
  #   key          = "web-push-dashboard/terraform.tfstate"
  #   region       = "sa-east-1"
  #   profile      = "superdev"
  #   use_lockfile = true
  # }
}

provider "aws" {
  region  = var.region
  profile = var.aws_profile

  default_tags {
    tags = {
      Project   = var.project
      ManagedBy = "terraform"
    }
  }
}
