# IaC: deploy em EC2 (Terraform)

Sobe o web-push-dashboard em uma instância EC2 com HTTPS automático.

```
push.<yourdomain>.com (Route 53, registro A, TTL 60)
        │
Internet ──443/80──▶ IP público ──▶ EC2 (Amazon Linux 2023)
                                     ├─ Caddy  :443  (Let's Encrypt automático)  ──▶ 127.0.0.1:3000
                                     └─ Node   :3000 (server/index.js, systemd "web-push")
                                          ▲ pacote do app: S3 (bucket privado)
                                          ▲ segredos: SSM Parameter Store (SecureString)
Admin/deploy ── SSM Session Manager / Run Command (sem SSH, porta 22 fechada)
```

## O que é criado

| Recurso | Detalhe |
| --- | --- |
| EC2 `t3.micro` | AL2023, IMDSv2 obrigatório, disco gp3 criptografado, VPC/subnet **default** |
| IP público automático | Sem Elastic IP |
| Route 53 registro A | `push.<yourdomain>.com` → IP da instância, na hosted zone **existente** `yourdomain.com`. A zone é só lida, e só esse registro é criado |
| Security Group | Entrada só nas portas **80** e **443** |
| IAM role + instance profile | `AmazonSSMManagedInstanceCore` + leitura de `s3://<bucket>/releases/*` + leitura de `ssm:/web-push-dashboard/*` |
| S3 bucket | Privado, criptografado, guarda o `releases/latest.tar.gz` |

Os segredos (chaves VAPID e `ADMIN_TOKEN`) **não** passam pelo Terraform e não ficam no state. Eles são criados por `scripts/init-secrets.sh` direto no Parameter Store.

## Pré-requisitos

- Terraform >= 1.6, AWS CLI v2, Node >= 22.9, Git Bash (no Windows)
- Profile AWS **`superdev`** configurado (`aws configure --profile superdev`). Para usar outro, mude `aws_profile`.

## Passo a passo

Rode a partir da raiz do repositório, no Git Bash:

**1. Configuração, infraestrutura e deploy**

```bash
# 1. Infraestrutura
terraform -chdir=iac init
terraform -chdir=iac plan -out=tfplan
terraform -chdir=iac apply tfplan

# 2. Segredos (uma vez). O contato é exigido pelos push services (FCM/Mozilla)
bash iac/scripts/init-secrets.sh mailto:responsavel@empresa.com

# 3. Deploy do app (repita a cada nova versão)
bash iac/scripts/deploy.sh
```

Ao final, o `deploy.sh` mostra a URL. Para pegar o token do dashboard:

```bash
aws ssm get-parameter --name /web-push-dashboard/ADMIN_TOKEN --with-decryption \
  --query Parameter.Value --output text --profile superdev --region sa-east-1
```

> O Caddy pede o certificado assim que o DNS resolve. Logo depois do primeiro `apply`, pode levar de 1 a 2 minutos até o HTTPS responder.

**2. Token do dashboard:**
Conecte na máquina e capture o token necessário para usar o painel administrativo (/admin)
```bash
sudo grep ADMIN_TOKEN /etc/web-push/env
```

**3. Acessar o dashboard (`/admin`):**

1. Abra `https://push.yourdomain.com/admin`. Aparece o campo **"Token de administrador"**.
2. Cole o token e clique em **Entrar**. O token fica salvo só naquele navegador.
3. O painel **"Dispositivos inscritos"** lista os aparelhos, atualizado a cada 5 segundos. Não existe uma página separada para a lista.
4. Copie o valor depois de `ADMIN_TOKEN=`. Trate-o como senha: não cole em chat, e-mail ou ticket. Quem tiver o token dispara notificações para todos os inscritos.

## Variáveis principais (`iac/terraform.tfvars`)

```hcl
region        = "sa-east-1"
instance_type = "t3.micro"   # t4g.micro + architecture = "arm64" sai mais barato
hosted_zone_name = "demoworkshop.com" # "" = sem Route 53, usa <ip>.sslip.io
subdomain        = "push"               # → push.<yourdomain>.com
acme_email       = ""                   # opcional: contato da conta ACME
acme_env         = "production"         # ou "staging" (veja abaixo)
```

## Certificado HTTPS (Let's Encrypt)

O Caddy emite e renova o certificado sozinho pelo protocolo ACME, **restrito ao Let's Encrypt** (`acme_ca` no Caddyfile, sem fallback para outras autoridades certificadoras).

1. O Caddy sobe e vê que `push.<yourdomain>.com` ainda não tem certificado.
2. O Let's Encrypt valida o domínio pela porta 80 (HTTP-01) ou 443 (TLS-ALPN-01). Para isso, o DNS já precisa apontar para a EC2.
3. O certificado (90 dias) é salvo em `/var/lib/caddy/.local/share/caddy/` e renovado automaticamente cerca de 30 dias antes de vencer.

**`acme_env`**

| Valor | Uso | Observação |
| --- | --- | --- |
| `production` (padrão) | Uso real | Limite de **5 certificados por semana para o mesmo nome**. Cada recriação da instância gera um certificado novo, porque o disco é perdido. |
| `staging` | Testar a infra quando for recriar a instância várias vezes | O navegador **não confia** no certificado de staging, então o Service Worker não registra e o push **não funciona**. Volte para `production` no final. |

Trocar `acme_env` altera o `user_data` e recria a instância. Para ver o andamento da emissão: `journalctl -u caddy -f` (via `ssm_session_command`).

## Operação

- **Shell na instância:** `terraform -chdir=iac output -raw ssm_session_command`
- **Logs:** `journalctl -u web-push -f`, `journalctl -u caddy -f`, `/var/log/web-push-bootstrap.log`
- **Trocar um segredo:** `aws ssm put-parameter --overwrite ...` e depois `bash iac/scripts/deploy.sh`. Atenção: trocar as chaves VAPID invalida **todas** as inscrições.
- **Destruir:** `terraform -chdir=iac destroy`. Os parâmetros do SSM ficam. Para removê-los, use `aws ssm delete-parameters`.

## Limitações conhecidas

- **Estado em memória:** reiniciar o serviço ou recriar a instância zera a lista de dispositivos. Os aparelhos se reinscrevem quando reabrem a página de opt-in.
- **Instância única**, sem alta disponibilidade (coerente com o estado em memória).
- **Sem Elastic IP**, o IP público **muda após stop/start ou recriação** da instância. Um `reboot` simples mantém o IP. A URL `push.<yourdomain>.com` continua a mesma, e as inscrições dos aparelhos continuam válidas, mas o registro A fica desatualizado até você rodar `terraform -chdir=iac apply`, que reaponta o DNS (TTL 60s).
- Mudar `user_data` (versões, subdomínio) **recria a instância**. O `apply` atualiza o DNS no mesmo passo, mas a lista em memória zera.
- Sem `hosted_zone_name`, o fallback é `<ip>.sslip.io`. Nesse caso a URL muda junto com o IP, e os aparelhos precisam se inscrever de novo.
- O state do Terraform é local. Para uso em equipe, habilite o backend S3 em `versions.tf`.
