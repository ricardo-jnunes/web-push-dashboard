import { api } from './api.js';

export function pushSupport() {
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  return {
    secure: window.isSecureContext,
    supported: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    // No iOS/iPadOS, Web Push só funciona com o site instalado na tela de início.
    iosNeedsInstall: isIOS && !standalone,
  };
}

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function sameKey(buffer, expected) {
  if (!buffer) return false;
  const a = new Uint8Array(buffer);
  return a.length === expected.length && a.every((v, i) => v === expected[i]);
}

async function getRegistration() {
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  return navigator.serviceWorker.ready;
}

async function getServerKey() {
  const { vapidPublicKey } = await api('/api/config');
  return urlBase64ToUint8Array(vapidPublicKey);
}

/** Garante uma inscrição válida para a chave VAPID atual do servidor e a envia para ele. */
async function ensureSubscription(reg, serverKey, label) {
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, serverKey)) {
    // Inscrição criada com outra chave VAPID (ex.: servidor reiniciou com chaves temporárias).
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
  }
  await api('/api/subscriptions', { method: 'POST', body: { subscription: sub.toJSON(), label } });
  return sub;
}

/** Fluxo completo do botão "Ativar Notificações". Deve ser chamado a partir de um clique. */
export async function enablePush(label) {
  // Pede a permissão primeiro, enquanto ainda temos o "gesto do usuário" do clique.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Permissão bloqueada. Libere as notificações nas configurações do site no navegador.'
        : 'Permissão não concedida.',
    );
  }
  const [reg, serverKey] = await Promise.all([getRegistration(), getServerKey()]);
  return ensureSubscription(reg, serverKey, label);
}

/**
 * Ao abrir a página: se o usuário já tinha ativado, reenviamos a inscrição ao servidor
 * (o estado é em memória e se perde quando o servidor reinicia).
 */
export async function syncExistingSubscription(label) {
  if (Notification.permission !== 'granted') return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  if (!reg) return null;
  const existing = await reg.pushManager.getSubscription();
  if (!existing) return null;
  const serverKey = await getServerKey();
  return ensureSubscription(await navigator.serviceWorker.ready, serverKey, label);
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api('/api/subscriptions', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}
