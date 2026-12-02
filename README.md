# web-push-dashboard

Painel web para envio e gerenciamento de notificações Web Push em navegadores mobile (Android) e desktop.

- **`/`**: página de opt-in. O usuário toca em **Ativar Notificações**, o `sw.js` é registrado e a `PushSubscription` é enviada ao servidor.
- **`/admin`**: dashboard de disparo (título, mensagem, URL de destino, todos ou um dispositivo específico).

## Arquitetura

```
React + Tailwind (Vite)  ──fetch /api──▶  Node + Express (server/)  ──web-push (VAPID + aes128gcm)──▶  Push service (FCM, Mozilla…)
        │                                   inscrições em memória (Map)                                         │
        └── public/sw.js ◀──────────────────────────── evento "push" ◀─────────────────────────────────────────┘
```

- **Sem banco de dados**: as inscrições ficam em memória no processo Node. Ao reiniciar, a lista zera. Quando o usuário reabre a página de opt-in, ela reenvia a inscrição automaticamente.
- Rode **uma única instância**. Várias réplicas não compartilham a memória.
- Inscrições que recebem **404/410** do push service são **removidas automaticamente** no disparo.
- **Proteções:** só são aceitas inscrições dos serviços de push reais dos navegadores (FCM, Mozilla, WNS e Apple), o que evita SSRF. Os endpoints públicos de inscrição aceitam até 20 requisições por minuto por IP, há um teto total de inscrições (`MAX_SUBSCRIPTIONS`), e em produção o servidor não sobe sem `ADMIN_TOKEN`.

## Rodando localmente

```bash
npm install
cp .env.example .env      # preencha as chaves com: npm run vapid
npm run dev               # API em :3000 + Vite em http://localhost:5173 (proxy /api)
```

Abra `http://localhost:5173/` para se inscrever e `http://localhost:5173/admin` para disparar. O navegador aceita `localhost` como contexto seguro.

> No celular, o Service Worker **exige HTTPS**. Um IP da rede local (`http://192.168…`) não funciona. Use o deploy abaixo.

## Deploy na AWS (EC2)

A infraestrutura como código fica em [`iac/`](iac/README.md) (Terraform + EC2 + Caddy com HTTPS automático):

```bash
terraform -chdir=iac init && terraform -chdir=iac apply
bash iac/scripts/init-secrets.sh mailto:responsavel@empresa.com
bash iac/scripts/deploy.sh
```

## Deploy em outro host HTTPS

O servidor Node serve o front compilado e a API no mesmo domínio. Use um host que rode um processo Node persistente (Render, Railway, Fly.io, VM etc.). Plataformas serverless não servem, porque a memória não persiste entre as chamadas.

- **Build:** `npm install && npm run build`
- **Start:** `npm start`
- **Variáveis de ambiente:**

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | sim | Gere uma vez com `npm run vapid`. Se mudarem, as inscrições antigas param de funcionar (403). |
| `VAPID_SUBJECT` | sim | `mailto:` ou URL `https://` do responsável. |
| `ADMIN_TOKEN` | sim em produção | Protege `/admin` e a API de disparo. Com `NODE_ENV=production`, o servidor **não inicia** sem ele (mínimo de 24 caracteres). |
| `NODE_ENV` | sim em produção | Use `production`. |
| `MAX_SUBSCRIPTIONS` | não | Teto de inscrições em memória (padrão 5000). |
| `PORT` | não | Normalmente o próprio host define. |
| `HOST` | não | Interface de escuta. Use `127.0.0.1` atrás de um proxy reverso. |

Atrás de um proxy reverso, configure os cabeçalhos de segurança (HSTS, CSP, `X-Frame-Options` etc.) nele. Veja o Caddyfile em [`iac/templates/user-data.sh.tftpl`](iac/templates/user-data.sh.tftpl).

Sem as chaves VAPID, o servidor gera chaves temporárias e o dashboard mostra um aviso.

## Testando no Android

1. Abra `https://SEU-DOMINIO/` no Chrome do celular e toque em **Ativar Notificações** → **Permitir**.
2. Abra `https://SEU-DOMINIO/admin` e informe o `ADMIN_TOKEN` (na EC2, veja [iac/README.md](iac/README.md#passo-a-passo)). 
3. Envie uma notificação. Tocar nela abre a URL de destino.

Se não chegar, verifique se as notificações do Chrome estão liberadas nas configurações do Android e se a economia de bateria não está restringindo o Chrome.

## API

| Método | Rota | Auth | Uso |
| --- | --- | --- | --- |
| GET | `/api/config` | não | Chave pública VAPID |
| POST | `/api/subscriptions` | não | `{ subscription, label? }` inscreve ou atualiza |
| DELETE | `/api/subscriptions` | não | `{ endpoint }` remove a própria inscrição |
| GET | `/api/subscriptions` | admin | Lista os dispositivos (sem as chaves) |
| DELETE | `/api/subscriptions/:id` | admin | Remove um dispositivo |
| POST | `/api/notifications` | admin | `{ title, body, url, target: "all" \| id }` |

## Estrutura

```
server/index.js        API Express + envio com web-push + serve dist/
server/store.js        inscrições em memória
server/vapid.js        leitura/geração das chaves VAPID
public/sw.js           Service Worker (push, notificationclick, pushsubscriptionchange)
public/icons/          ícone e badge (gerados por npm run icons)
src/pages/OptIn.jsx    página do usuário
src/pages/Admin.jsx    dashboard
src/lib/push.js        registro do SW e inscrição
```
