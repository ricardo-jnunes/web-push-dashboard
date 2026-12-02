// Gera um par de chaves VAPID e imprime no formato .env.
// A chave privada é segredo: guarde-a nas variáveis de ambiente do host, nunca no Git.
import { generateVAPIDKeys } from 'web-push';

const { publicKey, privateKey } = generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
