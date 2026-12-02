#!/usr/bin/env bash
# Cria (uma única vez) os segredos da aplicação no SSM Parameter Store como SecureString.
# Parâmetros existentes NÃO são sobrescritos: trocar as chaves VAPID invalida todas as inscrições.
#
# Uso (Git Bash / Linux / macOS, a partir da raiz do repo):
#   bash iac/scripts/init-secrets.sh mailto:responsavel@empresa.com
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash no Windows: não converter "/web-push-dashboard/..." em caminho do Windows

SUBJECT="${1:-}"
if [[ ! "$SUBJECT" =~ ^(mailto:|https://) ]]; then
  echo "Uso: $0 mailto:responsavel@empresa.com   (contato exigido pelos push services)" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
tf_out() { terraform -chdir=iac output -raw "$1" 2>/dev/null || true; }

PROFILE="${AWS_PROFILE:-$(tf_out aws_profile)}"; PROFILE="${PROFILE:-superdev}"
REGION="${AWS_REGION:-$(tf_out region)}";        REGION="${REGION:-sa-east-1}"
PREFIX="$(tf_out ssm_prefix)";                    PREFIX="${PREFIX:-/web-push-dashboard}"
AWS=(aws --profile "$PROFILE" --region "$REGION")

exists() { "${AWS[@]}" ssm get-parameter --name "$PREFIX/$1" >/dev/null 2>&1; }

# O valor vai por arquivo temporário (file://) para não aparecer na linha de comando nem no log.
TMPDIR_S="$(mktemp -d)"; trap 'rm -rf "$TMPDIR_S"' EXIT
localpath() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
put() { # nome tipo valor
  local f="$TMPDIR_S/$1"
  (umask 077; printf '%s' "$3" > "$f")
  "${AWS[@]}" ssm put-parameter --name "$PREFIX/$1" --type "$2" --value "file://$(localpath "$f")" >/dev/null
  rm -f "$f"
  echo "  criado: $PREFIX/$1 ($2)"
}

echo "Parâmetros em $PREFIX/ (profile=$PROFILE, região=$REGION)"

if exists VAPID_PUBLIC_KEY && exists VAPID_PRIVATE_KEY; then
  echo "  já existe: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (mantidos)"
else
  [ -d node_modules/web-push ] || npm install --no-audit --no-fund >/dev/null
  KEYS="$(node scripts/generate-vapid.mjs)"
  put VAPID_PUBLIC_KEY SecureString "$(printf '%s\n' "$KEYS" | sed -n 's/^VAPID_PUBLIC_KEY=//p')"
  put VAPID_PRIVATE_KEY SecureString "$(printf '%s\n' "$KEYS" | sed -n 's/^VAPID_PRIVATE_KEY=//p')"
  unset KEYS
fi

if exists VAPID_SUBJECT; then
  echo "  já existe: VAPID_SUBJECT (mantido)"
else
  put VAPID_SUBJECT String "$SUBJECT"
fi

if exists ADMIN_TOKEN; then
  echo "  já existe: ADMIN_TOKEN (mantido)"
else
  put ADMIN_TOKEN SecureString "$(openssl rand -hex 24)"
fi

echo
echo "Para ver o token do dashboard (não fica salvo em nenhum arquivo):"
echo "  aws ssm get-parameter --name $PREFIX/ADMIN_TOKEN --with-decryption --query Parameter.Value --output text --profile $PROFILE --region $REGION"
echo "Rode bash iac/scripts/deploy.sh para aplicar os valores na instância."
