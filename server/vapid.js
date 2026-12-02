import { generateVAPIDKeys } from 'web-push';

/**
 * Lê as chaves VAPID do ambiente. Se não existirem, gera um par temporário
 * (válido só enquanto o processo estiver de pé — ao reiniciar, os navegadores
 * precisarão se inscrever de novo, o que a página de opt-in faz sozinha).
 */
export function loadVapid() {
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@example.com';
  let publicKey = process.env.VAPID_PUBLIC_KEY;
  let privateKey = process.env.VAPID_PRIVATE_KEY;
  let ephemeral = false;

  if (!publicKey || !privateKey) {
    ({ publicKey, privateKey } = generateVAPIDKeys());
    ephemeral = true;
    console.warn(
      '[vapid] VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY ausentes: usando chaves temporárias.\n' +
        '        Rode "npm run vapid" e configure as variáveis de ambiente para chaves estáveis.',
    );
  }

  return { subject, publicKey, privateKey, ephemeral };
}
