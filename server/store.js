import { randomUUID } from 'node:crypto';

/**
 * Armazenamento em memória das inscrições Push.
 * Tudo é perdido quando o processo reinicia (comportamento esperado nesta fase).
 * Chave: endpoint (único por inscrição do navegador).
 */
const byEndpoint = new Map();

/**
 * Serviços de push reais dos navegadores. O endpoint de uma inscrição é uma URL para a qual o
 * servidor fará POST no disparo; aceitar qualquer host permitiria SSRF (o servidor fazendo
 * requisições para hosts internos/arbitrários). Por isso só aceitamos estes:
 */
const PUSH_HOSTS_EXACT = new Set([
  'fcm.googleapis.com', // Chrome, Edge (Chromium), Opera, Samsung Internet, Android
  'updates.push.services.mozilla.com', // Firefox
  'web.push.apple.com', // Safari (macOS / iOS 16.4+)
]);
const PUSH_HOSTS_SUFFIX = [
  '.notify.windows.com', // Edge/Windows (WNS)
  '.push.apple.com', // Safari (variações regionais)
];

export function isAllowedPushEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 1024) return false;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS_EXACT.has(host) || PUSH_HOSTS_SUFFIX.some((s) => host.endsWith(s));
}

const KEY_RE = /^[A-Za-z0-9_-]+={0,2}$/; // base64url

export function isValidSubscription(sub) {
  return Boolean(
    sub &&
      isAllowedPushEndpoint(sub.endpoint) &&
      sub.keys &&
      typeof sub.keys.p256dh === 'string' &&
      typeof sub.keys.auth === 'string' &&
      sub.keys.p256dh.length <= 128 &&
      sub.keys.auth.length <= 64 &&
      KEY_RE.test(sub.keys.p256dh) &&
      KEY_RE.test(sub.keys.auth),
  );
}

/** Insere ou atualiza (mesmo endpoint = mesmo dispositivo/navegador). */
export function upsert(subscription, { label, userAgent } = {}) {
  const existing = byEndpoint.get(subscription.endpoint);
  const record = {
    id: existing?.id ?? randomUUID(),
    subscription: {
      endpoint: subscription.endpoint,
      expirationTime: subscription.expirationTime ?? null,
      keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
    },
    label: (label || existing?.label || '').slice(0, 80),
    userAgent: (userAgent || '').slice(0, 300),
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  byEndpoint.set(subscription.endpoint, record);
  return { record, created: !existing };
}

export function count() {
  return byEndpoint.size;
}

export function hasEndpoint(endpoint) {
  return byEndpoint.has(endpoint);
}

export function list() {
  return [...byEndpoint.values()];
}

export function getById(id) {
  return list().find((r) => r.id === id) ?? null;
}

export function removeById(id) {
  const rec = getById(id);
  if (rec) byEndpoint.delete(rec.subscription.endpoint);
  return Boolean(rec);
}

export function removeByEndpoint(endpoint) {
  return byEndpoint.delete(endpoint);
}

/** Versão segura para expor ao dashboard (sem as chaves de criptografia). */
export function toPublic(rec) {
  let pushService = 'desconhecido';
  try {
    pushService = new URL(rec.subscription.endpoint).host;
  } catch {
    /* ignore */
  }
  return {
    id: rec.id,
    label: rec.label,
    userAgent: rec.userAgent,
    pushService,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}
