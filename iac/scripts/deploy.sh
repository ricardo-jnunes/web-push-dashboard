#!/usr/bin/env bash
# Compila o app, publica o pacote no S3 e manda a instância atualizar via SSM Run Command.
#
# Uso (Git Bash / Linux / macOS, a partir da raiz do repo):
#   bash iac/scripts/deploy.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash no Windows

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
tf_out() { terraform -chdir=iac output -raw "$1"; }

PROFILE="${AWS_PROFILE:-$(tf_out aws_profile)}"
REGION="$(tf_out region)"
BUCKET="$(tf_out artifact_bucket)"
KEY="$(tf_out artifact_key)"
INSTANCE="$(tf_out instance_id)"
URL="$(tf_out url)"
AWS=(aws --profile "$PROFILE" --region "$REGION")

echo "==> Build"
npm ci --no-audit --no-fund
npm run build

echo "==> Empacotando"
PKG="$(mktemp -d)/release.tar.gz"
tar -czf "$PKG" dist server package.json package-lock.json

echo "==> Enviando para s3://$BUCKET/$KEY"
LOCAL_PKG="$PKG"; command -v cygpath >/dev/null && LOCAL_PKG="$(cygpath -m "$PKG")" # aws.exe no Windows
"${AWS[@]}" s3 cp "$LOCAL_PKG" "s3://$BUCKET/$KEY" --only-show-errors
rm -f "$PKG"

echo "==> Aguardando a instância ficar online no SSM"
for i in $(seq 1 60); do
  STATUS="$("${AWS[@]}" ssm describe-instance-information \
    --filters "Key=InstanceIds,Values=$INSTANCE" \
    --query 'InstanceInformationList[0].PingStatus' --output text 2>/dev/null || true)"
  [ "$STATUS" = "Online" ] && break
  [ "$i" = 60 ] && { echo "Instância $INSTANCE não ficou Online no SSM." >&2; exit 1; }
  sleep 5
done

echo "==> Atualizando a instância $INSTANCE"
CMD_ID="$("${AWS[@]}" ssm send-command \
  --instance-ids "$INSTANCE" \
  --document-name AWS-RunShellScript \
  --comment "web-push-dashboard deploy" \
  --parameters 'commands=["cloud-init status --wait >/dev/null || true","/opt/web-push/bin/update.sh"],executionTimeout=["900"]' \
  --query Command.CommandId --output text)"

# "wait command-executed" desiste após ~100s; fazemos o polling manualmente.
for i in $(seq 1 180); do
  STATUS="$("${AWS[@]}" ssm get-command-invocation --command-id "$CMD_ID" --instance-id "$INSTANCE" \
    --query Status --output text 2>/dev/null || echo Pending)"
  case "$STATUS" in Pending|InProgress|Delayed) sleep 5 ;; *) break ;; esac
done

"${AWS[@]}" ssm get-command-invocation --command-id "$CMD_ID" --instance-id "$INSTANCE" \
  --query '[StandardOutputContent,StandardErrorContent]' --output text

if [ "$STATUS" != "Success" ]; then
  echo "Deploy falhou (status: $STATUS)." >&2
  exit 1
fi
echo
echo "Deploy concluído: $URL  (dashboard: ${URL}admin)"
