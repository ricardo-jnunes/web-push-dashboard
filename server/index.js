import { existsSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { sendNotification } from 'web-push';
import * as store from './store.js';
import { loadVapid } from './vapid.js';
import { rateLimit } from './rate-limit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT) || 3000;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const IS_PROD = process.env.NODE_ENV === 'production';
const MIN_ADMIN_TOKEN_LENGTH = 24;
// Teto de inscrições em memória (protege contra esgotamento de memória por cadastro em massa).
const MAX_SUBSCRIPTIONS = Number(process.env.MAX_SUBSCRIPTIONS) || 5000;

// Fail closed: em produção o dashboard nunca sobe sem autenticação.
if (IS_PROD && ADMIN_TOKEN.length < MIN_ADMIN_TOKEN_LENGTH) {
  console.error(
    `[api] ADMIN_TOKEN ausente ou com menos de ${MIN_ADMIN_TOKEN_LENGTH} caracteres. ` +
      'Em produção (NODE_ENV=production) o servidor não inicia sem ele. ' +
      'Rode "bash iac/scripts/init-secrets.sh" ou defina a variável.',
  );
  process.exit(1);
}

const vapid = loadVapid();
const vapidDetails = { subject: vapid.subject, publicKey: vapid.publicKey, privateKey: vapid.privateKey };

/** Status do push service que indicam inscrição expirada/inexistente → remover. */
const GONE_STATUS = new Set([404, 410]);

const app = express();
app.disable('x-powered-by');
// Atrás do Caddy (127.0.0.1) ou do proxy do Vite: confia só no X-Forwarded-For vindo do loopback,
// para que req.ip seja o IP real do cliente (usado no rate limit) e não possa ser forjado de fora.
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '16kb' }));

// Endpoints públicos da página de opt-in: 20 requisições/minuto por IP.
const publicLimiter = rateLimit({ windowMs: 60_000, max: 20 });

// ---------- helpers ----------

function requireAdmin(req, res, next) {
  if (!ADMIN_TOKEN) return next();
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(token);
  const b = Buffer.from(ADMIN_TOKEN);
  if (a.length === b.length && timingSafeEqual(a, b)) return next();
  return res.status(401).json({ error: 'Token de administrador inválido ou ausente.' });
}

function cleanText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Aceita URL absoluta http(s) ou caminho relativo ("/promo"). Bloqueia javascript:, data:, etc. */
function cleanUrl(value) {
  const v = cleanText(value, 2000);
  if (!v) return '/';
  if (v.startsWith('/') && !v.startsWith('//')) return v;
  try {
    const u = new URL(v);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    /* inválida */
  }
  return null;
}

// ---------- API pública (página de opt-in) ----------

app.get('/api/config', (_req, res) => {
  res.json({
    vapidPublicKey: vapid.publicKey,
    ephemeralKeys: vapid.ephemeral,
    adminAuthRequired: Boolean(ADMIN_TOKEN),
  });
});

app.post('/api/subscriptions', publicLimiter, (req, res) => {
  const { subscription, label } = req.body ?? {};
  if (!store.isValidSubscription(subscription)) {
    return res.status(400).json({ error: 'PushSubscription inválida ou de serviço de push não suportado.' });
  }
  // Atualizar uma inscrição existente é sempre permitido; só novas contam para o teto.
  if (!store.hasEndpoint(subscription.endpoint) && store.count() >= MAX_SUBSCRIPTIONS) {
    console.warn(`[api] limite de ${MAX_SUBSCRIPTIONS} inscrições atingido; nova inscrição recusada.`);
    return res.status(503).json({ error: 'Limite de dispositivos atingido. Tente novamente mais tarde.' });
  }
  const { record, created } = store.upsert(subscription, {
    label: cleanText(label, 80),
    userAgent: req.get('user-agent'),
  });
  res.status(created ? 201 : 200).json({ id: record.id, created });
});

/** O próprio navegador cancela a inscrição informando o endpoint. */
app.delete('/api/subscriptions', publicLimiter, (req, res) => {
  const endpoint = req.body?.endpoint;
  if (typeof endpoint !== 'string') return res.status(400).json({ error: 'endpoint obrigatório.' });
  store.removeByEndpoint(endpoint);
  res.status(204).end();
});

// ---------- API administrativa (dashboard) ----------

app.get('/api/subscriptions', requireAdmin, (_req, res) => {
  res.json(store.list().map(store.toPublic));
});

app.delete('/api/subscriptions/:id', requireAdmin, (req, res) => {
  if (!store.removeById(req.params.id)) return res.status(404).json({ error: 'Dispositivo não encontrado.' });
  res.status(204).end();
});

app.post('/api/notifications', requireAdmin, async (req, res) => {
  const title = cleanText(req.body?.title, 120);
  const body = cleanText(req.body?.body, 500);
  const url = cleanUrl(req.body?.url);
  const target = req.body?.target ?? 'all';

  if (!title) return res.status(400).json({ error: 'Título é obrigatório.' });
  if (url === null) return res.status(400).json({ error: 'URL de destino inválida (use http(s):// ou /caminho).' });

  let targets;
  if (target === 'all') {
    targets = store.list();
  } else {
    const rec = store.getById(String(target));
    if (!rec) return res.status(404).json({ error: 'Dispositivo não encontrado.' });
    targets = [rec];
  }
  if (targets.length === 0) return res.status(409).json({ error: 'Nenhum dispositivo inscrito.' });

  const payload = JSON.stringify({ title, body, url });

  const results = await Promise.all(
    targets.map(async (rec) => {
      const device = store.toPublic(rec);
      try {
        const r = await sendNotification(rec.subscription, payload, {
          vapidDetails,
          TTL: 60 * 60, // 1h: se o aparelho estiver offline, entrega quando voltar
          urgency: 'high', // acorda o Android em modo Doze
          timeout: 10_000,
        });
        return { device, ok: true, statusCode: r.statusCode };
      } catch (err) {
        const statusCode = err?.statusCode ?? null;
        const removed = GONE_STATUS.has(statusCode);
        if (removed) store.removeByEndpoint(rec.subscription.endpoint);
        // Erros de rede (ECONNREFUSED, timeout…) podem vir com message vazia; usamos o code.
        let error = err?.body?.trim() || err?.message || err?.code || err?.errors?.[0]?.code || 'Erro desconhecido';
        if (statusCode === 403) error = `Chave VAPID não corresponde à da inscrição. ${error}`;
        return { device, ok: false, statusCode, removed, error: error.slice(0, 300) };
      }
    }),
  );

  const summary = {
    total: results.length,
    sent: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    removed: results.filter((r) => r.removed).length,
  };
  console.log(`[push] "${title}" → enviados ${summary.sent}/${summary.total}, removidos ${summary.removed}`);
  res.json({ summary, results });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

// ---------- Front-end compilado (produção) ----------

if (existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      setHeaders(res, filePath) {
        // O SW precisa ser revalidado sempre para que atualizações cheguem aos aparelhos.
        if (filePath.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(DIST_DIR, 'index.html')));
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.expose ? err.message : 'Erro interno.' });
});

// HOST=127.0.0.1 em produção: só o proxy reverso (Caddy) acessa o Node.
const HOST = process.env.HOST || undefined;

app.listen(PORT, HOST, () => {
  console.log(`[api] ouvindo em http://${HOST || 'localhost'}:${PORT}`);
  if (!ADMIN_TOKEN) console.warn('[api] ADMIN_TOKEN não definido: o dashboard está aberto. Defina-o antes de publicar.');
});
